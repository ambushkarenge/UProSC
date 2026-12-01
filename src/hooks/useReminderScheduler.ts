import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import {
  type ResolvedTaskReminder,
  collectDueTaskReminders,
  readFiredReminderKeys,
  resolveTaskReminder,
  showTaskNotification,
  writeFiredReminderKeys,
} from '../utils/reminders';
import { playChime } from '../utils/sound';

const REMINDER_POLL_INTERVAL_MS = 15_000;
const MAX_TIMEOUT_DELAY_MS = 24 * 60 * 60 * 1000;

/**
 * Watches active user tasks for due-time reminders, deduplicating per user across
 * timers, tabs, and reloads while firing in-app banners, chimes, and browser alerts.
 */
export function useReminderScheduler() {
  const activeUserId = useAppStore((state) => state.activeUserId);
  const tasks = useAppStore((state) => state.tasks);
  const soundEnabled = useAppStore((state) => state.soundEnabled);
  const toggleTask = useAppStore((state) => state.toggleTask);

  const [pendingReminders, setPendingReminders] = useState<
    ResolvedTaskReminder[]
  >([]);
  const firedByUserRef = useRef<{ userId: string; keys: Map<string, number> }>({
    userId: activeUserId,
    keys: readFiredReminderKeys(activeUserId),
  });

  // Reset banner queue and load persisted dedupe history whenever the active profile changes
  useEffect(() => {
    firedByUserRef.current = {
      userId: activeUserId,
      keys: readFiredReminderKeys(activeUserId),
    };
    setPendingReminders([]);
  }, [activeUserId]);

  const checkDueReminders = useCallback(() => {
    const nowMs = Date.now();
    const state = useAppStore.getState();
    const userId = state.activeUserId;

    if (firedByUserRef.current.userId !== userId) {
      firedByUserRef.current = {
        userId,
        keys: readFiredReminderKeys(userId),
      };
    }

    const firedKeys = firedByUserRef.current.keys;
    const due = collectDueTaskReminders(state.tasks, nowMs, firedKeys);
    if (due.length === 0) return;

    for (const item of due) {
      firedKeys.set(item.dedupeKey, nowMs);
    }
    writeFiredReminderKeys(userId, firedKeys, nowMs);

    if (state.soundEnabled) {
      playChime('complete');
    }

    for (const item of due) {
      void showTaskNotification(item);
    }

    setPendingReminders((prev) => {
      const merged = new Map(prev.map((entry) => [entry.dedupeKey, entry]));
      for (const item of due) {
        merged.set(item.dedupeKey, item);
      }
      return Array.from(merged.values()).sort(
        (a, b) => a.triggerAtMs - b.triggerAtMs,
      );
    });
  }, []);

  // Poll on intervals, visibility wake, window focus, and exact next trigger timestamp
  useEffect(() => {
    checkDueReminders();

    const intervalId = window.setInterval(
      checkDueReminders,
      REMINDER_POLL_INTERVAL_MS,
    );

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkDueReminders();
      }
    };
    window.addEventListener('focus', checkDueReminders);
    document.addEventListener('visibilitychange', handleVisibility);

    // Schedule exact wakeup for the earliest upcoming reminder within 24h
    const nowMs = Date.now();
    const firedKeys =
      firedByUserRef.current.userId === activeUserId
        ? firedByUserRef.current.keys
        : new Map<string, number>();
    let earliestDelayMs: number | null = null;

    for (const task of tasks) {
      const resolved = resolveTaskReminder(task);
      if (!resolved || firedKeys.has(resolved.dedupeKey)) continue;
      const delay = resolved.triggerAtMs - nowMs;
      if (delay > 0 && delay <= MAX_TIMEOUT_DELAY_MS) {
        if (earliestDelayMs === null || delay < earliestDelayMs) {
          earliestDelayMs = delay;
        }
      }
    }

    const nextTimeoutId =
      earliestDelayMs !== null
        ? window.setTimeout(checkDueReminders, earliestDelayMs + 50)
        : null;

    return () => {
      window.clearInterval(intervalId);
      if (nextTimeoutId !== null) {
        window.clearTimeout(nextTimeoutId);
      }
      window.removeEventListener('focus', checkDueReminders);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [activeUserId, checkDueReminders, soundEnabled, tasks]);

  // Prune banners for tasks that were deleted or marked complete while banner is visible
  const visibleReminders = useMemo(() => {
    const activeTaskMap = new Map(
      tasks.filter((t) => !t.completed).map((t) => [t.id, t]),
    );
    return pendingReminders.filter((entry) => {
      const latestTask = activeTaskMap.get(entry.task.id);
      if (!latestTask) return false;
      const resolved = resolveTaskReminder(latestTask);
      return resolved?.dedupeKey === entry.dedupeKey;
    });
  }, [pendingReminders, tasks]);

  const dismissReminder = useCallback((dedupeKey: string) => {
    setPendingReminders((prev) =>
      prev.filter((item) => item.dedupeKey !== dedupeKey),
    );
  }, []);

  const dismissAllReminders = useCallback(() => {
    setPendingReminders([]);
  }, []);

  const completeReminderTask = useCallback(
    (reminder: ResolvedTaskReminder) => {
      toggleTask(reminder.task.id);
      setPendingReminders((prev) =>
        prev.filter((item) => item.dedupeKey !== reminder.dedupeKey),
      );
    },
    [toggleTask],
  );

  return {
    activeReminders: visibleReminders,
    dismissReminder,
    dismissAllReminders,
    completeReminderTask,
  };
}
