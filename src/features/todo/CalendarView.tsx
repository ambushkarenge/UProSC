import { useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Plus,
  Star,
} from 'lucide-react';
import type {
  CalendarEvent,
  DDayGoal,
  LogicalDate,
  MultiDayTaskPlan,
  TodoTask,
} from '../../types/domain';
import { doesCalendarEventOccurOnDate } from '../../utils/calendarEvents';
import {
  addDaysToLogicalDate,
  formatLocalDateParts,
  formatLogicalDateShort,
  parseLogicalDate,
} from '../../utils/date';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

type CalendarMode = 'month' | 'week';

interface CalendarCell {
  date: LogicalDate;
  dayNumber: number;
  inCurrentMonth: boolean;
}

function buildMonthGrid(anchorDate: LogicalDate): {
  title: string;
  cells: CalendarCell[];
} {
  const { year, monthIndex } = parseLogicalDate(anchorDate);
  const firstOfMonth = new Date(year, monthIndex, 1, 12, 0, 0, 0);
  const startWeekday = firstOfMonth.getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0, 12, 0, 0, 0).getDate();
  const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

  const firstDateStr = formatLocalDateParts(year, monthIndex, 1);
  const gridStart = addDaysToLogicalDate(firstDateStr, -startWeekday);

  const cells: CalendarCell[] = [];
  for (let idx = 0; idx < totalCells; idx += 1) {
    const cellDate = addDaysToLogicalDate(gridStart, idx);
    const parsed = parseLogicalDate(cellDate);
    cells.push({
      date: cellDate,
      dayNumber: parsed.day,
      inCurrentMonth:
        parsed.year === year && parsed.monthIndex === monthIndex,
    });
  }

  const title = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(firstOfMonth);

  return { title, cells };
}

function buildWeekGrid(anchorDate: LogicalDate): {
  title: string;
  cells: CalendarCell[];
} {
  const { year, monthIndex, day } = parseLogicalDate(anchorDate);
  const anchorObj = new Date(year, monthIndex, day, 12, 0, 0, 0);
  const weekday = anchorObj.getDay();
  const weekStart = addDaysToLogicalDate(anchorDate, -weekday);
  const weekEnd = addDaysToLogicalDate(weekStart, 6);

  const cells: CalendarCell[] = [];
  for (let idx = 0; idx < 7; idx += 1) {
    const cellDate = addDaysToLogicalDate(weekStart, idx);
    const parsed = parseLogicalDate(cellDate);
    cells.push({
      date: cellDate,
      dayNumber: parsed.day,
      inCurrentMonth: true,
    });
  }

  return {
    title: `${formatLogicalDateShort(weekStart)} – ${formatLogicalDateShort(weekEnd)}`,
    cells,
  };
}

function getPlanSpanColor(priority: MultiDayTaskPlan['priority']): string {
  switch (priority) {
    case 'high':
      return 'bg-rose-500';
    case 'medium':
      return 'bg-emerald-500';
    case 'low':
      return 'bg-sky-500';
  }
}

interface CalendarViewProps {
  todayLogicalDate: LogicalDate;
  selectedDate: LogicalDate;
  onSelectDate: (date: LogicalDate) => void;
  tasks: readonly TodoTask[];
  multiDayPlans: readonly MultiDayTaskPlan[];
  dDayGoals: readonly DDayGoal[];
  calendarEvents?: readonly CalendarEvent[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  onAddTaskOnDate?: (date: LogicalDate) => void;
  onAddEventOnDate?: (date: LogicalDate) => void;
  onExportDayIcs?: (date: LogicalDate) => void;
}

/**
 * Collapsible Monthly & Weekly Calendar (CSS Grid) showing daily task loads,
 * active multi-day plan spans, scheduled classes/events, and D-Day goal markers.
 */
export function CalendarView({
  todayLogicalDate,
  selectedDate,
  onSelectDate,
  tasks,
  multiDayPlans,
  dDayGoals,
  calendarEvents = [],
  collapsed,
  onToggleCollapse,
  onAddTaskOnDate,
  onAddEventOnDate,
  onExportDayIcs,
}: CalendarViewProps) {
  const [viewMode, setViewMode] = useState<CalendarMode>('month');
  const [cursorDate, setCursorDate] = useState<LogicalDate>(selectedDate);

  useEffect(() => {
    setCursorDate(selectedDate);
  }, [selectedDate]);

  const tasksByDate = useMemo(() => {
    const map = new Map<
      LogicalDate,
      { total: number; completed: number; hasHighPending: boolean }
    >();
    for (const task of tasks) {
      const current = map.get(task.logicalDate) ?? {
        total: 0,
        completed: 0,
        hasHighPending: false,
      };
      current.total += 1;
      if (task.completed) {
        current.completed += 1;
      } else if (task.priority === 'high') {
        current.hasHighPending = true;
      }
      map.set(task.logicalDate, current);
    }
    return map;
  }, [tasks]);

  const dDayGoalsByDate = useMemo(() => {
    const map = new Map<LogicalDate, DDayGoal[]>();
    for (const goal of dDayGoals) {
      const list = map.get(goal.targetDate) ?? [];
      list.push(goal);
      map.set(goal.targetDate, list);
    }
    return map;
  }, [dDayGoals]);

  const grid = useMemo(
    () =>
      viewMode === 'month'
        ? buildMonthGrid(cursorDate)
        : buildWeekGrid(cursorDate),
    [cursorDate, viewMode],
  );

  const navigate = (direction: -1 | 1) => {
    if (viewMode === 'week') {
      setCursorDate((prev) => addDaysToLogicalDate(prev, direction * 7));
      return;
    }
    setCursorDate((prev) => {
      const { year, monthIndex } = parseLogicalDate(prev);
      const nextMonth = new Date(year, monthIndex + direction, 1, 12, 0, 0, 0);
      return formatLocalDateParts(
        nextMonth.getFullYear(),
        nextMonth.getMonth(),
        1,
      );
    });
  };

  const selectedDayTasksSummary = tasksByDate.get(selectedDate);
  const selectedDayGoals = dDayGoalsByDate.get(selectedDate) ?? [];
  const selectedDayEvents = useMemo(
    () =>
      calendarEvents.filter((event) =>
        doesCalendarEventOccurOnDate(event, selectedDate),
      ),
    [calendarEvents, selectedDate],
  );
  const selectedDayPlans = useMemo(
    () =>
      multiDayPlans.filter(
        (plan) =>
          plan.startDate <= selectedDate && selectedDate <= plan.endDate,
      ),
    [multiDayPlans, selectedDate],
  );

  return (
    <section
      aria-label="Task and deadline calendar"
      className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs sm:p-5 [@media(orientation:landscape)_and_(max-height:500px)]:p-3.5 dark:border-slate-800 dark:bg-slate-900/70"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <CalendarIcon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Calendar
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {collapsed
                ? `Collapsed · Selected ${formatLogicalDateShort(selectedDate)}`
                : grid.title}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!collapsed && (
            <div
              role="group"
              aria-label="Calendar view mode"
              className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950"
            >
              <button
                type="button"
                onClick={() => setViewMode('month')}
                aria-pressed={viewMode === 'month'}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  viewMode === 'month'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Month
              </button>
              <button
                type="button"
                onClick={() => setViewMode('week')}
                aria-pressed={viewMode === 'week'}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  viewMode === 'week'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Week
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand calendar' : 'Collapse calendar'}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {collapsed ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                Expand
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                Collapse
              </>
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="mt-3 space-y-3">
          {/* Navigation Bar */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
              {grid.title}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => navigate(-1)}
                aria-label={
                  viewMode === 'month' ? 'Previous month' : 'Previous week'
                }
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCursorDate(todayLogicalDate);
                  onSelectDate(todayLogicalDate);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => navigate(1)}
                aria-label={viewMode === 'month' ? 'Next month' : 'Next week'}
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 7-Column Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            {WEEKDAY_LABELS.map((day) => (
              <div key={day} className="py-1">
                {day}
              </div>
            ))}
          </div>

          {/* CSS Grid Calendar Days */}
          <div
            role="grid"
            aria-label={`${grid.title} calendar grid`}
            className="grid grid-cols-7 gap-1"
          >
            {grid.cells.map((cell) => {
              const summary = tasksByDate.get(cell.date);
              const goalsOnDay = dDayGoalsByDate.get(cell.date) ?? [];
              const plansOnDay = multiDayPlans.filter(
                (p) => p.startDate <= cell.date && cell.date <= p.endDate,
              );
              const eventsOnDay = calendarEvents.filter((ev) =>
                doesCalendarEventOccurOnDate(ev, cell.date),
              );
              const isToday = cell.date === todayLogicalDate;
              const isSelected = cell.date === selectedDate;
              const allDone =
                summary !== undefined &&
                summary.total > 0 &&
                summary.completed === summary.total;

              const ariaSummaryParts = [
                formatLogicalDateShort(cell.date),
                isToday ? 'Today' : null,
                summary
                  ? `${summary.completed} of ${summary.total} tasks done`
                  : null,
                eventsOnDay.length > 0
                  ? `${eventsOnDay.length} event${eventsOnDay.length === 1 ? '' : 's'}`
                  : null,
                plansOnDay.length > 0
                  ? `${plansOnDay.length} multi-day plan${plansOnDay.length === 1 ? '' : 's'}`
                  : null,
                goalsOnDay.length > 0
                  ? `D-Day: ${goalsOnDay.map((g) => g.title).join(', ')}`
                  : null,
              ]
                .filter(Boolean)
                .join(', ');

              return (
                <button
                  key={cell.date}
                  type="button"
                  data-testid={`calendar-day-${cell.date}`}
                  aria-label={ariaSummaryParts}
                  aria-pressed={isSelected}
                  onClick={() => onSelectDate(cell.date)}
                  className={`flex min-h-[3.35rem] flex-col justify-between rounded-xl border p-1 text-left transition [@media(orientation:landscape)_and_(max-height:500px)]:min-h-[2.45rem] ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/40 dark:border-emerald-500 dark:bg-emerald-950/40'
                      : isToday
                        ? 'border-sky-400 bg-sky-50/60 dark:border-sky-600 dark:bg-sky-950/30'
                        : cell.inCurrentMonth
                          ? 'border-slate-200/80 bg-slate-50/60 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:bg-slate-800/70'
                          : 'border-transparent bg-transparent opacity-50 hover:bg-slate-100/70 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-0.5">
                    <span
                      className={`tabular-nums text-[11px] font-bold leading-none ${
                        isToday
                          ? 'rounded-md bg-sky-600 px-1 py-0.5 text-white'
                          : isSelected
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {cell.dayNumber}
                    </span>

                    {goalsOnDay.length > 0 && (
                      <Star
                        className="h-2.5 w-2.5 shrink-0 fill-amber-500 text-amber-500"
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  {/* Multi-day spans + task load */}
                  <div className="mt-1 space-y-0.5">
                    {plansOnDay.length > 0 && (
                      <div className="flex items-center gap-0.5">
                        {plansOnDay.slice(0, 2).map((plan) => (
                          <span
                            key={plan.id}
                            title={plan.title}
                            className={`h-1 flex-1 ${getPlanSpanColor(plan.priority)} ${
                              plan.startDate === cell.date
                                ? 'rounded-l-full'
                                : ''
                            } ${
                              plan.endDate === cell.date
                                ? 'rounded-r-full'
                                : ''
                            }`}
                          />
                        ))}
                      </div>
                    )}

                    {summary && summary.total > 0 && (
                      <span
                        className={`block w-fit rounded-md px-1 py-0.5 text-[9px] font-bold tabular-nums leading-none ${
                          allDone
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : summary.hasHighPending
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {summary.completed}/{summary.total}
                      </span>
                    )}

                    {eventsOnDay.length > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-500/15 px-1 py-0.5 text-[9px] font-bold tabular-nums leading-none text-sky-700 dark:text-sky-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                        {eventsOnDay.length}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-600" />
              Today
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-500" />
              Event
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-3 rounded-full bg-emerald-500" />
              Multi-day
            </span>
            <span className="inline-flex items-center gap-1">
              <Star
                className="h-2.5 w-2.5 fill-amber-500 text-amber-500"
                aria-hidden="true"
              />
              Goal
            </span>
          </div>

          {/* Selected Day Summary Strip */}
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {formatLogicalDateShort(selectedDate)}
                  {selectedDate === todayLogicalDate ? ' · Today' : ''}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedDayTasksSummary
                    ? `${selectedDayTasksSummary.completed}/${selectedDayTasksSummary.total} tasks completed`
                    : 'No tasks scheduled'}
                  {selectedDayEvents.length > 0
                    ? ` · ${selectedDayEvents.length} event${selectedDayEvents.length === 1 ? '' : 's'}`
                    : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {onAddTaskOnDate && (
                  <button
                    type="button"
                    onClick={() => onAddTaskOnDate(selectedDate)}
                    aria-label={`Add task on ${formatLogicalDateShort(selectedDate)}`}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Task
                  </button>
                )}
                {onAddEventOnDate && (
                  <button
                    type="button"
                    onClick={() => onAddEventOnDate(selectedDate)}
                    aria-label={`Add event on ${formatLogicalDateShort(selectedDate)}`}
                    className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/60"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Event
                  </button>
                )}
                {onExportDayIcs &&
                  (Boolean(selectedDayTasksSummary?.total) ||
                    selectedDayGoals.length > 0 ||
                    selectedDayEvents.length > 0) && (
                    <button
                      type="button"
                      onClick={() => onExportDayIcs(selectedDate)}
                      aria-label={`Export ${formatLogicalDateShort(selectedDate)} calendar`}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      Export Day
                    </button>
                  )}
              </div>
            </div>

            {(selectedDayGoals.length > 0 || selectedDayPlans.length > 0) && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedDayGoals.map((goal) => (
                  <span
                    key={goal.id}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200"
                  >
                    <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                    Goal: {goal.title}
                  </span>
                ))}
                {selectedDayPlans.map((plan) => (
                  <span
                    key={plan.id}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200"
                  >
                    {plan.title}
                    {plan.endDate === selectedDate ? ' (Due)' : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
