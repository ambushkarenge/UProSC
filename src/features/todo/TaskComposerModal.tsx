import { useEffect, useMemo, useState } from 'react';
import { CalendarRange, Check, ListPlus, Sparkles, X } from 'lucide-react';
import { ModalDialog } from '../../components/ModalDialog';
import { useAppStore } from '../../store/useAppStore';
import type {
  LogicalDate,
  MultiDayTaskPlan,
  TaskPriority,
  TodoTask,
} from '../../types/domain';
import {
  addDaysToLogicalDate,
  formatLogicalDateShort,
  parseLogicalDate,
} from '../../utils/date';
import { parseNumericDraft } from '../../utils/numberInput';
import {
  formatMultiDaySplitPreview,
  getInclusiveDayRange,
  isValidScheduledTime,
} from '../../utils/taskSplit';

type ComposerKind = 'single' | 'multi';

const PRIORITY_OPTIONS: ReadonlyArray<{
  id: TaskPriority;
  label: string;
  activeClass: string;
}> = [
  {
    id: 'high',
    label: 'High',
    activeClass: 'bg-rose-600 text-white shadow-xs',
  },
  {
    id: 'medium',
    label: 'Medium',
    activeClass: 'bg-amber-500 text-white shadow-xs',
  },
  {
    id: 'low',
    label: 'Low',
    activeClass: 'bg-sky-600 text-white shadow-xs',
  },
];

const UNIT_MAX = 100_000;

interface TaskComposerModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDate: LogicalDate;
  initialMode?: ComposerKind;
  editingTask?: TodoTask | null;
  editingPlan?: MultiDayTaskPlan | null;
  onSaved?: (message: string, focusDate?: LogicalDate) => void;
}

/**
 * Accessible modal for creating or editing One-Time tasks and Multi-Day task plans
 * with "Split Evenly Across Days" remainder-balanced distribution and `.ics` scheduling.
 */
export function TaskComposerModal({
  isOpen,
  onClose,
  defaultDate,
  initialMode = 'single',
  editingTask = null,
  editingPlan = null,
  onSaved,
}: TaskComposerModalProps) {
  const tasks = useAppStore((state) => state.tasks);
  const addTask = useAppStore((state) => state.addTask);
  const updateTask = useAppStore((state) => state.updateTask);
  const createMultiDayPlan = useAppStore((state) => state.createMultiDayPlan);
  const updateMultiDayPlan = useAppStore((state) => state.updateMultiDayPlan);

  const [kind, setKind] = useState<ComposerKind>(initialMode);
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState<LogicalDate>(defaultDate);
  const [startDate, setStartDate] = useState<LogicalDate>(defaultDate);
  const [endDate, setEndDate] = useState<LogicalDate>(() =>
    addDaysToLogicalDate(defaultDate, 4),
  );
  const [splitEvenly, setSplitEvenly] = useState(true);
  const [unitsDraft, setUnitsDraft] = useState('');
  const [unitLabel, setUnitLabel] = useState('pages');
  const [scheduledTime, setScheduledTime] = useState('');

  const [titleError, setTitleError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [unitsError, setUnitsError] = useState<string | null>(null);
  const [timeError, setTimeError] = useState<string | null>(null);

  const isEditingTask = Boolean(editingTask);
  const isEditingPlan = Boolean(editingPlan);
  const isEditing = isEditingTask || isEditingPlan;

  useEffect(() => {
    if (!isOpen) return;

    setTitleError(null);
    setDateError(null);
    setUnitsError(null);
    setTimeError(null);

    if (editingTask) {
      setKind('single');
      setTitle(editingTask.title);
      setPriority(editingTask.priority);
      setDueDate(editingTask.logicalDate);
      setUnitsDraft(
        editingTask.unitTarget !== undefined
          ? String(editingTask.unitTarget)
          : '',
      );
      setUnitLabel(editingTask.unitLabel ?? 'pages');
      setScheduledTime(editingTask.scheduledTime ?? '');
      return;
    }

    if (editingPlan) {
      const existingLinkedTime =
        tasks.find(
          (t) => t.parentMultiDayId === editingPlan.id && t.scheduledTime,
        )?.scheduledTime ?? '';
      setKind('multi');
      setTitle(editingPlan.title);
      setPriority(editingPlan.priority);
      setStartDate(editingPlan.startDate);
      setEndDate(editingPlan.endDate);
      setSplitEvenly(editingPlan.splitEvenly);
      setUnitsDraft(
        editingPlan.totalUnits !== undefined
          ? String(editingPlan.totalUnits)
          : '',
      );
      setUnitLabel(editingPlan.unitLabel ?? 'pages');
      setScheduledTime(existingLinkedTime);
      return;
    }

    setKind(initialMode);
    setTitle('');
    setPriority('medium');
    setDueDate(defaultDate);
    setStartDate(defaultDate);
    setEndDate(addDaysToLogicalDate(defaultDate, 4));
    setSplitEvenly(true);
    setUnitsDraft('');
    setUnitLabel('pages');
    setScheduledTime('');
  }, [isOpen, editingTask, editingPlan, initialMode, defaultDate, tasks]);

  const validateOptionalUnits = (
    draft: string,
  ): { ok: true; value: number | undefined } | { ok: false; error: string } => {
    const trimmed = draft.trim();
    if (!trimmed) {
      return { ok: true, value: undefined };
    }
    return parseNumericDraft(trimmed, {
      min: 1,
      max: UNIT_MAX,
      integer: true,
      rangeError: `Enter a whole number from 1 to ${UNIT_MAX.toLocaleString()}.`,
    });
  };

  const parsedUnitsForPreview = useMemo(() => {
    const check = validateOptionalUnits(unitsDraft);
    return check.ok ? check.value : undefined;
  }, [unitsDraft]);

  const multiPreview = useMemo(() => {
    if (kind !== 'multi') return null;
    return formatMultiDaySplitPreview({
      startDate,
      endDate,
      splitEvenly,
      totalUnits: parsedUnitsForPreview,
      unitLabel,
    });
  }, [kind, startDate, endDate, splitEvenly, parsedUnitsForPreview, unitLabel]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const unitsCheck = validateOptionalUnits(unitsDraft);
    const trimmedTime = scheduledTime.trim();
    const timeValid = isValidScheduledTime(trimmedTime);

    setTitleError(trimmedTitle ? null : 'Enter a task title.');
    setUnitsError(unitsCheck.ok ? null : unitsCheck.error);
    setTimeError(timeValid ? null : 'Enter a valid 24-hour time (HH:mm).');

    if (kind === 'single') {
      let validDue = false;
      try {
        parseLogicalDate(dueDate);
        validDue = true;
      } catch {
        validDue = false;
      }
      setDateError(validDue ? null : 'Choose a valid due date.');

      if (!trimmedTitle || !validDue || !unitsCheck.ok || !timeValid) {
        return;
      }

      if (editingTask) {
        updateTask(editingTask.id, {
          title: trimmedTitle,
          logicalDate: dueDate,
          priority,
          unitTarget: unitsCheck.value,
          unitLabel: unitsCheck.value !== undefined ? unitLabel : undefined,
          scheduledTime: trimmedTime || undefined,
        });
        onSaved?.(`Updated "${trimmedTitle}".`, dueDate);
      } else {
        addTask({
          title: trimmedTitle,
          logicalDate: dueDate,
          priority,
          unitTarget: unitsCheck.value,
          unitLabel:
            unitsCheck.value !== undefined
              ? unitLabel.trim() || 'units'
              : undefined,
          scheduledTime: trimmedTime || undefined,
        });
        onSaved?.(
          `Added "${trimmedTitle}" for ${formatLogicalDateShort(dueDate)}.`,
          dueDate,
        );
      }

      onClose();
      return;
    }

    // Multi-Day Plan validation & creation/update
    let rangeValid = false;
    let rangeErr: string | null = null;
    try {
      getInclusiveDayRange(startDate, endDate);
      rangeValid = true;
    } catch (error) {
      rangeValid = false;
      rangeErr =
        error instanceof Error ? error.message : 'Choose a valid date range.';
    }
    setDateError(rangeErr);

    if (!trimmedTitle || !rangeValid || !unitsCheck.ok || !timeValid) {
      return;
    }

    const planInput = {
      title: trimmedTitle,
      startDate,
      endDate,
      priority,
      splitEvenly,
      totalUnits: unitsCheck.value,
      unitLabel: unitsCheck.value !== undefined ? unitLabel : undefined,
      scheduledTime: trimmedTime || undefined,
    };

    if (editingPlan) {
      const updated = updateMultiDayPlan(editingPlan.id, planInput);
      if (updated) {
        onSaved?.(
          `Updated multi-day plan "${trimmedTitle}" (${updated.tasks.length} task${updated.tasks.length === 1 ? '' : 's'}).`,
          splitEvenly ? startDate : endDate,
        );
      }
    } else {
      const created = createMultiDayPlan(planInput);
      onSaved?.(
        splitEvenly
          ? `Created "${trimmedTitle}" split across ${created.tasks.length} day${created.tasks.length === 1 ? '' : 's'}.`
          : `Created multi-day plan "${trimmedTitle}" due ${formatLogicalDateShort(endDate)}.`,
        splitEvenly ? startDate : endDate,
      );
    }

    onClose();
  };

  const modalTitle = isEditingTask
    ? 'Edit Task'
    : isEditingPlan
      ? 'Edit Multi-Day Plan'
      : kind === 'multi'
        ? 'New Multi-Day Plan'
        : 'New Task';

  const modalSubtitle =
    kind === 'multi'
      ? 'Auto-split workloads evenly across days or set a multi-day deadline'
      : 'Anchored to your 5:00 AM logical study day and Ring 2';

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel={modalTitle}
      title={modalTitle}
      subtitle={modalSubtitle}
      icon={
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          {kind === 'multi' ? (
            <CalendarRange className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ListPlus className="h-4 w-4" aria-hidden="true" />
          )}
        </span>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
        {!isEditing && (
          <div
            role="group"
            aria-label="Task schedule type"
            className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950"
          >
            <button
              type="button"
              onClick={() => {
                setKind('single');
                setDateError(null);
              }}
              aria-pressed={kind === 'single'}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                kind === 'single'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              One-Time Task
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('multi');
                setDateError(null);
              }}
              aria-pressed={kind === 'multi'}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                kind === 'multi'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Multi-Day Split
            </button>
          </div>
        )}

        {/* Title */}
        <label className="block">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Task Title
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
                setTitleError('Enter a task title.');
              }
            }}
            placeholder={
              kind === 'multi'
                ? 'e.g. Finish Biology Chapters 1–5'
                : 'e.g. Solve 25 Electrostatics Problems'
            }
            maxLength={100}
            aria-invalid={Boolean(titleError)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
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

        {/* Priority */}
        <div>
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Priority
          </span>
          <div
            role="group"
            aria-label="Task priority"
            className="mt-1 grid grid-cols-3 gap-2"
          >
            {PRIORITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPriority(opt.id)}
                aria-pressed={priority === opt.id}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  priority === opt.id
                    ? opt.activeClass
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Date(s) */}
        {kind === 'single' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Due Study Day
              </span>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  if (dateError && e.target.value) setDateError(null);
                }}
                aria-invalid={Boolean(dateError)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Time (optional, for .ics)
              </span>
              <input
                type="time"
                value={scheduledTime}
                onChange={(e) => {
                  setScheduledTime(e.target.value);
                  if (timeError) setTimeError(null);
                }}
                aria-invalid={Boolean(timeError)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Start Date
                </span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setDateError(null);
                  }}
                  aria-invalid={Boolean(dateError)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  End / Deadline Date
                </span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setDateError(null);
                  }}
                  aria-invalid={Boolean(dateError)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </label>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/70">
              <div>
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Split Evenly Across Days
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  {splitEvenly
                    ? 'Creates one balanced task slice per day for Ring 2'
                    : 'Tracks a multi-day span on the calendar with 1 deadline task'}
                </span>
              </div>
              <input
                type="checkbox"
                checked={splitEvenly}
                onChange={(e) => setSplitEvenly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
            </label>
          </div>
        )}

        {dateError && (
          <p
            role="alert"
            className="text-[11px] font-medium text-rose-600 dark:text-rose-400"
          >
            {dateError}
          </p>
        )}

        {timeError && (
          <p
            role="alert"
            className="text-[11px] font-medium text-rose-600 dark:text-rose-400"
          >
            {timeError}
          </p>
        )}

        {/* Units + Optional Time for Multi-Day */}
        <div
          className={`grid gap-3 ${kind === 'multi' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}
        >
          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {kind === 'multi'
                ? 'Total Units (optional)'
                : 'Target Amount (optional)'}
            </span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={UNIT_MAX}
              value={unitsDraft}
              onChange={(e) => {
                const nextVal = e.target.value;
                setUnitsDraft(nextVal);
                if (unitsError && validateOptionalUnits(nextVal).ok) {
                  setUnitsError(null);
                }
              }}
              onBlur={() => {
                const check = validateOptionalUnits(unitsDraft);
                setUnitsError(check.ok ? null : check.error);
              }}
              placeholder={kind === 'multi' ? 'e.g. 100' : 'e.g. 20'}
              aria-invalid={Boolean(unitsError)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Unit Label
            </span>
            <input
              type="text"
              value={unitLabel}
              onChange={(e) => setUnitLabel(e.target.value)}
              placeholder="pages, problems..."
              maxLength={24}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          {kind === 'multi' && (
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Time (optional)
              </span>
              <input
                type="time"
                value={scheduledTime}
                onChange={(e) => {
                  setScheduledTime(e.target.value);
                  if (timeError) setTimeError(null);
                }}
                aria-invalid={Boolean(timeError)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          )}
        </div>

        {unitsError && (
          <p
            role="alert"
            className="text-[11px] font-medium text-rose-600 dark:text-rose-400"
          >
            {unitsError}
          </p>
        )}

        {/* Live Multi-Day Split Preview */}
        {kind === 'multi' && multiPreview && (
          <div
            data-testid="multiday-split-preview"
            className={`flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${
              multiPreview.valid
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200'
            }`}
          >
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {multiPreview.valid ? multiPreview.summaryText : multiPreview.error}
            </span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Cancel
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-500"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {isEditing
              ? 'Save Changes'
              : kind === 'multi'
                ? 'Create Plan'
                : 'Add Task'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
