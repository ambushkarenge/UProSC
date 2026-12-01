import type {
  ActiveTimerState,
  CalendarEvent,
  DDayGoal,
  Habit,
  LogicalDate,
  MultiDayTaskPlan,
  StudySession,
  Subject,
  SyncEntityType,
  TodoTask,
  UserSettingsData,
} from '../types/domain';
import { normalizeCalendarEventRecord } from '../utils/calendarEvents';
import { applyNormalizedTaskSchedule } from '../utils/reminders';
import { normalizeThemePreference } from '../utils/theme';
import type {
  MergeableAppCollections,
  SyncEntityEnvelope,
  SyncEntityPayload,
} from './types';

export function makeEntityKey(
  entityType: SyncEntityType,
  entityId: string,
): string {
  return `${entityType}:${entityId}`;
}

export function getEffectiveTimestamp(
  updatedAt?: number | null,
  deletedAt?: number | null,
): number {
  const u = typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : 0;
  const d = typeof deletedAt === 'number' && Number.isFinite(deletedAt) ? deletedAt : 0;
  return Math.max(u, d);
}

export function isTombstoneNewer(
  updatedAt?: number | null,
  deletedAt?: number | null,
): boolean {
  if (typeof deletedAt !== 'number' || !Number.isFinite(deletedAt) || deletedAt <= 0) {
    return false;
  }
  const u = typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : 0;
  return deletedAt >= u;
}

function getHabitDateTimestamp(
  habit: Habit,
  date: LogicalDate,
  fallbackUpdatedAt: number,
): number {
  const explicitTs = habit.completedDateUpdatedAt?.[date];
  if (typeof explicitTs === 'number' && Number.isFinite(explicitTs)) {
    return explicitTs;
  }
  // Only legacy checked entries (without per-day timestamps) fall back to habit.updatedAt;
  // untouched dates must remain 0 so editing another day never overwrites a peer's check-in.
  return habit.completedDates?.[date] ? fallbackUpdatedAt : 0;
}

/**
 * Merges two Habit records using per-date `completedDateUpdatedAt` timestamps
 * so concurrent check-ins on different days across devices never overwrite each other.
 */
export function mergeHabitRecords(existing: Habit, incoming: Habit): Habit {
  const existingUpdated = existing.updatedAt ?? existing.createdAt ?? 0;
  const incomingUpdated = incoming.updatedAt ?? incoming.createdAt ?? 0;
  const metadataSource = incomingUpdated >= existingUpdated ? incoming : existing;

  const allDates = Array.from(
    new Set<LogicalDate>([
      ...Object.keys(existing.completedDates ?? {}),
      ...Object.keys(incoming.completedDates ?? {}),
      ...Object.keys(existing.completedDateUpdatedAt ?? {}),
      ...Object.keys(incoming.completedDateUpdatedAt ?? {}),
    ]),
  ).sort();

  const completedDates: Record<LogicalDate, boolean> = {};
  const completedDateUpdatedAt: Record<LogicalDate, number> = {};

  for (const date of allDates) {
    const existingDateTs = getHabitDateTimestamp(existing, date, existingUpdated);
    const incomingDateTs = getHabitDateTimestamp(incoming, date, incomingUpdated);

    const existingVal = Boolean(existing.completedDates?.[date]);
    const incomingVal = Boolean(incoming.completedDates?.[date]);

    let winnerVal: boolean;
    let winnerTs: number;

    if (incomingDateTs > existingDateTs) {
      winnerVal = incomingVal;
      winnerTs = incomingDateTs;
    } else if (existingDateTs > incomingDateTs) {
      winnerVal = existingVal;
      winnerTs = existingDateTs;
    } else {
      winnerVal = incomingVal || existingVal;
      winnerTs = Math.max(existingDateTs, incomingDateTs);
    }

    if (winnerVal) {
      completedDates[date] = true;
    }
    if (winnerTs > 0) {
      completedDateUpdatedAt[date] = winnerTs;
    }
  }

  const merged: Habit = {
    ...metadataSource,
    updatedAt: Math.max(existingUpdated, incomingUpdated),
    completedDates,
    completedDateUpdatedAt,
  };
  delete merged.deletedAt;
  return merged;
}

export interface EnvelopeMergeResult {
  envelope: SyncEntityEnvelope;
  changedExisting: boolean;
  winner: 'existing' | 'incoming' | 'merged';
}

/**
 * Merges an existing stored envelope with an incoming envelope.
 * Used identically on both client (`syncEngine`) and server (`worker/sync`).
 */
export function mergeSyncEntityEnvelopes(
  existing: SyncEntityEnvelope | null,
  incoming: SyncEntityEnvelope,
  tieBreakWinner: 'existing' | 'incoming' = 'incoming',
): EnvelopeMergeResult {
  if (!existing) {
    return {
      envelope: incoming,
      changedExisting: true,
      winner: 'incoming',
    };
  }

  const existingDeleted = isTombstoneNewer(existing.updatedAt, existing.deletedAt);
  const incomingDeleted = isTombstoneNewer(incoming.updatedAt, incoming.deletedAt);
  const existingTs = getEffectiveTimestamp(existing.updatedAt, existing.deletedAt);
  const incomingTs = getEffectiveTimestamp(incoming.updatedAt, incoming.deletedAt);

  if (
    incoming.entityType === 'habit' &&
    !existingDeleted &&
    !incomingDeleted &&
    existing.data &&
    incoming.data
  ) {
    const mergedHabit = mergeHabitRecords(
      existing.data as Habit,
      incoming.data as Habit,
    );
    const mergedEnvelope: SyncEntityEnvelope<Habit> = {
      entityType: 'habit',
      entityId: incoming.entityId,
      data: mergedHabit,
      updatedAt: mergedHabit.updatedAt ?? Math.max(existingTs, incomingTs),
      deletedAt: null,
      serverRevision: incoming.serverRevision ?? existing.serverRevision,
    };
    const changedExisting =
      JSON.stringify(existing.data) !== JSON.stringify(mergedHabit);
    return {
      envelope: mergedEnvelope,
      changedExisting,
      winner: 'merged',
    };
  }

  if (incomingTs > existingTs) {
    return {
      envelope: incoming,
      changedExisting: true,
      winner: 'incoming',
    };
  }

  if (existingTs > incomingTs) {
    return {
      envelope: existing,
      changedExisting: false,
      winner: 'existing',
    };
  }

  if (tieBreakWinner === 'incoming') {
    const samePayload =
      existingDeleted === incomingDeleted &&
      JSON.stringify(existing.data) === JSON.stringify(incoming.data);
    return {
      envelope: incoming,
      changedExisting: !samePayload,
      winner: 'incoming',
    };
  }

  return {
    envelope: existing,
    changedExisting: false,
    winner: 'existing',
  };
}

function findEntityInCollections(
  collections: MergeableAppCollections,
  entityType: SyncEntityType,
  entityId: string,
): SyncEntityEnvelope | null {
  const key = makeEntityKey(entityType, entityId);
  const tombstone = collections.tombstones[key];

  switch (entityType) {
    case 'settings': {
      const data: UserSettingsData = {
        id: 'settings',
        dailyStudyGoalMinutes: collections.dailyStudyGoalMinutes,
        soundEnabled: collections.soundEnabled,
        lastSelectedSubjectId: collections.lastSelectedSubjectId ?? null,
        themePreference: normalizeThemePreference(collections.themePreference),
        updatedAt: collections.settingsUpdatedAt,
      };
      return {
        entityType: 'settings',
        entityId: 'settings',
        data,
        updatedAt: collections.settingsUpdatedAt,
        deletedAt: null,
      };
    }
    case 'subject': {
      const found = collections.subjects.find((item) => item.id === entityId);
      if (found) {
        const updatedAt = found.updatedAt ?? found.createdAt ?? 0;
        if (!tombstone || updatedAt >= tombstone.deletedAt) {
          return {
            entityType,
            entityId,
            data: { ...found, updatedAt },
            updatedAt,
            deletedAt: null,
          };
        }
      }
      break;
    }
    case 'session': {
      const found = collections.sessions.find((item) => item.id === entityId);
      if (found) {
        const updatedAt = found.updatedAt ?? found.endTime ?? 0;
        if (!tombstone || updatedAt >= tombstone.deletedAt) {
          return {
            entityType,
            entityId,
            data: { ...found, updatedAt },
            updatedAt,
            deletedAt: null,
          };
        }
      }
      break;
    }
    case 'task': {
      const found = collections.tasks.find((item) => item.id === entityId);
      if (found) {
        const updatedAt = found.updatedAt ?? 0;
        if (!tombstone || updatedAt >= tombstone.deletedAt) {
          return {
            entityType,
            entityId,
            data: { ...found, updatedAt },
            updatedAt,
            deletedAt: null,
          };
        }
      }
      break;
    }
    case 'multiDayPlan': {
      const found = collections.multiDayPlans.find((item) => item.id === entityId);
      if (found) {
        const updatedAt = found.updatedAt ?? 0;
        if (!tombstone || updatedAt >= tombstone.deletedAt) {
          return {
            entityType,
            entityId,
            data: { ...found, updatedAt },
            updatedAt,
            deletedAt: null,
          };
        }
      }
      break;
    }
    case 'habit': {
      const found = collections.habits.find((item) => item.id === entityId);
      if (found) {
        const updatedAt = found.updatedAt ?? found.createdAt ?? 0;
        if (!tombstone || updatedAt >= tombstone.deletedAt) {
          return {
            entityType,
            entityId,
            data: { ...found, updatedAt },
            updatedAt,
            deletedAt: null,
          };
        }
      }
      break;
    }
    case 'dday': {
      const found =
        collections.dDayGoals.find((item) => item.id === entityId) ??
        (entityId === 'dday'
          ? collections.dDayGoals.find((item) => item.id === 'dday-primary')
          : undefined);
      const effectiveTombstone =
        tombstone ??
        (entityId === 'dday'
          ? collections.tombstones[makeEntityKey('dday', 'dday-primary')]
          : undefined);
      if (found) {
        const updatedAt = found.updatedAt ?? 0;
        if (!effectiveTombstone || updatedAt >= effectiveTombstone.deletedAt) {
          return {
            entityType: 'dday',
            entityId: found.id,
            data: { ...found, updatedAt },
            updatedAt,
            deletedAt: null,
          };
        }
      }
      if (effectiveTombstone) {
        return {
          entityType: 'dday',
          entityId,
          data: null,
          updatedAt: effectiveTombstone.deletedAt,
          deletedAt: effectiveTombstone.deletedAt,
        };
      }
      break;
    }
    case 'activeTimer': {
      return {
        entityType: 'activeTimer',
        entityId: 'activeTimer',
        data: collections.activeTimer,
        updatedAt: collections.activeTimerUpdatedAt,
        deletedAt: null,
      };
    }
    case 'calendarEvent': {
      const found = (collections.calendarEvents ?? []).find(
        (item) => item.id === entityId,
      );
      if (found) {
        const updatedAt = found.updatedAt ?? 0;
        if (!tombstone || updatedAt >= tombstone.deletedAt) {
          return {
            entityType: 'calendarEvent',
            entityId: found.id,
            data: { ...found, updatedAt },
            updatedAt,
            deletedAt: null,
          };
        }
      }
      break;
    }
  }

  if (tombstone) {
    return {
      entityType,
      entityId,
      data: null,
      updatedAt: tombstone.deletedAt,
      deletedAt: tombstone.deletedAt,
    };
  }

  return null;
}

/**
 * Serializes ONLY locally dirty entities (and tombstones) for low-traffic sync pushes.
 */
export function buildSyncChangesFromCollections(
  collections: MergeableAppCollections,
): SyncEntityEnvelope[] {
  const changes: SyncEntityEnvelope[] = [];

  for (const dirtyRef of Object.values(collections.dirtyEntities)) {
    const envelope = findEntityInCollections(
      collections,
      dirtyRef.entityType,
      dirtyRef.entityId,
    );
    if (envelope) {
      changes.push(envelope);
    }
  }

  return changes;
}

/**
 * Builds full snapshot envelopes for every live entity in a profile (used when
 * explicitly migrating an unsynced local profile into a brand-new cloud account).
 */
export function collectAllDirtyRefs(
  collections: MergeableAppCollections,
  nowMs = Date.now(),
): Record<string, { entityType: SyncEntityType; entityId: string; updatedAt: number }> {
  const dirty: Record<
    string,
    { entityType: SyncEntityType; entityId: string; updatedAt: number }
  > = {};

  const mark = (entityType: SyncEntityType, entityId: string, updatedAt: number) => {
    dirty[makeEntityKey(entityType, entityId)] = {
      entityType,
      entityId,
      updatedAt,
    };
  };

  if (collections.settingsUpdatedAt > 0) {
    mark('settings', 'settings', collections.settingsUpdatedAt);
  }
  for (const s of collections.subjects) {
    mark('subject', s.id, s.updatedAt ?? s.createdAt ?? nowMs);
  }
  for (const sess of collections.sessions) {
    mark('session', sess.id, sess.updatedAt ?? sess.endTime ?? nowMs);
  }
  for (const t of collections.tasks) {
    mark('task', t.id, t.updatedAt ?? nowMs);
  }
  for (const p of collections.multiDayPlans) {
    mark('multiDayPlan', p.id, p.updatedAt ?? nowMs);
  }
  for (const h of collections.habits) {
    mark('habit', h.id, h.updatedAt ?? h.createdAt ?? nowMs);
  }
  for (const goal of collections.dDayGoals) {
    mark('dday', goal.id, goal.updatedAt ?? nowMs);
  }
  for (const event of collections.calendarEvents ?? []) {
    mark('calendarEvent', event.id, event.updatedAt ?? nowMs);
  }
  if (collections.activeTimerUpdatedAt > 0) {
    mark('activeTimer', 'activeTimer', collections.activeTimerUpdatedAt);
  }

  return dirty;
}

function upsertById<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex((existing) => existing.id === item.id);
  if (idx === -1) {
    return [...list, item];
  }
  const next = list.slice();
  next[idx] = item;
  return next;
}

export function sortSubjectsByOrder(subjects: readonly Subject[]): Subject[] {
  return subjects
    .map((subject, idx) => ({ subject, idx }))
    .sort((a, b) => {
      const orderA =
        typeof a.subject.sortOrder === 'number' &&
        Number.isFinite(a.subject.sortOrder)
          ? a.subject.sortOrder
          : Number.MAX_SAFE_INTEGER;
      const orderB =
        typeof b.subject.sortOrder === 'number' &&
        Number.isFinite(b.subject.sortOrder)
          ? b.subject.sortOrder
          : Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      if (a.subject.createdAt !== b.subject.createdAt) {
        return a.subject.createdAt - b.subject.createdAt;
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.subject);
}

export function normalizeSingleMainDDayGoal(
  goals: readonly DDayGoal[],
): DDayGoal[] {
  let newestMainId: string | null = null;
  let newestMainTs = -1;
  for (const goal of goals) {
    if (goal.isMain) {
      const ts = goal.updatedAt ?? 0;
      if (newestMainId === null || ts >= newestMainTs) {
        newestMainId = goal.id;
        newestMainTs = ts;
      }
    }
  }
  if (!newestMainId) {
    return goals.slice();
  }
  return goals.map((goal) =>
    goal.isMain && goal.id !== newestMainId ? { ...goal, isMain: false } : goal,
  );
}

function removeById<T extends { id: string }>(list: T[], id: string): T[] {
  return list.filter((item) => item.id !== id);
}

/**
 * Applies remote entity envelopes (creates, updates, and tombstones) onto local
 * user collections using deterministic LWW + per-date habit merging.
 */
export function applyRemoteEnvelopesToCollections(
  collections: MergeableAppCollections,
  remoteEnvelopes: readonly SyncEntityEnvelope[],
): MergeableAppCollections {
  if (remoteEnvelopes.length === 0) {
    return collections;
  }

  let next: MergeableAppCollections = {
    ...collections,
    subjects: collections.subjects.slice(),
    sessions: collections.sessions.slice(),
    tasks: collections.tasks.slice(),
    multiDayPlans: collections.multiDayPlans.slice(),
    habits: collections.habits.slice(),
    dDayGoals: collections.dDayGoals.slice(),
    calendarEvents: (collections.calendarEvents ?? []).slice(),
    tombstones: { ...collections.tombstones },
    dirtyEntities: { ...collections.dirtyEntities },
  };

  for (const remote of remoteEnvelopes) {
    const key = makeEntityKey(remote.entityType, remote.entityId);
    const localEnvelope = findEntityInCollections(
      next,
      remote.entityType,
      remote.entityId,
    );
    const merged = mergeSyncEntityEnvelopes(
      localEnvelope,
      remote,
      'incoming',
    ).envelope;
    const deleted = isTombstoneNewer(merged.updatedAt, merged.deletedAt);

    if (deleted) {
      const deletedAt = merged.deletedAt ?? merged.updatedAt;
      next.tombstones[key] = {
        entityType: remote.entityType,
        entityId: remote.entityId,
        deletedAt,
      };
    } else {
      delete next.tombstones[key];
    }

    switch (remote.entityType) {
      case 'settings': {
        if (!deleted && merged.data) {
          const settings = merged.data as UserSettingsData;
          next.dailyStudyGoalMinutes = settings.dailyStudyGoalMinutes;
          next.soundEnabled = settings.soundEnabled;
          if ('lastSelectedSubjectId' in settings) {
            next.lastSelectedSubjectId = settings.lastSelectedSubjectId ?? null;
          }
          if (
            'themePreference' in settings &&
            settings.themePreference !== undefined
          ) {
            next.themePreference = normalizeThemePreference(
              settings.themePreference,
            );
          }
          next.settingsUpdatedAt = merged.updatedAt;
        }
        break;
      }
      case 'subject': {
        next.subjects =
          deleted || !merged.data
            ? removeById(next.subjects, remote.entityId)
            : upsertById(next.subjects, merged.data as Subject);
        break;
      }
      case 'session': {
        next.sessions =
          deleted || !merged.data
            ? removeById(next.sessions, remote.entityId)
            : upsertById(next.sessions, merged.data as StudySession);
        break;
      }
      case 'task': {
        next.tasks =
          deleted || !merged.data
            ? removeById(next.tasks, remote.entityId)
            : upsertById(
                next.tasks,
                applyNormalizedTaskSchedule({
                  ...(merged.data as TodoTask),
                  updatedAt: merged.updatedAt,
                }),
              );
        break;
      }
      case 'multiDayPlan': {
        next.multiDayPlans =
          deleted || !merged.data
            ? removeById(next.multiDayPlans, remote.entityId)
            : upsertById(next.multiDayPlans, {
                ...(merged.data as MultiDayTaskPlan),
                updatedAt: merged.updatedAt,
              });
        break;
      }
      case 'habit': {
        const incomingHabit = merged.data as Habit | null;
        next.habits =
          deleted || !incomingHabit
            ? removeById(next.habits, remote.entityId)
            : upsertById(next.habits, {
                ...incomingHabit,
                completedDates: incomingHabit.completedDates ?? {},
                completedDateUpdatedAt: incomingHabit.completedDateUpdatedAt ?? {},
                updatedAt: merged.updatedAt,
              });
        break;
      }
      case 'dday': {
        const incomingGoal = merged.data as DDayGoal | null;
        const effectiveId =
          remote.entityId === 'dday'
            ? incomingGoal?.id || 'dday-primary'
            : remote.entityId;
        if (deleted || !incomingGoal) {
          next.dDayGoals = removeById(next.dDayGoals, effectiveId);
          if (remote.entityId === 'dday') {
            next.tombstones[makeEntityKey('dday', effectiveId)] = {
              entityType: 'dday',
              entityId: effectiveId,
              deletedAt: merged.deletedAt ?? merged.updatedAt,
            };
          }
        } else {
          const rawHours = Number(incomingGoal.targetStudyHours);
          const normalizedGoal: DDayGoal = {
            ...incomingGoal,
            id: effectiveId,
            targetStudyHours:
              Number.isFinite(rawHours) && rawHours >= 0 ? rawHours : 0,
            updatedAt: merged.updatedAt,
          };
          next.dDayGoals = upsertById(next.dDayGoals, normalizedGoal);
          if (remote.entityId === 'dday') {
            delete next.tombstones[makeEntityKey('dday', effectiveId)];
          }
        }
        break;
      }
      case 'activeTimer': {
        if (!deleted && merged.data) {
          next.activeTimer = merged.data as ActiveTimerState;
          next.activeTimerUpdatedAt = merged.updatedAt;
        }
        break;
      }
      case 'calendarEvent': {
        if (deleted || !merged.data) {
          next.calendarEvents = removeById(
            next.calendarEvents ?? [],
            remote.entityId,
          );
        } else {
          const normalizedEvent = normalizeCalendarEventRecord(
            {
              ...(merged.data as CalendarEvent),
              id: remote.entityId,
              updatedAt: merged.updatedAt,
            },
            merged.updatedAt,
          );
          if (normalizedEvent) {
            next.calendarEvents = upsertById(
              next.calendarEvents ?? [],
              normalizedEvent,
            );
          }
        }
        break;
      }
    }
  }

  next.subjects = sortSubjectsByOrder(next.subjects);
  next.dDayGoals = normalizeSingleMainDDayGoal(next.dDayGoals);

  if (
    next.activeTimer.status === 'idle' &&
    next.activeTimer.subjectId === null &&
    next.lastSelectedSubjectId &&
    next.subjects.some(
      (s) => s.id === next.lastSelectedSubjectId && !s.archived,
    )
  ) {
    next.activeTimer = {
      ...next.activeTimer,
      subjectId: next.lastSelectedSubjectId,
    };
  }

  return next;
}

export function isValidSyncEntityType(value: string): value is SyncEntityType {
  return (
    value === 'settings' ||
    value === 'subject' ||
    value === 'session' ||
    value === 'task' ||
    value === 'multiDayPlan' ||
    value === 'habit' ||
    value === 'dday' ||
    value === 'activeTimer' ||
    value === 'calendarEvent'
  );
}

export function normalizePayloadUpdatedAt<T extends SyncEntityPayload>(
  payload: T,
  updatedAt: number,
): T {
  return {
    ...payload,
    updatedAt,
  };
}
