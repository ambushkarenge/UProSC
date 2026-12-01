import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '../../types/domain';
import { generateTasksIcs } from '../icsExport';
import { parseIcsCalendar, unescapeIcsText, unfoldIcsLines } from '../icsImport';

describe('icsImport — RFC 5545 Calendar Import', () => {
  it('unfolds 75-octet folded lines and unescapes RFC 5545 TEXT safely in one pass', () => {
    const raw = [
      'SUMMARY:Algorithms\\, Data Structs\\; \\nLab \\\\ Section',
      'DESCRIPTION:Part one',
      '  still continuing',
      '\tanother folded segment',
    ].join('\r\n');

    const unfolded = unfoldIcsLines(raw);
    expect(unfolded).toEqual([
      'SUMMARY:Algorithms\\, Data Structs\\; \\nLab \\\\ Section',
      'DESCRIPTION:Part one still continuinganother folded segment',
    ]);
    expect(unescapeIcsText('Algorithms\\, Data Structs\\; \\nLab \\\\ Section')).toBe(
      'Algorithms, Data Structs; \nLab \\ Section',
    );
  });

  it('parses all-day multi-day events (converting exclusive DTEND), timed TZID events, and ignores nested VALARM properties', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Canvas//Schedule//EN',
      'BEGIN:VEVENT',
      'UID:class-cs101@uni.edu',
      'DTSTART;TZID=America/New_York:20261202T093000',
      'DTEND;TZID=America/New_York:20261202T104500',
      'SUMMARY:CS 101 Lecture\\, Hall A',
      'LOCATION:Gates Hall 202',
      'DESCRIPTION:Bring laptop\\nRead Chapter 4',
      'CATEGORIES:COURSE,ACADEMIC',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:Alarm Reminder Text Must Not Overwrite Event Description',
      'TRIGGER:-PT15M',
      'END:VALARM',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:exam-week@uni.edu',
      'DTSTART;VALUE=DATE:20261214',
      'DTEND;VALUE=DATE:20261217',
      'SUMMARY:Finals Period',
      'CATEGORIES:EXAM',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:cancelled@uni.edu',
      'DTSTART:20261205T150000',
      'SUMMARY:Cancelled Office Hours',
      'STATUS:CANCELLED',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const parsed = parseIcsCalendar(ics);
    expect(parsed.ok).toBe(true);
    expect(parsed.skippedCount).toBe(1);
    expect(parsed.events).toHaveLength(2);

    expect(parsed.events[0]).toEqual({
      title: 'CS 101 Lecture, Hall A',
      startDate: '2026-12-02',
      allDay: false,
      startTime: '09:30',
      endTime: '10:45',
      category: 'class',
      location: 'Gates Hall 202',
      notes: 'Bring laptop\nRead Chapter 4',
      externalSource: 'ics',
      externalUid: 'class-cs101@uni.edu',
    });

    expect(parsed.events[1]).toEqual({
      title: 'Finals Period',
      startDate: '2026-12-14',
      endDate: '2026-12-16',
      allDay: true,
      category: 'exam',
      externalSource: 'ics',
      externalUid: 'exam-week@uni.edu',
    });
  });

  it('round-trips UProSC CalendarEvents cleanly through generateTasksIcs and parseIcsCalendar', () => {
    const events: CalendarEvent[] = [
      {
        id: 'ev-1',
        title: 'Linear Algebra Midterm',
        startDate: '2026-12-10',
        allDay: false,
        startTime: '14:00',
        endTime: '15:30',
        category: 'exam',
        location: 'Main Auditorium',
        notes: 'Chapters 1 to 5 allowed with scientific calculator',
        updatedAt: 1000,
      },
      {
        id: 'ev-2',
        title: 'Winter Hackathon',
        startDate: '2026-12-18',
        endDate: '2026-12-20',
        allDay: true,
        category: 'meeting',
        updatedAt: 1000,
      },
    ];

    const exported = generateTasksIcs({
      tasks: [],
      calendarEvents: events,
      includeDDayGoals: false,
      nowMs: 1_764_300_000_000,
    });

    const reimported = parseIcsCalendar(exported);
    expect(reimported.ok).toBe(true);
    expect(reimported.events).toHaveLength(2);
    expect(reimported.events[0]).toMatchObject({
      title: 'Linear Algebra Midterm',
      startDate: '2026-12-10',
      startTime: '14:00',
      endTime: '15:30',
      category: 'exam',
      location: 'Main Auditorium',
      notes: 'Chapters 1 to 5 allowed with scientific calculator',
      externalUid: 'uprosc-event-ev-1@uprosc.app',
    });
    expect(reimported.events[1]).toMatchObject({
      title: 'Winter Hackathon',
      startDate: '2026-12-18',
      endDate: '2026-12-20',
      allDay: true,
      category: 'meeting',
      externalUid: 'uprosc-event-ev-2@uprosc.app',
    });
  });

  it('returns helpful non-jargon error when file is empty or invalid', () => {
    expect(parseIcsCalendar('   ').ok).toBe(false);
    const bad = parseIcsCalendar('not a calendar export');
    expect(bad.ok).toBe(false);
    expect(bad.error).toBeTruthy();
  });
});
