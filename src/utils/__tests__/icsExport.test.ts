import { describe, expect, it, vi } from 'vitest';
import type {
  CalendarEvent,
  DDayGoal,
  MultiDayTaskPlan,
  TodoTask,
} from '../../types/domain';
import {
  downloadIcsFile,
  escapeIcsText,
  foldIcsLine,
  generateTasksIcs,
} from '../icsExport';

describe('icsExport — RFC 5545 Calendar Export', () => {
  it('escapes special iCalendar characters and folds lines at 75 octets without splitting multi-byte UTF-8', () => {
    expect(escapeIcsText('Math, Physics; Ch\\1\nReview')).toBe(
      'Math\\, Physics\\; Ch\\\\1\\nReview',
    );

    const longTitle = `SUMMARY:${'🔥'.repeat(30)}`;
    const folded = foldIcsLine(longTitle);
    const segments = folded.split('\r\n');
    expect(segments.length).toBeGreaterThan(1);
    for (let idx = 0; idx < segments.length; idx += 1) {
      const byteLen = new TextEncoder().encode(segments[idx]).length;
      expect(byteLen).toBeLessThanOrEqual(75);
      if (idx > 0) {
        expect(segments[idx].startsWith(' ')).toBe(true);
      }
      // Ensure no broken surrogate pairs
      expect(segments[idx]).not.toContain('\uFFFD');
    }
  });

  it('generates CRLF RFC 5545 output with all-day exclusive DTEND, timed midnight rollover, priorities, and D-Day goals', () => {
    const plans: MultiDayTaskPlan[] = [
      {
        id: 'plan-1',
        title: 'Finals Prep',
        startDate: '2026-12-30',
        endDate: '2027-01-01',
        splitEvenly: true,
        priority: 'high',
        totalUnits: 30,
        unitLabel: 'pages',
      },
    ];

    const tasks: TodoTask[] = [
      {
        id: 't-allday',
        title: 'Read Calculus; Notes',
        logicalDate: '2026-12-31',
        completed: false,
        priority: 'high',
        parentMultiDayId: 'plan-1',
        sliceIndex: 2,
        sliceTotal: 3,
        unitTarget: 10,
        unitLabel: 'pages',
        updatedAt: Date.UTC(2026, 11, 30, 8, 0, 0),
      },
      {
        id: 't-timed',
        title: 'Late Night Mock Review',
        logicalDate: '2026-11-30',
        completed: true,
        priority: 'low',
        scheduledTime: '23:45',
        reminderMinutesBefore: 15,
        updatedAt: Date.UTC(2026, 10, 30, 12, 0, 0),
      },
      {
        id: 't-at-time',
        title: 'Quick Quiz',
        logicalDate: '2026-11-30',
        completed: false,
        priority: 'medium',
        scheduledTime: '19:00',
        reminderMinutesBefore: 0,
        updatedAt: Date.UTC(2026, 10, 30, 12, 0, 0),
      },
    ];

    const dDayGoals: DDayGoal[] = [
      {
        id: 'dday-1',
        title: 'Bar Exam',
        targetDate: '2027-01-15',
        targetStudyHours: 100,
        isMain: true,
        updatedAt: Date.UTC(2026, 10, 30, 12, 0, 0),
      },
    ];

    const ics = generateTasksIcs({
      tasks,
      dDayGoals,
      multiDayPlans: plans,
      includeCompleted: true,
      includeDDayGoals: true,
      nowMs: Date.UTC(2026, 10, 30, 12, 0, 0),
    });

    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('VERSION:2.0\r\n');
    expect(ics).toContain('END:VCALENDAR\r\n');

    // All-day task on Dec 31 has exclusive DTEND Jan 1 of next year
    expect(ics).toContain('UID:uprosc-task-t-allday@uprosc.app');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
    expect(ics).toContain('DTEND;VALUE=DATE:20270101');
    expect(ics).toContain(
      'SUMMARY:Read Calculus\\; Notes (Day 2/3 · 10 pages)',
    );
    expect(ics).toContain('PRIORITY:1');

    // Timed task at 23:45 rolls 30 minutes forward to 00:15 next day and includes VALARM
    expect(ics).toContain('UID:uprosc-task-t-timed@uprosc.app');
    expect(ics).toContain('DTSTART:20261130T234500');
    expect(ics).toContain('DTEND:20261201T001500');
    expect(ics).toContain('PRIORITY:9');
    expect(ics).toContain('STATUS:COMPLETED');
    expect(ics).toContain('BEGIN:VALARM\r\nACTION:DISPLAY');
    expect(ics).toContain('TRIGGER:-PT15M\r\nEND:VALARM');
    expect(ics).toContain('TRIGGER:PT0S\r\nEND:VALARM');

    // D-Day goal all-day VEVENT
    expect(ics).toContain('UID:uprosc-dday-dday-1@uprosc.app');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270115');
    expect(ics).toContain('DTEND;VALUE=DATE:20270116');
    expect(ics).toContain('SUMMARY:D-Day: Bar Exam');

    // Filtering out completed tasks omits t-timed
    const activeOnlyIcs = generateTasksIcs({
      tasks,
      dDayGoals: [],
      includeCompleted: false,
    });
    expect(activeOnlyIcs).toContain('uprosc-task-t-allday@uprosc.app');
    expect(activeOnlyIcs).not.toContain('uprosc-task-t-timed@uprosc.app');
  });

  it('triggers Blob URL download and revokes object URL cleanly', () => {
    const createObjectURL = vi.fn(() => 'blob:uprosc-test');
    const revokeObjectURL = vi.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      const ok = downloadIcsFile('my-schedule', 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
      expect(ok).toBe(true);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:uprosc-test');
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('exports timed and all-day CalendarEvents with location, notes, and category metadata', () => {
    const calendarEvents: CalendarEvent[] = [
      {
        id: 'ev-exam-1',
        title: 'Algorithms Midterm',
        startDate: '2026-12-08',
        allDay: false,
        startTime: '13:30',
        endTime: '15:00',
        category: 'exam',
        location: 'Room 101',
        notes: 'Closed book exam',
        updatedAt: Date.UTC(2026, 10, 30, 12, 0, 0),
      },
      {
        id: 'ev-club-2',
        title: 'Robotics Workshop',
        startDate: '2026-12-12',
        endDate: '2026-12-13',
        allDay: true,
        category: 'meeting',
        updatedAt: Date.UTC(2026, 10, 30, 12, 0, 0),
      },
    ];

    const ics = generateTasksIcs({
      tasks: [],
      dDayGoals: [],
      calendarEvents,
      nowMs: Date.UTC(2026, 10, 30, 12, 0, 0),
    });

    expect(ics).toContain('UID:uprosc-event-ev-exam-1@uprosc.app');
    expect(ics).toContain('DTSTART:20261208T133000');
    expect(ics).toContain('DTEND:20261208T150000');
    expect(ics).toContain('LOCATION:Room 101');
    expect(ics).toContain('DESCRIPTION:Closed book exam');
    expect(ics).toContain('CATEGORIES:UProSC,EXAM');

    expect(ics).toContain('UID:uprosc-event-ev-club-2@uprosc.app');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261212');
    expect(ics).toContain('DTEND;VALUE=DATE:20261214');
    expect(ics).toContain('CATEGORIES:UProSC,MEETING');
  });
});
