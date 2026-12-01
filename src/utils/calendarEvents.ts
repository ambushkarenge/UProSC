import type {
  CalendarEvent,
  CalendarEventCategory,
  CalendarEventSource,
  LogicalDate,
} from '../types/domain';
import { parseLogicalDate } from './date';
import { isValidScheduledTime } from './taskSplit';

export const VALID_CALENDAR_EVENT_CATEGORIES: readonly CalendarEventCategory[] = [
  'class',
  'exam',
  'meeting',
  'other',
] as const;

export const VALID_CALENDAR_EVENT_SOURCES: readonly CalendarEventSource[] = [
  'uprosc',
  'ics',
  'google',
] as const;

export function isValidLogicalDateString(value: unknown): value is LogicalDate {
  if (typeof value !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return parseLogicalDate(value) !== null;
}

export function normalizeCalendarEventCategory(
  value: unknown,
): CalendarEventCategory {
  if (
    value === 'class' ||
    value === 'exam' ||
    value === 'meeting' ||
    value === 'other'
  ) {
    return value;
  }
  return 'other';
}

export function normalizeCalendarEventSource(
  value: unknown,
): CalendarEventSource | undefined {
  if (value === 'uprosc' || value === 'ics' || value === 'google') {
    return value;
  }
  return undefined;
}

function cleanOptionalText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Validates and normalizes an untrusted or partial `CalendarEvent` payload
 * consistently across store mutations, `.ics` import, backups, and D1 sync.
 */
export function normalizeCalendarEventRecord(
  raw: unknown,
  fallbackUpdatedAt = Date.now(),
): CalendarEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<CalendarEvent>;

  const id =
    typeof candidate.id === 'string' && candidate.id.trim().length > 0
      ? candidate.id.trim().slice(0, 128)
      : '';
  const title =
    typeof candidate.title === 'string' ? candidate.title.trim().slice(0, 160) : '';

  if (!id || !title || !isValidLogicalDateString(candidate.startDate)) {
    return null;
  }

  const startDate = candidate.startDate;
  const endDate =
    isValidLogicalDateString(candidate.endDate) && candidate.endDate >= startDate
      ? candidate.endDate
      : startDate;

  const rawStartTime =
    typeof candidate.startTime === 'string' && isValidScheduledTime(candidate.startTime)
      ? candidate.startTime
      : undefined;

  let rawEndTime =
    typeof candidate.endTime === 'string' && isValidScheduledTime(candidate.endTime)
      ? candidate.endTime
      : undefined;

  // For single-day timed events, discard endTime if it does not come after startTime.
  if (rawStartTime && rawEndTime && endDate === startDate && rawEndTime <= rawStartTime) {
    rawEndTime = undefined;
  }

  const allDay = Boolean(candidate.allDay) || !rawStartTime;

  const updatedAt =
    typeof candidate.updatedAt === 'number' && Number.isFinite(candidate.updatedAt)
      ? Math.max(0, Math.floor(candidate.updatedAt))
      : Math.max(0, Math.floor(fallbackUpdatedAt));

  const deletedAt =
    typeof candidate.deletedAt === 'number' && Number.isFinite(candidate.deletedAt)
      ? Math.max(0, Math.floor(candidate.deletedAt))
      : undefined;

  const normalized: CalendarEvent = {
    id,
    title,
    startDate,
    category: normalizeCalendarEventCategory(candidate.category),
    updatedAt,
  };

  if (endDate !== startDate) {
    normalized.endDate = endDate;
  }
  if (allDay) {
    normalized.allDay = true;
  } else if (rawStartTime) {
    normalized.allDay = false;
    normalized.startTime = rawStartTime;
    if (rawEndTime) {
      normalized.endTime = rawEndTime;
    }
  }

  const location = cleanOptionalText(candidate.location, 160);
  if (location) normalized.location = location;

  const notes = cleanOptionalText(candidate.notes, 1000);
  if (notes) normalized.notes = notes;

  const externalSource = normalizeCalendarEventSource(candidate.externalSource);
  if (externalSource) normalized.externalSource = externalSource;

  const externalUid = cleanOptionalText(candidate.externalUid, 256);
  if (externalUid) normalized.externalUid = externalUid;

  const googleEventId = cleanOptionalText(candidate.googleEventId, 256);
  if (googleEventId) normalized.googleEventId = googleEventId;

  const googleEtag = cleanOptionalText(candidate.googleEtag, 256);
  if (googleEtag) normalized.googleEtag = googleEtag;

  if (deletedAt !== undefined) {
    normalized.deletedAt = deletedAt;
  }

  return normalized;
}

export function doesCalendarEventOccurOnDate(
  event: CalendarEvent,
  logicalDate: LogicalDate,
): boolean {
  const effectiveEnd =
    event.endDate && event.endDate >= event.startDate
      ? event.endDate
      : event.startDate;
  return event.startDate <= logicalDate && logicalDate <= effectiveEnd;
}

export function sortCalendarEvents(
  events: readonly CalendarEvent[],
): CalendarEvent[] {
  return events.slice().sort((a, b) => {
    if (a.startDate !== b.startDate) {
      return a.startDate.localeCompare(b.startDate);
    }
    const aAllDay = a.allDay || !a.startTime ? 0 : 1;
    const bAllDay = b.allDay || !b.startTime ? 0 : 1;
    if (aAllDay !== bAllDay) {
      return aAllDay - bAllDay;
    }
    const aTime = a.startTime ?? '';
    const bTime = b.startTime ?? '';
    if (aTime !== bTime) {
      return aTime.localeCompare(bTime);
    }
    return a.title.localeCompare(b.title);
  });
}

export function inferCalendarEventCategory(
  title: string,
  description?: string,
): CalendarEventCategory {
  const haystack = `${title} ${description ?? ''}`.toLowerCase();
  if (/\b(exam|midterm|final|quiz|test)\b/.test(haystack)) {
    return 'exam';
  }
  if (
    /\b(lecture|class|lab|seminar|tutorial|recitation|course|workshop)\b/.test(
      haystack,
    )
  ) {
    return 'class';
  }
  if (/\b(meeting|club|office hours|sync|standup|1:1|call)\b/.test(haystack)) {
    return 'meeting';
  }
  return 'other';
}
