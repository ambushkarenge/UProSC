import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  Clock,
  Headphones,
  Hourglass,
  Maximize2,
  Sparkles,
  Star,
  Timer as TimerIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ModalDialog } from '../../components/ModalDialog';
import {
  COUNTDOWN_PRESET_MINUTES,
  MAX_COUNTDOWN_MINUTES,
  MIN_COUNTDOWN_MINUTES,
  useTimestampTimer,
} from '../../hooks/useTimestampTimer';
import { useAppStore } from '../../store/useAppStore';
import { useAmbientAudioState } from '../../subapps/ambient-audio/ambientAudioEngine';
import type { StudySession } from '../../types/domain';
import {
  formatDurationCompact,
  getLogicalStudyDate,
} from '../../utils/date';
import { computeDDayProgress } from '../../utils/focusAnalytics';
import { parseNumericDraft } from '../../utils/numberInput';
import {
  calculateDailyProductivity,
  getActiveTimerSecondsForLogicalDate,
} from '../../utils/score';
import { BehavioralCompanion } from './BehavioralCompanion';
import { DDayTracker } from './DDayTracker';
import { FocusAnalytics } from './FocusAnalytics';
import { FullScreenClock } from './FullScreenClock';
import { ManualLogModal } from './ManualLogModal';
import { SubjectManager } from './SubjectManager';
import {
  DiscardedTimerBanner,
  TimerTransportControls,
} from './TimerTransportControls';

const AmbientAudioSubApp = lazy(
  () => import('../../subapps/ambient-audio/AmbientAudioSubApp'),
);

const COUNTDOWN_RANGE_ERROR = `Enter ${MIN_COUNTDOWN_MINUTES}–${MAX_COUNTDOWN_MINUTES} minutes.`;

/**
 * Tab 1 (Timer-First Main Screen):
 * Focus Timer, Subject Quick-Start & Manager, Behavioral Companion, Full-Screen Wake Lock Clock,
 * plus non-interrupting modal triggers for Goals, Analytics / Day Audit, and Manual Log.
 */
export function TimerTab() {
  const subjects = useAppStore((state) => state.subjects);
  const sessions = useAppStore((state) => state.sessions);
  const tasks = useAppStore((state) => state.tasks);
  const habits = useAppStore((state) => state.habits);
  const dDayGoals = useAppStore((state) => state.dDayGoals);
  const lastSelectedSubjectId = useAppStore(
    (state) => state.lastSelectedSubjectId,
  );
  const dailyStudyGoalMinutes = useAppStore(
    (state) => state.dailyStudyGoalMinutes,
  );
  const soundEnabled = useAppStore((state) => state.soundEnabled);
  const setSoundEnabled = useAppStore((state) => state.setSoundEnabled);

  const timer = useTimestampTimer();
  const ambientAudio = useAmbientAudioState();
  const [fullScreenOpen, setFullScreenOpen] = useState(false);
  const [soundsModalOpen, setSoundsModalOpen] = useState(false);
  const [goalsModalOpen, setGoalsModalOpen] = useState(false);
  const [analyticsModalOpen, setAnalyticsModalOpen] = useState(false);
  const [manualLogOpen, setManualLogOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<StudySession | null>(
    null,
  );
  const [returnToAnalytics, setReturnToAnalytics] = useState(false);
  const [manualLogBanner, setManualLogBanner] = useState<string | null>(null);

  const {
    activeTimer,
    nowMs,
    formattedClock,
    countdownMinutes,
    progressRatio,
    completionNotice,
  } = timer;

  const [countdownDraft, setCountdownDraft] = useState(() =>
    String(countdownMinutes),
  );
  const [countdownError, setCountdownError] = useState<string | null>(null);

  useEffect(() => {
    setCountdownDraft(String(countdownMinutes));
    setCountdownError(null);
  }, [countdownMinutes]);

  const logicalDate = getLogicalStudyDate(nowMs);
  const activeSubjects = useMemo(
    () => subjects.filter((subject) => !subject.archived),
    [subjects],
  );
  const activeSubject = useMemo(
    () =>
      subjects.find((subject) => subject.id === activeTimer.subjectId) ?? null,
    [activeTimer.subjectId, subjects],
  );

  const liveSecondsToday = useMemo(
    () => getActiveTimerSecondsForLogicalDate(activeTimer, logicalDate, nowMs),
    [activeTimer, logicalDate, nowMs],
  );

  const dailyProductivity = useMemo(
    () =>
      calculateDailyProductivity({
        logicalDate,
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
      logicalDate,
      nowMs,
      sessions,
      tasks,
    ],
  );

  const featuredDDayGoal = useMemo(() => {
    if (dDayGoals.length === 0) return null;
    const mainGoal = dDayGoals.find((g) => g.isMain);
    const chosen =
      mainGoal ??
      dDayGoals
        .slice()
        .sort((a, b) => a.targetDate.localeCompare(b.targetDate))[0];
    const progress = computeDDayProgress({
      logicalDate,
      dDayGoal: chosen,
      sessions,
      activeTimer,
      nowMs,
    });
    return {
      badgeText: progress.badgeText,
      isMain: Boolean(chosen.isMain),
    };
  }, [activeTimer, dDayGoals, logicalDate, nowMs, sessions]);

  const isIdle = activeTimer.status === 'idle';
  const isRunning = activeTimer.status === 'running';
  const isPaused = activeTimer.status === 'paused';

  const validateCountdownDraft = (draft: string) =>
    parseNumericDraft(draft, {
      min: MIN_COUNTDOWN_MINUTES,
      max: MAX_COUNTDOWN_MINUTES,
      integer: true,
      rangeError: COUNTDOWN_RANGE_ERROR,
    });

  const handleStartWithValidation = (overrideSubjectId?: string | null) => {
    if (activeTimer.mode === 'countdown') {
      const check = validateCountdownDraft(countdownDraft);
      if (!check.ok) {
        setCountdownError(check.error);
        return;
      }
      setCountdownError(null);
      timer.start({
        ...(overrideSubjectId !== undefined
          ? { subjectId: overrideSubjectId }
          : {}),
        countdownMinutes: check.value,
      });
      return;
    }

    timer.start(
      overrideSubjectId !== undefined ? { subjectId: overrideSubjectId } : undefined,
    );
  };

  const openFullScreen = () => {
    setFullScreenOpen(true);
    try {
      const rootEl = document.documentElement;
      if (
        typeof rootEl.requestFullscreen === 'function' &&
        !document.fullscreenElement
      ) {
        void rootEl.requestFullscreen().catch(() => {});
      }
    } catch {
      // iOS Safari and sandboxed contexts smoothly use CSS fixed inset-0 fallback
    }
  };

  const closeFullScreen = () => {
    setFullScreenOpen(false);
    try {
      if (
        document.fullscreenElement &&
        typeof document.exitFullscreen === 'function'
      ) {
        void document.exitFullscreen().catch(() => {});
      }
    } catch {
      // Ignore fullscreen exit errors
    }
  };

  const handleQuickSprint = (minutes: number) => {
    const fallbackSubjectId =
      activeTimer.subjectId ??
      lastSelectedSubjectId ??
      activeSubjects[0]?.id ??
      null;
    setCountdownError(null);
    timer.start({
      subjectId: fallbackSubjectId,
      mode: 'countdown',
      countdownMinutes: minutes,
    });
  };

  const noticeSubjectName = completionNotice?.subjectId
    ? (subjects.find((s) => s.id === completionNotice.subjectId)?.name ??
      'General Focus')
    : 'General Focus';

  return (
    <div className="space-y-4">
      {/* Slim Symbol-Led Top Bar + Modal Triggers */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2 shadow-xs [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
            <TimerIcon className="h-4 w-4" aria-hidden="true" />
          </span>
          <h1 className="text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-white">
            Focus Timer
          </h1>
          <span
            data-testid="timer-status-pill"
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              isRunning
                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                : isPaused
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {isRunning ? 'Focusing' : isPaused ? 'Paused' : 'Ready'}
          </span>
        </div>

        {/* Non-interrupting modal triggers */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setGoalsModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <CalendarClock
              className="h-3.5 w-3.5 text-amber-500"
              aria-hidden="true"
            />
            <span>Goals</span>
            {featuredDDayGoal && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                {featuredDDayGoal.isMain && (
                  <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                )}
                {featuredDDayGoal.badgeText}
                {dDayGoals.length > 1 ? ` · ${dDayGoals.length}` : ''}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setAnalyticsModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <BarChart3
              className="h-3.5 w-3.5 text-sky-500"
              aria-hidden="true"
            />
            <span>Analytics</span>
          </button>
        </div>
      </div>

      {/* Completion or Manual Log Banner */}
      {(completionNotice || manualLogBanner) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300/90 bg-emerald-50 px-4 py-3 text-xs text-emerald-950 shadow-xs dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-100"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <p className="font-semibold">
              {completionNotice
                ? completionNotice.goalJustReached
                  ? `Goal hit! Logged ${formatDurationCompact(completionNotice.durationSeconds)} to ${noticeSubjectName} — Daily focus goal complete!`
                  : `Saved ${formatDurationCompact(completionNotice.durationSeconds)} study session to ${noticeSubjectName}.`
                : manualLogBanner}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              timer.dismissCompletionNotice();
              setManualLogBanner(null);
            }}
            aria-label="Dismiss completion message"
            className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-200/60 dark:text-emerald-300 dark:hover:bg-emerald-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Clean Timer + Subjects Layout (two-column in mobile/tablet landscape & desktop) */}
      <div className="grid gap-4 [@media(orientation:landscape)_and_(min-width:640px)]:grid-cols-12 [@media(orientation:landscape)_and_(min-width:640px)]:items-start lg:grid-cols-12 lg:items-start">
        {/* Primary Focus Timer + Companion Column */}
        <div className="min-w-0 space-y-4 [@media(orientation:landscape)_and_(min-width:640px)]:col-span-7 lg:col-span-7">
          <section
            aria-label="Focus timer"
            className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs sm:p-6 [@media(orientation:landscape)_and_(max-height:500px)]:p-4 dark:border-slate-800 dark:bg-slate-900/70"
          >
            {/* Top Controls: Mode Switcher + Sound + Full-Screen */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Timer mode"
                className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950"
              >
                <button
                  type="button"
                  disabled={!isIdle}
                  onClick={() => {
                    setCountdownError(null);
                    timer.setMode('stopwatch');
                  }}
                  aria-pressed={activeTimer.mode === 'stopwatch'}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${
                    activeTimer.mode === 'stopwatch'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  Stopwatch
                </button>
                <button
                  type="button"
                  disabled={!isIdle}
                  onClick={() => timer.setMode('countdown')}
                  aria-pressed={activeTimer.mode === 'countdown'}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${
                    activeTimer.mode === 'countdown'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Hourglass className="h-3.5 w-3.5" aria-hidden="true" />
                  Countdown
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="timer-focus-sounds-button"
                  onClick={() => setSoundsModalOpen(true)}
                  aria-label="Focus Sounds"
                  aria-expanded={soundsModalOpen}
                  title={
                    ambientAudio.isPlaying
                      ? 'Focus Sounds (Playing)'
                      : 'Focus Sounds'
                  }
                  className={`relative inline-flex items-center justify-center rounded-xl border p-2 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                    ambientAudio.isPlaying
                      ? 'border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Headphones className="h-4 w-4" aria-hidden="true" />
                  {ambientAudio.isPlaying && (
                    <span
                      data-testid="timer-audio-active-dot"
                      aria-hidden="true"
                      className="absolute right-1 top-1 h-2 w-2 animate-pulse rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                    />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  aria-label={
                    soundEnabled
                      ? 'Mute completion chime'
                      : 'Unmute completion chime'
                  }
                  aria-pressed={soundEnabled}
                  className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {soundEnabled ? (
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={openFullScreen}
                  aria-label="Open full-screen focus clock"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Full-Screen</span>
                </button>
              </div>
            </div>

            {/* Countdown Presets & Custom Block Duration */}
            {activeTimer.mode === 'countdown' && (
              <div className="mt-4 flex flex-col items-center gap-1.5">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {COUNTDOWN_PRESET_MINUTES.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={!isIdle}
                      onClick={() => {
                        setCountdownDraft(String(preset));
                        setCountdownError(null);
                        timer.setCountdownMinutes(preset);
                      }}
                      className={`rounded-xl px-3 py-1 text-xs font-semibold transition disabled:opacity-50 ${
                        countdownMinutes === preset && !countdownError
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {preset}m
                    </button>
                  ))}

                  <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                    <span>Custom</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      aria-label="Custom countdown minutes"
                      aria-invalid={Boolean(countdownError)}
                      disabled={!isIdle}
                      min={MIN_COUNTDOWN_MINUTES}
                      max={MAX_COUNTDOWN_MINUTES}
                      value={countdownDraft}
                      onChange={(e) => {
                        const nextDraft = e.target.value;
                        setCountdownDraft(nextDraft);
                        const check = validateCountdownDraft(nextDraft);
                        if (check.ok) {
                          setCountdownError(null);
                          timer.setCountdownMinutes(check.value);
                        }
                      }}
                      onBlur={() => {
                        const check = validateCountdownDraft(countdownDraft);
                        setCountdownError(check.ok ? null : check.error);
                      }}
                      className="w-12 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums text-slate-900 focus:border-rose-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <span>m</span>
                  </label>
                </div>

                {countdownError && (
                  <p
                    role="alert"
                    className="text-[11px] font-medium text-rose-600 dark:text-rose-400"
                  >
                    {countdownError}
                  </p>
                )}
              </div>
            )}

            {/* Single-Row Horizontally Scrollable Subject Strip */}
            <div
              data-testid="subject-selector-strip"
              aria-label="Choose subject"
              className="mx-auto mt-4 flex w-fit max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              <button
                type="button"
                disabled={!isIdle}
                onClick={() => timer.selectSubject(null)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition disabled:opacity-70 ${
                  activeTimer.subjectId === null
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-slate-400" />
                General Focus
              </button>

              {activeSubjects.map((subject) => {
                const selected = activeTimer.subjectId === subject.id;
                return (
                  <button
                    key={subject.id}
                    type="button"
                    disabled={!isIdle}
                    onClick={() => timer.selectSubject(subject.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition disabled:opacity-70 ${
                      selected
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: subject.color }}
                    />
                    {subject.name}
                  </button>
                );
              })}
            </div>

            {/* Wall-Clock Readout */}
            <div className="my-6 flex flex-col items-center text-center [@media(orientation:landscape)_and_(max-height:500px)]:my-3">
              <div
                data-testid="timer-clock-readout"
                className="tabular-nums text-5xl font-extrabold tracking-tight text-slate-950 sm:text-6xl [@media(orientation:landscape)_and_(max-height:500px)]:text-4xl dark:text-white"
              >
                {formattedClock}
              </div>

              <p className="mt-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                {activeSubject ? activeSubject.name : 'General Focus'} ·{' '}
                {dailyProductivity.rings.focus.detailText}
              </p>

              {activeTimer.mode === 'countdown' && (
                <div className="mt-3 h-2 w-64 max-w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-rose-500 transition-[width] duration-300"
                    style={{ width: `${Math.round(progressRatio * 100)}%` }}
                  />
                </div>
              )}
            </div>

            {/* Primary Transport Controls + Discard Safety */}
            <TimerTransportControls
              timer={timer}
              onStart={() => handleStartWithValidation()}
            />
            <DiscardedTimerBanner timer={timer} className="mt-3" />
          </section>

          <BehavioralCompanion
            logicalDate={logicalDate}
            nowMs={nowMs}
            isTimerRunning={isRunning}
            onQuickSprint={handleQuickSprint}
          />
        </div>

        {/* Subjects Column */}
        <div className="min-w-0 [@media(orientation:landscape)_and_(min-width:640px)]:col-span-5 lg:col-span-5">
          <SubjectManager
            selectedSubjectId={activeTimer.subjectId}
            onSelectSubject={timer.selectSubject}
            onStartSubject={(subjectId) => handleStartWithValidation(subjectId)}
            todayLogicalDate={logicalDate}
            liveSubjectId={activeTimer.subjectId}
            liveSecondsToday={liveSecondsToday}
            isTimerActive={!isIdle}
          />
        </div>
      </div>

      {/* Non-Interrupting Modals: Goals, Analytics / Day Audit, Manual Log, Full-Screen */}
      <ModalDialog
        isOpen={goalsModalOpen}
        onClose={() => setGoalsModalOpen(false)}
        ariaLabel="Countdown Goals"
        title="Countdown Goals"
        subtitle="Exam countdowns & study hour targets"
        icon={
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
          </span>
        }
      >
        <DDayTracker logicalDate={logicalDate} nowMs={nowMs} embedded />
      </ModalDialog>

      <ModalDialog
        isOpen={analyticsModalOpen}
        onClose={() => setAnalyticsModalOpen(false)}
        ariaLabel="Study and Daily Breakdown Analytics"
        title="Study & Daily Breakdown"
        subtitle="Subject share, 24h timeline & best study hours"
        maxWidthClass="max-w-2xl"
        icon={
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          </span>
        }
      >
        <FocusAnalytics
          logicalDate={logicalDate}
          nowMs={nowMs}
          embedded
          onOpenManualLog={() => {
            setEditingSession(null);
            setReturnToAnalytics(true);
            setAnalyticsModalOpen(false);
            setManualLogOpen(true);
          }}
          onEditSession={(session) => {
            setEditingSession(session);
            setReturnToAnalytics(true);
            setAnalyticsModalOpen(false);
            setManualLogOpen(true);
          }}
        />
      </ModalDialog>

      <ManualLogModal
        isOpen={manualLogOpen}
        onClose={() => {
          setManualLogOpen(false);
          setEditingSession(null);
          if (returnToAnalytics) {
            setReturnToAnalytics(false);
            setAnalyticsModalOpen(true);
          }
        }}
        defaultSubjectId={activeTimer.subjectId ?? lastSelectedSubjectId}
        editingSession={editingSession}
        onLogged={(msg) => setManualLogBanner(msg)}
      />

      <ModalDialog
        isOpen={soundsModalOpen}
        onClose={() => setSoundsModalOpen(false)}
        ariaLabel="Focus Sounds"
        title="Focus Sounds"
        subtitle="Background rain & study noise"
        icon={
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
            <Headphones className="h-4 w-4" aria-hidden="true" />
          </span>
        }
      >
        <Suspense
          fallback={
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-6 text-center text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              Loading Focus Sounds…
            </div>
          }
        >
          <AmbientAudioSubApp onClose={() => setSoundsModalOpen(false)} />
        </Suspense>
      </ModalDialog>

      <FullScreenClock
        isOpen={fullScreenOpen}
        onClose={closeFullScreen}
        timer={timer}
        activeSubject={activeSubject}
        focusRing={dailyProductivity.rings.focus}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled(!soundEnabled)}
      />
    </div>
  );
}
