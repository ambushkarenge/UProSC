import type {
  CalendarEvent,
  DDayGoal,
  LogicalDate,
  MultiDayTaskPlan,
  TaskPriority,
  TodoTask,
} from '../types/domain';
import { addDaysToLogicalDate, parseLogicalDate } from './date';
import { normalizeReminderMinutesBefore } from './reminders';
import { formatTaskSliceSummary, isValidScheduledTime } from './taskSplit';

const ICS_PRIORITY_MAP: Record<TaskPriority, number> = {
  high: 1,
  medium: 5,
  low: 9,
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Escapes `\\`, `;`, `,`, and newlines per RFC 5545 Section 3.3.11 (TEXT). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds a single iCalendar content line at 75 UTF-8 octets using `\r\n `
 * continuation lines without splitting multi-byte UTF-8 characters.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) {
    return line;
  }

  const chunks: string[] = [];
  let currentChunk = '';
  let currentBytes = 0;
  let maxOctets = 75;

  for (const char of line) {
    const charBytes = encoder.encode(char).length;
    if (currentBytes + charBytes > maxOctets && currentChunk.length > 0) {
      chunks.push(currentChunk);
      currentChunk = char;
      currentBytes = charBytes;
      // Continuation lines begin with a single space octet, leaving 74 content octets.
      maxOctets = 74;
    } else {
      currentChunk += char;
      currentBytes += charBytes;
    }
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  return chunks.join('\r\n ');
}

/** Formats an epoch timestamp as an RFC 5545 UTC timestamp (`YYYYMMDDTHHMMSSZ`). */
export function formatIcsUtcTimestamp(epochMs: number): string {
  const d = new Date(Number.isFinite(epochMs) ? epochMs : Date.now());
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
}

/** Formats a `YYYY-MM-DD` LogicalDate as an RFC 5545 `DATE` (`YYYYMMDD`). */
export function formatIcsDate(logicalDate: LogicalDate): string {
  const { year, monthIndex, day } = parseLogicalDate(logicalDate);
  return `${year}${pad2(monthIndex + 1)}${pad2(day)}`;
}

/**
 * Builds a 30-minute floating local `DATE-TIME` pair (`YYYYMMDDTHHMMSS`)
 * for tasks with a scheduled `HH:mm` time, rolling cleanly past midnight if needed.
 */
function formatIcsTimedBounds(
  logicalDate: LogicalDate,
  scheduledTime: string,
  options: {
    durationMinutes?: number;
    explicitEndDate?: LogicalDate;
    explicitEndTime?: string;
  } = {},
): { start: string; end: string } {
  const [hourStr, minStr] = scheduledTime.trim().split(':');
  const startHour = Number(hourStr);
  const startMinute = Number(minStr);
  const start = `${formatIcsDate(logicalDate)}T${pad2(startHour)}${pad2(startMinute)}00`;

  if (options.explicitEndTime && isValidScheduledTime(options.explicitEndTime)) {
    const [endHStr, endMStr] = options.explicitEndTime.trim().split(':');
    const resolvedEndDate =
      options.explicitEndDate && options.explicitEndDate >= logicalDate
        ? options.explicitEndDate
        : logicalDate;
    const end = `${formatIcsDate(resolvedEndDate)}T${pad2(Number(endHStr))}${pad2(Number(endMStr))}00`;
    return { start, end };
  }

  const durationMinutes = options.durationMinutes ?? 30;
  const totalEndMinutes = startHour * 60 + startMinute + durationMinutes;
  const dayOverflow = Math.floor(totalEndMinutes / (24 * 60));
  const endDate =
    dayOverflow > 0 ? addDaysToLogicalDate(logicalDate, dayOverflow) : logicalDate;
  const endMinuteOfDay = totalEndMinutes % (24 * 60);
  const endHour = Math.floor(endMinuteOfDay / 60);
  const endMinute = endMinuteOfDay % 60;
  const end = `${formatIcsDate(endDate)}T${pad2(endHour)}${pad2(endMinute)}00`;

  return { start, end };
}

function formatIcsAlarmTrigger(offsetMinutes: number): string {
  if (offsetMinutes <= 0) {
    return 'TRIGGER:PT0S';
  }
  return `TRIGGER:-PT${offsetMinutes}M`;
}

export function buildTaskVEventLines(
  task: TodoTask,
  options: { nowMs?: number; planTitle?: string } = {},
): string[] {
  const nowMs = options.nowMs ?? Date.now();
  const dtStamp = formatIcsUtcTimestamp(task.updatedAt ?? nowMs);
  const summarySuffix = formatTaskSliceSummary(task);
  const rawSummary = summarySuffix
    ? `${task.title} (${summarySuffix})`
    : task.title;

  const descriptionParts: string[] = [
    `Priority: ${task.priority[0].toUpperCase()}${task.priority.slice(1)}`,
    `Status: ${task.completed ? 'Completed' : 'Pending'}`,
    `Study Day: ${task.logicalDate}`,
  ];
  if (options.planTitle) {
    descriptionParts.push(`Multi-Day Plan: ${options.planTitle}`);
  }
  if (summarySuffix) {
    descriptionParts.push(`Progress Slice: ${summarySuffix}`);
  }

  const hasValidTime =
    Boolean(task.scheduledTime?.trim()) &&
    isValidScheduledTime(task.scheduledTime);

  const lines: string[] = [
    'BEGIN:VEVENT',
    `UID:uprosc-task-${task.id}@uprosc.app`,
    `DTSTAMP:${dtStamp}`,
  ];

  if (hasValidTime && task.scheduledTime) {
    const { start, end } = formatIcsTimedBounds(
      task.logicalDate,
      task.scheduledTime,
    );
    lines.push(`DTSTART:${start}`);
    lines.push(`DTEND:${end}`);
  } else {
    const startDate = formatIcsDate(task.logicalDate);
    const exclusiveEndDate = formatIcsDate(
      addDaysToLogicalDate(task.logicalDate, 1),
    );
    lines.push(`DTSTART;VALUE=DATE:${startDate}`);
    lines.push(`DTEND;VALUE=DATE:${exclusiveEndDate}`);
  }

  lines.push(`SUMMARY:${escapeIcsText(rawSummary)}`);
  lines.push(`DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`);
  lines.push(`PRIORITY:${ICS_PRIORITY_MAP[task.priority]}`);
  lines.push(`STATUS:${task.completed ? 'COMPLETED' : 'CONFIRMED'}`);
  lines.push(`CATEGORIES:UProSC,${task.priority.toUpperCase()}`);

  const reminderOffset = normalizeReminderMinutesBefore(
    task.reminderMinutesBefore,
    task.scheduledTime,
  );
  if (hasValidTime && reminderOffset !== undefined) {
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${escapeIcsText(`Reminder: ${rawSummary}`)}`);
    lines.push(formatIcsAlarmTrigger(reminderOffset));
    lines.push('END:VALARM');
  }

  lines.push('END:VEVENT');

  return lines;
}

export function buildDDayVEventLines(
  goal: DDayGoal,
  options: { nowMs?: number } = {},
): string[] {
  const nowMs = options.nowMs ?? Date.now();
  const dtStamp = formatIcsUtcTimestamp(goal.updatedAt ?? nowMs);
  const startDate = formatIcsDate(goal.targetDate);
  const exclusiveEndDate = formatIcsDate(
    addDaysToLogicalDate(goal.targetDate, 1),
  );
  const targetDetail =
    goal.targetStudyHours > 0
      ? `Target Study Hours: ${goal.targetStudyHours}h`
      : 'Date Milestone (0h target)';

  return [
    'BEGIN:VEVENT',
    `UID:uprosc-dday-${goal.id}@uprosc.app`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;VALUE=DATE:${startDate}`,
    `DTEND;VALUE=DATE:${exclusiveEndDate}`,
    `SUMMARY:${escapeIcsText(`D-Day: ${goal.title}`)}`,
    `DESCRIPTION:${escapeIcsText(`${goal.isMain ? 'Main D-Day Goal\n' : ''}${targetDetail}`)}`,
    'PRIORITY:1',
    'STATUS:CONFIRMED',
    'CATEGORIES:UProSC,D-DAY',
    'END:VEVENT',
  ];
}

export function buildCalendarEventVEventLines(
  event: CalendarEvent,
  options: { nowMs?: number } = {},
): string[] {
  const nowMs = options.nowMs ?? Date.now();
  const dtStamp = formatIcsUtcTimestamp(event.updatedAt ?? nowMs);
  const effectiveEndDate =
    event.endDate && event.endDate >= event.startDate
      ? event.endDate
      : event.startDate;

  const safeExternalUid =
    event.externalUid &&
    !event.externalUid.startsWith('google:') &&
    event.externalUid.includes('@') &&
    !/[\r\n]/.test(event.externalUid)
      ? event.externalUid
      : `uprosc-event-${event.id}@uprosc.app`;

  const lines: string[] = [
    'BEGIN:VEVENT',
    `UID:${safeExternalUid}`,
    `DTSTAMP:${dtStamp}`,
  ];

  const hasValidTime =
    !event.allDay &&
    Boolean(event.startTime?.trim()) &&
    isValidScheduledTime(event.startTime);

  if (hasValidTime && event.startTime) {
    const { start, end } = formatIcsTimedBounds(
      event.startDate,
      event.startTime,
      {
        durationMinutes: 60,
        explicitEndDate: effectiveEndDate,
        explicitEndTime: event.endTime,
      },
    );
    lines.push(`DTSTART:${start}`);
    lines.push(`DTEND:${end}`);
  } else {
    const startDate = formatIcsDate(event.startDate);
    const exclusiveEndDate = formatIcsDate(
      addDaysToLogicalDate(effectiveEndDate, 1),
    );
    lines.push(`DTSTART;VALUE=DATE:${startDate}`);
    lines.push(`DTEND;VALUE=DATE:${exclusiveEndDate}`);
  }

  lines.push(`SUMMARY:${escapeIcsText(event.title)}`);
  if (event.location?.trim()) {
    lines.push(`LOCATION:${escapeIcsText(event.location.trim())}`);
  }
  if (event.notes?.trim()) {
    lines.push(`DESCRIPTION:${escapeIcsText(event.notes.trim())}`);
  }
  lines.push('STATUS:CONFIRMED');
  lines.push(`CATEGORIES:UProSC,${event.category.toUpperCase()}`);
  lines.push('END:VEVENT');

  return lines;
}

export interface GenerateTasksIcsInput {
  tasks: readonly TodoTask[];
  dDayGoals?: readonly DDayGoal[];
  calendarEvents?: readonly CalendarEvent[];
  multiDayPlans?: readonly MultiDayTaskPlan[];
  includeCompleted?: boolean;
  includeDDayGoals?: boolean;
  calendarName?: string;
  nowMs?: number;
}

/**
 * Generates an RFC 5545 compliant `.ics` calendar string using CRLF (`\r\n`)
 * line endings and 75-octet folded lines.
 */
export function generateTasksIcs({
  tasks,
  dDayGoals = [],
  calendarEvents = [],
  multiDayPlans = [],
  includeCompleted = true,
  includeDDayGoals = true,
  calendarName = 'UProSC Tasks & Goals',
  nowMs = Date.now(),
}: GenerateTasksIcsInput): string {
  const planTitleById = new Map(multiDayPlans.map((p) => [p.id, p.title]));
  const filteredTasks = includeCompleted
    ? tasks
    : tasks.filter((task) => !task.completed);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//UProSC//Productivity Study PWA//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const task of filteredTasks) {
    const planTitle = task.parentMultiDayId
      ? planTitleById.get(task.parentMultiDayId)
      : undefined;
    lines.push(...buildTaskVEventLines(task, { nowMs, planTitle }));
  }

  if (includeDDayGoals) {
    for (const goal of dDayGoals) {
      lines.push(...buildDDayVEventLines(goal, { nowMs }));
    }
  }

  for (const event of calendarEvents) {
    lines.push(...buildCalendarEventVEventLines(event, { nowMs }));
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

/** Triggers a client-side `.ics` file download via `Blob` + temporary `<a download>`. */
export function downloadIcsFile(filename: string, content: string): boolean {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }

  const blob = new Blob([content], {
    type: 'text/calendar;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);

  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename.endsWith('.ics') ? filename : `${filename}.ics`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } finally {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }
}
