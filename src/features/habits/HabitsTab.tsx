import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Award,
  Check,
  Flame,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type { Habit, LogicalDate } from '../../types/domain';
import {
  formatLogicalDateShort,
  getLogicalStudyDate,
} from '../../utils/date';
import {
  computeHabitStreak,
  computeOverallHabitSummary,
} from '../../utils/habitStats';
import { calculateDailyProductivity } from '../../utils/score';
import { ConsistencyHeatmap } from './ConsistencyHeatmap';
import { HabitComposerModal } from './HabitComposerModal';
import {
  getHabitIconComponent,
  QUICK_STARTER_HABITS,
} from './habitOptions';

/**
 * Tab 3 (Habits Workspace):
 * Daily Habits checklist (one-tap check-ins, custom icons/colors, edit/archive/delete)
 * feeding Ring 3, 5:00 AM-aware Current & Best Streak engine, and 5-step Consistency Heatmap.
 */
export function HabitsTab() {
  const activeUserId = useAppStore((state) => state.activeUserId);
  const habits = useAppStore((state) => state.habits);
  const sessions = useAppStore((state) => state.sessions);
  const tasks = useAppStore((state) => state.tasks);
  const activeTimer = useAppStore((state) => state.activeTimer);
  const dailyStudyGoalMinutes = useAppStore(
    (state) => state.dailyStudyGoalMinutes,
  );
  const addHabit = useAppStore((state) => state.addHabit);
  const toggleHabitDate = useAppStore((state) => state.toggleHabitDate);
  const toggleArchiveHabit = useAppStore((state) => state.toggleArchiveHabit);
  const deleteHabit = useAppStore((state) => state.deleteHabit);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const todayLogicalDate = getLogicalStudyDate(nowMs);

  const [composerOpen, setComposerOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Keep 5:00 AM logical study day live across midnight/rollover boundaries
  useEffect(() => {
    const syncClock = () => setNowMs(Date.now());
    syncClock();
    const intervalId = window.setInterval(syncClock, 30_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncClock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Reset transient UI state when switching isolated user profiles
  useEffect(() => {
    setComposerOpen(false);
    setEditingHabit(null);
    setShowArchived(false);
    setStatusBanner(null);
  }, [activeUserId]);

  const dailyProductivity = useMemo(
    () =>
      calculateDailyProductivity({
        logicalDate: todayLogicalDate,
        dailyStudyGoalMinutes,
        sessions,
        tasks,
        habits,
        activeTimer,
        nowMs,
      }),
    [
      activeTimer,
      dailyStudyGoalMinutes,
      habits,
      nowMs,
      sessions,
      tasks,
      todayLogicalDate,
    ],
  );

  const activeHabits = useMemo(
    () => habits.filter((habit) => !habit.archived),
    [habits],
  );
  const archivedHabits = useMemo(
    () => habits.filter((habit) => habit.archived),
    [habits],
  );

  const overallSummary = useMemo(
    () => computeOverallHabitSummary(habits, todayLogicalDate),
    [habits, todayLogicalDate],
  );

  const streakByHabitId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeHabitStreak>>();
    for (const habit of habits) {
      map.set(habit.id, computeHabitStreak(habit, todayLogicalDate));
    }
    return map;
  }, [habits, todayLogicalDate]);

  const handleQuickStarter = (
    preset: (typeof QUICK_STARTER_HABITS)[number],
  ) => {
    addHabit({
      name: preset.name,
      icon: preset.icon,
      color: preset.color,
    });
    setStatusBanner(`Added "${preset.name}" to your daily habits.`);
  };

  const handleToggleDate = (habitId: string, logicalDate: LogicalDate) => {
    toggleHabitDate(habitId, logicalDate);
  };

  const ring3 = dailyProductivity.rings.habits;

  return (
    <div className="space-y-4">
      {/* Compact Workspace Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200/80 bg-white px-5 py-4 shadow-xs [@media(orientation:landscape)_and_(max-height:500px)]:px-4 [@media(orientation:landscape)_and_(max-height:500px)]:py-2.5 dark:border-slate-800 dark:bg-slate-900/70">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-500/20 dark:text-sky-300">
              <Flame className="h-3 w-3" aria-hidden="true" />
              Habits Workspace
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Study Day: {formatLogicalDateShort(todayLogicalDate)}
            </span>
            <span
              data-testid="habits-ring3-pill"
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                ring3.target > 0 && ring3.completed === ring3.target
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              Ring 3: {ring3.displayValue} ({ring3.percentage}%)
            </span>
          </div>
          <h1 className="mt-1.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            Daily Habits, Streaks &amp; 5-Step Heatmap
          </h1>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingHabit(null);
            setComposerOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-sky-500"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New Habit
        </button>
      </div>

      {/* Action Feedback Banner */}
      {statusBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-300/90 bg-sky-50 px-4 py-2.5 text-xs text-sky-950 shadow-xs dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-100"
        >
          <div className="flex items-center gap-2">
            <Sparkles
              className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-300"
              aria-hidden="true"
            />
            <span className="font-semibold">{statusBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            aria-label="Dismiss message"
            className="rounded-lg p-1 text-sky-700 hover:bg-sky-200/60 dark:text-sky-300 dark:hover:bg-sky-900"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Streak & Consistency Summary KPIs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 [@media(orientation:landscape)]:grid-cols-3 [@media(orientation:landscape)_and_(max-height:500px)]:gap-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900/70">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Today&apos;s Check-Ins
          </p>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {overallSummary.completedTodayCount}/{overallSummary.activeCount}
            </span>
            <span className="text-xs font-semibold tabular-nums text-sky-600 dark:text-sky-400">
              {ring3.percentage}% Ring 3
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900/70">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Consistency Streak
          </p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span
              data-testid="habits-current-streak"
              className="inline-flex items-center gap-1.5 text-xl font-bold tabular-nums text-slate-900 dark:text-white"
            >
              <Flame
                className={`h-4 w-4 ${
                  overallSummary.overallCurrentStreakDays > 0
                    ? 'text-amber-500'
                    : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              {overallSummary.overallCurrentStreakDays}d
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                overallSummary.overallStreakAtRisk
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : overallSummary.completedTodayCount > 0
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {overallSummary.overallStreakAtRisk
                ? 'Due before 5 AM'
                : overallSummary.completedTodayCount > 0
                  ? 'Locked in today'
                  : 'Start today'}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900/70">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Best Streak
          </p>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              data-testid="habits-best-streak"
              className="inline-flex items-center gap-1.5 text-xl font-bold tabular-nums text-slate-900 dark:text-white"
            >
              <Trophy className="h-4 w-4 text-sky-500" aria-hidden="true" />
              {overallSummary.overallBestStreakDays}d
            </span>
            <span className="text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
              Top habit: {overallSummary.topHabitBestStreakDays}d
            </span>
          </div>
        </div>
      </div>

      {/* Main Responsive 2-Column Layout (landscape & desktop) */}
      <div className="grid gap-4 [@media(orientation:landscape)_and_(min-width:640px)]:grid-cols-12 [@media(orientation:landscape)_and_(min-width:640px)]:items-start lg:grid-cols-12 lg:items-start">
        {/* Daily Habits Checklist Column */}
        <div className="min-w-0 space-y-4 [@media(orientation:landscape)_and_(min-width:640px)]:col-span-6 lg:col-span-6">
          <section
            aria-label="Today's habits checklist"
            className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/70"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Today&apos;s Habits
                  </h2>
                  <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                    Feeds Ring 3
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {activeHabits.length === 0
                    ? 'Add daily habits to light up Ring 3 and your consistency grid.'
                    : `${overallSummary.completedTodayCount} of ${activeHabits.length} completed · resets at 5:00 AM`}
                </p>
              </div>
            </div>

            {activeHabits.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  No active habits yet. Quick-add a starter habit or create your
                  own:
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {QUICK_STARTER_HABITS.map((preset) => {
                    const PresetIcon = getHabitIconComponent(preset.icon);
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => handleQuickStarter(preset)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <span
                          className="flex h-4 w-4 items-center justify-center rounded-md text-white"
                          style={{ backgroundColor: preset.color }}
                        >
                          <PresetIcon className="h-2.5 w-2.5" aria-hidden="true" />
                        </span>
                        + {preset.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {activeHabits.map((habit) => {
                  const streak = streakByHabitId.get(habit.id);
                  const completedToday = streak?.completedToday ?? false;
                  const HabitIcon = getHabitIconComponent(habit.icon);

                  return (
                    <li
                      key={habit.id}
                      data-testid={`habit-row-${habit.id}`}
                      className={`rounded-2xl border p-3.5 transition ${
                        completedToday
                          ? 'border-sky-200 bg-sky-50/50 dark:border-sky-900/70 dark:bg-sky-950/25'
                          : 'border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-950/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={completedToday}
                            aria-label={
                              completedToday
                                ? `Mark "${habit.name}" incomplete`
                                : `Mark "${habit.name}" complete`
                            }
                            onClick={() =>
                              handleToggleDate(habit.id, todayLogicalDate)
                            }
                            style={
                              completedToday
                                ? {
                                    backgroundColor: habit.color,
                                    borderColor: habit.color,
                                  }
                                : undefined
                            }
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition ${
                              completedToday
                                ? 'text-white shadow-xs'
                                : 'border-slate-300 bg-white text-transparent hover:border-sky-500 dark:border-slate-600 dark:bg-slate-900'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white"
                                style={{ backgroundColor: habit.color }}
                              >
                                <HabitIcon
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </span>
                              <span
                                className={`truncate text-sm font-bold ${
                                  completedToday
                                    ? 'text-slate-800 dark:text-slate-100'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {habit.name}
                              </span>
                            </div>

                            {/* Streak Pills & 7-Day Mini Cadence */}
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <span
                                data-testid={`habit-streak-${habit.id}`}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                  (streak?.currentStreakDays ?? 0) > 0
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                <Flame className="h-2.5 w-2.5" aria-hidden="true" />
                                {streak?.currentStreakDays ?? 0}d streak
                              </span>

                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                <Award className="h-2.5 w-2.5" aria-hidden="true" />
                                Best {streak?.bestStreakDays ?? 0}d
                              </span>

                              {streak?.streakAtRisk && (
                                <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                                  Keep streak alive
                                </span>
                              )}

                              {streak && (
                                <div
                                  className="ml-0.5 flex items-center gap-1"
                                  aria-label={`${habit.name} last 7 days`}
                                >
                                  {streak.last7Days.map((day) => (
                                    <span
                                      key={day.date}
                                      title={`${formatLogicalDateShort(day.date)}: ${
                                        day.completed ? 'Done' : 'Missed'
                                      }`}
                                      style={
                                        day.completed
                                          ? { backgroundColor: habit.color }
                                          : undefined
                                      }
                                      className={`h-2 w-2 rounded-full ${
                                        day.completed
                                          ? ''
                                          : 'bg-slate-200 dark:bg-slate-700'
                                      }`}
                                    />
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingHabit(habit);
                              setComposerOpen(true);
                            }}
                            aria-label={`Edit habit ${habit.name}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              toggleArchiveHabit(habit.id);
                              setStatusBanner(`Archived "${habit.name}".`);
                            }}
                            aria-label={`Archive habit ${habit.name}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              deleteHabit(habit.id);
                              setStatusBanner(`Deleted "${habit.name}".`);
                            }}
                            aria-label={`Delete habit ${habit.name}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Archived Habits Section */}
            {archivedHabits.length > 0 && (
              <div className="mt-4 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowArchived((open) => !open)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  {showArchived ? 'Hide' : 'Show'} Archived (
                  {archivedHabits.length})
                </button>

                {showArchived && (
                  <ul className="mt-2 space-y-1.5">
                    {archivedHabits.map((habit) => {
                      const streak = streakByHabitId.get(habit.id);
                      const HabitIcon = getHabitIconComponent(habit.icon);
                      return (
                        <li
                          key={habit.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white opacity-70"
                              style={{ backgroundColor: habit.color }}
                            >
                              <HabitIcon
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                            </span>
                            <span className="truncate font-medium text-slate-600 dark:text-slate-300">
                              {habit.name}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              Best {streak?.bestStreakDays ?? 0}d
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                toggleArchiveHabit(habit.id);
                                setStatusBanner(`Restored "${habit.name}".`);
                              }}
                              aria-label={`Restore habit ${habit.name}`}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <ArchiveRestore
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              Restore
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                deleteHabit(habit.id);
                                setStatusBanner(`Deleted "${habit.name}".`);
                              }}
                              aria-label={`Delete habit ${habit.name}`}
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>

        {/* 5-Step Consistency Heatmap Column */}
        <div className="min-w-0 [@media(orientation:landscape)_and_(min-width:640px)]:col-span-6 lg:col-span-6">
          <ConsistencyHeatmap
            habits={habits}
            todayLogicalDate={todayLogicalDate}
            onToggleHabitDate={handleToggleDate}
          />
        </div>
      </div>

      {/* Create / Edit Habit Modal */}
      <HabitComposerModal
        isOpen={composerOpen}
        onClose={() => {
          setComposerOpen(false);
          setEditingHabit(null);
        }}
        editingHabit={editingHabit}
        defaultColorIndex={habits.length + 1}
        onSaved={(msg) => setStatusBanner(msg)}
      />
    </div>
  );
}
