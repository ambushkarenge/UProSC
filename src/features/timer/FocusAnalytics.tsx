import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Pencil,
  PieChart,
  Plus,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type { LogicalDate, StudySession } from '../../types/domain';
import {
  formatDurationCompact,
  formatLogicalDateShort,
} from '../../utils/date';
import {
  computeDailyTimeline,
  computeDayAuditBreakdown,
  computePeakHours,
  computeSubjectBreakdown,
  isLogicalDateInRange,
  resolveSessionDisplayMeta,
  type AnalyticsRange,
} from '../../utils/focusAnalytics';
import { isStudySession } from '../../utils/score';

interface FocusAnalyticsProps {
  logicalDate: LogicalDate;
  nowMs: number;
  embedded?: boolean;
  onOpenManualLog?: () => void;
  onEditSession?: (session: StudySession) => void;
}

const RANGE_OPTIONS: ReadonlyArray<{ id: AnalyticsRange; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: 'all', label: 'All' },
];

const TIMELINE_TICKS = [
  { label: '5a', fraction: 0 },
  { label: '9a', fraction: 4 / 24 },
  { label: '1p', fraction: 8 / 24 },
  { label: '5p', fraction: 12 / 24 },
  { label: '9p', fraction: 16 / 24 },
  { label: '1a', fraction: 20 / 24 },
  { label: '5a', fraction: 1 },
] as const;

function formatLocalTimeHm(timestampMs: number): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestampMs));
}

/**
 * Custom offline SVG Focus & Day-Audit Analytics suite:
 * 24h Day-Audit Composition, Study Subject Breakdown Donut, 5:00 AM -> 5:00 AM
 * Combined Timeline, Peak Focus Hours, and Today's Logged Entries.
 */
export function FocusAnalytics({
  logicalDate,
  nowMs,
  embedded = false,
  onOpenManualLog,
  onEditSession,
}: FocusAnalyticsProps) {
  const subjects = useAppStore((state) => state.subjects);
  const sessions = useAppStore((state) => state.sessions);
  const activeTimer = useAppStore((state) => state.activeTimer);
  const deleteStudySession = useAppStore((state) => state.deleteStudySession);

  const [range, setRange] = useState<AnalyticsRange>('today');
  const [showAllEntries, setShowAllEntries] = useState(false);

  const breakdown = useMemo(
    () =>
      computeSubjectBreakdown({
        logicalDate,
        range,
        subjects,
        sessions,
        activeTimer,
        nowMs,
      }),
    [activeTimer, logicalDate, nowMs, range, sessions, subjects],
  );

  const dayAudit = useMemo(
    () =>
      computeDayAuditBreakdown({
        logicalDate,
        range,
        sessions,
        activeTimer,
        nowMs,
      }),
    [activeTimer, logicalDate, nowMs, range, sessions],
  );

  const timelineBlocks = useMemo(
    () =>
      computeDailyTimeline({
        logicalDate,
        subjects,
        sessions,
        activeTimer,
        nowMs,
      }),
    [activeTimer, logicalDate, nowMs, sessions, subjects],
  );

  const peakHours = useMemo(
    () =>
      computePeakHours({
        logicalDate,
        range,
        sessions,
        activeTimer,
        nowMs,
      }),
    [activeTimer, logicalDate, nowMs, range, sessions],
  );

  const rangeEntries = useMemo(() => {
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    return sessions
      .filter((s) => isLogicalDateInRange(s.logicalDate, logicalDate, range))
      .slice()
      .sort((a, b) => b.startTime - a.startTime)
      .map((s) => ({
        session: s,
        meta: resolveSessionDisplayMeta(s, subjectMap),
        isStudy: isStudySession(s),
      }));
  }, [logicalDate, range, sessions, subjects]);

  const donutRadius = 44;
  const donutCircumference = 2 * Math.PI * donutRadius;

  let cumulativeOffset = 0;
  const donutSegments = breakdown.slices.map((slice) => {
    const arcLength = slice.share * donutCircumference;
    const segment = {
      ...slice,
      dashArray: `${arcLength} ${donutCircumference}`,
      dashOffset: -cumulativeOffset,
    };
    cumulativeOffset += arcLength;
    return segment;
  });

  const containerClass = embedded
    ? ''
    : 'rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/70';

  const hasActivityBlocksOnTimeline = timelineBlocks.some(
    (b) => b.activityType === 'activity',
  );

  return (
    <section aria-labelledby="analytics-heading" className={containerClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!embedded ? (
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="analytics-heading"
                className="text-sm font-bold text-slate-900 dark:text-white"
              >
                Focus &amp; Day-Audit Analytics
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Subject share, 5a–5a Day Audit timeline &amp; peak focus hours
              </p>
            </div>
          </div>
        ) : (
          <p
            id="analytics-heading"
            className="text-xs text-slate-500 dark:text-slate-400"
          >
            Study rings &amp; streaks count Focus sessions only; Day Audit tracks your full 24h day.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {onOpenManualLog && (
            <button
              type="button"
              onClick={onOpenManualLog}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Manual Log
            </button>
          )}
          <div
            role="group"
            aria-label="Analytics range"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950"
          >
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setRange(option.id)}
                aria-pressed={range === option.id}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  range === option.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 1. Day-Audit Breakdown (Study vs Non-Study Activities) */}
      <div
        data-testid="day-audit-breakdown"
        className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Activity className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
            <span>Day Audit Breakdown</span>
          </div>
          <span className="tabular-nums text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Study: {formatDurationCompact(dayAudit.totalStudySeconds)}
            {dayAudit.totalActivitySeconds > 0
              ? ` · Non-study: ${formatDurationCompact(dayAudit.totalActivitySeconds)}`
              : ''}
            {range === 'today' && dayAudit.totalTrackedSeconds > 0
              ? ` · Untracked: ${formatDurationCompact(dayAudit.untrackedSeconds)}`
              : ''}
          </span>
        </div>

        {dayAudit.totalTrackedSeconds === 0 ? (
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
            No study or Day-Audit entries yet. Log Focus sessions or non-study
            blocks (Sleep, Gym, Other) to audit your 24-hour day.
          </p>
        ) : (
          <>
            <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              {dayAudit.items.map((item) => {
                const denom =
                  range === 'today'
                    ? 86_400
                    : Math.max(1, dayAudit.totalTrackedSeconds);
                const widthPct = Math.max(
                  1,
                  (item.seconds / denom) * 100,
                );
                return (
                  <div
                    key={item.key}
                    title={`${item.label}: ${formatDurationCompact(item.seconds)}`}
                    style={{
                      width: `${Math.min(100, widthPct)}%`,
                      backgroundColor: item.color,
                    }}
                  />
                );
              })}
            </div>

            <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
              {dayAudit.items.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900/80"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {item.label}
                    </span>
                    {item.activityType === 'activity' && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        Audit
                      </span>
                    )}
                  </div>
                  <span className="tabular-nums shrink-0 font-semibold text-slate-600 dark:text-slate-300">
                    {formatDurationCompact(item.seconds)} (
                    {range === 'today'
                      ? `${item.percentageOfDay}% of 24h`
                      : `${item.percentageOfTracked}%`}
                    )
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* 2. Subject Breakdown Donut (Study Only) */}
      <div className="mt-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <PieChart className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
            <span>Study Subject Breakdown</span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Study only
          </span>
        </div>

        {breakdown.totalSeconds === 0 ? (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            No study time recorded for this range yet. Start a timer or log a
            study block to see subject distribution.
          </p>
        ) : (
          <div className="mt-3 flex flex-col items-center gap-4 sm:flex-row">
            <div className="relative h-28 w-28 shrink-0">
              <svg
                viewBox="0 0 120 120"
                className="h-full w-full -rotate-90"
                role="img"
                aria-label={`Subject focus donut totaling ${formatDurationCompact(breakdown.totalSeconds)}`}
              >
                <circle
                  cx={60}
                  cy={60}
                  r={donutRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={14}
                  className="text-slate-200 dark:text-slate-800"
                />
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.subjectId}
                    cx={60}
                    cy={60}
                    r={donutRadius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={14}
                    strokeLinecap="butt"
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    data-testid={`donut-slice-${seg.subjectId}`}
                  >
                    <title>
                      {`${seg.name}: ${formatDurationCompact(seg.seconds)} (${seg.percentage}%)`}
                    </title>
                  </circle>
                ))}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="tabular-nums text-sm font-extrabold text-slate-900 dark:text-white">
                  {formatDurationCompact(breakdown.totalSeconds)}
                </span>
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  study
                </span>
              </div>
            </div>

            <ul className="w-full min-w-0 flex-1 space-y-1.5">
              {breakdown.slices.map((slice) => (
                <li
                  key={slice.subjectId}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {slice.name}
                    </span>
                  </div>
                  <span className="tabular-nums shrink-0 font-semibold text-slate-600 dark:text-slate-300">
                    {formatDurationCompact(slice.seconds)} ({slice.percentage}%)
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 3. Daily Day-Audit Timeline (5:00 AM -> 5:00 AM) */}
      <div className="mt-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Clock className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
            <span>Day-Audit Timeline (5:00 AM – 5:00 AM)</span>
          </div>
          <span className="tabular-nums text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {timelineBlocks.length}{' '}
            {timelineBlocks.length === 1 ? 'block' : 'blocks'}
            {hasActivityBlocksOnTimeline ? ' · dashed = non-study' : ''}
          </span>
        </div>

        <svg
          viewBox="0 0 480 48"
          className="mt-3 h-12 w-full overflow-visible"
          role="img"
          aria-label={`Daily timeline with ${timelineBlocks.length} blocks`}
        >
          {/* 24h track */}
          <rect
            x={0}
            y={6}
            width={480}
            height={18}
            rx={6}
            fill="currentColor"
            className="text-slate-200/80 dark:text-slate-800"
          />
          {timelineBlocks.map((block) => {
            const x = block.startFraction * 480;
            const width = Math.max(4, block.widthFraction * 480);
            const isAudit = block.activityType === 'activity';
            return (
              <rect
                key={block.id}
                x={x}
                y={6}
                width={width}
                height={18}
                rx={4}
                fill={block.color}
                opacity={block.isLive ? 0.85 : isAudit ? 0.78 : 1}
                stroke={
                  block.isLive
                    ? '#ffffff'
                    : isAudit
                      ? '#0f172a'
                      : 'none'
                }
                strokeWidth={block.isLive ? 1.2 : isAudit ? 0.9 : 0}
                strokeDasharray={isAudit ? '3 2' : undefined}
                data-testid={`timeline-block-${block.id}`}
              >
                <title>
                  {`${block.subjectName}${isAudit ? ' [Day Audit]' : ''}: ${formatLocalTimeHm(block.startTime)} – ${formatLocalTimeHm(block.endTime)} (${formatDurationCompact(block.durationSeconds)})`}
                </title>
              </rect>
            );
          })}

          {/* Tick labels */}
          {TIMELINE_TICKS.map((tick, index) => {
            const x = tick.fraction * 480;
            const textAnchor =
              index === 0
                ? 'start'
                : index === TIMELINE_TICKS.length - 1
                  ? 'end'
                  : 'middle';
            return (
              <g key={`${tick.label}-${index}`}>
                <line
                  x1={x}
                  y1={24}
                  x2={x}
                  y2={29}
                  stroke="currentColor"
                  strokeWidth={1}
                  className="text-slate-300 dark:text-slate-700"
                />
                <text
                  x={x}
                  y={42}
                  textAnchor={textAnchor}
                  fill="currentColor"
                  className="fill-slate-500 text-[10px] font-medium dark:fill-slate-400"
                >
                  {tick.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* 4. Peak Focus Hours SVG Bar Chart (Study Only) */}
      <div className="mt-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Peak Focus Hours
          </span>
          {peakHours.peakBucket ? (
            <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
              Peak: {peakHours.peakBucket.rangeLabel} (
              {formatDurationCompact(peakHours.peakBucket.seconds)})
            </span>
          ) : (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              No peak study hour yet
            </span>
          )}
        </div>

        <svg
          viewBox="0 0 480 96"
          className="mt-3 h-24 w-full overflow-visible"
          role="img"
          aria-label={
            peakHours.peakBucket
              ? `Peak focus hour ${peakHours.peakBucket.rangeLabel}`
              : 'Peak focus hours chart empty'
          }
        >
          {peakHours.buckets.map((bucket, idx) => {
            const slotWidth = 480 / 24;
            const barWidth = slotWidth - 4;
            const x = idx * slotWidth + 2;
            const maxBarHeight = 68;
            const height =
              peakHours.maxSeconds > 0 && bucket.seconds > 0
                ? Math.max(4, (bucket.seconds / peakHours.maxSeconds) * maxBarHeight)
                : 3;
            const y = 74 - height;

            return (
              <g key={bucket.hour}>
                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={height}
                  rx={3}
                  className={
                    bucket.seconds === 0
                      ? 'fill-slate-200 dark:fill-slate-800'
                      : bucket.isPeak
                        ? 'fill-rose-500'
                        : 'fill-sky-500/75 dark:fill-sky-400/75'
                  }
                >
                  <title>
                    {`${bucket.rangeLabel}: ${formatDurationCompact(bucket.seconds)}`}
                  </title>
                </rect>
                {idx % 4 === 0 && (
                  <text
                    x={x + barWidth / 2}
                    y={90}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] font-medium dark:fill-slate-400"
                  >
                    {bucket.shortLabel}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* 5. Logged Entries (Study + Day Audit, editable with time & overlap checks) */}
      {rangeEntries.length > 0 && (
        <div className="mt-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {range === 'today'
                ? `Today's Logged Entries (${rangeEntries.length})`
                : range === '7d'
                  ? `Last 7 Days Entries (${rangeEntries.length})`
                  : `All Logged Entries (${rangeEntries.length})`}
            </h3>
            {rangeEntries.length > 8 && (
              <button
                type="button"
                onClick={() => setShowAllEntries((v) => !v)}
                className="text-[11px] font-semibold text-sky-600 hover:underline dark:text-sky-400"
              >
                {showAllEntries ? 'Show recent' : `Show all (${rangeEntries.length})`}
              </button>
            )}
          </div>
          <ul className="mt-2 space-y-1.5">
            {(showAllEntries ? rangeEntries : rangeEntries.slice(0, 8)).map(
              ({ session, meta, isStudy }) => (
                <li
                  key={session.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/80"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                      {meta.name}
                    </span>
                    {!isStudy && (
                      <span className="rounded-full bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                        Day Audit
                      </span>
                    )}
                    {isStudy && session.source === 'manual' && (
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        Manual
                      </span>
                    )}
                    {range !== 'today' && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {formatLogicalDateShort(session.logicalDate)}
                      </span>
                    )}
                    <span className="hidden text-slate-400 sm:inline">·</span>
                    <span className="hidden tabular-nums text-[11px] text-slate-500 sm:inline dark:text-slate-400">
                      {formatLocalTimeHm(session.startTime)} –{' '}
                      {formatLocalTimeHm(session.endTime)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="tabular-nums font-bold text-slate-700 dark:text-slate-200">
                      {formatDurationCompact(session.durationSeconds)}
                    </span>
                    {onEditSession && (
                      <button
                        type="button"
                        onClick={() => onEditSession(session)}
                        aria-label={`Edit ${meta.name} entry`}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteStudySession(session.id)}
                      aria-label={`Delete ${meta.name} entry`}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        </div>
      )}
    </section>
  );
}
