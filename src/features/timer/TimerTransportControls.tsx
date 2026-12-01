import { useEffect, useState } from 'react';
import { Check, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { useTimestampTimer } from '../../hooks/useTimestampTimer';
import { formatDurationCompact } from '../../utils/date';

interface TimerTransportControlsProps {
  timer: ReturnType<typeof useTimestampTimer>;
  onStart?: () => void;
  className?: string;
}

/**
 * Shared Focus Timer transport buttons (Start / Pause / Resume / Finish & Save / Discard)
 * enforcing inline confirmation before discarding sessions with >= 10s elapsed.
 */
export function TimerTransportControls({
  timer,
  onStart,
  className = '',
}: TimerTransportControlsProps) {
  const { activeTimer, elapsedMs, requiresDiscardConfirm } = timer;
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  const isIdle = activeTimer.status === 'idle';
  const isRunning = activeTimer.status === 'running';
  const isPaused = activeTimer.status === 'paused';

  useEffect(() => {
    if (isIdle || !requiresDiscardConfirm) {
      setConfirmingDiscard(false);
    }
  }, [isIdle, requiresDiscardConfirm]);

  const handleDiscardRequest = () => {
    if (requiresDiscardConfirm) {
      setConfirmingDiscard(true);
      return;
    }
    timer.discard();
  };

  const elapsedSeconds = Math.max(1, Math.floor(elapsedMs / 1000));

  return (
    <div className={`flex flex-wrap items-center justify-center gap-2.5 ${className}`}>
      {isIdle && (
        <button
          type="button"
          onClick={() => (onStart ? onStart() : timer.start())}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-rose-600 px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-rose-500 active:scale-[0.98]"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          Start Focus
        </button>
      )}

      {isRunning && (
        <button
          type="button"
          onClick={timer.pause}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-900 shadow-xs transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
        >
          <Pause className="h-4 w-4" aria-hidden="true" />
          Pause
        </button>
      )}

      {isPaused && (
        <button
          type="button"
          onClick={timer.resume}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-rose-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-rose-500"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          Resume
        </button>
      )}

      {!isIdle && (
        <>
          <button
            type="button"
            onClick={timer.finishAndSave}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-500"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            Finish &amp; Save
          </button>

          {confirmingDiscard ? (
            <div
              role="group"
              aria-label="Confirm discard session"
              className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-rose-300 bg-rose-50 px-2.5 py-1.5 dark:border-rose-800 dark:bg-rose-950/50"
            >
              <span className="px-1 text-xs font-semibold text-rose-800 dark:text-rose-200">
                Discard {formatDurationCompact(elapsedSeconds)}?
              </span>
              <button
                type="button"
                aria-label="Confirm discard session"
                onClick={() => {
                  setConfirmingDiscard(false);
                  timer.discard();
                }}
                className="min-h-[36px] rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-rose-500"
              >
                Discard
              </button>
              <button
                type="button"
                aria-label="Keep active session"
                onClick={() => setConfirmingDiscard(false)}
                className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Keep
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleDiscardRequest}
              aria-label="Discard active session"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Discard
            </button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Shared recovery toast allowing students to undo a confirmed >= 10s discard
 * on either `TimerTab` or `FullScreenClock`.
 */
export function DiscardedTimerBanner({
  timer,
  className = '',
}: {
  timer: ReturnType<typeof useTimestampTimer>;
  className?: string;
}) {
  const { discardedNotice } = timer;
  if (!discardedNotice) return null;

  return (
    <div
      role="status"
      data-testid="timer-discard-undo-banner"
      className={`flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-amber-300/90 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 shadow-xs dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100 ${className}`}
    >
      <div className="flex items-center gap-2">
        <RotateCcw
          className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
          aria-hidden="true"
        />
        <span className="font-semibold">
          Discarded {formatDurationCompact(discardedNotice.durationSeconds)} session.
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={timer.undoDiscard}
          aria-label="Undo discard session"
          className="min-h-[36px] rounded-xl bg-amber-600 px-3 py-1 text-xs font-bold text-white transition hover:bg-amber-500"
        >
          Undo
        </button>
        <button
          type="button"
          onClick={timer.dismissDiscardedNotice}
          aria-label="Dismiss discard notice"
          className="rounded-lg p-1.5 text-amber-700 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
