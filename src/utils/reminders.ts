import type { LogicalDate, TodoTask } from '../types/domain';
import { parseLogicalDate } from './date';
import { SCHEDULED_TIME_REGEX, isValidScheduledTime } from './taskSplit';

export const MAX_REMINDER_MINUTES_BEFORE = 24 * 60;
export const REMINDER_CATCHUP_WINDOW_MS = 6 * 60 * 60 * 1000;
const FIRED_REMINDER_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const FIRED_REMINDER_STORAGE_PREFIX = 'uprosc:fired-reminders:';

export interface ReminderOffsetOption {
  minutes: number;
  label: string;
  shortLabel: string;
}

export const REMINDER_OFFSET_OPTIONS: readonly ReminderOffsetOption[] = [
  { minutes: 0, label: 'At time', shortLabel: 'At time' },
  { minutes: 5, label: '5 min before', shortLabel: '5m' },
  { minutes: 10, label: '10 min before', shortLabel: '10m' },
  { minutes: 15, label: '15 min before', shortLabel: '15m' },
  { minutes: 30, label: '30 min before', shortLabel: '30m' },
  { minutes: 60, label: '1 hour before', shortLabel: '1h' },
] as const;

export interface ResolvedTaskReminder {
  task: TodoTask;
  dueAtMs: number;
  triggerAtMs: number;
  offsetMinutes: number;
  dedupeKey: string;
}

/**
 * Normalizes a task reminder lead time (`0..1440` whole minutes).
 * Returns `undefined` when no valid scheduled time exists.
 */
export function normalizeReminderMinutesBefore(
  value: unknown,
  scheduledTime?: string | null,
): number | undefined {
  const trimmedTime = scheduledTime?.trim();
  if (!trimmedTime || !isValidScheduledTime(trimmedTime)) {
    return undefined;
  }
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return undefined;
  }
  const rounded = Math.round(num);
  if (rounded > MAX_REMINDER_MINUTES_BEFORE) {
    return MAX_REMINDER_MINUTES_BEFORE;
  }
  return rounded;
}

/** Normalizes optional `scheduledTime` + `reminderMinutesBefore` cleanly without orphans. */
export function normalizeTaskScheduleFields(
  scheduledTime?: string | null,
  reminderMinutesBefore?: unknown,
): { scheduledTime?: string; reminderMinutesBefore?: number } {
  const trimmed = scheduledTime?.trim();
  const validTime =
    trimmed && isValidScheduledTime(trimmed) ? trimmed : undefined;
  const reminder = normalizeReminderMinutesBefore(
    reminderMinutesBefore,
    validTime,
  );
  return {
    ...(validTime !== undefined ? { scheduledTime: validTime } : {}),
    ...(reminder !== undefined ? { reminderMinutesBefore: reminder } : {}),
  };
}

/** Returns a shallow clone with sanitized `scheduledTime` & `reminderMinutesBefore` properties. */
export function applyNormalizedTaskSchedule<
  T extends { scheduledTime?: string; reminderMinutesBefore?: number },
>(
  task: T,
  scheduledTime: string | null | undefined = task.scheduledTime,
  reminderMinutesBefore: unknown = task.reminderMinutesBefore,
): T {
  const schedule = normalizeTaskScheduleFields(
    scheduledTime,
    reminderMinutesBefore,
  );
  const next = { ...task };
  if (schedule.scheduledTime !== undefined) {
    next.scheduledTime = schedule.scheduledTime;
  } else {
    delete next.scheduledTime;
  }
  if (schedule.reminderMinutesBefore !== undefined) {
    next.reminderMinutesBefore = schedule.reminderMinutesBefore;
  } else {
    delete next.reminderMinutesBefore;
  }
  return next;
}

/** Formats reminder timing in clear student language. */
export function formatReminderOffsetLabel(
  minutes?: number | null,
  compact = false,
): string {
  if (minutes === undefined || minutes === null || !Number.isFinite(minutes)) {
    return 'Off';
  }
  const safe = Math.max(0, Math.round(minutes));
  if (safe === 0) return 'At time';
  if (safe === 60) return compact ? '1h before' : '1 hour before';
  if (safe > 60 && safe % 60 === 0) {
    const hours = safe / 60;
    return compact ? `${hours}h before` : `${hours} hours before`;
  }
  return compact ? `${safe}m before` : `${safe} min before`;
}

/**
 * Resolves `(logicalDate, scheduledTime)` to a local epoch timestamp (ms).
 * Matches calendar display & calendar export wall-clock times directly.
 */
export function resolveTaskDueTimestamp(
  logicalDate: LogicalDate,
  scheduledTime?: string | null,
): number | null {
  const trimmedTime = scheduledTime?.trim();
  if (!trimmedTime) return null;
  const match = SCHEDULED_TIME_REGEX.exec(trimmedTime);
  if (!match) return null;

  try {
    const { year, monthIndex, day } = parseLogicalDate(logicalDate);
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    return new Date(year, monthIndex, day, hour, minute, 0, 0).getTime();
  } catch {
    return null;
  }
}

/** Computes a task's due time, reminder trigger time, and deduplication key. */
export function resolveTaskReminder(
  task: TodoTask,
): ResolvedTaskReminder | null {
  if (task.completed) return null;

  const offsetMinutes = normalizeReminderMinutesBefore(
    task.reminderMinutesBefore,
    task.scheduledTime,
  );
  if (offsetMinutes === undefined) {
    return null;
  }

  const dueAtMs = resolveTaskDueTimestamp(task.logicalDate, task.scheduledTime);
  if (dueAtMs === null) {
    return null;
  }

  const triggerAtMs = dueAtMs - offsetMinutes * 60 * 1000;
  return {
    task,
    dueAtMs,
    triggerAtMs,
    offsetMinutes,
    dedupeKey: `${task.id}:${dueAtMs}:${offsetMinutes}`,
  };
}

/**
 * Finds all active task reminders that are due at `nowMs` (within the catch-up window)
 * and have not yet been delivered for their exact schedule/offset key.
 */
export function collectDueTaskReminders(
  tasks: readonly TodoTask[],
  nowMs: number,
  firedKeys: ReadonlyMap<string, number> | ReadonlySet<string>,
): ResolvedTaskReminder[] {
  const due: ResolvedTaskReminder[] = [];

  for (const task of tasks) {
    const resolved = resolveTaskReminder(task);
    if (!resolved) continue;
    if (firedKeys.has(resolved.dedupeKey)) continue;

    if (
      resolved.triggerAtMs <= nowMs &&
      nowMs - resolved.dueAtMs <= REMINDER_CATCHUP_WINDOW_MS
    ) {
      due.push(resolved);
    }
  }

  return due.sort((a, b) => a.triggerAtMs - b.triggerAtMs);
}

/** Reads per-user fired reminder deduplication map from `localStorage` cleanly. */
export function readFiredReminderKeys(userId: string): Map<string, number> {
  const map = new Map<string, number>();
  if (typeof localStorage === 'undefined') return map;

  try {
    const raw = localStorage.getItem(`${FIRED_REMINDER_STORAGE_PREFIX}${userId}`);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return map;
    const cutoff = Date.now() - FIRED_REMINDER_RETENTION_MS;
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= cutoff) {
        map.set(key, value);
      }
    }
  } catch {
    // Ignore storage read failures in private browsing or restricted contexts
  }

  return map;
}

/** Persists per-user fired reminder deduplication keys, pruning expired entries. */
export function writeFiredReminderKeys(
  userId: string,
  fired: ReadonlyMap<string, number>,
  nowMs = Date.now(),
): void {
  if (typeof localStorage === 'undefined') return;

  try {
    const cutoff = nowMs - FIRED_REMINDER_RETENTION_MS;
    const pruned: Record<string, number> = {};
    for (const [key, firedAt] of fired.entries()) {
      if (firedAt >= cutoff) {
        pruned[key] = firedAt;
      }
    }
    localStorage.setItem(
      `${FIRED_REMINDER_STORAGE_PREFIX}${userId}`,
      JSON.stringify(pruned),
    );
  } catch {
    // Ignore storage quota errors
  }
}

/** Removes persisted reminder delivery history for a user (e.g. on workspace reset). */
export function clearFiredReminderKeysForUser(userId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(`${FIRED_REMINDER_STORAGE_PREFIX}${userId}`);
  } catch {
    // Ignore storage errors
  }
}

/** Sends a browser or Service Worker notification when permission is granted. */
export async function showTaskNotification(
  reminder: ResolvedTaskReminder,
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const whenLabel =
    reminder.offsetMinutes === 0
      ? `Due now (${reminder.task.scheduledTime ?? ''})`
      : `${formatReminderOffsetLabel(reminder.offsetMinutes)} · ${reminder.task.scheduledTime ?? ''}`;
  const title = `Task Reminder: ${reminder.task.title}`;
  const options: NotificationOptions = {
    body: whenLabel,
    tag: `uprosc-reminder-${reminder.dedupeKey}`,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
  };

  try {
    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      typeof navigator.serviceWorker.getRegistration === 'function'
    ) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // Fall back to foreground Notification constructor below
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}
