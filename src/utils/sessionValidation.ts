import type { StudySession, Subject } from '../types/domain';
import { resolveSessionDisplayMeta } from './focusAnalytics';

export const MAX_MANUAL_LOG_DURATION_MS = 24 * 60 * 60 * 1000;

export interface LogRangeValidationInput {
  startTime: number;
  endTime: number;
  nowMs?: number;
  existingSessions: readonly StudySession[];
  subjects?: readonly Subject[];
  excludeSessionId?: string;
  maxDurationMs?: number;
}

export type LogRangeValidationResult =
  | { ok: true }
  | { ok: false; error: string; overlappingSession?: StudySession };

function formatOverlapTime(timestampMs: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestampMs));
}

/**
 * Finds the first existing session whose half-open interval `[startTime, endTime)`
 * overlaps the candidate interval (`A.start < B.end && A.end > B.start`).
 * Touching endpoints (e.g. `10:00` end and `10:00` start) do not overlap.
 */
export function findOverlappingSession(
  startTime: number,
  endTime: number,
  existingSessions: readonly StudySession[],
  excludeSessionId?: string,
): StudySession | null {
  for (const session of existingSessions) {
    if (excludeSessionId && session.id === excludeSessionId) {
      continue;
    }
    if (startTime < session.endTime && endTime > session.startTime) {
      return session;
    }
  }
  return null;
}

/**
 * Validates a manual or edited log interval:
 * - End time must be strictly after start time
 * - Start and end times cannot be later than current time (`nowMs`)
 * - Duration cannot exceed 24 hours
 * - Cannot overlap any other existing log
 */
export function validateLogTimeRange({
  startTime,
  endTime,
  nowMs = Date.now(),
  existingSessions,
  subjects = [],
  excludeSessionId,
  maxDurationMs = MAX_MANUAL_LOG_DURATION_MS,
}: LogRangeValidationInput): LogRangeValidationResult {
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime)) {
    return { ok: false, error: 'Enter valid start and end date-time values.' };
  }

  if (endTime <= startTime) {
    return { ok: false, error: 'End time must be after start time.' };
  }

  if (startTime > nowMs) {
    return {
      ok: false,
      error: 'Start time cannot be later than the current time.',
    };
  }

  if (endTime > nowMs) {
    return {
      ok: false,
      error: 'End time cannot be later than the current time.',
    };
  }

  if (endTime - startTime > maxDurationMs) {
    return {
      ok: false,
      error: 'A single log entry cannot exceed 24 hours.',
    };
  }

  const overlap = findOverlappingSession(
    startTime,
    endTime,
    existingSessions,
    excludeSessionId,
  );
  if (overlap) {
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    const meta = resolveSessionDisplayMeta(overlap, subjectMap);
    return {
      ok: false,
      error: `Overlaps with existing log: ${meta.name} (${formatOverlapTime(overlap.startTime)} – ${formatOverlapTime(overlap.endTime)}).`,
      overlappingSession: overlap,
    };
  }

  return { ok: true };
}
