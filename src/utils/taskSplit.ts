import type {
  LogicalDate,
  MultiDayTaskPlan,
  TaskPriority,
  TodoTask,
} from '../types/domain';
import {
  addDaysToLogicalDate,
  formatLogicalDateShort,
  parseLogicalDate,
} from './date';
import { normalizeReminderMinutesBefore } from './reminders';

/** Upper bound on multi-day plan span to keep per-day slice storage & sync batches bounded. */
export const MAX_MULTI_DAY_SPAN_DAYS = 365;

export const SCHEDULED_TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function defaultCreateId(prefix: string): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Validates an optional `"HH:mm"` 24-hour scheduled time string. */
export function isValidScheduledTime(value?: string | null): boolean {
  if (value === undefined || value === null || value.trim() === '') {
    return true;
  }
  return SCHEDULED_TIME_REGEX.test(value.trim());
}

/**
 * Returns every `LogicalDate` from `startDate` through `endDate` inclusive,
 * stepping via local noon (`addDaysToLogicalDate`) so DST transitions never skip or repeat days.
 */
export function getInclusiveDayRange(
  startDate: LogicalDate,
  endDate: LogicalDate,
): LogicalDate[] {
  parseLogicalDate(startDate);
  parseLogicalDate(endDate);

  if (endDate < startDate) {
    throw new Error('End date must be on or after start date.');
  }

  const days: LogicalDate[] = [];
  let cursor = startDate;

  while (cursor <= endDate) {
    days.push(cursor);
    if (days.length > MAX_MULTI_DAY_SPAN_DAYS) {
      throw new Error(
        `Multi-day plans cannot exceed ${MAX_MULTI_DAY_SPAN_DAYS} days.`,
      );
    }
    if (cursor === endDate) {
      break;
    }
    cursor = addDaysToLogicalDate(cursor, 1);
  }

  return days;
}

/**
 * Remainder-balanced integer division across `dayCount` days.
 * E.g. `distributeUnitsEvenly(10, 3)` => `[4, 3, 3]`, summing exactly to `totalUnits`.
 */
export function distributeUnitsEvenly(
  totalUnits: number,
  dayCount: number,
): number[] {
  if (!Number.isInteger(dayCount) || dayCount < 1) {
    throw new Error('Day count must be at least 1.');
  }
  if (!Number.isFinite(totalUnits) || totalUnits < 0) {
    throw new Error('Total units must be 0 or greater.');
  }

  const safeTotal = Math.round(totalUnits);
  const base = Math.floor(safeTotal / dayCount);
  const remainder = safeTotal % dayCount;

  return Array.from({ length: dayCount }, (_, index) =>
    index < remainder ? base + 1 : base,
  );
}

export interface MultiDayPlanDraftInput {
  title: string;
  startDate: LogicalDate;
  endDate: LogicalDate;
  priority: TaskPriority;
  splitEvenly: boolean;
  totalUnits?: number;
  unitLabel?: string;
  scheduledTime?: string;
  reminderMinutesBefore?: number;
}

export interface BuildMultiDayPlanOptions {
  planId?: string;
  existingTasks?: readonly TodoTask[];
  nowMs?: number;
  createId?: (prefix: string) => string;
}

/**
 * Builds a `MultiDayTaskPlan` and its associated `TodoTask` items.
 * - When `splitEvenly` is true: generates one daily slice task per day in `[startDate, endDate]`,
 *   distributing `totalUnits` evenly via remainder-balanced integer division when provided.
 * - When `splitEvenly` is false: generates a single deadline task on `endDate` linked to the plan span.
 */
export function buildMultiDayPlanAndTasks(
  input: MultiDayPlanDraftInput,
  options: BuildMultiDayPlanOptions = {},
): { plan: MultiDayTaskPlan; tasks: TodoTask[] } {
  const title = input.title.trim();
  if (!title) {
    throw new Error('Task title is required.');
  }

  const days = getInclusiveDayRange(input.startDate, input.endDate);
  const rawTime = input.scheduledTime?.trim();
  if (!isValidScheduledTime(rawTime)) {
    throw new Error('Scheduled time must use HH:mm (24-hour) format.');
  }
  const scheduledTime = rawTime ? rawTime : undefined;
  const reminderMinutesBefore = normalizeReminderMinutesBefore(
    input.reminderMinutesBefore,
    scheduledTime,
  );

  const hasUnits =
    typeof input.totalUnits === 'number' &&
    Number.isFinite(input.totalUnits) &&
    input.totalUnits > 0;
  const normalizedUnits = hasUnits ? Math.round(input.totalUnits!) : undefined;
  const trimmedUnitLabel = input.unitLabel?.trim();
  const normalizedUnitLabel = hasUnits
    ? trimmedUnitLabel || 'units'
    : undefined;

  const nowMs = options.nowMs ?? Date.now();
  const createId = options.createId ?? defaultCreateId;
  const planId = options.planId ?? createId('plan');

  const plan: MultiDayTaskPlan = {
    id: planId,
    title,
    startDate: input.startDate,
    endDate: input.endDate,
    splitEvenly: input.splitEvenly,
    priority: input.priority,
    updatedAt: nowMs,
    ...(normalizedUnits !== undefined ? { totalUnits: normalizedUnits } : {}),
    ...(normalizedUnitLabel !== undefined
      ? { unitLabel: normalizedUnitLabel }
      : {}),
  };

  const existingByDate = new Map<LogicalDate, TodoTask>();
  if (options.existingTasks) {
    for (const task of options.existingTasks) {
      if (!existingByDate.has(task.logicalDate)) {
        existingByDate.set(task.logicalDate, task);
      }
    }
  }

  if (!input.splitEvenly) {
    const existingDeadline =
      existingByDate.get(input.endDate) ??
      (options.existingTasks?.length === 1
        ? options.existingTasks[0]
        : undefined);

    const deadlineTask: TodoTask = {
      id: existingDeadline?.id ?? createId('task'),
      title,
      logicalDate: input.endDate,
      completed: existingDeadline?.completed ?? false,
      priority: input.priority,
      parentMultiDayId: planId,
      updatedAt: nowMs,
      ...(normalizedUnits !== undefined ? { unitTarget: normalizedUnits } : {}),
      ...(normalizedUnitLabel !== undefined
        ? { unitLabel: normalizedUnitLabel }
        : {}),
      ...(scheduledTime !== undefined ? { scheduledTime } : {}),
      ...(reminderMinutesBefore !== undefined ? { reminderMinutesBefore } : {}),
    };

    return { plan, tasks: [deadlineTask] };
  }

  const perDayUnits =
    normalizedUnits !== undefined
      ? distributeUnitsEvenly(normalizedUnits, days.length)
      : null;

  const tasks: TodoTask[] = days.map((logicalDate, index) => {
    const existing = existingByDate.get(logicalDate);
    const sliceUnits = perDayUnits ? perDayUnits[index] : undefined;

    return {
      id: existing?.id ?? createId('task'),
      title,
      logicalDate,
      completed: existing?.completed ?? false,
      priority: input.priority,
      parentMultiDayId: planId,
      sliceIndex: index + 1,
      sliceTotal: days.length,
      updatedAt: nowMs,
      ...(sliceUnits !== undefined ? { unitTarget: sliceUnits } : {}),
      ...(normalizedUnitLabel !== undefined
        ? { unitLabel: normalizedUnitLabel }
        : {}),
      ...(scheduledTime !== undefined ? { scheduledTime } : {}),
      ...(reminderMinutesBefore !== undefined ? { reminderMinutesBefore } : {}),
    };
  });

  return { plan, tasks };
}

/** Formats concise slice & unit metadata (e.g., `"Day 1/5 · 20 pages"`). */
export function formatTaskSliceSummary(
  task: Pick<TodoTask, 'sliceIndex' | 'sliceTotal' | 'unitTarget' | 'unitLabel'>,
): string | null {
  const hasSlice =
    typeof task.sliceIndex === 'number' &&
    typeof task.sliceTotal === 'number' &&
    task.sliceTotal > 0;
  const slicePart = hasSlice ? `Day ${task.sliceIndex}/${task.sliceTotal}` : null;

  const hasUnits =
    typeof task.unitTarget === 'number' && Number.isFinite(task.unitTarget);
  const unitPart = hasUnits
    ? `${task.unitTarget}${task.unitLabel ? ` ${task.unitLabel}` : ''}`
    : null;

  if (slicePart && unitPart) {
    return `${slicePart} · ${unitPart}`;
  }
  return slicePart ?? unitPart ?? null;
}

/** Deterministic display sorting: active before done, High->Low priority, scheduled time, then title. */
export function sortTasksForDisplay(tasks: readonly TodoTask[]): TodoTask[] {
  return tasks.slice().sort((a, b) => {
    if (a.completed !== b.completed) {
      return a.completed ? 1 : -1;
    }
    const prioDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (prioDiff !== 0) return prioDiff;

    const timeA = a.scheduledTime ?? '99:99';
    const timeB = b.scheduledTime ?? '99:99';
    if (timeA !== timeB) {
      return timeA.localeCompare(timeB);
    }

    const sliceA = a.sliceIndex ?? Number.MAX_SAFE_INTEGER;
    const sliceB = b.sliceIndex ?? Number.MAX_SAFE_INTEGER;
    if (sliceA !== sliceB) {
      return sliceA - sliceB;
    }

    const titleDiff = a.title.localeCompare(b.title);
    if (titleDiff !== 0) return titleDiff;

    return a.id.localeCompare(b.id);
  });
}

/** Computes a human-readable preview summary for the Multi-Day Split composer form. */
export function formatMultiDaySplitPreview(
  input: Pick<
    MultiDayPlanDraftInput,
    'startDate' | 'endDate' | 'splitEvenly' | 'totalUnits' | 'unitLabel'
  >,
):
  | { valid: true; dayCount: number; summaryText: string }
  | { valid: false; error: string } {
  let days: LogicalDate[];
  try {
    days = getInclusiveDayRange(input.startDate, input.endDate);
  } catch (error) {
    return {
      valid: false,
      error:
        error instanceof Error ? error.message : 'Enter a valid date range.',
    };
  }

  const dayCount = days.length;
  const hasUnits =
    typeof input.totalUnits === 'number' &&
    Number.isFinite(input.totalUnits) &&
    input.totalUnits > 0;
  const unitLabel = input.unitLabel?.trim() || 'units';

  if (!input.splitEvenly) {
    const unitNote = hasUnits
      ? ` (${Math.round(input.totalUnits!)} ${unitLabel})`
      : '';
    return {
      valid: true,
      dayCount,
      summaryText: `${dayCount}-day span · 1 deadline task due ${formatLogicalDateShort(input.endDate)}${unitNote}`,
    };
  }

  if (!hasUnits) {
    return {
      valid: true,
      dayCount,
      summaryText: `${dayCount} daily task${dayCount === 1 ? '' : 's'} (${formatLogicalDateShort(input.startDate)} – ${formatLogicalDateShort(input.endDate)})`,
    };
  }

  const perDay = distributeUnitsEvenly(input.totalUnits!, dayCount);
  const minUnits = Math.min(...perDay);
  const maxUnits = Math.max(...perDay);
  const remainderDays = perDay.filter((n) => n === maxUnits).length;

  const distributionText =
    minUnits === maxUnits
      ? `${minUnits} ${unitLabel}/day`
      : `${maxUnits} ${unitLabel} for ${remainderDays} day${remainderDays === 1 ? '' : 's'}, then ${minUnits} ${unitLabel}/day`;

  return {
    valid: true,
    dayCount,
    summaryText: `${dayCount} days · ${distributionText}`,
  };
}
