import type { Habit, LogicalDate } from '../types/domain';
import { addDaysToLogicalDate, parseLogicalDate } from './date';

export type HeatmapLevel = 0 | 1 | 2 | 3 | 4;

export interface HabitStreakSummary {
  habitId: string;
  currentStreakDays: number;
  bestStreakDays: number;
  completedToday: boolean;
  streakAtRisk: boolean;
  totalCompletions: number;
  last7Days: ReadonlyArray<{ date: LogicalDate; completed: boolean }>;
}

export interface OverallHabitSummary {
  activeCount: number;
  completedTodayCount: number;
  overallCurrentStreakDays: number;
  overallBestStreakDays: number;
  overallStreakAtRisk: boolean;
  topHabitCurrentStreakDays: number;
  topHabitBestStreakDays: number;
}

export interface HeatmapCell {
  date: LogicalDate;
  weekday: number; // 0 (Sun) .. 6 (Sat)
  completedCount: number;
  targetCount: number;
  percentage: number;
  level: HeatmapLevel;
  isToday: boolean;
  isFuture: boolean;
  completedHabitNames: string[];
}

export interface HeatmapWeekColumn {
  weekStart: LogicalDate;
  monthLabel?: string;
  cells: HeatmapCell[];
}

export interface ConsistencyHeatmapModel {
  weeks: number;
  startDate: LogicalDate;
  endDate: LogicalDate;
  columns: HeatmapWeekColumn[];
  cells: HeatmapCell[];
  targetHabitsCount: number;
  perfectDaysCount: number;
  activeDaysCount: number;
  totalChecksInRange: number;
}

const SHORT_MONTH_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
});

function isValidLogicalDateKey(value: string): boolean {
  try {
    parseLogicalDate(value);
    return true;
  } catch {
    return false;
  }
}

function getLogicalWeekday(logicalDate: LogicalDate): number {
  const { year, monthIndex, day } = parseLogicalDate(logicalDate);
  return new Date(year, monthIndex, day, 12, 0, 0, 0).getDay();
}

function getShortMonthLabel(logicalDate: LogicalDate): string {
  const { year, monthIndex, day } = parseLogicalDate(logicalDate);
  return SHORT_MONTH_FORMATTER.format(new Date(year, monthIndex, day, 12, 0, 0, 0));
}

/**
 * Maps daily habit completion ratio onto a 5-step discrete intensity scale (`0..4`):
 * - `0`: 0% (or zero target habits)
 * - `1`: 1%–34%
 * - `2`: 35%–66%
 * - `3`: 67%–99%
 * - `4`: 100%
 */
export function getHeatmapLevel(
  completedCount: number,
  targetCount: number,
): HeatmapLevel {
  if (completedCount <= 0 || targetCount <= 0) {
    return 0;
  }
  const ratio = completedCount / targetCount;
  if (ratio >= 1) return 4;
  if (ratio <= 0.34) return 1;
  if (ratio <= 0.66) return 2;
  return 3;
}

function computeStreakFromSortedDates(
  completedSet: ReadonlySet<LogicalDate>,
  todayLogicalDate: LogicalDate,
): {
  currentStreakDays: number;
  bestStreakDays: number;
  completedToday: boolean;
  streakAtRisk: boolean;
} {
  const completedToday = completedSet.has(todayLogicalDate);

  let priorStreak = 0;
  let cursor = addDaysToLogicalDate(todayLogicalDate, -1);
  while (completedSet.has(cursor)) {
    priorStreak += 1;
    cursor = addDaysToLogicalDate(cursor, -1);
  }

  const currentStreakDays = completedToday ? priorStreak + 1 : priorStreak;
  const streakAtRisk = !completedToday && priorStreak >= 1;

  const sortedDays = Array.from(completedSet)
    .filter((day) => day <= todayLogicalDate)
    .sort();

  let bestStreakDays = currentStreakDays;
  let run = 0;
  let prevDay: LogicalDate | null = null;

  for (const day of sortedDays) {
    if (prevDay && addDaysToLogicalDate(prevDay, 1) === day) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > bestStreakDays) {
      bestStreakDays = run;
    }
    prevDay = day;
  }

  return {
    currentStreakDays,
    bestStreakDays,
    completedToday,
    streakAtRisk,
  };
}

/**
 * Computes current & best streaks for a single habit anchored to the 5:00 AM
 * logical study day (preserving yesterday's streak until the next rollover).
 */
export function computeHabitStreak(
  habit: Habit,
  todayLogicalDate: LogicalDate,
): HabitStreakSummary {
  const completedSet = new Set<LogicalDate>();
  for (const [day, done] of Object.entries(habit.completedDates ?? {})) {
    if (done && isValidLogicalDateKey(day)) {
      completedSet.add(day);
    }
  }

  const streak = computeStreakFromSortedDates(completedSet, todayLogicalDate);

  const last7Days: Array<{ date: LogicalDate; completed: boolean }> = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const date = addDaysToLogicalDate(todayLogicalDate, offset);
    last7Days.push({
      date,
      completed: completedSet.has(date),
    });
  }

  return {
    habitId: habit.id,
    currentStreakDays: streak.currentStreakDays,
    bestStreakDays: streak.bestStreakDays,
    completedToday: streak.completedToday,
    streakAtRisk: streak.streakAtRisk,
    totalCompletions: completedSet.size,
    last7Days,
  };
}

/**
 * Computes overall habit consistency stats across all active (non-archived) habits.
 * An active consistency day requires at least one active habit check-in.
 */
export function computeOverallHabitSummary(
  habits: readonly Habit[],
  todayLogicalDate: LogicalDate,
): OverallHabitSummary {
  const activeHabits = habits.filter((h) => !h.archived);
  const activeDaysSet = new Set<LogicalDate>();

  let completedTodayCount = 0;
  let topHabitCurrentStreakDays = 0;
  let topHabitBestStreakDays = 0;

  for (const habit of activeHabits) {
    if (habit.completedDates?.[todayLogicalDate]) {
      completedTodayCount += 1;
    }
    for (const [day, done] of Object.entries(habit.completedDates ?? {})) {
      if (done && isValidLogicalDateKey(day)) {
        activeDaysSet.add(day);
      }
    }
    const habitStats = computeHabitStreak(habit, todayLogicalDate);
    if (habitStats.currentStreakDays > topHabitCurrentStreakDays) {
      topHabitCurrentStreakDays = habitStats.currentStreakDays;
    }
    if (habitStats.bestStreakDays > topHabitBestStreakDays) {
      topHabitBestStreakDays = habitStats.bestStreakDays;
    }
  }

  const overall = computeStreakFromSortedDates(activeDaysSet, todayLogicalDate);

  return {
    activeCount: activeHabits.length,
    completedTodayCount,
    overallCurrentStreakDays:
      activeHabits.length > 0 ? overall.currentStreakDays : 0,
    overallBestStreakDays:
      activeHabits.length > 0 ? overall.bestStreakDays : 0,
    overallStreakAtRisk: activeHabits.length > 0 ? overall.streakAtRisk : false,
    topHabitCurrentStreakDays,
    topHabitBestStreakDays,
  };
}

/**
 * Builds a 7-row (Sun–Sat) × `weeks`-column consistency heatmap ending on
 * `todayLogicalDate`'s week, mapping daily completion onto 5 intensity steps (0..4).
 */
export function buildConsistencyHeatmap({
  habits,
  todayLogicalDate,
  weeks = 16,
  selectedHabitId = null,
}: {
  habits: readonly Habit[];
  todayLogicalDate: LogicalDate;
  weeks?: number;
  selectedHabitId?: string | null;
}): ConsistencyHeatmapModel {
  const safeWeeks = Math.max(1, Math.min(52, Math.floor(weeks)));
  const targetHabits = selectedHabitId
    ? habits.filter((h) => h.id === selectedHabitId)
    : habits.filter((h) => !h.archived);

  const todayWeekday = getLogicalWeekday(todayLogicalDate);
  const currentWeekSunday = addDaysToLogicalDate(todayLogicalDate, -todayWeekday);
  const gridStart = addDaysToLogicalDate(
    currentWeekSunday,
    -(safeWeeks - 1) * 7,
  );
  const gridEnd = addDaysToLogicalDate(currentWeekSunday, 6);

  const columns: HeatmapWeekColumn[] = [];
  const flatCells: HeatmapCell[] = [];

  const MIN_MONTH_LABEL_COL_GAP = 2;
  let perfectDaysCount = 0;
  let activeDaysCount = 0;
  let totalChecksInRange = 0;
  let lastLabeledWeekIdx = -MIN_MONTH_LABEL_COL_GAP;

  const weekContainsMonthFirst = (start: LogicalDate): boolean => {
    for (let d = 0; d < 7; d += 1) {
      if (parseLogicalDate(addDaysToLogicalDate(start, d)).day === 1) {
        return true;
      }
    }
    return false;
  };

  for (let weekIdx = 0; weekIdx < safeWeeks; weekIdx += 1) {
    const weekStart = addDaysToLogicalDate(gridStart, weekIdx * 7);
    const cells: HeatmapCell[] = [];
    let monthLabel: string | undefined;

    for (let weekday = 0; weekday < 7; weekday += 1) {
      const date = addDaysToLogicalDate(weekStart, weekday);
      const isFuture = date > todayLogicalDate;
      const isToday = date === todayLogicalDate;

      const parsed = parseLogicalDate(date);
      if (monthLabel === undefined) {
        if (weekIdx === 0 && weekday === 0) {
          const nextWeekHasFirst =
            safeWeeks > 1 &&
            weekContainsMonthFirst(addDaysToLogicalDate(gridStart, 7));
          if (!nextWeekHasFirst) {
            monthLabel = getShortMonthLabel(date);
            lastLabeledWeekIdx = weekIdx;
          }
        } else if (
          parsed.day === 1 &&
          weekIdx - lastLabeledWeekIdx >= MIN_MONTH_LABEL_COL_GAP
        ) {
          monthLabel = getShortMonthLabel(date);
          lastLabeledWeekIdx = weekIdx;
        }
      }

      const targetCount = targetHabits.length;
      if (isFuture) {
        const cell: HeatmapCell = {
          date,
          weekday,
          completedCount: 0,
          targetCount,
          percentage: 0,
          level: 0,
          isToday: false,
          isFuture: true,
          completedHabitNames: [],
        };
        cells.push(cell);
        flatCells.push(cell);
        continue;
      }

      const completedHabitNames: string[] = [];
      for (const habit of targetHabits) {
        if (habit.completedDates?.[date]) {
          completedHabitNames.push(habit.name);
        }
      }

      const completedCount = completedHabitNames.length;
      const percentage =
        targetCount > 0 ? Math.round((completedCount / targetCount) * 100) : 0;
      const level = getHeatmapLevel(completedCount, targetCount);

      if (completedCount > 0) {
        activeDaysCount += 1;
        totalChecksInRange += completedCount;
      }
      if (targetCount > 0 && completedCount === targetCount) {
        perfectDaysCount += 1;
      }

      const cell: HeatmapCell = {
        date,
        weekday,
        completedCount,
        targetCount,
        percentage,
        level,
        isToday,
        isFuture: false,
        completedHabitNames,
      };
      cells.push(cell);
      flatCells.push(cell);
    }

    columns.push({
      weekStart,
      monthLabel,
      cells,
    });
  }

  return {
    weeks: safeWeeks,
    startDate: gridStart,
    endDate: gridEnd,
    columns,
    cells: flatCells,
    targetHabitsCount: targetHabits.length,
    perfectDaysCount,
    activeDaysCount,
    totalChecksInRange,
  };
}
