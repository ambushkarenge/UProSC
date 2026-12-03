import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { Habit, LogicalDate } from '../../types/domain';
import {
  addDaysToLogicalDate,
  formatLogicalDateShort,
} from '../../utils/date';
import {
  buildConsistencyHeatmap,
  type HeatmapCell,
  type HeatmapLevel,
} from '../../utils/habitStats';

const WEEK_OPTIONS = [12, 16, 24] as const;

const LEVEL_CLASSES: Record<HeatmapLevel, string> = {
  0: 'bg-slate-200/80 dark:bg-slate-800/80',
  1: 'bg-sky-200 dark:bg-sky-900/90',
  2: 'bg-sky-400 dark:bg-sky-700',
  3: 'bg-sky-500 dark:bg-sky-500',
  4: 'bg-sky-600 dark:bg-sky-400',
};

const LEVEL_LABELS: Record<HeatmapLevel, string> = {
  0: '0%',
  1: '1–34%',
  2: '35–66%',
  3: '67–99%',
  4: '100%',
};

interface ConsistencyHeatmapProps {
  habits: readonly Habit[];
  todayLogicalDate: LogicalDate;
  onToggleHabitDate?: (habitId: string, logicalDate: LogicalDate) => void;
}

/**
 * GitHub / HabitKit-style 5-step (`0%` to `100%`) consistency heatmap
 * with touch-friendly 20px+ squares, click-locked day inspection, and date steppers.
 */
export function ConsistencyHeatmap({
  habits,
  todayLogicalDate,
  onToggleHabitDate,
}: ConsistencyHeatmapProps) {
  const [weeks, setWeeks] = useState<(typeof WEEK_OPTIONS)[number]>(16);
  const [selectedHabitId, setSelectedHabitId] = useState<string | null>(null);
  const [inspectedDate, setInspectedDate] =
    useState<LogicalDate>(todayLogicalDate);
  const gridScrollRef = useRef<HTMLDivElement>(null);

  // Reset selected filter if that habit is deleted, and keep inspectedDate valid
  useEffect(() => {
    if (selectedHabitId && !habits.some((h) => h.id === selectedHabitId)) {
      setSelectedHabitId(null);
    }
  }, [habits, selectedHabitId]);

  useEffect(() => {
    setInspectedDate(todayLogicalDate);
  }, [todayLogicalDate]);

  useEffect(() => {
    const container = gridScrollRef.current;
    if (!container) return;
    container.scrollLeft = container.scrollWidth;
  }, [weeks, selectedHabitId, todayLogicalDate]);

  const selectedHabit = useMemo(
    () =>
      selectedHabitId
        ? habits.find((h) => h.id === selectedHabitId) ?? null
        : null,
    [habits, selectedHabitId],
  );

  const heatmap = useMemo(
    () =>
      buildConsistencyHeatmap({
        habits,
        todayLogicalDate,
        weeks,
        selectedHabitId,
      }),
    [habits, selectedHabitId, todayLogicalDate, weeks],
  );

  const cellByDate = useMemo(() => {
    const map = new Map<LogicalDate, HeatmapCell>();
    for (const cell of heatmap.cells) {
      map.set(cell.date, cell);
    }
    return map;
  }, [heatmap.cells]);

  const inspectedCell =
    cellByDate.get(inspectedDate) ??
    cellByDate.get(todayLogicalDate) ??
    null;

  const canStepPrev =
    Boolean(inspectedCell) &&
    addDaysToLogicalDate(inspectedCell!.date, -1) >= heatmap.startDate;
  const canStepNext =
    Boolean(inspectedCell) &&
    addDaysToLogicalDate(inspectedCell!.date, 1) <= todayLogicalDate;

  const inspectableHabits = useMemo(() => {
    if (selectedHabit) {
      return [selectedHabit];
    }
    return habits.filter((h) => !h.archived);
  }, [habits, selectedHabit]);

  return (
    <section
      aria-label="Consistency heatmap"
      className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs sm:p-5 [@media(orientation:landscape)_and_(max-height:500px)]:p-3.5 dark:border-slate-800 dark:bg-slate-900/70"
    >
      {/* Header & Range Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Habit Grid
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {selectedHabit
                ? `${selectedHabit.name} · ${heatmap.activeDaysCount} active days`
                : `${heatmap.perfectDaysCount} perfect days · ${heatmap.activeDaysCount} active in ${weeks}w`}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Heatmap week range"
          className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950"
        >
          {WEEK_OPTIONS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWeeks(w)}
              aria-pressed={weeks === w}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                weeks === w
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {w}W
            </button>
          ))}
        </div>
      </div>

      {/* Habit Filter Pills */}
      {habits.length > 0 && (
        <div
          role="group"
          aria-label="Filter heatmap by habit"
          className="mt-3 flex flex-wrap gap-1.5"
        >
          <button
            type="button"
            onClick={() => setSelectedHabitId(null)}
            aria-pressed={selectedHabitId === null}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
              selectedHabitId === null
                ? 'bg-slate-900 text-white shadow-2xs dark:bg-white dark:text-slate-950'
                : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            All Active
          </button>

          {habits.map((habit) => {
            const isSelected = selectedHabitId === habit.id;
            return (
              <button
                key={habit.id}
                type="button"
                onClick={() =>
                  setSelectedHabitId(isSelected ? null : habit.id)
                }
                aria-pressed={isSelected}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  isSelected
                    ? 'bg-slate-900 text-white shadow-2xs dark:bg-white dark:text-slate-950'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: habit.color }}
                />
                <span className="max-w-[9rem] truncate">
                  {habit.name}
                  {habit.archived ? ' (Archived)' : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* 7-Row × N-Week Grid (20px+ squares auto-scrolled to latest week) */}
      <div
        ref={gridScrollRef}
        data-testid="heatmap-scroll-container"
        className="mt-4 overflow-x-auto pb-1"
      >
        <div className="inline-block min-w-full">
          {/* Month Labels */}
          <div className="mb-1.5 flex items-center gap-1 pl-6">
            {heatmap.columns.map((col) => (
              <div
                key={`month-${col.weekStart}`}
                className="w-5 shrink-0 overflow-visible whitespace-nowrap text-[10px] font-medium leading-none text-slate-400 dark:text-slate-500"
              >
                {col.monthLabel ?? ''}
              </div>
            ))}
          </div>

          <div className="flex items-start gap-1.5">
            {/* Weekday Gutter (Mon / Wed / Fri) */}
            <div
              aria-hidden="true"
              className="grid w-4.5 shrink-0 grid-rows-7 gap-1 text-[10px] font-medium text-slate-400 dark:text-slate-500"
            >
              <span className="h-5 leading-5" />
              <span className="h-5 leading-5">M</span>
              <span className="h-5 leading-5" />
              <span className="h-5 leading-5">W</span>
              <span className="h-5 leading-5" />
              <span className="h-5 leading-5">F</span>
              <span className="h-5 leading-5" />
            </div>

            {/* Week Columns */}
            <div
              role="grid"
              aria-label="Daily habit consistency grid"
              className="flex gap-1"
            >
              {heatmap.columns.map((col) => (
                <div
                  key={col.weekStart}
                  className="grid grid-rows-7 gap-1"
                >
                  {col.cells.map((cell) => {
                    if (cell.isFuture) {
                      return (
                        <span
                          key={cell.date}
                          aria-hidden="true"
                          className="h-5 w-5 rounded-[5px] bg-transparent"
                        />
                      );
                    }

                    const isInspected = inspectedDate === cell.date;
                    const customColor =
                      selectedHabit && cell.level > 0
                        ? selectedHabit.color
                        : undefined;
                    const label = `${formatLogicalDateShort(cell.date)}: ${cell.completedCount} of ${cell.targetCount} habits (${cell.percentage}%)`;

                    return (
                      <button
                        key={cell.date}
                        type="button"
                        data-testid={`heatmap-day-${cell.date}`}
                        data-level={cell.level}
                        title={label}
                        aria-label={label}
                        aria-pressed={isInspected}
                        onClick={() => setInspectedDate(cell.date)}
                        style={
                          customColor
                            ? { backgroundColor: customColor }
                            : undefined
                        }
                        className={`h-5 w-5 rounded-[5px] transition ${
                          customColor ? '' : LEVEL_CLASSES[cell.level]
                        } ${
                          isInspected
                            ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white dark:ring-offset-slate-900'
                            : cell.isToday
                              ? 'ring-1 ring-sky-500/80'
                              : 'hover:ring-1 hover:ring-slate-400 dark:hover:ring-slate-500'
                        }`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Visual Intensity Legend */}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-1.5">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((step) => (
            <span
              key={step}
              data-testid={`heatmap-legend-step-${step}`}
              title={`${LEVEL_LABELS[step]} done`}
              style={
                selectedHabit && step === 4
                  ? { backgroundColor: selectedHabit.color }
                  : undefined
              }
              className={`h-3 w-3 rounded-[3px] ${
                selectedHabit && step === 4 ? '' : LEVEL_CLASSES[step]
              }`}
            />
          ))}
          <span>More</span>
        </div>
      </div>

      {/* Click-Locked Day Inspector with Date Steppers */}
      {inspectedCell && (
        <div
          data-testid="heatmap-day-inspector"
          className="mt-3 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/60"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                {formatLogicalDateShort(inspectedCell.date)}
                {inspectedCell.isToday ? ' (Today)' : ''}
              </span>
              <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                {inspectedCell.completedCount}/{inspectedCell.targetCount} ·{' '}
                {inspectedCell.percentage}% ({LEVEL_LABELS[inspectedCell.level]})
              </span>
            </div>

            <div className="flex items-center gap-1">
              {inspectedDate !== todayLogicalDate && (
                <button
                  type="button"
                  onClick={() => setInspectedDate(todayLogicalDate)}
                  className="mr-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-sky-600 hover:bg-sky-500/10 hover:text-sky-700 dark:text-sky-400 dark:hover:text-sky-300"
                >
                  Back to Today
                </button>
              )}
              <button
                type="button"
                disabled={!canStepPrev}
                onClick={() =>
                  setInspectedDate(addDaysToLogicalDate(inspectedCell.date, -1))
                }
                aria-label="Previous day"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!canStepNext}
                onClick={() =>
                  setInspectedDate(addDaysToLogicalDate(inspectedCell.date, 1))
                }
                aria-label="Next day"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {inspectableHabits.length === 0 ? (
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Add an active habit to start logging daily consistency.
            </p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {inspectableHabits.map((habit) => {
                const done = Boolean(habit.completedDates?.[inspectedCell.date]);
                return (
                  <button
                    key={habit.id}
                    type="button"
                    disabled={!onToggleHabitDate}
                    onClick={() =>
                      onToggleHabitDate?.(habit.id, inspectedCell.date)
                    }
                    aria-pressed={done}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                      done
                        ? 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-100'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span
                      className="flex h-3.5 w-3.5 items-center justify-center rounded-sm text-white"
                      style={{
                        backgroundColor: done ? habit.color : 'transparent',
                        border: done ? 'none' : '1px solid #94a3b8',
                      }}
                    >
                      {done && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                    </span>
                    <span className="max-w-[10rem] truncate">{habit.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
