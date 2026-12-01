import type {
  CalendarEvent,
  CalendarEventCategory,
  LogicalDate,
} from '../types/domain';
import {
  inferCalendarEventCategory,
  isValidLogicalDateString,
  normalizeCalendarEventCategory,
} from './calendarEvents';
import { addDaysToLogicalDate } from './date';

export type ImportedCalendarEventInput = Omit<
  CalendarEvent,
  'id' | 'updatedAt' | 'deletedAt'
>;

export interface IcsImportResult {
  ok: boolean;
  events: ImportedCalendarEventInput[];
  skippedCount: number;
  error?: string;
}

interface ParsedIcsProperty {
  name: string;
  params: Record<string, string>;
  value: string;
}

interface ParsedIcsDateTime {
  isAllDay: boolean;
  date: LogicalDate;
  time?: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Unfolds RFC 5545 folded lines (`CRLF` or `LF` followed by a single space or tab).
 */
export function unfoldIcsLines(rawText: string): string[] {
  const unfolded = rawText.replace(/\r\n[ \t]|\n[ \t]|\r[ \t]/g, '');
  return unfolded.split(/\r\n|\r|\n/);
}

/**
 * Unescapes RFC 5545 TEXT escapes (`\\`, `\;`, `\,`, `\n`, `\N`) in a single pass.
 */
export function unescapeIcsText(value: string): string {
  return value.replace(/\\([\\,;nN])/g, (_match, ch: string) => {
    if (ch === 'n' || ch === 'N') return '\n';
    return ch;
  });
}

function splitUnquoted(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === delimiter && !inQuotes) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

function parseIcsContentLine(line: string): ParsedIcsProperty | null {
  if (!line.trim()) return null;

  let colonIndex = -1;
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ':' && !inQuotes) {
      colonIndex = i;
      break;
    }
  }
  if (colonIndex <= 0) return null;

  const header = line.slice(0, colonIndex);
  const value = line.slice(colonIndex + 1);
  const segments = splitUnquoted(header, ';');
  const name = segments[0].trim().toUpperCase();
  if (!name) return null;

  const params: Record<string, string> = {};
  for (let i = 1; i < segments.length; i += 1) {
    const eqIndex = segments[i].indexOf('=');
    if (eqIndex <= 0) continue;
    const paramKey = segments[i].slice(0, eqIndex).trim().toUpperCase();
    const paramVal = segments[i]
      .slice(eqIndex + 1)
      .trim()
      .replace(/^"(.*)"$/, '$1');
    params[paramKey] = paramVal;
  }

  return { name, params, value };
}

export function parseIcsDateValue(
  rawValue: string,
  params: Record<string, string> = {},
): ParsedIcsDateTime | null {
  const cleaned = rawValue.trim();

  // DATE format: YYYYMMDD
  const dateOnlyMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(cleaned);
  if (dateOnlyMatch || params.VALUE?.toUpperCase() === 'DATE') {
    const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(cleaned);
    if (!m) return null;
    const logicalDate = `${m[1]}-${m[2]}-${m[3]}`;
    if (!isValidLogicalDateString(logicalDate)) return null;
    return { isAllDay: true, date: logicalDate };
  }

  // DATE-TIME format: YYYYMMDDTHHMM[SS][Z]
  const dtMatch =
    /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(?:(\d{2}))?(Z)?$/i.exec(cleaned);
  if (!dtMatch) return null;

  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  const second = Number(dtMatch[6] ?? '0');
  const isUtc = Boolean(dtMatch[7]);

  if (hour > 23 || minute > 59 || second > 59) return null;
  const candidateDate = `${dtMatch[1]}-${dtMatch[2]}-${dtMatch[3]}`;
  if (!isValidLogicalDateString(candidateDate)) return null;

  if (isUtc) {
    const utcInstant = new Date(
      Date.UTC(year, month - 1, day, hour, minute, second),
    );
    const localDate = `${utcInstant.getFullYear()}-${pad2(utcInstant.getMonth() + 1)}-${pad2(utcInstant.getDate())}`;
    const localTime = `${pad2(utcInstant.getHours())}:${pad2(utcInstant.getMinutes())}`;
    if (!isValidLogicalDateString(localDate)) return null;
    return { isAllDay: false, date: localDate, time: localTime };
  }

  return {
    isAllDay: false,
    date: candidateDate,
    time: `${dtMatch[4]}:${dtMatch[5]}`,
  };
}

function mapIcsCategory(
  categoriesRaw: string | undefined,
  title: string,
  description?: string,
): CalendarEventCategory {
  if (categoriesRaw) {
    const tokens = categoriesRaw
      .split(',')
      .map((t) => unescapeIcsText(t).trim().toLowerCase());
    for (const token of tokens) {
      if (token === 'class' || token === 'course' || token === 'lecture') {
        return 'class';
      }
      if (token === 'exam' || token === 'quiz' || token === 'test') {
        return 'exam';
      }
      if (token === 'meeting' || token === 'club') {
        return 'meeting';
      }
      if (token === 'other') {
        return normalizeCalendarEventCategory('other');
      }
    }
  }
  return inferCalendarEventCategory(title, description);
}

/**
 * Parses an RFC 5545 calendar export into normalized `CalendarEvent` inputs.
 */
export function parseIcsCalendar(rawText: string): IcsImportResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      events: [],
      skippedCount: 0,
      error: 'The selected calendar file is empty.',
    };
  }

  const lines = unfoldIcsLines(trimmed);
  let sawCalendarContainer = false;
  let sawEventBlock = false;
  const stack: string[] = [];

  interface DraftEvent {
    uid?: string;
    summary?: string;
    description?: string;
    location?: string;
    categories?: string;
    status?: string;
    dtStart?: ParsedIcsDateTime | null;
    dtEnd?: ParsedIcsDateTime | null;
  }

  let currentEvent: DraftEvent | null = null;
  const events: ImportedCalendarEventInput[] = [];
  let skippedCount = 0;

  const finalizeEvent = (draft: DraftEvent) => {
    if (draft.status?.toUpperCase() === 'CANCELLED') {
      skippedCount += 1;
      return;
    }
    const start = draft.dtStart;
    if (!start) {
      skippedCount += 1;
      return;
    }

    const title = draft.summary?.trim() || 'Untitled Event';
    const notes = draft.description?.trim() || undefined;
    const location = draft.location?.trim() || undefined;
    const category = mapIcsCategory(draft.categories, title, notes);

    let allDay = start.isAllDay;
    let startTime = start.time;
    let endDate = start.date;
    let endTime: string | undefined;

    if (draft.dtEnd) {
      if (draft.dtEnd.isAllDay && start.isAllDay) {
        const inclusiveEnd = addDaysToLogicalDate(draft.dtEnd.date, -1);
        endDate = inclusiveEnd >= start.date ? inclusiveEnd : start.date;
      } else if (!draft.dtEnd.isAllDay) {
        allDay = false;
        if (draft.dtEnd.date >= start.date) {
          endDate = draft.dtEnd.date;
          if (
            draft.dtEnd.time &&
            (endDate > start.date || !startTime || draft.dtEnd.time > startTime)
          ) {
            endTime = draft.dtEnd.time;
          }
        }
      }
    }

    const fallbackUid = `ics:${start.date}:${startTime ?? 'allday'}:${title
      .toLowerCase()
      .replace(/\s+/g, '-')
      .slice(0, 64)}`;

    const eventInput: ImportedCalendarEventInput = {
      title: title.slice(0, 160),
      startDate: start.date,
      ...(endDate !== start.date ? { endDate } : {}),
      allDay,
      ...(!allDay && startTime ? { startTime } : {}),
      ...(!allDay && endTime ? { endTime } : {}),
      category,
      ...(location ? { location: location.slice(0, 160) } : {}),
      ...(notes ? { notes: notes.slice(0, 1000) } : {}),
      externalSource: 'ics',
      externalUid: (draft.uid?.trim() || fallbackUid).slice(0, 256),
    };

    if (eventInput.allDay) {
      delete eventInput.startTime;
      delete eventInput.endTime;
    }

    events.push(eventInput);
  };

  for (const line of lines) {
    const prop = parseIcsContentLine(line);
    if (!prop) continue;

    if (prop.name === 'BEGIN') {
      const block = prop.value.trim().toUpperCase();
      stack.push(block);
      if (block === 'VCALENDAR') {
        sawCalendarContainer = true;
      } else if (block === 'VEVENT') {
        sawEventBlock = true;
        currentEvent = {};
      }
      continue;
    }

    if (prop.name === 'END') {
      const block = prop.value.trim().toUpperCase();
      if (block === 'VEVENT' && currentEvent && stack[stack.length - 1] === 'VEVENT') {
        finalizeEvent(currentEvent);
        currentEvent = null;
      }
      if (stack.length > 0 && stack[stack.length - 1] === block) {
        stack.pop();
      }
      continue;
    }

    // Only read properties belonging directly to VEVENT (not nested VALARM).
    if (!currentEvent || stack[stack.length - 1] !== 'VEVENT') {
      continue;
    }

    switch (prop.name) {
      case 'UID':
        currentEvent.uid = prop.value.trim();
        break;
      case 'SUMMARY':
        currentEvent.summary = unescapeIcsText(prop.value);
        break;
      case 'DESCRIPTION':
        currentEvent.description = unescapeIcsText(prop.value);
        break;
      case 'LOCATION':
        currentEvent.location = unescapeIcsText(prop.value);
        break;
      case 'CATEGORIES':
        currentEvent.categories = prop.value;
        break;
      case 'STATUS':
        currentEvent.status = prop.value.trim();
        break;
      case 'DTSTART':
        currentEvent.dtStart = parseIcsDateValue(prop.value, prop.params);
        break;
      case 'DTEND':
        currentEvent.dtEnd = parseIcsDateValue(prop.value, prop.params);
        break;
    }
  }

  if (!sawCalendarContainer && !sawEventBlock) {
    return {
      ok: false,
      events: [],
      skippedCount: 0,
      error: 'Please choose a valid calendar export file.',
    };
  }

  return {
    ok: true,
    events,
    skippedCount,
  };
}
