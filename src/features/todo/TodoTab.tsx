import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  Bell,
  Calendar,
  CalendarRange,
  Check,
  CheckSquare,
  Clock,
  Download,
  FileText,
  GraduationCap,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type {
  CalendarEvent,
  CalendarEventCategory,
  LogicalDate,
  MultiDayTaskPlan,
  TaskPriority,
  TodoTask,
} from '../../types/domain';
import {
  doesCalendarEventOccurOnDate,
  sortCalendarEvents,
} from '../../utils/calendarEvents';
import {
  formatLogicalDateShort,
  getLogicalStudyDate,
} from '../../utils/date';
import { downloadIcsFile, generateTasksIcs } from '../../utils/icsExport';
import { parseIcsCalendar } from '../../utils/icsImport';
import { formatReminderOffsetLabel } from '../../utils/reminders';
import { calculateDailyProductivity } from '../../utils/score';
import {
  formatTaskSliceSummary,
  sortTasksForDisplay,
} from '../../utils/taskSplit';
import { CalendarView } from './CalendarView';
import { EventComposerModal } from './EventComposerModal';
import { TaskComposerModal } from './TaskComposerModal';

type TaskFilterMode = 'all' | 'active' | 'done';

const EVENT_CATEGORY_META: Record<
  CalendarEventCategory,
  { label: string; icon: typeof Calendar; badgeClass: string }
> = {
  class: {
    label: 'Class',
    icon: GraduationCap,
    badgeClass:
      'bg-sky-500/15 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
  },
  exam: {
    label: 'Exam',
    icon: FileText,
    badgeClass:
      'bg-rose-500/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
  },
  meeting: {
    label: 'Meeting',
    icon: Users,
    badgeClass:
      'bg-violet-500/15 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300',
  },
  other: {
    label: 'Event',
    icon: Calendar,
    badgeClass:
      'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
};

async function readTextFile(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Could not read calendar file.'));
    reader.readAsText(file);
  });
}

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
  const calendarEvents = useAppStore((state) => state.calendarEvents ?? []);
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
  const deleteCalendarEvent = useAppStore((state) => state.deleteCalendarEvent);
  const importCalendarEvents = useAppStore((state) => state.importCalendarEvents);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const todayLogicalDate = getLogicalStudyDate(nowMs);
  const prevTodayRef = useRef<LogicalDate>(todayLogicalDate);
  const icsInputRef = useRef<HTMLInputElement | null>(null);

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
  const [eventComposerOpen, setEventComposerOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [confirmDeletePlanId, setConfirmDeletePlanId] = useState<string | null>(
    null,
  );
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
    setEventComposerOpen(false);
    setEditingEvent(null);
    setConfirmDeletePlanId(null);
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

  const selectedDayEvents = useMemo(
    () =>
      sortCalendarEvents(
        calendarEvents.filter((event) =>
          doesCalendarEventOccurOnDate(event, selectedDate),
        ),
      ),
    [calendarEvents, selectedDate],
  );

  const openNewEventComposer = (targetDate: LogicalDate = selectedDate) => {
    setSelectedDate(targetDate);
    setEditingEvent(null);
    setEventComposerOpen(true);
  };

  const handleImportCalendarFile = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const content = await readTextFile(file);
      const parsed = parseIcsCalendar(content);
      if (!parsed.ok) {
        setStatusBanner(parsed.error ?? 'Could not read calendar file.');
        return;
      }
      if (parsed.events.length === 0) {
        setStatusBanner('No upcoming or active events found in this file.');
        return;
      }

      const summary = importCalendarEvents(parsed.events);
      const changedCount = summary.added + summary.updated;
      if (changedCount === 0) {
        setStatusBanner(
          `Calendar already up to date (${summary.skipped} existing event${summary.skipped === 1 ? '' : 's'}).`,
        );
        return;
      }

      if (parsed.events[0]?.startDate) {
        setSelectedDate(parsed.events[0].startDate);
      }
      setStatusBanner(
        `Imported ${summary.added} new and ${summary.updated} updated event${changedCount === 1 ? '' : 's'} to calendar.`,
      );
    } catch {
      setStatusBanner('Could not open that calendar file.');
    }
  };

  const handleExportAllIcs = () => {
    if (
      tasks.length === 0 &&
      dDayGoals.length === 0 &&
      calendarEvents.length === 0
    ) {
      setStatusBanner(
        'Add at least one task, event, or D-Day goal before exporting.',
      );
      return;
    }
    const content = generateTasksIcs({
      tasks,
      dDayGoals,
      calendarEvents,
      multiDayPlans,
      includeCompleted: true,
      includeDDayGoals: true,
      nowMs,
    });
    const ok = downloadIcsFile(`uprosc-calendar-${todayLogicalDate}.ics`, content);
    const exportSummary =
      calendarEvents.length > 0
        ? `${tasks.length} task${tasks.length === 1 ? '' : 's'}, ${calendarEvents.length} event${calendarEvents.length === 1 ? '' : 's'} & ${dDayGoals.length} goal${dDayGoals.length === 1 ? '' : 's'}`
        : `${tasks.length} task${tasks.length === 1 ? '' : 's'} & ${dDayGoals.length} goal${dDayGoals.length === 1 ? '' : 's'}`;
    setStatusBanner(
      ok
        ? `Calendar exported (${exportSummary}).`
        : 'Generated calendar export.',
    );
  };

  const handleExportDateIcs = (targetDate: LogicalDate) => {
    const dayTasks = tasks.filter((t) => t.logicalDate === targetDate);
    const dayGoals = dDayGoals.filter((g) => g.targetDate === targetDate);
    const dayEvents = calendarEvents.filter((ev) =>
      doesCalendarEventOccurOnDate(ev, targetDate),
    );
    if (dayTasks.length === 0 && dayGoals.length === 0 && dayEvents.length === 0) {
      setStatusBanner(
        `No tasks, events, or goals on ${formatLogicalDateShort(targetDate)} to export.`,
      );
      return;
    }
    const content = generateTasksIcs({
      tasks: dayTasks,
      dDayGoals: dayGoals,
      calendarEvents: dayEvents,
      multiDayPlans,
      calendarName: `UProSC ${formatLogicalDateShort(targetDate)}`,
      nowMs,
    });
    const ok = downloadIcsFile(`uprosc-${targetDate}.ics`, content);
    const daySummary =
      dayEvents.length > 0
        ? `${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'}, ${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}`
        : `${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'}`;
    setStatusBanner(
      ok
        ? `Exported ${formatLogicalDateShort(targetDate)} (${daySummary}) to calendar.`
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
          <input
            ref={icsInputRef}
            type="file"
            accept=".ics,text/calendar"
            aria-label="Import calendar file"
            onChange={(e) => void handleImportCalendarFile(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => icsInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Import Calendar
          </button>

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
                      <div className="flex min-w-0 items-center gap-2">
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
                          className="-my-1.5 -ml-1.5 flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl transition hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30"
                        >
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-md border transition ${
                              task.completed
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : 'border-slate-300 bg-white text-transparent dark:border-slate-600 dark:bg-slate-900'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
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

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlan(null);
                            setEditingTask(task);
                            setComposerOpen(true);
                          }}
                          aria-label={`Edit task ${task.title}`}
                          className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTask(task.id)}
                          aria-label={`Delete task ${task.title}`}
                          className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Classes & Scheduled Events Card (isolated from Ring 2 To-Do Goal) */}
          <section
            aria-label="Classes and events"
            className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/70"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Classes &amp; Events
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Schedule for{' '}
                    {isViewingToday ? 'Today' : formatLogicalDateShort(selectedDate)}{' '}
                    · Separate from Today&apos;s Goal
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openNewEventComposer(selectedDate)}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 transition hover:bg-sky-100 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-900/50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Event
              </button>
            </div>

            {selectedDayEvents.length === 0 ? (
              <p className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-3 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                No classes, exams, or meetings scheduled on{' '}
                {isViewingToday ? 'today' : formatLogicalDateShort(selectedDate)}.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {selectedDayEvents.map((ev) => {
                  const meta = EVENT_CATEGORY_META[ev.category];
                  const Icon = meta.icon;
                  const timeSummary =
                    ev.allDay || !ev.startTime
                      ? 'All-Day'
                      : ev.endTime
                        ? `${ev.startTime} – ${ev.endTime}`
                        : ev.startTime;

                  return (
                    <li
                      key={ev.id}
                      data-testid={`calendar-event-${ev.id}`}
                      className="flex items-start justify-between gap-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${meta.badgeClass}`}
                          >
                            <Icon className="h-2.5 w-2.5" aria-hidden="true" />
                            {meta.label}
                          </span>
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {ev.title}
                          </span>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {timeSummary}
                          </span>
                          {ev.endDate && ev.endDate > ev.startDate && (
                            <span>
                              {formatLogicalDateShort(ev.startDate)} –{' '}
                              {formatLogicalDateShort(ev.endDate)}
                            </span>
                          )}
                          {ev.location && (
                            <span className="inline-flex items-center gap-1 truncate">
                              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {ev.location}
                            </span>
                          )}
                        </div>
                        {ev.notes && (
                          <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                            {ev.notes}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEvent(ev);
                            setEventComposerOpen(true);
                          }}
                          aria-label={`Edit event ${ev.title}`}
                          className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteCalendarEvent(ev.id)}
                          aria-label={`Delete event ${ev.title}`}
                          className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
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

                        <div className="flex shrink-0 items-center gap-0.5">
                          <span className="mr-1 tabular-nums text-xs font-bold text-slate-700 dark:text-slate-200">
                            {doneSlices}/{totalSlices}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeletePlanId(null);
                              setEditingTask(null);
                              setEditingPlan(plan);
                              setComposerOpen(true);
                            }}
                            aria-label={`Edit multi-day plan ${plan.title}`}
                            className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeletePlanId((curr) =>
                                curr === plan.id ? null : plan.id,
                              )
                            }
                            aria-label={`Delete multi-day plan ${plan.title}`}
                            aria-expanded={confirmDeletePlanId === plan.id}
                            className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {confirmDeletePlanId === plan.id && (
                        <div
                          data-testid={`confirm-delete-plan-${plan.id}`}
                          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/90 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-100"
                        >
                          <span className="font-semibold">
                            Delete this plan and its tasks?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePlanId(null)}
                              className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                deleteMultiDayPlan(plan.id);
                                setConfirmDeletePlanId(null);
                                setStatusBanner(`Deleted plan "${plan.title}".`);
                              }}
                              aria-label={`Confirm delete multi-day plan ${plan.title}`}
                              className="inline-flex min-h-[44px] items-center rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-500"
                            >
                              Delete Plan
                            </button>
                          </div>
                        </div>
                      )}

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
            calendarEvents={calendarEvents}
            collapsed={calendarCollapsed}
            onToggleCollapse={() => setCalendarCollapsed((c) => !c)}
            onAddTaskOnDate={(date) => openNewSingleComposer(date)}
            onAddEventOnDate={(date) => openNewEventComposer(date)}
            onExportDayIcs={handleExportDateIcs}
            onToggleTask={toggleTask}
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

      {/* Calendar Event Composer Modal */}
      <EventComposerModal
        isOpen={eventComposerOpen}
        onClose={() => {
          setEventComposerOpen(false);
          setEditingEvent(null);
        }}
        defaultDate={selectedDate}
        editingEvent={editingEvent}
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
