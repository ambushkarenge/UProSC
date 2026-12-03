import {
  applyRemoteEnvelopesToCollections,
  collectAllDirtyRefs,
  makeEntityKey,
  normalizeSingleMainDDayGoal,
  sortSubjectsByOrder,
} from '../../sync/merge';
import type { MergeableAppCollections, SyncEntityEnvelope } from '../../sync/types';
import type {
  ActiveTimerState,
  CalendarEvent,
  DDayGoal,
  DirtyEntityRef,
  Habit,
  MultiDayTaskPlan,
  StudySession,
  Subject,
  SyncEntityType,
  SyncTombstone,
  TaskPriority,
  ThemePreference,
  TodoTask,
  UserProfile,
  UserSettingsData,
} from '../../types/domain';
import {
  normalizeCalendarEventRecord,
  sortCalendarEvents,
} from '../../utils/calendarEvents';
import { applyNormalizedTaskSchedule } from '../../utils/reminders';
import { normalizeThemePreference } from '../../utils/theme';

export const BACKUP_FORMAT = 'uprosc-user-backup' as const;
export const BACKUP_VERSION = 1 as const;

const FALLBACK_COUNTDOWN_MS = 25 * 60 * 1000;
const MIN_GOAL_MIN = 15;
const MAX_GOAL_MIN = 1440;
const DEFAULT_GOAL_MIN = 120;

export interface UProSCUserBackupData {
  dailyStudyGoalMinutes: number;
  soundEnabled: boolean;
  lastSelectedSubjectId: string | null;
  themePreference?: ThemePreference;
  settingsUpdatedAt: number;
  subjects: Subject[];
  sessions: StudySession[];
  tasks: TodoTask[];
  multiDayPlans: MultiDayTaskPlan[];
  habits: Habit[];
  dDayGoals: DDayGoal[];
  calendarEvents?: CalendarEvent[];
  activeTimer: ActiveTimerState;
  activeTimerUpdatedAt: number;
  tombstones: Record<string, SyncTombstone>;
}

export interface UProSCUserBackup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: number;
  sourceUserId: string;
  sourceUsername: string;
  sourceDisplayName: string;
  data: UProSCUserBackupData;
}

export interface BackupSummaryCounts {
  subjects: number;
  sessions: number;
  tasks: number;
  multiDayPlans: number;
  habits: number;
  dDayGoals: number;
  calendarEvents: number;
  tombstones: number;
}

export interface BackupSummary {
  sourceUserId: string;
  sourceUsername: string;
  sourceDisplayName: string;
  exportedAt: number;
  counts: BackupSummaryCounts;
}

export type BackupParseResult =
  | { ok: true; backup: UProSCUserBackup; summary: BackupSummary }
  | { ok: false; error: string };

export type BackupRestoreMode = 'merge' | 'replace';

export interface BackupCollectionsState extends MergeableAppCollections {
  activeUserId: string;
  stateUpdatedAt: number;
}

function clampGoal(minutes: unknown): number {
  const n = Number(minutes);
  if (!Number.isFinite(n)) return DEFAULT_GOAL_MIN;
  return Math.min(MAX_GOAL_MIN, Math.max(MIN_GOAL_MIN, Math.round(n)));
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeActiveTimer(raw: unknown): ActiveTimerState {
  if (!raw || typeof raw !== 'object') {
    return {
      subjectId: null,
      mode: 'stopwatch',
      status: 'idle',
      segmentStartTime: null,
      accumulatedMs: 0,
      targetDurationMs: FALLBACK_COUNTDOWN_MS,
      sessionStartTime: null,
      completedSegments: [],
    };
  }

  const candidate = raw as Partial<ActiveTimerState>;
  const mode = candidate.mode === 'countdown' ? 'countdown' : 'stopwatch';
  const status =
    candidate.status === 'running' || candidate.status === 'paused'
      ? candidate.status
      : 'idle';

  return {
    subjectId: typeof candidate.subjectId === 'string' ? candidate.subjectId : null,
    mode,
    status,
    segmentStartTime:
      typeof candidate.segmentStartTime === 'number' &&
      Number.isFinite(candidate.segmentStartTime)
        ? candidate.segmentStartTime
        : null,
    accumulatedMs:
      typeof candidate.accumulatedMs === 'number' &&
      Number.isFinite(candidate.accumulatedMs)
        ? Math.max(0, candidate.accumulatedMs)
        : 0,
    targetDurationMs:
      typeof candidate.targetDurationMs === 'number' &&
      Number.isFinite(candidate.targetDurationMs) &&
      candidate.targetDurationMs > 0
        ? candidate.targetDurationMs
        : FALLBACK_COUNTDOWN_MS,
    sessionStartTime:
      typeof candidate.sessionStartTime === 'number' &&
      Number.isFinite(candidate.sessionStartTime)
        ? candidate.sessionStartTime
        : null,
    completedSegments: Array.isArray(candidate.completedSegments)
      ? candidate.completedSegments.filter(
          (seg) =>
            Boolean(seg) &&
            typeof seg.startTime === 'number' &&
            typeof seg.endTime === 'number',
        )
      : [],
  };
}

/**
 * Builds a strictly user-scoped JSON backup payload from the currently active
 * user's persisted collections and profile metadata.
 */
export function buildUserBackupPayload(
  collections: MergeableAppCollections,
  profile: Pick<UserProfile, 'id' | 'username' | 'displayName'>,
  nowMs = Date.now(),
): UProSCUserBackup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: nowMs,
    sourceUserId: profile.id,
    sourceUsername: profile.username,
    sourceDisplayName: profile.displayName,
    data: {
      dailyStudyGoalMinutes: clampGoal(collections.dailyStudyGoalMinutes),
      soundEnabled: Boolean(collections.soundEnabled),
      lastSelectedSubjectId: collections.lastSelectedSubjectId ?? null,
      themePreference: normalizeThemePreference(collections.themePreference),
      settingsUpdatedAt: collections.settingsUpdatedAt,
      subjects: cloneJson(collections.subjects),
      sessions: cloneJson(collections.sessions),
      tasks: cloneJson(collections.tasks),
      multiDayPlans: cloneJson(collections.multiDayPlans),
      habits: cloneJson(collections.habits),
      dDayGoals: cloneJson(collections.dDayGoals),
      calendarEvents: cloneJson(collections.calendarEvents ?? []),
      activeTimer: cloneJson(collections.activeTimer),
      activeTimerUpdatedAt: collections.activeTimerUpdatedAt,
      tombstones: cloneJson(collections.tombstones),
    },
  };
}

export function summarizeBackup(backup: UProSCUserBackup): BackupSummary {
  return {
    sourceUserId: backup.sourceUserId,
    sourceUsername: backup.sourceUsername,
    sourceDisplayName: backup.sourceDisplayName,
    exportedAt: backup.exportedAt,
    counts: {
      subjects: backup.data.subjects.length,
      sessions: backup.data.sessions.length,
      tasks: backup.data.tasks.length,
      multiDayPlans: backup.data.multiDayPlans.length,
      habits: backup.data.habits.length,
      dDayGoals: backup.data.dDayGoals.length,
      calendarEvents: backup.data.calendarEvents?.length ?? 0,
      tombstones: Object.keys(backup.data.tombstones).length,
    },
  };
}

function isRecordWithStringId(value: unknown): value is { id: string } {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as { id?: unknown }).id === 'string' &&
    (value as { id: string }).id.trim().length > 0
  );
}

/**
 * Validates and normalizes an untrusted JSON string into a `UProSCUserBackup`.
 */
export function validateAndParseUserBackup(rawText: string): BackupParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste or select a UProSC backup file.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'That does not look like a valid backup file.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'This backup file is not in a supported format.' };
  }

  const candidate = parsed as Partial<UProSCUserBackup>;
  if (candidate.format !== BACKUP_FORMAT) {
    return {
      ok: false,
      error: 'Unsupported backup file format. Please choose a UProSC backup file.',
    };
  }
  if (candidate.version !== BACKUP_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup version "${String(candidate.version ?? 'unknown')}".`,
    };
  }
  if (!candidate.data || typeof candidate.data !== 'object') {
    return { ok: false, error: 'This backup file is missing your saved data.' };
  }

  const data = candidate.data as Partial<UProSCUserBackupData>;
  if (
    !Array.isArray(data.subjects) ||
    !Array.isArray(data.sessions) ||
    !Array.isArray(data.tasks) ||
    !Array.isArray(data.habits)
  ) {
    return {
      ok: false,
      error:
        'This backup file is missing required study items (subjects, logs, tasks, or habits).',
    };
  }

  const exportedAt =
    typeof candidate.exportedAt === 'number' && Number.isFinite(candidate.exportedAt)
      ? candidate.exportedAt
      : Date.now();

  const subjects = sortSubjectsByOrder(
    data.subjects.filter(isRecordWithStringId).map((s) => ({
      ...s,
      archived: Boolean(s.archived),
      dailyGoalMinutes: Math.max(5, Math.round(Number(s.dailyGoalMinutes) || 60)),
      createdAt:
        typeof s.createdAt === 'number' && Number.isFinite(s.createdAt)
          ? s.createdAt
          : exportedAt,
      updatedAt:
        typeof s.updatedAt === 'number' && Number.isFinite(s.updatedAt)
          ? s.updatedAt
          : (s.createdAt ?? exportedAt),
    })),
  );

  const sessions = data.sessions
    .filter(
      (s): s is StudySession =>
        isRecordWithStringId(s) &&
        typeof s.startTime === 'number' &&
        typeof s.endTime === 'number' &&
        typeof s.logicalDate === 'string',
    )
    .map((s) => ({
      ...s,
      durationSeconds: Math.max(0, Number(s.durationSeconds) || 0),
      updatedAt:
        typeof s.updatedAt === 'number' && Number.isFinite(s.updatedAt)
          ? s.updatedAt
          : s.endTime,
    }));

  const tasks: TodoTask[] = data.tasks
    .filter(
      (t): t is TodoTask =>
        isRecordWithStringId(t) &&
        typeof t.title === 'string' &&
        typeof t.logicalDate === 'string',
    )
    .map((t) => {
      const priority: TaskPriority =
        t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium';
      return applyNormalizedTaskSchedule<TodoTask>({
        ...t,
        completed: Boolean(t.completed),
        priority,
        updatedAt:
          typeof t.updatedAt === 'number' && Number.isFinite(t.updatedAt)
            ? t.updatedAt
            : exportedAt,
      });
    });

  const multiDayPlans: MultiDayTaskPlan[] = Array.isArray(data.multiDayPlans)
    ? data.multiDayPlans
        .filter(
          (p): p is MultiDayTaskPlan =>
            isRecordWithStringId(p) &&
            typeof p.title === 'string' &&
            typeof p.startDate === 'string' &&
            typeof p.endDate === 'string',
        )
        .map((p) => {
          const priority: TaskPriority =
            p.priority === 'high' || p.priority === 'low' ? p.priority : 'medium';
          return {
            ...p,
            splitEvenly: Boolean(p.splitEvenly),
            priority,
            updatedAt:
              typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt)
                ? p.updatedAt
                : exportedAt,
          };
        })
    : [];

  const habits = data.habits
    .filter((h): h is Habit => isRecordWithStringId(h) && typeof h.name === 'string')
    .map((h) => ({
      ...h,
      icon: typeof h.icon === 'string' && h.icon ? h.icon : 'flame',
      color: typeof h.color === 'string' && h.color ? h.color : '#0ea5e9',
      archived: Boolean(h.archived),
      createdAt:
        typeof h.createdAt === 'number' && Number.isFinite(h.createdAt)
          ? h.createdAt
          : exportedAt,
      updatedAt:
        typeof h.updatedAt === 'number' && Number.isFinite(h.updatedAt)
          ? h.updatedAt
          : (h.createdAt ?? exportedAt),
      completedDates:
        h.completedDates && typeof h.completedDates === 'object'
          ? { ...h.completedDates }
          : {},
      completedDateUpdatedAt:
        h.completedDateUpdatedAt && typeof h.completedDateUpdatedAt === 'object'
          ? { ...h.completedDateUpdatedAt }
          : {},
    }));

  const dDayGoals = Array.isArray(data.dDayGoals)
    ? normalizeSingleMainDDayGoal(
        data.dDayGoals
          .filter(
            (g): g is DDayGoal =>
              isRecordWithStringId(g) &&
              typeof g.title === 'string' &&
              typeof g.targetDate === 'string',
          )
          .map((g) => ({
            ...g,
            targetStudyHours: Math.max(0, Number(g.targetStudyHours) || 0),
            isMain: Boolean(g.isMain),
            updatedAt:
              typeof g.updatedAt === 'number' && Number.isFinite(g.updatedAt)
                ? g.updatedAt
                : exportedAt,
          })),
      )
    : [];

  const calendarEvents = Array.isArray(data.calendarEvents)
    ? sortCalendarEvents(
        data.calendarEvents
          .map((item) => normalizeCalendarEventRecord(item, exportedAt))
          .filter((item): item is CalendarEvent => item !== null),
      )
    : [];

  const tombstones: Record<string, SyncTombstone> = {};
  if (data.tombstones && typeof data.tombstones === 'object') {
    for (const [key, value] of Object.entries(data.tombstones)) {
      if (
        value &&
        typeof value === 'object' &&
        typeof value.entityType === 'string' &&
        typeof value.entityId === 'string' &&
        typeof value.deletedAt === 'number'
      ) {
        tombstones[key] = {
          entityType: value.entityType,
          entityId: value.entityId,
          deletedAt: value.deletedAt,
        };
      }
    }
  }

  const normalizedBackup: UProSCUserBackup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    sourceUserId:
      typeof candidate.sourceUserId === 'string' && candidate.sourceUserId
        ? candidate.sourceUserId
        : 'unknown',
    sourceUsername:
      typeof candidate.sourceUsername === 'string' && candidate.sourceUsername
        ? candidate.sourceUsername
        : 'backup',
    sourceDisplayName:
      typeof candidate.sourceDisplayName === 'string' && candidate.sourceDisplayName
        ? candidate.sourceDisplayName
        : 'Backup Profile',
    data: {
      dailyStudyGoalMinutes: clampGoal(data.dailyStudyGoalMinutes),
      soundEnabled: data.soundEnabled !== false,
      lastSelectedSubjectId:
        typeof data.lastSelectedSubjectId === 'string'
          ? data.lastSelectedSubjectId
          : null,
      themePreference: normalizeThemePreference(data.themePreference),
      settingsUpdatedAt:
        typeof data.settingsUpdatedAt === 'number' &&
        Number.isFinite(data.settingsUpdatedAt)
          ? data.settingsUpdatedAt
          : exportedAt,
      subjects,
      sessions,
      tasks,
      multiDayPlans,
      habits,
      dDayGoals,
      calendarEvents,
      activeTimer: normalizeActiveTimer(data.activeTimer),
      activeTimerUpdatedAt:
        typeof data.activeTimerUpdatedAt === 'number' &&
        Number.isFinite(data.activeTimerUpdatedAt)
          ? data.activeTimerUpdatedAt
          : 0,
      tombstones,
    },
  };

  return {
    ok: true,
    backup: normalizedBackup,
    summary: summarizeBackup(normalizedBackup),
  };
}

function buildEnvelopesFromBackup(
  backup: UProSCUserBackup,
  current: BackupCollectionsState,
): SyncEntityEnvelope[] {
  const envelopes: SyncEntityEnvelope[] = [];
  const data = backup.data;

  const settingsPayload: UserSettingsData = {
    id: 'settings',
    dailyStudyGoalMinutes: data.dailyStudyGoalMinutes,
    soundEnabled: data.soundEnabled,
    lastSelectedSubjectId: data.lastSelectedSubjectId,
    themePreference: normalizeThemePreference(data.themePreference),
    updatedAt: data.settingsUpdatedAt,
  };
  if (data.settingsUpdatedAt > current.settingsUpdatedAt) {
    envelopes.push({
      entityType: 'settings',
      entityId: 'settings',
      data: settingsPayload,
      updatedAt: data.settingsUpdatedAt,
      deletedAt: null,
    });
  }

  for (const subject of data.subjects) {
    envelopes.push({
      entityType: 'subject',
      entityId: subject.id,
      data: subject,
      updatedAt: subject.updatedAt ?? subject.createdAt ?? backup.exportedAt,
      deletedAt: null,
    });
  }
  for (const session of data.sessions) {
    envelopes.push({
      entityType: 'session',
      entityId: session.id,
      data: session,
      updatedAt: session.updatedAt ?? session.endTime ?? backup.exportedAt,
      deletedAt: null,
    });
  }
  for (const task of data.tasks) {
    envelopes.push({
      entityType: 'task',
      entityId: task.id,
      data: task,
      updatedAt: task.updatedAt ?? backup.exportedAt,
      deletedAt: null,
    });
  }
  for (const plan of data.multiDayPlans) {
    envelopes.push({
      entityType: 'multiDayPlan',
      entityId: plan.id,
      data: plan,
      updatedAt: plan.updatedAt ?? backup.exportedAt,
      deletedAt: null,
    });
  }
  for (const habit of data.habits) {
    envelopes.push({
      entityType: 'habit',
      entityId: habit.id,
      data: habit,
      updatedAt: habit.updatedAt ?? habit.createdAt ?? backup.exportedAt,
      deletedAt: null,
    });
  }
  for (const goal of data.dDayGoals) {
    envelopes.push({
      entityType: 'dday',
      entityId: goal.id,
      data: goal,
      updatedAt: goal.updatedAt ?? backup.exportedAt,
      deletedAt: null,
    });
  }
  for (const ev of data.calendarEvents ?? []) {
    envelopes.push({
      entityType: 'calendarEvent',
      entityId: ev.id,
      data: ev,
      updatedAt: ev.updatedAt ?? backup.exportedAt,
      deletedAt: null,
    });
  }

  for (const tomb of Object.values(data.tombstones)) {
    envelopes.push({
      entityType: tomb.entityType,
      entityId: tomb.entityId,
      data: null,
      updatedAt: tomb.deletedAt,
      deletedAt: tomb.deletedAt,
    });
  }

  if (
    current.activeTimer.status === 'idle' &&
    data.activeTimerUpdatedAt > current.activeTimerUpdatedAt
  ) {
    envelopes.push({
      entityType: 'activeTimer',
      entityId: 'activeTimer',
      data: data.activeTimer,
      updatedAt: data.activeTimerUpdatedAt,
      deletedAt: null,
    });
  }

  return envelopes;
}

function markDirtyChangedEntities(
  before: MergeableAppCollections,
  after: MergeableAppCollections,
  nowMs: number,
): Record<string, DirtyEntityRef> {
  const dirty: Record<string, DirtyEntityRef> = { ...after.dirtyEntities };
  const mark = (entityType: SyncEntityType, entityId: string, updatedAt: number) => {
    dirty[makeEntityKey(entityType, entityId)] = {
      entityType,
      entityId,
      updatedAt,
    };
  };

  if (
    before.settingsUpdatedAt !== after.settingsUpdatedAt ||
    before.dailyStudyGoalMinutes !== after.dailyStudyGoalMinutes ||
    before.soundEnabled !== after.soundEnabled ||
    before.lastSelectedSubjectId !== after.lastSelectedSubjectId ||
    normalizeThemePreference(before.themePreference) !==
      normalizeThemePreference(after.themePreference)
  ) {
    mark('settings', 'settings', Math.max(after.settingsUpdatedAt, nowMs));
  }

  const diffList = <T extends { id: string; updatedAt?: number }>(
    type: SyncEntityType,
    prevList: readonly T[],
    nextList: readonly T[],
  ) => {
    const prevById = new Map(prevList.map((item) => [item.id, item]));
    for (const item of nextList) {
      const prev = prevById.get(item.id);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(item)) {
        mark(type, item.id, Math.max(item.updatedAt ?? 0, nowMs));
      }
    }
  };

  diffList('subject', before.subjects, after.subjects);
  diffList('session', before.sessions, after.sessions);
  diffList('task', before.tasks, after.tasks);
  diffList('multiDayPlan', before.multiDayPlans, after.multiDayPlans);
  diffList('habit', before.habits, after.habits);
  diffList('dday', before.dDayGoals, after.dDayGoals);
  diffList(
    'calendarEvent',
    before.calendarEvents ?? [],
    after.calendarEvents ?? [],
  );

  if (
    JSON.stringify(before.activeTimer) !== JSON.stringify(after.activeTimer)
  ) {
    mark('activeTimer', 'activeTimer', Math.max(after.activeTimerUpdatedAt, nowMs));
  }

  for (const [key, tomb] of Object.entries(after.tombstones)) {
    const prevTomb = before.tombstones[key];
    if (!prevTomb || prevTomb.deletedAt !== tomb.deletedAt) {
      mark(tomb.entityType, tomb.entityId, Math.max(tomb.deletedAt, nowMs));
    }
  }

  return dirty;
}

/**
 * Applies a validated `UProSCUserBackup` strictly to `current.activeUserId`
 * in either `'merge'` (CRDT/LWW) or `'replace'` mode.
 */
export function applyBackupToCollections(
  current: BackupCollectionsState,
  backup: UProSCUserBackup,
  mode: BackupRestoreMode,
  nowMs = Date.now(),
): BackupCollectionsState {
  if (mode === 'merge') {
    const envelopes = buildEnvelopesFromBackup(backup, current);
    const merged = applyRemoteEnvelopesToCollections(current, envelopes);
    return {
      ...merged,
      activeUserId: current.activeUserId,
      stateUpdatedAt: nowMs,
      dirtyEntities: markDirtyChangedEntities(current, merged, nowMs),
    };
  }

  // Replace mode: keep activeUserId strictly isolated; tombstone removed local IDs for cloud sync
  const data = backup.data;
  const tombstones: Record<string, SyncTombstone> = { ...data.tombstones };
  const dirty: Record<string, DirtyEntityRef> = {};

  const stampReplaceRemoved = (
    type: SyncEntityType,
    prevItems: readonly { id: string }[],
    nextItems: readonly { id: string }[],
  ) => {
    const nextIds = new Set(nextItems.map((item) => item.id));
    for (const prev of prevItems) {
      if (!nextIds.has(prev.id)) {
        const key = makeEntityKey(type, prev.id);
        tombstones[key] = { entityType: type, entityId: prev.id, deletedAt: nowMs };
        dirty[key] = { entityType: type, entityId: prev.id, updatedAt: nowMs };
      }
    }
  };

  const stampItems = <T extends { id: string; updatedAt?: number }>(
    list: readonly T[],
  ): T[] =>
    list.map((item) => ({
      ...cloneJson(item),
      updatedAt: Math.max(item.updatedAt ?? 0, nowMs),
    }));

  const subjects = sortSubjectsByOrder(stampItems(data.subjects));
  const sessions = stampItems(data.sessions);
  const tasks = stampItems(data.tasks);
  const multiDayPlans = stampItems(data.multiDayPlans);
  const habits = stampItems(data.habits);
  const dDayGoals = normalizeSingleMainDDayGoal(stampItems(data.dDayGoals));
  const calendarEvents = sortCalendarEvents(stampItems(data.calendarEvents ?? []));

  stampReplaceRemoved('subject', current.subjects, subjects);
  stampReplaceRemoved('session', current.sessions, sessions);
  stampReplaceRemoved('task', current.tasks, tasks);
  stampReplaceRemoved('multiDayPlan', current.multiDayPlans, multiDayPlans);
  stampReplaceRemoved('habit', current.habits, habits);
  stampReplaceRemoved('dday', current.dDayGoals, dDayGoals);
  stampReplaceRemoved(
    'calendarEvent',
    current.calendarEvents ?? [],
    calendarEvents,
  );

  const nextActiveTimer =
    current.activeTimer.status !== 'idle' && data.activeTimer.status === 'idle'
      ? current.activeTimer
      : cloneJson(data.activeTimer);
  const nextActiveTimerUpdatedAt = Math.max(
    current.activeTimerUpdatedAt,
    data.activeTimerUpdatedAt,
    nowMs,
  );

  const replaced: BackupCollectionsState = {
    activeUserId: current.activeUserId,
    dailyStudyGoalMinutes: clampGoal(data.dailyStudyGoalMinutes),
    soundEnabled: data.soundEnabled,
    lastSelectedSubjectId: data.lastSelectedSubjectId,
    themePreference: normalizeThemePreference(data.themePreference),
    settingsUpdatedAt: Math.max(data.settingsUpdatedAt, nowMs),
    subjects,
    sessions,
    tasks,
    multiDayPlans,
    habits,
    dDayGoals,
    calendarEvents,
    activeTimer: nextActiveTimer,
    activeTimerUpdatedAt: nextActiveTimerUpdatedAt,
    tombstones,
    dirtyEntities: {},
    stateUpdatedAt: nowMs,
  };

  replaced.dirtyEntities = {
    ...dirty,
    ...collectAllDirtyRefs(replaced, nowMs),
  };

  return replaced;
}

/** Triggers a client-side `.json` file download via `Blob` + `<a download>`. */
export function downloadUserBackupJson(filename: string, content: string): boolean {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }

  const blob = new Blob([content], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);

  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename.endsWith('.json') ? filename : `${filename}.json`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } finally {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }
}
