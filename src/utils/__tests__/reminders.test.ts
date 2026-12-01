import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TodoTask } from '../../types/domain';
import {
  REMINDER_CATCHUP_WINDOW_MS,
  applyNormalizedTaskSchedule,
  collectDueTaskReminders,
  formatReminderOffsetLabel,
  normalizeReminderMinutesBefore,
  readFiredReminderKeys,
  resolveTaskDueTimestamp,
  resolveTaskReminder,
  showTaskNotification,
  writeFiredReminderKeys,
} from '../reminders';

describe('reminders — Phase 7D due-time calculations, deduplication & notifications', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('normalizes reminder offsets only when paired with a valid scheduled time', () => {
    expect(normalizeReminderMinutesBefore(15, '14:30')).toBe(15);
    expect(normalizeReminderMinutesBefore(0, '09:00')).toBe(0);
    expect(normalizeReminderMinutesBefore(2000, '09:00')).toBe(1440);
    expect(normalizeReminderMinutesBefore(-5, '09:00')).toBeUndefined();
    expect(normalizeReminderMinutesBefore(10, '')).toBeUndefined();
    expect(normalizeReminderMinutesBefore(10, '99:99')).toBeUndefined();

    const cleaned = applyNormalizedTaskSchedule({
      scheduledTime: '  ',
      reminderMinutesBefore: 10,
    });
    expect(cleaned.scheduledTime).toBeUndefined();
    expect(cleaned.reminderMinutesBefore).toBeUndefined();

    expect(formatReminderOffsetLabel(0)).toBe('At time');
    expect(formatReminderOffsetLabel(15)).toBe('15 min before');
    expect(formatReminderOffsetLabel(60)).toBe('1 hour before');
    expect(formatReminderOffsetLabel(15, true)).toBe('15m before');
  });

  it('resolves trigger timestamps accurately, deduplicates identical keys, and respects catch-up window', () => {
    const baseTask: TodoTask = {
      id: 'task-1',
      title: 'Organic Chem Quiz',
      logicalDate: '2026-12-01',
      completed: false,
      priority: 'high',
      scheduledTime: '14:30',
      reminderMinutesBefore: 15,
    };

    const resolved = resolveTaskReminder(baseTask)!;
    expect(resolved).not.toBeNull();
    expect(resolved.dueAtMs).toBe(
      resolveTaskDueTimestamp('2026-12-01', '14:30'),
    );
    expect(resolved.triggerAtMs).toBe(
      new Date(2026, 11, 1, 14, 15, 0, 0).getTime(),
    );

    const fired = new Map<string, number>();

    // 14:14:59 -> not due yet
    expect(
      collectDueTaskReminders(
        [baseTask],
        new Date(2026, 11, 1, 14, 14, 59, 0).getTime(),
        fired,
      ),
    ).toHaveLength(0);

    // 14:15:00 -> due!
    const dueFirst = collectDueTaskReminders(
      [baseTask],
      new Date(2026, 11, 1, 14, 15, 0, 0).getTime(),
      fired,
    );
    expect(dueFirst).toHaveLength(1);
    expect(dueFirst[0].dedupeKey).toBe(resolved.dedupeKey);

    // Record fired key -> does not re-fire
    fired.set(dueFirst[0].dedupeKey, Date.now());
    expect(
      collectDueTaskReminders(
        [baseTask],
        new Date(2026, 11, 1, 14, 20, 0, 0).getTime(),
        fired,
      ),
    ).toHaveLength(0);

    // Editing reminder offset to 0 ("At time") generates a fresh dedupeKey and fires at 14:30
    const editedTask: TodoTask = { ...baseTask, reminderMinutesBefore: 0 };
    expect(
      collectDueTaskReminders(
        [editedTask],
        new Date(2026, 11, 1, 14, 30, 0, 0).getTime(),
        fired,
      ),
    ).toHaveLength(1);

    // Very old overdue tasks outside catch-up window are ignored
    expect(
      collectDueTaskReminders(
        [editedTask],
        resolved.dueAtMs + REMINDER_CATCHUP_WINDOW_MS + 60_000,
        new Map(),
      ),
    ).toHaveLength(0);

    // Completed tasks never fire
    expect(
      collectDueTaskReminders(
        [{ ...baseTask, completed: true }],
        resolved.triggerAtMs,
        new Map(),
      ),
    ).toHaveLength(0);
  });

  it('persists fired reminder keys cleanly per user without cross-user collision', () => {
    const now = Date.now();
    const mapA = new Map<string, number>([['task-1:100:10', now]]);
    writeFiredReminderKeys('user-a', mapA, now);

    expect(readFiredReminderKeys('user-a').has('task-1:100:10')).toBe(true);
    expect(readFiredReminderKeys('user-b').size).toBe(0);
  });

  it('uses Service Worker showNotification when registered and falls back to Notification constructor', async () => {
    const showSwNotification = vi.fn(async () => {});
    const origNotification = globalThis.Notification;
    const notifCtor = vi.fn();
    Object.defineProperty(notifCtor, 'permission', {
      configurable: true,
      value: 'granted',
    });
    vi.stubGlobal('Notification', notifCtor);

    const origSw = navigator.serviceWorker;
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn(async () => ({
          showNotification: showSwNotification,
        })),
      },
    });

    const reminder = resolveTaskReminder({
      id: 't1',
      title: 'Review Notes',
      logicalDate: '2026-12-01',
      completed: false,
      priority: 'medium',
      scheduledTime: '18:00',
      reminderMinutesBefore: 10,
    })!;

    try {
      const okSw = await showTaskNotification(reminder);
      expect(okSw).toBe(true);
      expect(showSwNotification).toHaveBeenCalledTimes(1);
      expect(notifCtor).not.toHaveBeenCalled();

      // Fallback when no active SW registration
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          getRegistration: vi.fn(async () => undefined),
        },
      });
      const okFg = await showTaskNotification(reminder);
      expect(okFg).toBe(true);
      expect(notifCtor).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: origSw,
      });
      vi.stubGlobal('Notification', origNotification);
    }
  });
});
