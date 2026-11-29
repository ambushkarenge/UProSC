import { useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  Pencil,
  Plus,
  Star,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type { DDayGoal, LogicalDate } from '../../types/domain';
import { addDaysToLogicalDate, formatLogicalDateShort } from '../../utils/date';
import { computeDDayProgress } from '../../utils/focusAnalytics';
import { parseNumericDraft } from '../../utils/numberInput';

interface DDayTrackerProps {
  logicalDate: LogicalDate;
  nowMs: number;
  embedded?: boolean;
}

interface GoalFormValues {
  title: string;
  targetDate: LogicalDate;
  targetStudyHours: number;
  isMain: boolean;
}

const HOURS_MIN = 0;
const HOURS_MAX = 5000;
const HOURS_RANGE_ERROR =
  'Enter 0–5000 hours (use 0 for a date-only milestone).';

function DDayGoalForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: GoalFormValues;
  submitLabel: string;
  onSubmit: (values: GoalFormValues) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial.title);
  const [targetDate, setTargetDate] = useState(initial.targetDate);
  const [targetHoursDraft, setTargetHoursDraft] = useState(
    String(initial.targetStudyHours),
  );
  const [isMain, setIsMain] = useState(initial.isMain);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [hoursError, setHoursError] = useState<string | null>(null);

  const validateHours = (draft: string) =>
    parseNumericDraft(draft, {
      min: HOURS_MIN,
      max: HOURS_MAX,
      integer: true,
      rangeError: HOURS_RANGE_ERROR,
    });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = title.trim();
    const hoursCheck = validateHours(targetHoursDraft);

    setTitleError(trimmed ? null : 'Enter a milestone or exam title.');
    setDateError(targetDate ? null : 'Choose a target date.');
    setHoursError(hoursCheck.ok ? null : hoursCheck.error);

    if (!trimmed || !targetDate || !hoursCheck.ok) {
      return;
    }

    onSubmit({
      title: trimmed,
      targetDate,
      targetStudyHours: hoursCheck.value,
      isMain,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/70"
    >
      <div className="space-y-2.5">
        <label className="block">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Milestone / Exam Title
          </span>
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (titleError && e.target.value.trim()) {
                setTitleError(null);
              }
            }}
            onBlur={() => {
              if (!title.trim()) {
                setTitleError('Enter a milestone or exam title.');
              }
            }}
            placeholder="e.g. Finals Week"
            maxLength={60}
            aria-invalid={Boolean(titleError)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          {titleError && (
            <span
              role="alert"
              className="mt-1 block text-[11px] font-medium text-rose-600 dark:text-rose-400"
            >
              {titleError}
            </span>
          )}
        </label>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Target Date
            </span>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => {
                setTargetDate(e.target.value);
                if (dateError && e.target.value) {
                  setDateError(null);
                }
              }}
              aria-invalid={Boolean(dateError)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            {dateError && (
              <span
                role="alert"
                className="mt-1 block text-[11px] font-medium text-rose-600 dark:text-rose-400"
              >
                {dateError}
              </span>
            )}
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Target Study Hours (0 = date-only)
            </span>
            <input
              type="number"
              inputMode="numeric"
              min={HOURS_MIN}
              max={HOURS_MAX}
              value={targetHoursDraft}
              onChange={(e) => {
                const nextVal = e.target.value;
                setTargetHoursDraft(nextVal);
                if (hoursError && validateHours(nextVal).ok) {
                  setHoursError(null);
                }
              }}
              onBlur={() => {
                const check = validateHours(targetHoursDraft);
                setHoursError(check.ok ? null : check.error);
              }}
              aria-invalid={Boolean(hoursError)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            {hoursError && (
              <span
                role="alert"
                className="mt-1 block text-[11px] font-medium text-rose-600 dark:text-rose-400"
              >
                {hoursError}
              </span>
            )}
          </label>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
          <input
            type="checkbox"
            checked={isMain}
            onChange={(e) => setIsMain(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-amber-500 focus:ring-amber-500"
          />
          <span>Set as Main D-Day (Primary Goal)</span>
        </label>
      </div>

      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Cancel
        </button>
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

/**
 * Multi-goal D-Day countdown & study-hour tracker supporting a single designated
 * Main D-Day (Primary Goal), cumulative study targets, and date-only milestones (`0h`).
 */
export function DDayTracker({
  logicalDate,
  nowMs,
  embedded = false,
}: DDayTrackerProps) {
  const dDayGoals = useAppStore((state) => state.dDayGoals);
  const addDDayGoal = useAppStore((state) => state.addDDayGoal);
  const updateDDayGoal = useAppStore((state) => state.updateDDayGoal);
  const setMainDDayGoal = useAppStore((state) => state.setMainDDayGoal);
  const deleteDDayGoal = useAppStore((state) => state.deleteDDayGoal);
  const sessions = useAppStore((state) => state.sessions);
  const activeTimer = useAppStore((state) => state.activeTimer);

  const [isAdding, setIsAdding] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);

  const goalProgressList = useMemo(() => {
    return dDayGoals
      .slice()
      .sort((a, b) => {
        const aMain = a.isMain ? 0 : 1;
        const bMain = b.isMain ? 0 : 1;
        if (aMain !== bMain) return aMain - bMain;
        return a.targetDate.localeCompare(b.targetDate);
      })
      .map((goal) =>
        computeDDayProgress({
          logicalDate,
          dDayGoal: goal,
          sessions,
          activeTimer,
          nowMs,
        }),
      );
  }, [activeTimer, dDayGoals, logicalDate, nowMs, sessions]);

  const handleCreate = (values: GoalFormValues) => {
    addDDayGoal(values);
    setIsAdding(false);
  };

  const handleUpdate = (goal: DDayGoal, values: GoalFormValues) => {
    updateDDayGoal(goal.id, values);
    setEditingGoalId(null);
  };

  const containerClass = embedded
    ? ''
    : 'rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/70';

  return (
    <section aria-labelledby="dday-heading" className={containerClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!embedded ? (
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="dday-heading"
                className="text-sm font-bold text-slate-900 dark:text-white"
              >
                D-Day Goals
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Countdown milestones &amp; cumulative study targets
              </p>
            </div>
          </div>
        ) : (
          <p
            id="dday-heading"
            className="text-xs text-slate-500 dark:text-slate-400"
          >
            Star one goal as your Main D-Day, or use 0h for date-only milestones.
          </p>
        )}

        <button
          type="button"
          onClick={() => {
            setEditingGoalId(null);
            setIsAdding((open) => !open);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Add Goal
        </button>
      </div>

      {isAdding && (
        <DDayGoalForm
          initial={{
            title: '',
            targetDate: addDaysToLogicalDate(logicalDate, 30),
            targetStudyHours: 100,
            isMain: dDayGoals.length === 0,
          }}
          submitLabel="Save Goal"
          onSubmit={handleCreate}
          onCancel={() => setIsAdding(false)}
        />
      )}

      {goalProgressList.length === 0 ? (
        <p className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-3.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
          Add an exam or milestone date with optional cumulative study hours (or
          set <strong>0 hours</strong> for a date-only countdown).
        </p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {goalProgressList.map((progress) => {
            const { goal } = progress;
            const isEditing = editingGoalId === goal.id;
            const isMain = Boolean(goal.isMain);

            return (
              <li
                key={goal.id}
                data-testid={`dday-card-${goal.id}`}
                className={`rounded-2xl border p-4 transition ${
                  isMain
                    ? 'border-amber-300 bg-amber-50/40 dark:border-amber-700/80 dark:bg-amber-950/20'
                    : 'border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        data-testid={`dday-badge-${goal.id}`}
                        className={`tabular-nums rounded-xl px-2.5 py-1 text-xs font-extrabold tracking-tight ${
                          progress.isCompleted
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : progress.daysRemaining <= 3
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {progress.badgeText}
                      </span>
                      <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {goal.title}
                      </span>
                      {isMain && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                          <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                          Main D-Day
                        </span>
                      )}
                      {!progress.hasStudyTarget && (
                        <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          Date Milestone
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Target {formatLogicalDateShort(goal.targetDate)} (
                      {goal.targetDate})
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {progress.hasStudyTarget && (
                      <div className="text-right">
                        <span className="tabular-nums text-base font-extrabold text-slate-900 dark:text-white">
                          {progress.percentage}%
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          of {goal.targetStudyHours}h
                        </p>
                      </div>
                    )}

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setMainDDayGoal(isMain ? null : goal.id)}
                        aria-label={
                          isMain
                            ? `Unset ${goal.title} as main D-Day`
                            : `Set ${goal.title} as main D-Day`
                        }
                        aria-pressed={isMain}
                        title={isMain ? 'Main D-Day goal' : 'Set as Main D-Day'}
                        className={`rounded-lg p-1.5 transition ${
                          isMain
                            ? 'bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 dark:text-amber-300'
                            : 'text-slate-400 hover:bg-slate-200/70 hover:text-amber-600 dark:hover:bg-slate-800 dark:hover:text-amber-300'
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${isMain ? 'fill-current' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAdding(false);
                          setEditingGoalId(isEditing ? null : goal.id);
                        }}
                        aria-label={`Edit ${goal.title}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteDDayGoal(goal.id)}
                        aria-label={`Delete ${goal.title}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                {progress.hasStudyTarget && (
                  <>
                    <div
                      role="progressbar"
                      aria-label={`${goal.title} cumulative study hours progress`}
                      aria-valuenow={Math.min(100, progress.percentage)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                    >
                      <div
                        className={`h-full rounded-full transition-[width] duration-300 ${
                          progress.isCompleted ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                        style={{
                          width: `${Math.round(progress.clampedRatio * 100)}%`,
                        }}
                      />
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="tabular-nums font-medium text-slate-700 dark:text-slate-300">
                        {progress.loggedHours.toFixed(1)}h logged ·{' '}
                        {progress.remainingHours.toFixed(1)}h left
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                        <Target className="h-3.5 w-3.5" aria-hidden="true" />
                        {progress.isCompleted
                          ? 'Target hours achieved!'
                          : progress.daysRemaining > 0
                            ? `Need ${progress.requiredDailyHours.toFixed(1)}h/day`
                            : `${progress.remainingHours.toFixed(1)}h remaining`}
                      </span>
                    </div>
                  </>
                )}

                {isEditing && (
                  <DDayGoalForm
                    initial={{
                      title: goal.title,
                      targetDate: goal.targetDate,
                      targetStudyHours: goal.targetStudyHours,
                      isMain: Boolean(goal.isMain),
                    }}
                    submitLabel="Save Changes"
                    onSubmit={(values) => handleUpdate(goal, values)}
                    onCancel={() => setEditingGoalId(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
