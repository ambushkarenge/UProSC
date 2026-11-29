import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Clock, Dumbbell, Moon, Sparkles } from 'lucide-react';
import { ModalDialog } from '../../components/ModalDialog';
import { useAppStore } from '../../store/useAppStore';
import type { ActivityCategory, StudySession } from '../../types/domain';
import {
  formatDateTimeLocalValue,
  formatDurationCompact,
  getLogicalStudyDate,
  parseDateTimeLocalValue,
} from '../../utils/date';
import {
  MAX_MANUAL_LOG_DURATION_MS,
  validateLogTimeRange,
} from '../../utils/sessionValidation';
import { SUBJECT_COLOR_OPTIONS } from './subjectColors';

type ManualEntryKind = 'study' | ActivityCategory;

const ENTRY_TYPE_OPTIONS: ReadonlyArray<{
  id: ManualEntryKind;
  label: string;
  defaultColor: string;
}> = [
  { id: 'study', label: 'Study', defaultColor: '#f43f5e' },
  { id: 'sleep', label: 'Sleep', defaultColor: '#6366f1' },
  { id: 'gym', label: 'Gym', defaultColor: '#10b981' },
  { id: 'other', label: 'Other', defaultColor: '#f59e0b' },
];

interface ManualLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultSubjectId: string | null;
  editingSession?: StudySession | null;
  onLogged?: (message: string) => void;
}

/**
 * Modal for logging new manual entries or editing existing Manual/Timer logs
 * (`Study`, `Sleep`, `Gym`, `Other`), validating against future times,
 * reversed bounds, and overlaps with other logs before committing 5:00 AM splits.
 */
export function ManualLogModal({
  isOpen,
  onClose,
  defaultSubjectId,
  editingSession = null,
  onLogged,
}: ManualLogModalProps) {
  const subjects = useAppStore((state) => state.subjects);
  const sessions = useAppStore((state) => state.sessions);
  const createManualLogEntry = useAppStore(
    (state) => state.createManualLogEntry,
  );
  const updateStudySession = useAppStore((state) => state.updateStudySession);

  const activeSubjects = useMemo(
    () => subjects.filter((s) => !s.archived),
    [subjects],
  );

  const [entryKind, setEntryKind] = useState<ManualEntryKind>('study');
  const [subjectId, setSubjectId] = useState<string>(
    defaultSubjectId ?? 'unassigned',
  );
  const [customLabel, setCustomLabel] = useState('');
  const [customColor, setCustomColor] = useState('#f59e0b');
  const [startValue, setStartValue] = useState('');
  const [endValue, setEndValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const isEditing = Boolean(editingSession);

  // Preserve an archived or deleted subject option when editing historical sessions
  const extraSubjectOption = useMemo(() => {
    if (
      !editingSession ||
      editingSession.activityType === 'activity' ||
      !editingSession.subjectId ||
      editingSession.subjectId === 'unassigned'
    ) {
      return null;
    }
    if (activeSubjects.some((s) => s.id === editingSession.subjectId)) {
      return null;
    }
    const archivedMatch = subjects.find(
      (s) => s.id === editingSession.subjectId,
    );
    return {
      id: editingSession.subjectId,
      name:
        archivedMatch?.name ??
        editingSession.subjectName ??
        'Archived / Deleted Subject',
    };
  }, [activeSubjects, editingSession, subjects]);

  useEffect(() => {
    if (!isOpen) return;

    if (editingSession) {
      const isActivity = editingSession.activityType === 'activity';
      setEntryKind(
        isActivity ? (editingSession.activityCategory ?? 'other') : 'study',
      );
      setSubjectId(
        !isActivity ? editingSession.subjectId || 'unassigned' : 'unassigned',
      );
      setCustomLabel(
        isActivity && editingSession.activityCategory === 'other'
          ? (editingSession.activityLabel ?? '')
          : '',
      );
      setCustomColor(
        isActivity && editingSession.activityColor
          ? editingSession.activityColor
          : '#f59e0b',
      );
      setStartValue(formatDateTimeLocalValue(editingSession.startTime));
      setEndValue(formatDateTimeLocalValue(editingSession.endTime));
      setError(null);
      return;
    }

    const now = Date.now();
    const roundedEnd = Math.floor(now / 60_000) * 60_000;
    const defaultStart = roundedEnd - 60 * 60_000;
    setEntryKind('study');
    const preferred =
      defaultSubjectId &&
      activeSubjects.some((subject) => subject.id === defaultSubjectId)
        ? defaultSubjectId
        : 'unassigned';
    setSubjectId(preferred);
    setCustomLabel('');
    setCustomColor('#f59e0b');
    setStartValue(formatDateTimeLocalValue(defaultStart));
    setEndValue(formatDateTimeLocalValue(roundedEnd));
    setError(null);
  }, [isOpen, editingSession, defaultSubjectId, activeSubjects]);

  const parsedStart = parseDateTimeLocalValue(startValue);
  const parsedEnd = parseDateTimeLocalValue(endValue);
  const previewValid =
    parsedStart !== null &&
    parsedEnd !== null &&
    parsedEnd > parsedStart &&
    parsedEnd - parsedStart <= MAX_MANUAL_LOG_DURATION_MS;

  const previewDurationSeconds = previewValid
    ? Math.round((parsedEnd - parsedStart) / 1000)
    : 0;
  const crossesRollover =
    previewValid &&
    getLogicalStudyDate(parsedStart) !== getLogicalStudyDate(parsedEnd - 1);

  const renderKindIcon = (kind: ManualEntryKind) => {
    switch (kind) {
      case 'study':
        return <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />;
      case 'sleep':
        return <Moon className="h-3.5 w-3.5" aria-hidden="true" />;
      case 'gym':
        return <Dumbbell className="h-3.5 w-3.5" aria-hidden="true" />;
      case 'other':
        return <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />;
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const startMs = parseDateTimeLocalValue(startValue);
    const endMs = parseDateTimeLocalValue(endValue);

    if (startMs === null || endMs === null) {
      setError('Enter valid start and end date-time values.');
      return;
    }

    const nowMs = Date.now();
    const validation = validateLogTimeRange({
      startTime: startMs,
      endTime: endMs,
      nowMs,
      existingSessions: sessions,
      subjects,
      excludeSessionId: editingSession?.id,
    });
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    if (entryKind !== 'study' && entryKind === 'other' && !customLabel.trim()) {
      setError('Enter a label for this activity.');
      return;
    }

    const payload =
      entryKind === 'study'
        ? {
            activityType: 'study' as const,
            subjectId: subjectId || 'unassigned',
            startTime: startMs,
            endTime: endMs,
          }
        : {
            activityType: 'activity' as const,
            activityCategory: entryKind,
            activityLabel:
              entryKind === 'sleep'
                ? 'Sleep'
                : entryKind === 'gym'
                  ? 'Gym'
                  : customLabel.trim(),
            activityColor:
              entryKind === 'sleep'
                ? '#6366f1'
                : entryKind === 'gym'
                  ? '#10b981'
                  : customColor,
            startTime: startMs,
            endTime: endMs,
          };

    const result = editingSession
      ? updateStudySession(editingSession.id, payload, nowMs)
      : createManualLogEntry(payload, nowMs);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    const totalSeconds = result.sessions.reduce(
      (sum, s) => sum + s.durationSeconds,
      0,
    );
    if (payload.activityType === 'study') {
      const subjName =
        activeSubjects.find((s) => s.id === payload.subjectId)?.name ??
        extraSubjectOption?.name ??
        'General Focus';
      onLogged?.(
        `${editingSession ? 'Updated' : 'Logged'} ${formatDurationCompact(totalSeconds)} study session (${subjName}).`,
      );
    } else {
      onLogged?.(
        `${editingSession ? 'Updated' : 'Logged'} ${formatDurationCompact(totalSeconds)} Day-Audit block (${payload.activityLabel}).`,
      );
    }
    onClose();
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel={isEditing ? 'Edit log entry' : 'Manual log entry'}
      title={isEditing ? 'Edit Log Entry' : 'Manual Log & Day Audit'}
      subtitle={
        isEditing
          ? 'Adjust time or category (checked against current time & overlaps)'
          : 'Backfill study time or log Sleep, Gym & Other blocks (5:00 AM split)'
      }
      icon={
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
          <Clock className="h-4 w-4" aria-hidden="true" />
        </span>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Entry Type Selector */}
        <div>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Activity Type
          </span>
          <div
            role="radiogroup"
            aria-label="Manual entry type"
            className="mt-1.5 grid grid-cols-4 gap-1.5"
          >
            {ENTRY_TYPE_OPTIONS.map((opt) => {
              const selected = entryKind === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setEntryKind(opt.id);
                    setError(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-semibold transition ${
                    selected
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {renderKindIcon(opt.id)}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Conditional Fields: Study Subject OR Other Custom Label/Color */}
        {entryKind === 'study' ? (
          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Subject
            </span>
            <select
              aria-label="Study subject"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="unassigned">General Focus</option>
              {extraSubjectOption && (
                <option value={extraSubjectOption.id}>
                  {extraSubjectOption.name}
                </option>
              )}
              {activeSubjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="space-y-3">
            <p className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-[11px] leading-relaxed text-indigo-900 dark:border-indigo-900/70 dark:bg-indigo-950/30 dark:text-indigo-200">
              Day-Audit blocks appear on your 5:00 AM – 5:00 AM timeline and
              breakdown, and are strictly excluded from Ring 1, Study Goals,
              D-Day hours, and Study Streaks.
            </p>

            {entryKind === 'other' && (
              <div className="space-y-2.5">
                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Activity Label
                  </span>
                  <input
                    type="text"
                    value={customLabel}
                    onChange={(e) => {
                      setCustomLabel(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="e.g. Commute, Meals, Nap"
                    maxLength={40}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>

                <div>
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Color
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Activity color"
                    className="mt-1.5 flex flex-wrap items-center gap-1.5"
                  >
                    {SUBJECT_COLOR_OPTIONS.map((option) => {
                      const selected = customColor === option.hex;
                      return (
                        <button
                          key={option.hex}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={`Activity color ${option.name}`}
                          onClick={() => setCustomColor(option.hex)}
                          className={`flex h-6 w-6 items-center justify-center rounded-full transition ${
                            selected
                              ? 'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900'
                              : 'opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: option.hex }}
                        >
                          {selected && (
                            <Check
                              className="h-3.5 w-3.5 text-white"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Start & End Local Date-Times */}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Start Time
            </span>
            <input
              type="datetime-local"
              step={1}
              value={startValue}
              onChange={(e) => {
                setStartValue(e.target.value);
                if (error) setError(null);
              }}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              End Time
            </span>
            <input
              type="datetime-local"
              step={1}
              value={endValue}
              onChange={(e) => {
                setEndValue(e.target.value);
                if (error) setError(null);
              }}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        </div>

        {/* Live Duration / 5:00 AM Rollover Preview */}
        {previewValid && (
          <p className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
            Duration: <strong>{formatDurationCompact(previewDurationSeconds)}</strong>
            {crossesRollover
              ? ` · Crosses 5:00 AM — splits cleanly across ${getLogicalStudyDate(parsedStart)} and ${getLogicalStudyDate(parsedEnd - 1)}`
              : ` · Logical day ${getLogicalStudyDate(parsedStart)}`}
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {isEditing ? 'Save Changes' : 'Save Entry'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
