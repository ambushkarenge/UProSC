import { describe, expect, it } from 'vitest';
import type { Habit } from '../../types/domain';
import {
  buildConsistencyHeatmap,
  computeHabitStreak,
  computeOverallHabitSummary,
  getHeatmapLevel,
} from '../habitStats';

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: 'h1',
    name: 'Read 20 Pages',
    icon: 'book',
    color: '#0ea5e9',
    archived: false,
    createdAt: 1000,
    updatedAt: 1000,
    completedDates: {},
    completedDateUpdatedAt: {},
    ...overrides,
  };
}

describe('habitStats — 5-Step Heatmap & 5:00 AM Streak Engine', () => {
  it('maps completion ratios onto the 5-step intensity scale (0..4)', () => {
    expect(getHeatmapLevel(0, 0)).toBe(0); // Zero-item rule
    expect(getHeatmapLevel(0, 4)).toBe(0); // 0%
    expect(getHeatmapLevel(1, 1000)).toBe(1); // non-zero small fraction never collapses to 0
    expect(getHeatmapLevel(1, 4)).toBe(1); // 25% -> step 1
    expect(getHeatmapLevel(1, 3)).toBe(1); // 33% -> step 1
    expect(getHeatmapLevel(2, 4)).toBe(2); // 50% -> step 2
    expect(getHeatmapLevel(3, 5)).toBe(2); // 60% -> step 2
    expect(getHeatmapLevel(2, 3)).toBe(3); // 67% -> step 3
    expect(getHeatmapLevel(3, 4)).toBe(3); // 75% -> step 3
    expect(getHeatmapLevel(4, 4)).toBe(4); // 100% -> step 4
    expect(getHeatmapLevel(1, 1)).toBe(4); // 100% -> step 4
  });

  it('computes current & best streaks without morning false-zero resets', () => {
    const habit = makeHabit({
      completedDates: {
        // Historical 4-day run
        '2026-11-10': true,
        '2026-11-11': true,
        '2026-11-12': true,
        '2026-11-13': true,
        // Current 2-day run ending yesterday (Nov 27 & Nov 28); today is Nov 29
        '2026-11-27': true,
        '2026-11-28': true,
      },
    });

    const morningCheck = computeHabitStreak(habit, '2026-11-29');
    expect(morningCheck.completedToday).toBe(false);
    expect(morningCheck.currentStreakDays).toBe(2); // Does NOT false-reset to 0
    expect(morningCheck.streakAtRisk).toBe(true);
    expect(morningCheck.bestStreakDays).toBe(4);
    expect(morningCheck.totalCompletions).toBe(6);
    expect(morningCheck.last7Days.map((d) => d.date)).toEqual([
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
    ]);

    // Completing today extends current streak to 3 and clears at-risk flag
    const checkedToday = computeHabitStreak(
      makeHabit({
        completedDates: {
          ...habit.completedDates,
          '2026-11-29': true,
        },
      }),
      '2026-11-29',
    );
    expect(checkedToday.completedToday).toBe(true);
    expect(checkedToday.currentStreakDays).toBe(3);
    expect(checkedToday.streakAtRisk).toBe(false);
    expect(checkedToday.bestStreakDays).toBe(4);
  });

  it('computes overall summary ignoring archived habits', () => {
    const habits: Habit[] = [
      makeHabit({
        id: 'h1',
        completedDates: {
          '2026-11-27': true,
          '2026-11-28': true,
          '2026-11-29': true,
        },
      }),
      makeHabit({
        id: 'h2',
        name: 'Workout',
        completedDates: {
          '2026-11-28': true,
        },
      }),
      makeHabit({
        id: 'h-arch',
        name: 'Old Habit',
        archived: true,
        completedDates: {
          '2026-11-20': true,
          '2026-11-21': true,
          '2026-11-22': true,
          '2026-11-23': true,
          '2026-11-24': true,
        },
      }),
    ];

    const summary = computeOverallHabitSummary(habits, '2026-11-29');
    expect(summary.activeCount).toBe(2);
    expect(summary.completedTodayCount).toBe(1);
    expect(summary.overallCurrentStreakDays).toBe(3);
    expect(summary.overallBestStreakDays).toBe(3);
    expect(summary.topHabitCurrentStreakDays).toBe(3);
    expect(summary.topHabitBestStreakDays).toBe(3);

    const emptySummary = computeOverallHabitSummary([], '2026-11-29');
    expect(emptySummary.activeCount).toBe(0);
    expect(emptySummary.overallCurrentStreakDays).toBe(0);
  });

  it('builds a 7-row Sun-Sat heatmap grid with accurate 5-step intensities and habit filtering', () => {
    // 2026-11-29 is Sunday -> current week is Nov 29 .. Dec 5 (Mon..Sat are future)
    const habits: Habit[] = [
      makeHabit({
        id: 'h1',
        name: 'H1',
        completedDates: {
          '2026-11-25': true, // 1/4
          '2026-11-26': true, // 2/4
          '2026-11-27': true, // 3/4
          '2026-11-28': true, // 4/4
        },
      }),
      makeHabit({
        id: 'h2',
        name: 'H2',
        completedDates: {
          '2026-11-26': true,
          '2026-11-27': true,
          '2026-11-28': true,
        },
      }),
      makeHabit({
        id: 'h3',
        name: 'H3',
        completedDates: {
          '2026-11-27': true,
          '2026-11-28': true,
        },
      }),
      makeHabit({
        id: 'h4',
        name: 'H4',
        completedDates: {
          '2026-11-28': true,
        },
      }),
    ];

    const model = buildConsistencyHeatmap({
      habits,
      todayLogicalDate: '2026-11-29',
      weeks: 12,
    });

    expect(model.columns).toHaveLength(12);
    expect(model.cells).toHaveLength(84);

    const findCell = (date: string) => model.cells.find((c) => c.date === date);
    expect(findCell('2026-11-24')?.level).toBe(0); // 0/4 = 0%
    expect(findCell('2026-11-25')?.level).toBe(1); // 1/4 = 25%
    expect(findCell('2026-11-26')?.level).toBe(2); // 2/4 = 50%
    expect(findCell('2026-11-27')?.level).toBe(3); // 3/4 = 75%
    expect(findCell('2026-11-28')?.level).toBe(4); // 4/4 = 100%
    expect(findCell('2026-11-29')?.isToday).toBe(true);
    expect(findCell('2026-11-30')?.isFuture).toBe(true);
    expect(model.perfectDaysCount).toBe(1);
    expect(model.activeDaysCount).toBe(4);

    // Filtering by single habit h1 shows 100% (level 4) on Nov 25
    const singleModel = buildConsistencyHeatmap({
      habits,
      todayLogicalDate: '2026-11-29',
      weeks: 12,
      selectedHabitId: 'h1',
    });
    expect(singleModel.targetHabitsCount).toBe(1);
    expect(
      singleModel.cells.find((c) => c.date === '2026-11-25')?.level,
    ).toBe(4);
    expect(singleModel.perfectDaysCount).toBe(4);
  });

  it('spaces heatmap month labels at least 2 week columns apart across 12W/16W/24W ranges to avoid overlaps', () => {
    for (const today of ['2026-11-29', '2026-12-03', '2026-09-01']) {
      for (const weeks of [12, 16, 24]) {
        const model = buildConsistencyHeatmap({
          habits: [],
          todayLogicalDate: today,
          weeks,
        });
        const labeledIndices = model.columns
          .map((col, idx) => (col.monthLabel ? idx : -1))
          .filter((idx) => idx >= 0);

        expect(labeledIndices.length).toBeGreaterThanOrEqual(2);
        for (let i = 1; i < labeledIndices.length; i += 1) {
          expect(labeledIndices[i] - labeledIndices[i - 1]).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });
});
