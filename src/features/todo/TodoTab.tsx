import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarRange,
  Check,
  CheckSquare,
  Clock,
  Download,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type {
  LogicalDate,
  MultiDayTaskPlan,
  TaskPriority,
  TodoTask,
} from '../../types/domain';
import {
  formatLogicalDateShort,
  getLogicalStudyDate,
} from '../../utils/date';
import { downloadIcsFile, generateTasksIcs } from '../../utils/icsExport';
import { formatReminderOffsetLabel } from '../../utils/reminders';
import { calculateDailyProductivity } from '../../utils/score';
import {
  formatTaskSliceSummary,
  sortTasksForDisplay,
} from '../../utils/taskSplit';
import { CalendarView } from './CalendarView';
import { TaskComposerModal } from './TaskComposerModal';

type TaskFilterMode = 'all' | 'active' | 'done';

const PRIORITY_BADGES: Record<
  TaskPriority,
  { label: string; badgeClass: string; buttonClass: string }
> = {
  high: {
    label: 'High',
    badgeClass:
      'bg-rose-500/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
    buttonClass: 'bg-rose-600 text-white shadow-xs',
  },
  medium: {
    label: 'Med',
    badgeClass:
      'bg-amber-500/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
    buttonClass: 'bg-amber-500 text-white shadow-xs',
  },
  low: {
    label: 'Low',
    badgeClass:
      'bg-sky-500/15 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
    buttonClass: 'bg-sky-600 text-white shadow-xs',
  },
};

/**
 * Tab 2 (To-Do Workspace):
 * Today's 5:00 AM logical-day tasks feeding Ring 2, quick-add & modal composer,
 * Multi-Day auto-split plans, collapsible Monthly/Weekly Calendar, and RFC 5545 `.ics` export.
 */
export function TodoTab() {
  const activeUserId = useAppStore((state) => state.activeUserId);
  const tasks = useAppStore((state) => state.tasks);
  const multiDayPlans = useAppStore((state) => state.multiDayPlans);
  const dDayGoals = useAppStore((state) => state.dDayGoals);
  const sessions = useAppStore((state) => state.sessions);
  const habits = useAppStore((state) => state.habits);
  const activeTimer = useAppStore((state) => state.activeTimer);
  const dailyStudyGoalMinutes = useAppStore(
    (state) => state.dailyStudyGoalMinutes,
  );
  const addTask = useAppStore((state) => state.addTask);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const deleteTask = useAppStore((state) => state.deleteTask);
  const deleteMultiDayPlan = useAppStore((state) => state.deleteMultiDayPlan);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const todayLogicalDate = getLogicalStudyDate(nowMs);
  const prevTodayRef = useRef<LogicalDate>(todayLogicalDate);

  const [selectedDate, setSelectedDate] =
    useState<LogicalDate>(todayLogicalDate);
  const [filterMode, setFilterMode] = useState<TaskFilterMode>('all');
  const [calendarCollapsed, setCalendarCollapsed] = useState(false);

  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('medium');
  const [quickError, setQuickError] = useState<string | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerInitialMode, setComposerInitialMode] = useState<
    'single' | 'multi'
  >('single');
  const [editingTask, setEditingTask] = useState<TodoTask | null>(null);
  const [editingPlan, setEditingPlan] = useState<MultiDayTaskPlan | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Keep 5:00 AM logical day live and advance selectedDate automatically if sitting on Today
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

  useEffect(() => {
    if (prevTodayRef.current !== todayLogicalDate) {
      const previousToday = prevTodayRef.current;
      prevTodayRef.current = todayLogicalDate;
      setSelectedDate((curr) =>
        curr === previousToday ? todayLogicalDate : curr,
      );
    }
  }, [todayLogicalDate]);

  // Reset transient UI drafts/modals when active user profile switches
  useEffect(() => {
    setSelectedDate(getLogicalStudyDate(Date.now()));
    setQuickTitle('');
    setQuickError(null);
    setComposerOpen(false);
    setEditingTask(null);
    setEditingPlan(null);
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

  const tasksForSelectedDate = useMemo(() => {
    const filteredByDay = tasks.filter(
      (task) => task.logicalDate === selectedDate,
    );
    const sorted = sortTasksForDisplay(filteredByDay);
    if (filterMode === 'active') {
      return sorted.filter((task) => !task.completed);
    }
    if (filterMode === 'done') {
      return sorted.filter((task) => task.completed);
    }
    return sorted;
  }, [filterMode, selectedDate, tasks]);

  const selectedDayCounts = useMemo(() => {
    const dayTasks = tasks.filter((task) => task.logicalDate === selectedDate);
    const done = dayTasks.filter((task) => task.completed).length;
    return {
      total: dayTasks.length,
      done,
      active: dayTasks.length - done,
    };
  }, [selectedDate, tasks]);

  const planSummaries = useMemo(() => {
    return multiDayPlans
      .slice()
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
      .map((plan) => {
        const linked = tasks.filter((t) => t.parentMultiDayId === plan.id);
        const done = linked.filter((t) => t.completed).length;
        return {
          plan,
          totalSlices: linked.length,
          doneSlices: done,
        };
      });
  }, [multiDayPlans, tasks]);

  const isViewingToday = selectedDate === todayLogicalDate;

  const handleQuickAdd = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed) {
      setQuickError('Enter a task title.');
      return;
    }
    setQuickError(null);
    addTask({
      title: trimmed,
      logicalDate: selectedDate,
      priority: quickPriority,
    });
    setQuickTitle('');
    setStatusBanner(
      `Added "${trimmed}" for ${formatLogicalDateShort(selectedDate)}.`,
    );
  };

  const openNewSingleComposer = (targetDate: LogicalDate = selectedDate) => {
    setSelectedDate(targetDate);
    setEditingTask(null);
    setEditingPlan(null);
    setComposerInitialMode('single');
    setComposerOpen(true);
  };

  const openNewMultiComposer = (targetDate: LogicalDate = selectedDate) => {
    setSelectedDate(targetDate);
    setEditingTask(null);
    setEditingPlan(null);
    setComposerInitialMode('multi');
    setComposerOpen(true);
  };

  const handleExportAllIcs = () => {
    if (tasks.length === 0 && dDayGoals.length === 0) {
      setStatusBanner('Add at least one task or D-Day goal before exporting.');
      return;
    }
    const content = generateTasksIcs({
      tasks,
      dDayGoals,
      multiDayPlans,
      includeCompleted: true,
      includeDDayGoals: true,
      nowMs,
    });
    const ok = downloadIcsFile(`uprosc-tasks-${todayLogicalDate}.ics`, content);
    setStatusBanner(
      ok
        ? `Calendar exported (${tasks.length} task${tasks.length === 1 ? '' : 's'} & ${dDayGoals.length} goal${dDayGoals.length === 1 ? '' : 's'}).`
        : 'Generated calendar export.',
    );
  };

  const handleExportDateIcs = (targetDate: LogicalDate) => {
    const dayTasks = tasks.filter((t) => t.logicalDate === targetDate);
    const dayGoals = dDayGoals.filter((g) => g.targetDate === targetDate);
    if (dayTasks.length === 0 && dayGoals.length === 0) {
      setStatusBanner(
        `No tasks or goals on ${formatLogicalDateShort(targetDate)} to export.`,
      );
      return;
    }
    const content = generateTasksIcs({
      tasks: dayTasks,
      dDayGoals: dayGoals,
      multiDayPlans,
      calendarName: `UProSC ${formatLogicalDateShort(targetDate)}`,
      nowMs,
    });
    const ok = downloadIcsFile(`uprosc-${targetDate}.ics`, content);
    setStatusBanner(
      ok
        ? `Exported ${formatLogicalDateShort(targetDate)} (${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'}) to calendar.`
        : 'Generated day calendar export.',
    );
  };

  const ring2 = dailyProductivity.rings.todo;

  return (
    <div className="space-y-4">
      {/* Slim Symbol-Led Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2 shadow-xs [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <CheckSquare className="h-4 w-4" aria-hidden="true" />
          </span>
          <h1 className="text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-white">
            Tasks &amp; Calendar
          </h1>
          <span
            data-testid="todo-ring2-pill"
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
              ring2.target > 0 && ring2.completed === ring2.target
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            Tasks: {ring2.displayValue} ({ring2.percentage}%)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportAllIcs}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
            Export Calendar
          </button>

          <button
            type="button"
            onClick={() => openNewSingleComposer(selectedDate)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-500"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Task
          </button>
        </div>
      </div>

      {/* Action Feedback Banner */}
      {statusBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300/90 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-950 shadow-xs dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-100"
        >
          <div className="flex items-center gap-2">
            <Sparkles
              className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-300"
              aria-hidden="true"
            />
            <span className="font-semibold">{statusBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            aria-label="Dismiss message"
            className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-200/60 dark:text-emerald-300 dark:hover:bg-emerald-900"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Responsive Layout (two-column in mobile/tablet landscape & desktop) */}
      <div
        className={
          calendarCollapsed
            ? 'space-y-4'
            : 'grid gap-4 [@media(orientation:landscape)_and_(min-width:640px)]:grid-cols-12 [@media(orientation:landscape)_and_(min-width:640px)]:items-start lg:grid-cols-12 lg:items-start'
        }
      >
        {/* Tasks + Multi-Day Plans Column */}
        <div
          className={`min-w-0 space-y-4 ${
            calendarCollapsed
              ? ''
              : '[@media(orientation:landscape)_and_(min-width:640px)]:col-span-7 lg:col-span-7'
          }`}
        >
          {/* Quick-Add & Selected Day Task List */}
          <section
            aria-label="Tasks for selected day"
            className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/70"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {isViewingToday
                      ? "Today's Tasks"
                      : `Tasks for ${formatLogicalDateShort(selectedDate)}`}
                  </h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      isViewingToday
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {isViewingToday
                      ? "Today's Goal"
                      : 'Goal tracks Today'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {selectedDayCounts.total === 0
                    ? 'No tasks planned for this day.'
                    : `${selectedDayCounts.done} of ${selectedDayCounts.total} completed`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!isViewingToday && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(todayLogicalDate)}
                    className="rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                  >
                    Jump to Today
                  </button>
                )}

                <div
                  role="group"
                  aria-label="Filter tasks"
                  className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950"
                >
                  {(['all', 'active', 'done'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setFilterMode(mode)}
                      aria-pressed={filterMode === mode}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize transition ${
                        filterMode === mode
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Quick-Add Inline Bar */}
            <form onSubmit={handleQuickAdd} noValidate className="mt-3.5 space-y-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  aria-label="Quick add task title"
                  value={quickTitle}
                  onChange={(e) => {
                    setQuickTitle(e.target.value);
                    if (quickError && e.target.value.trim()) {
                      setQuickError(null);
                    }
                  }}
                  placeholder={`Add a task for ${
                    isViewingToday
                      ? 'Today'
                      : formatLogicalDateShort(selectedDate)
                  }...`}
                  maxLength={100}
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50/70 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                  <div
                    role="group"
                    aria-label="Quick add priority"
                    className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950"
                  >
                    {(['high', 'medium', 'low'] as const).map((prio) => (
                      <button
                        key={prio}
                        type="button"
                        onClick={() => setQuickPriority(prio)}
                        aria-pressed={quickPriority === prio}
                        className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                          quickPriority === prio
                            ? PRIORITY_BADGES[prio].buttonClass
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {PRIORITY_BADGES[prio].label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add
                  </button>

                  <button
                    type="button"
                    onClick={() => openNewMultiComposer(selectedDate)}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                  >
                    <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
                    Multi-Day
                  </button>
                </div>
              </div>

              {quickError && (
                <p
                  role="alert"
                  className="text-[11px] font-medium text-rose-600 dark:text-rose-400"
                >
                  {quickError}
                </p>
              )}
            </form>

            {/* Task List */}
            {tasksForSelectedDate.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-5 text-center dark:border-slate-800 dark:bg-slate-950/50">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {selectedDayCounts.total === 0
                    ? `No tasks for ${isViewingToday ? 'today' : formatLogicalDateShort(selectedDate)} yet.`
                    : `No ${filterMode} tasks for this day.`}
                </p>
                {selectedDayCounts.total === 0 && (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Add a quick task above or create a Multi-Day plan to split
                    reading or problem sets evenly across days.
                  </p>
                )}
              </div>
            ) : (
              <ul className="mt-4 space-y-2">
                {tasksForSelectedDate.map((task) => {
                  const prio = PRIORITY_BADGES[task.priority];
                  const sliceSummary = formatTaskSliceSummary(task);

                  return (
                    <li
                      key={task.id}
                      data-testid={`task-row-${task.id}`}
                      className={`flex items-start justify-between gap-3 rounded-2xl border px-3.5 py-3 transition ${
                        task.completed
                          ? 'border-slate-200/70 bg-slate-50/60 opacity-80 dark:border-slate-800/80 dark:bg-slate-950/40'
                          : 'border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-950/70'
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={task.completed}
                          aria-label={
                            task.completed
                              ? `Mark "${task.title}" incomplete`
                              : `Mark "${task.title}" complete`
                          }
                          onClick={() => toggleTask(task.id)}
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                            task.completed
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-slate-300 bg-white text-transparent hover:border-emerald-500 dark:border-slate-600 dark:bg-slate-900'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        <div className="min-w-0">
                          <p
                            className={`text-sm font-semibold leading-snug ${
                              task.completed
                                ? 'text-slate-500 line-through dark:text-slate-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {task.title}
                          </p>

                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${prio.badgeClass}`}
                            >
                              {prio.label}
                            </span>

                            {sliceSummary && (
                              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                {sliceSummary}
                              </span>
                            )}

                            {task.scheduledTime && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                                {task.scheduledTime}
                              </span>
                            )}

                            {task.scheduledTime &&
                              task.reminderMinutesBefore !== undefined && (
                                <span
                                  data-testid={`task-reminder-pill-${task.id}`}
                                  className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300"
                                >
                                  <Bell className="h-2.5 w-2.5" aria-hidden="true" />
                                  {formatReminderOffsetLabel(
                                    task.reminderMinutesBefore,
                                    true,
                                  )}
                                </span>
                              )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlan(null);
                            setEditingTask(task);
                            setComposerOpen(true);
                          }}
                          aria-label={`Edit task ${task.title}`}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTask(task.id)}
                          aria-label={`Delete task ${task.title}`}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Multi-Day Plans Summary Card */}
          {planSummaries.length > 0 && (
            <section
              aria-label="Multi-day task plans"
              className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/70"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Multi-Day Plans
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Edit a plan to adjust remaining days
                    </p>
                  </div>
                </div>
              </div>

              <ul className="mt-3 space-y-2.5">
                {planSummaries.map(({ plan, totalSlices, doneSlices }) => {
                  const pct =
                    totalSlices > 0
                      ? Math.round((doneSlices / totalSlices) * 100)
                      : 0;
                  const prio = PRIORITY_BADGES[plan.priority];

                  return (
                    <li
                      key={plan.id}
                      data-testid={`multiday-plan-${plan.id}`}
                      className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                              {plan.title}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${prio.badgeClass}`}
                            >
                              {prio.label}
                            </span>
                            <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {plan.splitEvenly ? 'Split evenly' : 'Deadline'}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {formatLogicalDateShort(plan.startDate)} –{' '}
                            {formatLogicalDateShort(plan.endDate)}
                            {plan.totalUnits !== undefined
                              ? ` · ${plan.totalUnits} ${plan.unitLabel ?? 'units'}`
                              : ''}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <span className="mr-1 tabular-nums text-xs font-bold text-slate-700 dark:text-slate-200">
                            {doneSlices}/{totalSlices}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTask(null);
                              setEditingPlan(plan);
                              setComposerOpen(true);
                            }}
                            aria-label={`Edit multi-day plan ${plan.title}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMultiDayPlan(plan.id)}
                            aria-label={`Delete multi-day plan ${plan.title}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-[width] duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        {/* Collapsible Monthly / Weekly Calendar Column */}
        <div
          className={
            calendarCollapsed
              ? ''
              : 'min-w-0 [@media(orientation:landscape)_and_(min-width:640px)]:col-span-5 lg:col-span-5'
          }
        >
          <CalendarView
            todayLogicalDate={todayLogicalDate}
            selectedDate={selectedDate}
            onSelectDate={(date) => setSelectedDate(date)}
            tasks={tasks}
            multiDayPlans={multiDayPlans}
            dDayGoals={dDayGoals}
            collapsed={calendarCollapsed}
            onToggleCollapse={() => setCalendarCollapsed((c) => !c)}
            onAddTaskOnDate={(date) => openNewSingleComposer(date)}
            onExportDayIcs={handleExportDateIcs}
          />
        </div>
      </div>

      {/* Task & Multi-Day Split Composer Modal */}
      <TaskComposerModal
        isOpen={composerOpen}
        onClose={() => {
          setComposerOpen(false);
          setEditingTask(null);
          setEditingPlan(null);
        }}
        defaultDate={selectedDate}
        initialMode={composerInitialMode}
        editingTask={editingTask}
        editingPlan={editingPlan}
        onSaved={(msg, focusDate) => {
          setStatusBanner(msg);
          if (focusDate) {
            setSelectedDate(focusDate);
          }
        }}
      />
    </div>
  );
}
