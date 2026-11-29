import { describe, expect, it } from 'vitest';
import type { StudySession, Subject } from '../../types/domain';
import { validateLogTimeRange } from '../sessionValidation';

const SUBJECTS: Subject[] = [
  {
    id: 'math',
    name: 'Mathematics',
    color: '#f43f5e',
    dailyGoalMinutes: 60,
    archived: false,
    createdAt: 1,
  },
];

const BASE_DAY = new Date(2026, 10, 29, 0, 0, 0).getTime();
const t = (hour: number, min = 0) => BASE_DAY + (hour * 60 + min) * 60_000;

describe('sessionValidation.ts — Log Interval & Overlap Constraints', () => {
  const existingSessions: StudySession[] = [
    {
      id: 'sess-1',
      subjectId: 'math',
      startTime: t(9, 0),
      endTime: t(10, 0),
      durationSeconds: 3600,
      logicalDate: '2026-11-29',
    },
    {
      id: 'sess-2',
      subjectId: 'activity:gym',
      activityType: 'activity',
      activityCategory: 'gym',
      activityLabel: 'Gym',
      startTime: t(11, 0),
      endTime: t(12, 0),
      durationSeconds: 3600,
      logicalDate: '2026-11-29',
    },
  ];

  const nowMs = t(14, 0);

  it('rejects reversed or zero-length ranges (end <= start)', () => {
    const res = validateLogTimeRange({
      startTime: t(10, 30),
      endTime: t(10, 30),
      nowMs,
      existingSessions,
      subjects: SUBJECTS,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('after start');
    }
  });

  it('rejects start or end times later than current time', () => {
    const futureStart = validateLogTimeRange({
      startTime: t(14, 5),
      endTime: t(14, 30),
      nowMs,
      existingSessions,
      subjects: SUBJECTS,
    });
    expect(futureStart.ok).toBe(false);
    if (!futureStart.ok) {
      expect(futureStart.error).toContain('Start time cannot be later');
    }

    const futureEnd = validateLogTimeRange({
      startTime: t(13, 30),
      endTime: t(14, 5),
      nowMs,
      existingSessions,
      subjects: SUBJECTS,
    });
    expect(futureEnd.ok).toBe(false);
    if (!futureEnd.ok) {
      expect(futureEnd.error).toContain('End time cannot be later');
    }
  });

  it('rejects overlaps with other logs while allowing touching endpoints and self-edits', () => {
    // Overlaps Mathematics (9:00 - 10:00)
    const overlapMath = validateLogTimeRange({
      startTime: t(9, 30),
      endTime: t(10, 30),
      nowMs,
      existingSessions,
      subjects: SUBJECTS,
    });
    expect(overlapMath.ok).toBe(false);
    if (!overlapMath.ok) {
      expect(overlapMath.error).toContain('Mathematics');
    }

    // Touching endpoints (10:00 - 11:00) fits cleanly between 9-10 and 11-12
    const touching = validateLogTimeRange({
      startTime: t(10, 0),
      endTime: t(11, 0),
      nowMs,
      existingSessions,
      subjects: SUBJECTS,
    });
    expect(touching.ok).toBe(true);

    // Editing sess-1 ignores sess-1 itself but still catches overlap with sess-2
    const selfEditOk = validateLogTimeRange({
      startTime: t(9, 15),
      endTime: t(10, 15),
      nowMs,
      existingSessions,
      subjects: SUBJECTS,
      excludeSessionId: 'sess-1',
    });
    expect(selfEditOk.ok).toBe(true);

    const editHitsGym = validateLogTimeRange({
      startTime: t(9, 0),
      endTime: t(11, 30),
      nowMs,
      existingSessions,
      subjects: SUBJECTS,
      excludeSessionId: 'sess-1',
    });
    expect(editHitsGym.ok).toBe(false);
    if (!editHitsGym.ok) {
      expect(editHitsGym.error).toContain('Gym');
    }
  });
});
