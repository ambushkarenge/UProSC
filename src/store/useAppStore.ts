import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import {
  applyBackupToCollections,
  type BackupRestoreMode,
  type UProSCUserBackup,
} from '../subapps/backup-sync/backupUtils';
import {
  applyRemoteEnvelopesToCollections,
  collectAllDirtyRefs,
  makeEntityKey,
  normalizeSingleMainDDayGoal,
  sortSubjectsByOrder,
} from '../sync/merge';
import type { MergeableAppCollections, SyncEntityEnvelope } from '../sync/types';
import type {
  ActiveTimerState,
  ActivityCategory,
  CalendarEvent,
  DDayGoal,
  DirtyEntityRef,
  Habit,
  LogicalDate,
  MultiDayTaskPlan,
  SessionActivityType,
  StudySession,
  Subject,
  SyncEntityType,
  SyncTombstone,
  ThemePreference,
  TodoTask,
} from '../types/domain';
import {
  normalizeCalendarEventRecord,
  sortCalendarEvents,
} from '../utils/calendarEvents';
import { splitSessionByLogicalDay } from '../utils/date';
import {
  applyNormalizedTaskSchedule,
  clearFiredReminderKeysForUser,
} from '../utils/reminders';
import { validateLogTimeRange } from '../utils/sessionValidation';
import {
  type MultiDayPlanDraftInput,
  buildMultiDayPlanAndTasks,
} from '../utils/taskSplit';
import {
  applyThemePreference,
  normalizeThemePreference,
} from '../utils/theme';
import { getActiveUserIdSync, setActiveProfileId } from './accountManager';
import {
  DEFAULT_LOCAL_USER_ID,
  clearActiveTimerMirror,
  clearStateSnapshotMirror,
  getUserStoreStorageKey,
  idbStorage,
  readActiveTimerMirror,
  readStateSnapshotMirror,
  saveActiveTimerMirror,
  saveStateSnapshotMirror,
} from './idbStorage';

export const DEFAULT_DAILY_STUDY_GOAL_MINUTES = 120;
export const MIN_DAILY_STUDY_GOAL_MINUTES = 15;
export const MAX_DAILY_STUDY_GOAL_MINUTES = 1440;
export const DEFAULT_COUNTDOWN_DURATION_MS = 25 * 60 * 1000;
const STORE_PERSIST_VERSION = 2;

export const DEFAULT_ACTIVE_TIMER: ActiveTimerState = {
  subjectId: null,
  mode: 'stopwatch',
  status: 'idle',
  segmentStartTime: null,
  accumulatedMs: 0,
  targetDurationMs: DEFAULT_COUNTDOWN_DURATION_MS,
  sessionStartTime: null,
  completedSegments: [],
};

function createId(prefix: string): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function clampDailyGoalMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) {
    return DEFAULT_DAILY_STUDY_GOAL_MINUTES;
  }
  return Math.min(
    MAX_DAILY_STUDY_GOAL_MINUTES,
    Math.max(MIN_DAILY_STUDY_GOAL_MINUTES, Math.round(minutes)),
  );
}

export interface PersistedAppData extends MergeableAppCollections {
  activeUserId: string;
  stateUpdatedAt: number;
}

export interface LogSessionOptions {
  subjectName?: string;
  subjectColor?: string;
  activityType?: SessionActivityType;
  activityCategory?: ActivityCategory;
  activityLabel?: string;
  activityColor?: string;
  source?: 'timer' | 'manual';
}

export interface ManualActivityInput {
  category: ActivityCategory;
  label: string;
  color: string;
  startTime: number;
  endTime: number;
}

export interface ManualEntryInput {
  activityType: SessionActivityType;
  subjectId?: string;
  activityCategory?: ActivityCategory;
  activityLabel?: string;
  activityColor?: string;
  startTime: number;
  endTime: number;
}

export type SessionMutationResult =
  | { ok: true; sessions: StudySession[] }
  | { ok: false; error: string };

export interface AppStoreState extends PersistedAppData {
  hasHydrated: boolean;
  setHasHydrated: (hydrated: boolean) => void;
  setDailyStudyGoalMinutes: (minutes: number) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setLastSelectedSubjectId: (subjectId: string | null) => void;
  setThemePreference: (theme: ThemePreference) => void;
  addSubject: (input: {
    name: string;
    color: string;
    dailyGoalMinutes?: number;
  }) => Subject;
  updateSubject: (
    id: string,
    patch: Partial<Pick<Subject, 'name' | 'color' | 'dailyGoalMinutes'>>,
  ) => void;
  reorderSubjects: (orderedSubjectIds: readonly string[]) => void;
  toggleArchiveSubject: (id: string) => void;
  deleteSubject: (id: string) => void;
  logStudySession: (
    subjectId: string,
    startTime: number,
    endTime: number,
    options?: LogSessionOptions,
  ) => StudySession[];
  logManualActivity: (input: ManualActivityInput) => StudySession[];
  createManualLogEntry: (
    input: ManualEntryInput,
    nowMs?: number,
  ) => SessionMutationResult;
  updateStudySession: (
    sessionId: string,
    input: ManualEntryInput,
    nowMs?: number,
  ) => SessionMutationResult;
  deleteStudySession: (sessionId: string) => void;
  addTask: (
    input: Omit<TodoTask, 'id' | 'completed'> & { completed?: boolean },
  ) => TodoTask;
  updateTask: (
    taskId: string,
    patch: Partial<
      Pick<
        TodoTask,
        | 'title'
        | 'logicalDate'
        | 'completed'
        | 'priority'
        | 'unitTarget'
        | 'unitLabel'
        | 'scheduledTime'
        | 'reminderMinutesBefore'
      >
    >,
  ) => void;
  toggleTask: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  createMultiDayPlan: (input: MultiDayPlanDraftInput) => {
    plan: MultiDayTaskPlan;
    tasks: TodoTask[];
  };
  updateMultiDayPlan: (
    planId: string,
    input: MultiDayPlanDraftInput,
  ) => {
    plan: MultiDayTaskPlan;
    tasks: TodoTask[];
  } | null;
  deleteMultiDayPlan: (planId: string) => void;
  addHabit: (input: { name: string; icon: string; color: string }) => Habit;
  updateHabit: (
    habitId: string,
    patch: Partial<Pick<Habit, 'name' | 'icon' | 'color'>>,
  ) => void;
  toggleHabitDate: (habitId: string, logicalDate: LogicalDate) => void;
  toggleArchiveHabit: (habitId: string) => void;
  deleteHabit: (habitId: string) => void;
  setActiveTimer: (
    next:
      | ActiveTimerState
      | ((previous: ActiveTimerState) => ActiveTimerState),
    updatedAt?: number,
  ) => void;
  addDDayGoal: (
    input: Omit<DDayGoal, 'id' | 'updatedAt' | 'deletedAt'> & { id?: string },
  ) => DDayGoal;
  updateDDayGoal: (
    id: string,
    patch: Partial<
      Pick<DDayGoal, 'title' | 'targetDate' | 'targetStudyHours' | 'isMain'>
    >,
  ) => void;
  setMainDDayGoal: (id: string | null) => void;
  deleteDDayGoal: (id: string) => void;
  addCalendarEvent: (
    input: Omit<CalendarEvent, 'id' | 'updatedAt' | 'deletedAt'> & {
      id?: string;
    },
  ) => CalendarEvent;
  updateCalendarEvent: (
    eventId: string,
    patch: Partial<
      Omit<CalendarEvent, 'id' | 'updatedAt' | 'deletedAt'>
    >,
  ) => void;
  deleteCalendarEvent: (eventId: string) => void;
  importCalendarEvents: (
    events: readonly Omit<CalendarEvent, 'id' | 'updatedAt' | 'deletedAt'>[],
  ) => { added: number; updated: number; skipped: number };
  resetAllData: () => void;
}

function createInitialPersistedData(
  userId: string = getActiveUserIdSync(),
  skipMirror = false,
): PersistedAppData {
  const mirror = skipMirror ? null : readActiveTimerMirror(userId);
  return {
    activeUserId: userId,
    dailyStudyGoalMinutes: DEFAULT_DAILY_STUDY_GOAL_MINUTES,
    soundEnabled: true,
    lastSelectedSubjectId: null,
    themePreference: 'system',
    settingsUpdatedAt: 0,
    subjects: [],
    sessions: [],
    tasks: [],
    multiDayPlans: [],
    habits: [],
    dDayGoals: [],
    calendarEvents: [],
    activeTimer: mirror ? mirror.timer : { ...DEFAULT_ACTIVE_TIMER },
    activeTimerUpdatedAt: mirror ? mirror.updatedAt : 0,
    stateUpdatedAt: mirror ? mirror.updatedAt : 0,
    tombstones: {},
    dirtyEntities: {},
  };
}

export function extractPersistedAppData(state: PersistedAppData): PersistedAppData {
  return {
    activeUserId: state.activeUserId,
    dailyStudyGoalMinutes: state.dailyStudyGoalMinutes,
    soundEnabled: state.soundEnabled,
    lastSelectedSubjectId: state.lastSelectedSubjectId,
    themePreference: normalizeThemePreference(state.themePreference),
    settingsUpdatedAt: state.settingsUpdatedAt,
    subjects: state.subjects,
    sessions: state.sessions,
    tasks: state.tasks,
    multiDayPlans: state.multiDayPlans,
    habits: state.habits,
    dDayGoals: state.dDayGoals,
    calendarEvents: state.calendarEvents ?? [],
    activeTimer: state.activeTimer,
    activeTimerUpdatedAt: state.activeTimerUpdatedAt,
    stateUpdatedAt: state.stateUpdatedAt,
    tombstones: state.tombstones,
    dirtyEntities: state.dirtyEntities,
  };
}

function normalizePersistedPartial(
  s: Partial<PersistedAppData> & {
    dDayGoal?: DDayGoal | null;
    dDayUpdatedAt?: number;
  },
): PersistedAppData {
  const userId =
    typeof s.activeUserId === 'string' && s.activeUserId.length > 0
      ? s.activeUserId
      : DEFAULT_LOCAL_USER_ID;
  const base = createInitialPersistedData(userId, true);
  const subjects = sortSubjectsByOrder(
    Array.isArray(s.subjects) ? s.subjects : [],
  );

  let dDayGoals: DDayGoal[] = [];
  if (Array.isArray(s.dDayGoals)) {
    dDayGoals = normalizeSingleMainDDayGoal(
      s.dDayGoals.map((goal) => ({
        ...goal,
        id: goal.id || 'dday-primary',
        targetStudyHours: Math.max(0, Number(goal.targetStudyHours) || 0),
        isMain: Boolean(goal.isMain),
      })),
    );
  } else if (s.dDayGoal && typeof s.dDayGoal === 'object') {
    const legacy = s.dDayGoal;
    dDayGoals = [
      {
        ...legacy,
        id: legacy.id || 'dday-primary',
        targetStudyHours: Math.max(0, Number(legacy.targetStudyHours) || 0),
        updatedAt: legacy.updatedAt ?? s.dDayUpdatedAt ?? s.stateUpdatedAt ?? 0,
      },
    ];
  }

  const lastSelectedSubjectId =
    typeof s.lastSelectedSubjectId === 'string'
      ? s.lastSelectedSubjectId
      : s.lastSelectedSubjectId === null
        ? null
        : typeof s.activeTimer?.subjectId === 'string'
          ? s.activeTimer.subjectId
          : null;

  let activeTimer = s.activeTimer ?? base.activeTimer;
  if (
    activeTimer.status === 'idle' &&
    activeTimer.subjectId === null &&
    lastSelectedSubjectId &&
    subjects.some((subj) => subj.id === lastSelectedSubjectId && !subj.archived)
  ) {
    activeTimer = {
      ...activeTimer,
      subjectId: lastSelectedSubjectId,
    };
  }

  const normalized: PersistedAppData = {
    ...base,
    ...s,
    activeUserId: userId,
    lastSelectedSubjectId,
    themePreference: normalizeThemePreference(s.themePreference),
    subjects,
    sessions: Array.isArray(s.sessions) ? s.sessions : [],
    tasks: Array.isArray(s.tasks) ? s.tasks : [],
    multiDayPlans: Array.isArray(s.multiDayPlans) ? s.multiDayPlans : [],
    habits: Array.isArray(s.habits)
      ? s.habits.map((habit) => ({
          ...habit,
          archived: Boolean(habit.archived),
          completedDates:
            habit.completedDates && typeof habit.completedDates === 'object'
              ? habit.completedDates
              : {},
          completedDateUpdatedAt:
            habit.completedDateUpdatedAt &&
            typeof habit.completedDateUpdatedAt === 'object'
              ? habit.completedDateUpdatedAt
              : {},
        }))
      : [],
    dDayGoals,
    calendarEvents: Array.isArray(s.calendarEvents)
      ? sortCalendarEvents(
          s.calendarEvents
            .map((item) => normalizeCalendarEventRecord(item, 0))
            .filter((item): item is CalendarEvent => item !== null),
        )
      : [],
    activeTimer,
    tombstones:
      s.tombstones && typeof s.tombstones === 'object' ? s.tombstones : {},
    dirtyEntities:
      s.dirtyEntities && typeof s.dirtyEntities === 'object'
        ? s.dirtyEntities
        : {},
  };

  delete (normalized as unknown as Record<string, unknown>).dDayGoal;
  delete (normalized as unknown as Record<string, unknown>).dDayUpdatedAt;
  return normalized;
}

function parseEnvelopeState(raw: string | null): PersistedAppData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { state?: Partial<PersistedAppData> };
    const s = parsed?.state;
    if (!s || typeof s !== 'object') return null;
    return normalizePersistedPartial(s);
  } catch {
    return null;
  }
}

function pickNewestSerializedEnvelope(
  idbRaw: string | null,
  mirrorRaw: string | null,
): string | null {
  if (!idbRaw) return mirrorRaw;
  if (!mirrorRaw) return idbRaw;

  const idbParsed = parseEnvelopeState(idbRaw);
  const mirrorParsed = parseEnvelopeState(mirrorRaw);
  if (!idbParsed) return mirrorRaw;
  if (!mirrorParsed) return idbRaw;

  return mirrorParsed.stateUpdatedAt > idbParsed.stateUpdatedAt
    ? mirrorRaw
    : idbRaw;
}

const userScopedStateStorage: StateStorage = {
  getItem: async (_name: string): Promise<string | null> => {
    const userId = getActiveUserIdSync();
    const idbRaw = await idbStorage.getItem(getUserStoreStorageKey(userId));
    const mirrorRaw = readStateSnapshotMirror(userId);
    return pickNewestSerializedEnvelope(idbRaw, mirrorRaw);
  },

  setItem: async (_name: string, value: string): Promise<void> => {
    const parsed = parseEnvelopeState(value);
    const targetUserId = parsed?.activeUserId || getActiveUserIdSync();
    await idbStorage.setItem(getUserStoreStorageKey(targetUserId), value);
  },

  removeItem: async (_name: string): Promise<void> => {
    const userId = getActiveUserIdSync();
    await idbStorage.removeItem(getUserStoreStorageKey(userId));
    clearStateSnapshotMirror(userId);
  },
};

function withDirtyMark(
  dirtyEntities: Record<string, DirtyEntityRef>,
  entityType: SyncEntityType,
  entityId: string,
  updatedAt: number,
): Record<string, DirtyEntityRef> {
  const key = makeEntityKey(entityType, entityId);
  return {
    ...dirtyEntities,
    [key]: { entityType, entityId, updatedAt },
  };
}

function withoutTombstone(
  tombstones: Record<string, SyncTombstone>,
  entityType: SyncEntityType,
  entityId: string,
): Record<string, SyncTombstone> {
  const key = makeEntityKey(entityType, entityId);
  if (!(key in tombstones)) return tombstones;
  const next = { ...tombstones };
  delete next[key];
  return next;
}

function withTombstone(
  tombstones: Record<string, SyncTombstone>,
  entityType: SyncEntityType,
  entityId: string,
  deletedAt: number,
): Record<string, SyncTombstone> {
  const key = makeEntityKey(entityType, entityId);
  return {
    ...tombstones,
    [key]: { entityType, entityId, deletedAt },
  };
}

export const useAppStore = create<AppStoreState>()(
  persist(
    (set, get) => ({
      ...createInitialPersistedData(),
      hasHydrated: false,

      setHasHydrated: (hydrated) => set({ hasHydrated: hydrated }),

      setDailyStudyGoalMinutes: (minutes) => {
        const now = Date.now();
        set((state) => ({
          dailyStudyGoalMinutes: clampDailyGoalMinutes(minutes),
          settingsUpdatedAt: now,
          stateUpdatedAt: now,
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'settings',
            'settings',
            now,
          ),
        }));
      },

      setSoundEnabled: (enabled) => {
        const now = Date.now();
        set((state) => ({
          soundEnabled: enabled,
          settingsUpdatedAt: now,
          stateUpdatedAt: now,
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'settings',
            'settings',
            now,
          ),
        }));
      },

      setLastSelectedSubjectId: (subjectId) => {
        const now = Date.now();
        set((state) => {
          if (state.lastSelectedSubjectId === subjectId) {
            return state;
          }
          return {
            lastSelectedSubjectId: subjectId,
            settingsUpdatedAt: now,
            stateUpdatedAt: now,
            dirtyEntities: withDirtyMark(
              state.dirtyEntities,
              'settings',
              'settings',
              now,
            ),
          };
        });
      },

      setThemePreference: (theme) => {
        const normalized = normalizeThemePreference(theme);
        const now = Date.now();
        applyThemePreference(normalized);
        set((state) => ({
          themePreference: normalized,
          settingsUpdatedAt: now,
          stateUpdatedAt: now,
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'settings',
            'settings',
            now,
          ),
        }));
      },

      addSubject: ({ name, color, dailyGoalMinutes = 60 }) => {
        const now = Date.now();
        const existingSubjects = get().subjects;
        const maxOrder = existingSubjects.reduce(
          (max, subj, idx) =>
            Math.max(
              max,
              typeof subj.sortOrder === 'number' && Number.isFinite(subj.sortOrder)
                ? subj.sortOrder
                : idx,
            ),
          -1,
        );
        const created: Subject = {
          id: createId('subj'),
          name: name.trim(),
          color,
          dailyGoalMinutes: Math.max(5, Math.round(dailyGoalMinutes)),
          archived: false,
          sortOrder: maxOrder + 1,
          createdAt: now,
          updatedAt: now,
        };
        set((state) => ({
          subjects: [...state.subjects, created],
          stateUpdatedAt: now,
          tombstones: withoutTombstone(state.tombstones, 'subject', created.id),
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'subject',
            created.id,
            now,
          ),
        }));
        return created;
      },

      updateSubject: (id, patch) => {
        const now = Date.now();
        set((state) => ({
          subjects: state.subjects.map((subject) =>
            subject.id === id
              ? {
                  ...subject,
                  ...patch,
                  name:
                    patch.name !== undefined ? patch.name.trim() : subject.name,
                  dailyGoalMinutes:
                    patch.dailyGoalMinutes !== undefined
                      ? Math.max(5, Math.round(patch.dailyGoalMinutes))
                      : subject.dailyGoalMinutes,
                  updatedAt: now,
                }
              : subject,
          ),
          stateUpdatedAt: now,
          dirtyEntities: withDirtyMark(state.dirtyEntities, 'subject', id, now),
        }));
      },

      reorderSubjects: (orderedSubjectIds) => {
        const now = Date.now();
        set((state) => {
          const byId = new Map(state.subjects.map((s) => [s.id, s]));
          const seen = new Set<string>();
          const reordered: Subject[] = [];

          for (const id of orderedSubjectIds) {
            const found = byId.get(id);
            if (found && !seen.has(id)) {
              seen.add(id);
              reordered.push(found);
            }
          }
          for (const subj of state.subjects) {
            if (!seen.has(subj.id)) {
              reordered.push(subj);
            }
          }

          let nextDirty = state.dirtyEntities;
          let changed = false;
          const stamped = reordered.map((subj, idx) => {
            if (subj.sortOrder === idx) {
              return subj;
            }
            changed = true;
            nextDirty = withDirtyMark(nextDirty, 'subject', subj.id, now);
            return {
              ...subj,
              sortOrder: idx,
              updatedAt: now,
            };
          });

          if (!changed) return state;

          return {
            subjects: stamped,
            stateUpdatedAt: now,
            dirtyEntities: nextDirty,
          };
        });
      },

      toggleArchiveSubject: (id) => {
        const now = Date.now();
        set((state) => {
          const target = state.subjects.find((subject) => subject.id === id);
          const willArchive = target ? !target.archived : false;
          const clearingSelection =
            willArchive && state.lastSelectedSubjectId === id;

          let nextDirty = withDirtyMark(state.dirtyEntities, 'subject', id, now);
          if (clearingSelection) {
            nextDirty = withDirtyMark(nextDirty, 'settings', 'settings', now);
          }

          return {
            subjects: state.subjects.map((subject) =>
              subject.id === id
                ? { ...subject, archived: !subject.archived, updatedAt: now }
                : subject,
            ),
            lastSelectedSubjectId: clearingSelection
              ? null
              : state.lastSelectedSubjectId,
            settingsUpdatedAt: clearingSelection ? now : state.settingsUpdatedAt,
            stateUpdatedAt: now,
            dirtyEntities: nextDirty,
          };
        });
      },

      deleteSubject: (id) => {
        const now = Date.now();
        set((state) => {
          const deletedSubject = state.subjects.find(
            (subject) => subject.id === id,
          );
          const shouldClearActive =
            state.activeTimer.status === 'idle' &&
            state.activeTimer.subjectId === id;
          const nextTimer = shouldClearActive
            ? { ...state.activeTimer, subjectId: null }
            : state.activeTimer;
          if (shouldClearActive) {
            saveActiveTimerMirror(nextTimer, now, state.activeUserId);
          }
          const clearingSelection = state.lastSelectedSubjectId === id;

          let nextDirty = withDirtyMark(state.dirtyEntities, 'subject', id, now);
          if (shouldClearActive) {
            nextDirty = withDirtyMark(nextDirty, 'activeTimer', 'activeTimer', now);
          }
          if (clearingSelection) {
            nextDirty = withDirtyMark(nextDirty, 'settings', 'settings', now);
          }

          // Snapshot subject metadata onto any legacy sessions that lacked a snapshot
          const nextSessions = deletedSubject
            ? state.sessions.map((session) => {
                if (
                  session.subjectId !== id ||
                  session.activityType === 'activity' ||
                  (session.subjectName && session.subjectColor)
                ) {
                  return session;
                }
                nextDirty = withDirtyMark(nextDirty, 'session', session.id, now);
                return {
                  ...session,
                  subjectName: session.subjectName ?? deletedSubject.name,
                  subjectColor: session.subjectColor ?? deletedSubject.color,
                  updatedAt: now,
                };
              })
            : state.sessions;

          return {
            subjects: state.subjects.filter((subject) => subject.id !== id),
            sessions: nextSessions,
            activeTimer: nextTimer,
            activeTimerUpdatedAt: shouldClearActive
              ? now
              : state.activeTimerUpdatedAt,
            lastSelectedSubjectId: clearingSelection
              ? null
              : state.lastSelectedSubjectId,
            settingsUpdatedAt: clearingSelection ? now : state.settingsUpdatedAt,
            stateUpdatedAt: now,
            tombstones: withTombstone(state.tombstones, 'subject', id, now),
            dirtyEntities: nextDirty,
          };
        });
      },

      logStudySession: (subjectId, startTime, endTime, options) => {
        const now = Date.now();
        const currentSubjects = get().subjects;
        const isActivity = options?.activityType === 'activity';
        const matchedSubject = !isActivity
          ? currentSubjects.find((s) => s.id === subjectId)
          : undefined;

        const rawSegments = splitSessionByLogicalDay({
          subjectId,
          startTime,
          endTime,
          subjectName: isActivity
            ? undefined
            : (options?.subjectName ?? matchedSubject?.name),
          subjectColor: isActivity
            ? undefined
            : (options?.subjectColor ?? matchedSubject?.color),
          activityType: options?.activityType ?? 'study',
          activityCategory: options?.activityCategory,
          activityLabel: options?.activityLabel,
          activityColor: options?.activityColor,
          source: options?.source ?? 'timer',
        });
        const segments: StudySession[] = rawSegments.map((seg) => ({
          ...seg,
          updatedAt: now,
        }));
        if (segments.length > 0) {
          set((state) => {
            let nextDirty = state.dirtyEntities;
            let nextTombstones = state.tombstones;
            for (const seg of segments) {
              nextDirty = withDirtyMark(nextDirty, 'session', seg.id, now);
              nextTombstones = withoutTombstone(
                nextTombstones,
                'session',
                seg.id,
              );
            }
            return {
              sessions: [...state.sessions, ...segments],
              stateUpdatedAt: now,
              tombstones: nextTombstones,
              dirtyEntities: nextDirty,
            };
          });
        }
        return segments;
      },

      logManualActivity: ({ category, label, color, startTime, endTime }) => {
        const trimmedLabel = label.trim() || 'Activity';
        return get().logStudySession(`activity:${category}`, startTime, endTime, {
          activityType: 'activity',
          activityCategory: category,
          activityLabel: trimmedLabel,
          activityColor: color,
          source: 'manual',
        });
      },

      createManualLogEntry: (input, nowMs = Date.now()) => {
        const state = get();
        const check = validateLogTimeRange({
          startTime: input.startTime,
          endTime: input.endTime,
          nowMs,
          existingSessions: state.sessions,
          subjects: state.subjects,
        });
        if (!check.ok) {
          return { ok: false, error: check.error };
        }

        if (input.activityType === 'activity') {
          const category = input.activityCategory ?? 'other';
          const label = input.activityLabel?.trim() || 'Activity';
          const color = input.activityColor || '#64748b';
          const created = state.logManualActivity({
            category,
            label,
            color,
            startTime: input.startTime,
            endTime: input.endTime,
          });
          return { ok: true, sessions: created };
        }

        const created = state.logStudySession(
          input.subjectId || 'unassigned',
          input.startTime,
          input.endTime,
          {
            activityType: 'study',
            source: 'manual',
          },
        );
        return { ok: true, sessions: created };
      },

      updateStudySession: (sessionId, input, nowMs = Date.now()) => {
        const state = get();
        const existing = state.sessions.find((s) => s.id === sessionId);
        if (!existing) {
          return { ok: false, error: 'Log entry not found.' };
        }

        const check = validateLogTimeRange({
          startTime: input.startTime,
          endTime: input.endTime,
          nowMs,
          existingSessions: state.sessions,
          subjects: state.subjects,
          excludeSessionId: sessionId,
        });
        if (!check.ok) {
          return { ok: false, error: check.error };
        }

        const now = Date.now();
        const isActivity = input.activityType === 'activity';
        let rawSegments: StudySession[];

        if (isActivity) {
          const category = input.activityCategory ?? 'other';
          const label = input.activityLabel?.trim() || 'Activity';
          const color = input.activityColor || '#64748b';
          rawSegments = splitSessionByLogicalDay({
            subjectId: `activity:${category}`,
            startTime: input.startTime,
            endTime: input.endTime,
            activityType: 'activity',
            activityCategory: category,
            activityLabel: label,
            activityColor: color,
            source: existing.source ?? 'manual',
          });
        } else {
          const targetSubjectId = input.subjectId || 'unassigned';
          const matchedSubject = state.subjects.find(
            (s) => s.id === targetSubjectId,
          );
          const preservedSnapshot =
            !matchedSubject && existing.subjectId === targetSubjectId
              ? {
                  name: existing.subjectName,
                  color: existing.subjectColor,
                }
              : undefined;

          rawSegments = splitSessionByLogicalDay({
            subjectId: targetSubjectId,
            startTime: input.startTime,
            endTime: input.endTime,
            subjectName: matchedSubject?.name ?? preservedSnapshot?.name,
            subjectColor: matchedSubject?.color ?? preservedSnapshot?.color,
            activityType: 'study',
            source: existing.source ?? 'timer',
          });
        }

        if (rawSegments.length === 0) {
          return { ok: false, error: 'Duration must be at least 1 second.' };
        }

        const updatedSegments: StudySession[] = rawSegments.map((seg, idx) => ({
          ...seg,
          id: idx === 0 ? sessionId : seg.id,
          updatedAt: now,
        }));

        set((curr) => {
          const nextSessions: StudySession[] = [];
          let inserted = false;
          for (const s of curr.sessions) {
            if (s.id === sessionId) {
              nextSessions.push(...updatedSegments);
              inserted = true;
            } else {
              nextSessions.push(s);
            }
          }
          if (!inserted) {
            nextSessions.push(...updatedSegments);
          }

          let nextDirty = curr.dirtyEntities;
          let nextTombstones = curr.tombstones;
          for (const seg of updatedSegments) {
            nextDirty = withDirtyMark(nextDirty, 'session', seg.id, now);
            nextTombstones = withoutTombstone(nextTombstones, 'session', seg.id);
          }

          return {
            sessions: nextSessions,
            stateUpdatedAt: now,
            tombstones: nextTombstones,
            dirtyEntities: nextDirty,
          };
        });

        return { ok: true, sessions: updatedSegments };
      },

      deleteStudySession: (sessionId) => {
        const now = Date.now();
        set((state) => ({
          sessions: state.sessions.filter((session) => session.id !== sessionId),
          stateUpdatedAt: now,
          tombstones: withTombstone(state.tombstones, 'session', sessionId, now),
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'session',
            sessionId,
            now,
          ),
        }));
      },

      addTask: (input) => {
        const now = Date.now();
        const hasUnits =
          typeof input.unitTarget === 'number' &&
          Number.isFinite(input.unitTarget) &&
          input.unitTarget > 0;
        const trimmedUnitLabel = input.unitLabel?.trim();
        const created = applyNormalizedTaskSchedule<TodoTask>({
          ...input,
          id: createId('task'),
          title: input.title.trim(),
          completed: input.completed ?? false,
          updatedAt: now,
          ...(hasUnits
            ? {
                unitTarget: Math.round(input.unitTarget!),
                unitLabel: trimmedUnitLabel || 'units',
              }
            : {}),
        });
        if (!hasUnits) {
          delete created.unitTarget;
          delete created.unitLabel;
        }
        set((state) => ({
          tasks: [...state.tasks, created],
          stateUpdatedAt: now,
          tombstones: withoutTombstone(state.tombstones, 'task', created.id),
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'task',
            created.id,
            now,
          ),
        }));
        return created;
      },

      updateTask: (taskId, patch) => {
        const now = Date.now();
        set((state) => {
          let updated = false;
          const nextTasks = state.tasks.map((task) => {
            if (task.id !== taskId) return task;
            updated = true;
            let next: TodoTask = {
              ...task,
              ...patch,
              title:
                patch.title !== undefined ? patch.title.trim() : task.title,
              updatedAt: now,
            };

            if ('scheduledTime' in patch || 'reminderMinutesBefore' in patch) {
              next = applyNormalizedTaskSchedule(
                next,
                'scheduledTime' in patch ? patch.scheduledTime : task.scheduledTime,
                'reminderMinutesBefore' in patch
                  ? patch.reminderMinutesBefore
                  : task.reminderMinutesBefore,
              );
            }

            if ('unitTarget' in patch) {
              if (
                typeof patch.unitTarget === 'number' &&
                Number.isFinite(patch.unitTarget) &&
                patch.unitTarget > 0
              ) {
                next.unitTarget = Math.round(patch.unitTarget);
                const label =
                  'unitLabel' in patch
                    ? patch.unitLabel?.trim()
                    : next.unitLabel?.trim();
                next.unitLabel = label || 'units';
              } else {
                delete next.unitTarget;
                delete next.unitLabel;
              }
            } else if ('unitLabel' in patch) {
              const label = patch.unitLabel?.trim();
              if (next.unitTarget !== undefined) {
                next.unitLabel = label || 'units';
              } else {
                delete next.unitLabel;
              }
            }

            return next;
          });

          if (!updated) return state;

          return {
            tasks: nextTasks,
            stateUpdatedAt: now,
            tombstones: withoutTombstone(state.tombstones, 'task', taskId),
            dirtyEntities: withDirtyMark(state.dirtyEntities, 'task', taskId, now),
          };
        });
      },

      toggleTask: (taskId) => {
        const now = Date.now();
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === taskId
              ? { ...task, completed: !task.completed, updatedAt: now }
              : task,
          ),
          stateUpdatedAt: now,
          dirtyEntities: withDirtyMark(state.dirtyEntities, 'task', taskId, now),
        }));
      },

      deleteTask: (taskId) => {
        const now = Date.now();
        set((state) => ({
          tasks: state.tasks.filter((task) => task.id !== taskId),
          stateUpdatedAt: now,
          tombstones: withTombstone(state.tombstones, 'task', taskId, now),
          dirtyEntities: withDirtyMark(state.dirtyEntities, 'task', taskId, now),
        }));
      },

      createMultiDayPlan: (input) => {
        const now = Date.now();
        const { plan, tasks: createdTasks } = buildMultiDayPlanAndTasks(input, {
          nowMs: now,
          createId,
        });

        set((state) => {
          let nextDirty = withDirtyMark(
            state.dirtyEntities,
            'multiDayPlan',
            plan.id,
            now,
          );
          let nextTombstones = withoutTombstone(
            state.tombstones,
            'multiDayPlan',
            plan.id,
          );

          for (const task of createdTasks) {
            nextDirty = withDirtyMark(nextDirty, 'task', task.id, now);
            nextTombstones = withoutTombstone(nextTombstones, 'task', task.id);
          }

          return {
            multiDayPlans: [...state.multiDayPlans, plan],
            tasks: [...state.tasks, ...createdTasks],
            stateUpdatedAt: now,
            tombstones: nextTombstones,
            dirtyEntities: nextDirty,
          };
        });

        return { plan, tasks: createdTasks };
      },

      updateMultiDayPlan: (planId, input) => {
        const current = get();
        const existingPlan = current.multiDayPlans.find((p) => p.id === planId);
        if (!existingPlan) {
          return null;
        }

        const now = Date.now();
        const existingLinkedTasks = current.tasks.filter(
          (task) => task.parentMultiDayId === planId,
        );
        const { plan, tasks: nextLinkedTasks } = buildMultiDayPlanAndTasks(
          input,
          {
            planId,
            existingTasks: existingLinkedTasks,
            nowMs: now,
            createId,
          },
        );

        const keptTaskIds = new Set(nextLinkedTasks.map((task) => task.id));
        const removedTasks = existingLinkedTasks.filter(
          (task) => !keptTaskIds.has(task.id),
        );

        set((state) => {
          let nextDirty = withDirtyMark(
            state.dirtyEntities,
            'multiDayPlan',
            plan.id,
            now,
          );
          let nextTombstones = withoutTombstone(
            state.tombstones,
            'multiDayPlan',
            plan.id,
          );

          for (const removed of removedTasks) {
            nextTombstones = withTombstone(
              nextTombstones,
              'task',
              removed.id,
              now,
            );
            nextDirty = withDirtyMark(nextDirty, 'task', removed.id, now);
          }

          for (const task of nextLinkedTasks) {
            nextTombstones = withoutTombstone(nextTombstones, 'task', task.id);
            nextDirty = withDirtyMark(nextDirty, 'task', task.id, now);
          }

          const remainingOtherTasks = state.tasks.filter(
            (task) => task.parentMultiDayId !== planId,
          );

          return {
            multiDayPlans: state.multiDayPlans.map((p) =>
              p.id === planId ? plan : p,
            ),
            tasks: [...remainingOtherTasks, ...nextLinkedTasks],
            stateUpdatedAt: now,
            tombstones: nextTombstones,
            dirtyEntities: nextDirty,
          };
        });

        return { plan, tasks: nextLinkedTasks };
      },

      deleteMultiDayPlan: (planId) => {
        const now = Date.now();
        set((state) => {
          const removedTasks = state.tasks.filter(
            (task) => task.parentMultiDayId === planId,
          );
          let nextDirty = withDirtyMark(
            state.dirtyEntities,
            'multiDayPlan',
            planId,
            now,
          );
          let nextTombstones = withTombstone(
            state.tombstones,
            'multiDayPlan',
            planId,
            now,
          );

          for (const task of removedTasks) {
            nextTombstones = withTombstone(
              nextTombstones,
              'task',
              task.id,
              now,
            );
            nextDirty = withDirtyMark(nextDirty, 'task', task.id, now);
          }

          return {
            multiDayPlans: state.multiDayPlans.filter(
              (plan) => plan.id !== planId,
            ),
            tasks: state.tasks.filter(
              (task) => task.parentMultiDayId !== planId,
            ),
            stateUpdatedAt: now,
            tombstones: nextTombstones,
            dirtyEntities: nextDirty,
          };
        });
      },

      addHabit: ({ name, icon, color }) => {
        const now = Date.now();
        const created: Habit = {
          id: createId('habit'),
          name: name.trim(),
          icon,
          color,
          archived: false,
          createdAt: now,
          updatedAt: now,
          completedDates: {},
          completedDateUpdatedAt: {},
        };
        set((state) => ({
          habits: [...state.habits, created],
          stateUpdatedAt: now,
          tombstones: withoutTombstone(state.tombstones, 'habit', created.id),
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'habit',
            created.id,
            now,
          ),
        }));
        return created;
      },

      updateHabit: (habitId, patch) => {
        const now = Date.now();
        set((state) => {
          let found = false;
          const nextHabits = state.habits.map((habit) => {
            if (habit.id !== habitId) return habit;
            found = true;
            const trimmedName =
              patch.name !== undefined ? patch.name.trim() : habit.name;
            return {
              ...habit,
              ...patch,
              name: trimmedName || habit.name,
              updatedAt: now,
            };
          });
          if (!found) return state;
          return {
            habits: nextHabits,
            stateUpdatedAt: now,
            tombstones: withoutTombstone(state.tombstones, 'habit', habitId),
            dirtyEntities: withDirtyMark(
              state.dirtyEntities,
              'habit',
              habitId,
              now,
            ),
          };
        });
      },

      toggleHabitDate: (habitId, logicalDate) => {
        const now = Date.now();
        set((state) => {
          let found = false;
          const nextHabits = state.habits.map((habit) => {
            if (habit.id !== habitId) return habit;
            found = true;
            const nextCompletedDates = { ...(habit.completedDates ?? {}) };
            const nextDateUpdatedAt = { ...(habit.completedDateUpdatedAt ?? {}) };
            if (nextCompletedDates[logicalDate]) {
              delete nextCompletedDates[logicalDate];
            } else {
              nextCompletedDates[logicalDate] = true;
            }
            nextDateUpdatedAt[logicalDate] = now;
            return {
              ...habit,
              updatedAt: now,
              completedDates: nextCompletedDates,
              completedDateUpdatedAt: nextDateUpdatedAt,
            };
          });
          if (!found) return state;
          return {
            habits: nextHabits,
            stateUpdatedAt: now,
            tombstones: withoutTombstone(state.tombstones, 'habit', habitId),
            dirtyEntities: withDirtyMark(
              state.dirtyEntities,
              'habit',
              habitId,
              now,
            ),
          };
        });
      },

      toggleArchiveHabit: (habitId) => {
        const now = Date.now();
        set((state) => {
          let found = false;
          const nextHabits = state.habits.map((habit) => {
            if (habit.id !== habitId) return habit;
            found = true;
            return { ...habit, archived: !habit.archived, updatedAt: now };
          });
          if (!found) return state;
          return {
            habits: nextHabits,
            stateUpdatedAt: now,
            tombstones: withoutTombstone(state.tombstones, 'habit', habitId),
            dirtyEntities: withDirtyMark(
              state.dirtyEntities,
              'habit',
              habitId,
              now,
            ),
          };
        });
      },

      deleteHabit: (habitId) => {
        const now = Date.now();
        set((state) => ({
          habits: state.habits.filter((habit) => habit.id !== habitId),
          stateUpdatedAt: now,
          tombstones: withTombstone(state.tombstones, 'habit', habitId, now),
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'habit',
            habitId,
            now,
          ),
        }));
      },

      setActiveTimer: (next, updatedAt = Date.now()) => {
        const prev = get();
        const nextTimer =
          typeof next === 'function' ? next(prev.activeTimer) : next;
        saveActiveTimerMirror(nextTimer, updatedAt, prev.activeUserId);
        set((state) => ({
          activeTimer: nextTimer,
          activeTimerUpdatedAt: updatedAt,
          stateUpdatedAt: Math.max(state.stateUpdatedAt, updatedAt),
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'activeTimer',
            'activeTimer',
            updatedAt,
          ),
        }));
      },

      addDDayGoal: ({ id, title, targetDate, targetStudyHours, isMain = false }) => {
        const now = Date.now();
        const created: DDayGoal = {
          id: id ?? createId('dday'),
          title: title.trim(),
          targetDate,
          targetStudyHours: Math.max(0, Math.min(5000, Math.round(targetStudyHours))),
          isMain: Boolean(isMain),
          updatedAt: now,
        };
        set((state) => {
          let nextDirty = withDirtyMark(
            state.dirtyEntities,
            'dday',
            created.id,
            now,
          );
          const nextGoals = created.isMain
            ? state.dDayGoals.map((goal) => {
                if (!goal.isMain) return goal;
                nextDirty = withDirtyMark(nextDirty, 'dday', goal.id, now);
                return { ...goal, isMain: false, updatedAt: now };
              })
            : state.dDayGoals;

          return {
            dDayGoals: [...nextGoals, created],
            stateUpdatedAt: now,
            tombstones: withoutTombstone(state.tombstones, 'dday', created.id),
            dirtyEntities: nextDirty,
          };
        });
        return created;
      },

      updateDDayGoal: (id, patch) => {
        const now = Date.now();
        set((state) => {
          const settingMain = patch.isMain === true;
          let nextDirty = withDirtyMark(state.dirtyEntities, 'dday', id, now);
          return {
            dDayGoals: state.dDayGoals.map((goal) => {
              if (goal.id === id) {
                return {
                  ...goal,
                  ...patch,
                  title:
                    patch.title !== undefined ? patch.title.trim() : goal.title,
                  targetStudyHours:
                    patch.targetStudyHours !== undefined
                      ? Math.max(
                          0,
                          Math.min(5000, Math.round(patch.targetStudyHours)),
                        )
                      : goal.targetStudyHours,
                  isMain:
                    patch.isMain !== undefined ? patch.isMain : goal.isMain,
                  updatedAt: now,
                };
              }
              if (settingMain && goal.isMain) {
                nextDirty = withDirtyMark(nextDirty, 'dday', goal.id, now);
                return { ...goal, isMain: false, updatedAt: now };
              }
              return goal;
            }),
            stateUpdatedAt: now,
            tombstones: withoutTombstone(state.tombstones, 'dday', id),
            dirtyEntities: nextDirty,
          };
        });
      },

      setMainDDayGoal: (id) => {
        const now = Date.now();
        set((state) => {
          let nextDirty = state.dirtyEntities;
          let changed = false;
          const nextGoals = state.dDayGoals.map((goal) => {
            const shouldBeMain = id !== null && goal.id === id;
            if (Boolean(goal.isMain) === shouldBeMain) {
              return goal;
            }
            changed = true;
            nextDirty = withDirtyMark(nextDirty, 'dday', goal.id, now);
            return { ...goal, isMain: shouldBeMain, updatedAt: now };
          });
          if (!changed) return state;
          return {
            dDayGoals: nextGoals,
            stateUpdatedAt: now,
            dirtyEntities: nextDirty,
          };
        });
      },

      deleteDDayGoal: (id) => {
        const now = Date.now();
        set((state) => ({
          dDayGoals: state.dDayGoals.filter((goal) => goal.id !== id),
          stateUpdatedAt: now,
          tombstones: withTombstone(state.tombstones, 'dday', id, now),
          dirtyEntities: withDirtyMark(state.dirtyEntities, 'dday', id, now),
        }));
      },

      addCalendarEvent: (input) => {
        const now = Date.now();
        const eventId = input.id?.trim() || createId('ev');
        const created =
          normalizeCalendarEventRecord(
            {
              ...input,
              id: eventId,
              externalSource: input.externalSource ?? 'uprosc',
              updatedAt: now,
            },
            now,
          ) ?? {
            id: eventId,
            title: input.title.trim() || 'Untitled Event',
            startDate: input.startDate,
            allDay: true,
            category: input.category,
            externalSource: input.externalSource ?? 'uprosc',
            updatedAt: now,
          };

        set((state) => ({
          calendarEvents: sortCalendarEvents([
            ...(state.calendarEvents ?? []).filter((e) => e.id !== created.id),
            created,
          ]),
          stateUpdatedAt: now,
          tombstones: withoutTombstone(state.tombstones, 'calendarEvent', created.id),
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'calendarEvent',
            created.id,
            now,
          ),
        }));
        return created;
      },

      updateCalendarEvent: (eventId, patch) => {
        const now = Date.now();
        set((state) => {
          const currentList = state.calendarEvents ?? [];
          const existing = currentList.find((e) => e.id === eventId);
          if (!existing) return state;

          const updated = normalizeCalendarEventRecord(
            {
              ...existing,
              ...patch,
              id: existing.id,
              updatedAt: now,
            },
            now,
          );
          if (!updated) return state;

          return {
            calendarEvents: sortCalendarEvents(
              currentList.map((e) => (e.id === eventId ? updated : e)),
            ),
            stateUpdatedAt: now,
            tombstones: withoutTombstone(state.tombstones, 'calendarEvent', eventId),
            dirtyEntities: withDirtyMark(
              state.dirtyEntities,
              'calendarEvent',
              eventId,
              now,
            ),
          };
        });
      },

      deleteCalendarEvent: (eventId) => {
        const now = Date.now();
        set((state) => ({
          calendarEvents: (state.calendarEvents ?? []).filter(
            (e) => e.id !== eventId,
          ),
          stateUpdatedAt: now,
          tombstones: withTombstone(state.tombstones, 'calendarEvent', eventId, now),
          dirtyEntities: withDirtyMark(
            state.dirtyEntities,
            'calendarEvent',
            eventId,
            now,
          ),
        }));
      },

      importCalendarEvents: (events) => {
        const now = Date.now();
        let added = 0;
        let updated = 0;
        let skipped = 0;

        set((state) => {
          const nextEvents = (state.calendarEvents ?? []).slice();
          let nextTombstones = state.tombstones;
          let nextDirty = state.dirtyEntities;

          const uidIndex = new Map<string, number>();
          nextEvents.forEach((ev, idx) => {
            if (ev.externalUid) {
              uidIndex.set(ev.externalUid, idx);
            }
          });

          for (const rawCandidate of events) {
            const existingIdx = rawCandidate.externalUid
              ? uidIndex.get(rawCandidate.externalUid)
              : undefined;
            const existing =
              existingIdx !== undefined ? nextEvents[existingIdx] : undefined;

            const normalized = normalizeCalendarEventRecord(
              {
                ...rawCandidate,
                id: existing?.id ?? createId('ev'),
                externalSource: rawCandidate.externalSource ?? 'ics',
                googleEventId: existing?.googleEventId ?? rawCandidate.googleEventId,
                googleEtag: existing?.googleEtag ?? rawCandidate.googleEtag,
                updatedAt: now,
              },
              now,
            );
            if (!normalized) {
              skipped += 1;
              continue;
            }

            if (existing && existingIdx !== undefined) {
              const unchanged =
                existing.title === normalized.title &&
                existing.startDate === normalized.startDate &&
                (existing.endDate ?? existing.startDate) ===
                  (normalized.endDate ?? normalized.startDate) &&
                Boolean(existing.allDay) === Boolean(normalized.allDay) &&
                existing.startTime === normalized.startTime &&
                existing.endTime === normalized.endTime &&
                existing.category === normalized.category &&
                (existing.location ?? '') === (normalized.location ?? '') &&
                (existing.notes ?? '') === (normalized.notes ?? '');

              if (unchanged) {
                skipped += 1;
                continue;
              }
              nextEvents[existingIdx] = normalized;
              nextTombstones = withoutTombstone(
                nextTombstones,
                'calendarEvent',
                normalized.id,
              );
              nextDirty = withDirtyMark(
                nextDirty,
                'calendarEvent',
                normalized.id,
                now,
              );
              updated += 1;
            } else {
              if (normalized.externalUid) {
                uidIndex.set(normalized.externalUid, nextEvents.length);
              }
              nextEvents.push(normalized);
              nextTombstones = withoutTombstone(
                nextTombstones,
                'calendarEvent',
                normalized.id,
              );
              nextDirty = withDirtyMark(
                nextDirty,
                'calendarEvent',
                normalized.id,
                now,
              );
              added += 1;
            }
          }

          if (added === 0 && updated === 0) {
            return state;
          }

          return {
            calendarEvents: sortCalendarEvents(nextEvents),
            stateUpdatedAt: now,
            tombstones: nextTombstones,
            dirtyEntities: nextDirty,
          };
        });

        return { added, updated, skipped };
      },

      resetAllData: () => {
        const targetUserId = getActiveUserIdSync();
        clearActiveTimerMirror(targetUserId);
        clearStateSnapshotMirror(targetUserId);
        clearFiredReminderKeysForUser(targetUserId);
        void idbStorage.removeItem(getUserStoreStorageKey(targetUserId));
        applyThemePreference('system');
        set({
          ...createInitialPersistedData(targetUserId, true),
        });
      },
    }),
    {
      name: 'uprosc-app-state',
      version: STORE_PERSIST_VERSION,
      storage: createJSONStorage(() => userScopedStateStorage),
      partialize: (state): PersistedAppData => extractPersistedAppData(state),
      onRehydrateStorage: () => (rehydratedState) => {
        if (!rehydratedState) return;
        applyThemePreference(
          normalizeThemePreference(rehydratedState.themePreference),
        );
        const userId = rehydratedState.activeUserId || getActiveUserIdSync();
        const mirror = readActiveTimerMirror(userId);
        if (
          mirror &&
          mirror.updatedAt > rehydratedState.activeTimerUpdatedAt
        ) {
          rehydratedState.setActiveTimer(mirror.timer, mirror.updatedAt);
        } else if (
          rehydratedState.activeTimer.status === 'idle' &&
          rehydratedState.activeTimer.subjectId === null &&
          rehydratedState.lastSelectedSubjectId &&
          rehydratedState.subjects.some(
            (s) => s.id === rehydratedState.lastSelectedSubjectId && !s.archived,
          )
        ) {
          rehydratedState.setActiveTimer(
            {
              ...rehydratedState.activeTimer,
              subjectId: rehydratedState.lastSelectedSubjectId,
            },
            rehydratedState.activeTimerUpdatedAt || Date.now(),
          );
        }
        rehydratedState.setHasHydrated(true);
      },
    },
  ),
);

function serializePersistedEnvelope(data: PersistedAppData): string {
  return JSON.stringify({
    state: extractPersistedAppData(data),
    version: STORE_PERSIST_VERSION,
  });
}

/**
 * Synchronously snapshots both active timer and full user state into `localStorage`
 * so `pagehide` / mobile Safari tab kills never lose data.
 */
export function flushCurrentUserSnapshotSync(): void {
  const state = useAppStore.getState();
  const userId = state.activeUserId || getActiveUserIdSync();
  const persisted = extractPersistedAppData({
    ...state,
    activeUserId: userId,
  });
  saveActiveTimerMirror(
    persisted.activeTimer,
    persisted.activeTimerUpdatedAt,
    userId,
  );
  saveStateSnapshotMirror(userId, serializePersistedEnvelope(persisted));
}

/**
 * Flushes the active user's state to both the synchronous `localStorage` safety
 * mirror and IndexedDB.
 */
export async function flushCurrentUserToStorage(): Promise<void> {
  flushCurrentUserSnapshotSync();
  const state = useAppStore.getState();
  const userId = state.activeUserId || getActiveUserIdSync();
  const envelope = serializePersistedEnvelope({
    ...extractPersistedAppData(state),
    activeUserId: userId,
  });
  await idbStorage.setItem(getUserStoreStorageKey(userId), envelope);
}

/**
 * Loads isolated persisted state for `userId` from IndexedDB + synchronous mirrors.
 */
export async function loadPersistedDataForUser(
  userId: string,
): Promise<PersistedAppData> {
  const idbRaw = await idbStorage.getItem(getUserStoreStorageKey(userId));
  const mirrorRaw = readStateSnapshotMirror(userId);
  const newestRaw = pickNewestSerializedEnvelope(idbRaw, mirrorRaw);
  const parsed = parseEnvelopeState(newestRaw);

  const base = parsed
    ? { ...parsed, activeUserId: userId }
    : createInitialPersistedData(userId, true);

  const timerMirror = readActiveTimerMirror(userId);
  if (timerMirror && timerMirror.updatedAt > base.activeTimerUpdatedAt) {
    base.activeTimer = timerMirror.timer;
    base.activeTimerUpdatedAt = timerMirror.updatedAt;
    base.stateUpdatedAt = Math.max(base.stateUpdatedAt, timerMirror.updatedAt);
  }

  return base;
}

/**
 * Hydrates Zustand synchronously for `userId` without bleeding state from any other user.
 */
export async function hydrateStoreForUser(userId: string): Promise<void> {
  const data = await loadPersistedDataForUser(userId);
  applyThemePreference(normalizeThemePreference(data.themePreference));
  useAppStore.setState({
    ...data,
    hasHydrated: true,
  });
}

/**
 * Safely switches the active user profile: flushes outgoing user data first,
 * activates `nextUserId`, and loads `nextUserId`'s isolated IndexedDB workspace.
 */
export async function switchActiveUserStore(nextUserId: string): Promise<void> {
  const currentUserId = useAppStore.getState().activeUserId;
  if (currentUserId && currentUserId !== nextUserId) {
    await flushCurrentUserToStorage();
  }
  await setActiveProfileId(nextUserId);
  await hydrateStoreForUser(nextUserId);
}

/**
 * Explicitly copies the current local profile's data into a newly registered cloud
 * user profile (only called when the user explicitly opts in) and marks all items dirty.
 */
export async function copyCurrentUserDataToCloudProfile(
  targetUserId: string,
): Promise<void> {
  const source = extractPersistedAppData(useAppStore.getState());
  const now = Date.now();
  const cloned: PersistedAppData = {
    ...source,
    activeUserId: targetUserId,
    stateUpdatedAt: now,
    dirtyEntities: collectAllDirtyRefs(source, now),
  };
  const serialized = serializePersistedEnvelope(cloned);
  saveActiveTimerMirror(cloned.activeTimer, cloned.activeTimerUpdatedAt, targetUserId);
  saveStateSnapshotMirror(targetUserId, serialized);
  await idbStorage.setItem(getUserStoreStorageKey(targetUserId), serialized);
  await setActiveProfileId(targetUserId);
  useAppStore.setState({
    ...cloned,
    hasHydrated: true,
  });
}

/**
 * Applies remote synced envelopes and clears only dirty entries whose `updatedAt`
 * is <= the snapshot pushed in this sync cycle.
 */
export async function applySyncedResultForUser(
  userId: string,
  remoteEntities: readonly SyncEntityEnvelope[],
  pushedWatermark: Record<string, number>,
): Promise<void> {
  const clearSettledDirty = (
    dirtyEntities: Record<string, DirtyEntityRef>,
  ): Record<string, DirtyEntityRef> => {
    const nextDirty: Record<string, DirtyEntityRef> = {};
    for (const [key, ref] of Object.entries(dirtyEntities)) {
      const pushedAt = pushedWatermark[key];
      if (pushedAt === undefined || ref.updatedAt > pushedAt) {
        nextDirty[key] = ref;
      }
    }
    return nextDirty;
  };

  if (useAppStore.getState().activeUserId === userId) {
    useAppStore.setState((state) => {
      const current = extractPersistedAppData(state);
      const merged = applyRemoteEnvelopesToCollections(current, remoteEntities);
      const nextDirty = clearSettledDirty(merged.dirtyEntities);
      const nextTimer = merged.activeTimer;
      const nextTimerUpdatedAt = merged.activeTimerUpdatedAt;
      if (nextTimerUpdatedAt > state.activeTimerUpdatedAt) {
        saveActiveTimerMirror(nextTimer, nextTimerUpdatedAt, userId);
      }
      applyThemePreference(normalizeThemePreference(merged.themePreference));

      return {
        ...merged,
        dirtyEntities: nextDirty,
        stateUpdatedAt: Date.now(),
      };
    });
    await flushCurrentUserToStorage();
    return;
  }

  // If user switched profiles while sync was in-flight, persist strictly under target userId
  const stored = await loadPersistedDataForUser(userId);
  const merged = applyRemoteEnvelopesToCollections(stored, remoteEntities);
  const nextData: PersistedAppData = {
    ...stored,
    ...merged,
    activeUserId: userId,
    dirtyEntities: clearSettledDirty(merged.dirtyEntities),
    stateUpdatedAt: Date.now(),
  };
  const serialized = serializePersistedEnvelope(nextData);
  saveStateSnapshotMirror(userId, serialized);
  await idbStorage.setItem(getUserStoreStorageKey(userId), serialized);
}

/**
 * Imports a validated UProSC JSON backup strictly into the currently active user's
 * isolated state (`activeUserId`) without leaking into or modifying any other profile.
 */
export async function importBackupForActiveUser(
  backup: UProSCUserBackup,
  mode: BackupRestoreMode,
  nowMs = Date.now(),
): Promise<{
  userId: string;
  mode: BackupRestoreMode;
  subjectsCount: number;
  sessionsCount: number;
  tasksCount: number;
  multiDayPlansCount: number;
  habitsCount: number;
  dDayGoalsCount: number;
  calendarEventsCount: number;
}> {
  const currentState = useAppStore.getState();
  const targetUserId = currentState.activeUserId || getActiveUserIdSync();
  const currentPersisted = extractPersistedAppData({
    ...currentState,
    activeUserId: targetUserId,
  });

  const nextData = applyBackupToCollections(
    currentPersisted,
    backup,
    mode,
    nowMs,
  );

  saveActiveTimerMirror(
    nextData.activeTimer,
    nextData.activeTimerUpdatedAt,
    targetUserId,
  );
  applyThemePreference(normalizeThemePreference(nextData.themePreference));

  useAppStore.setState({
    ...nextData,
    activeUserId: targetUserId,
    hasHydrated: true,
  });

  await flushCurrentUserToStorage();

  return {
    userId: targetUserId,
    mode,
    subjectsCount: nextData.subjects.length,
    sessionsCount: nextData.sessions.length,
    tasksCount: nextData.tasks.length,
    multiDayPlansCount: nextData.multiDayPlans.length,
    habitsCount: nextData.habits.length,
    dDayGoalsCount: nextData.dDayGoals.length,
    calendarEventsCount: (nextData.calendarEvents ?? []).length,
  };
}
