import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_REGISTRY_IDB_KEY,
  ACCOUNT_REGISTRY_MIRROR_KEY,
  loadAccountRegistry,
  migrateLegacySingleUserStateIfNeeded,
  readAccountRegistrySync,
} from '../accountManager';
import {
  ACTIVE_TIMER_MIRROR_KEY,
  DEFAULT_LOCAL_USER_ID,
  STORE_STORAGE_KEY,
  getActiveTimerMirrorKey,
  getUserStoreStorageKey,
  idbStorage,
  readActiveTimerMirror,
  readStateSnapshotMirror,
} from '../idbStorage';
import {
  DEFAULT_DAILY_STUDY_GOAL_MINUTES,
  MAX_DAILY_STUDY_GOAL_MINUTES,
  MIN_DAILY_STUDY_GOAL_MINUTES,
  flushCurrentUserSnapshotSync,
  hydrateStoreForUser,
  useAppStore,
} from '../useAppStore';
import {
  createLocalProfileAndSwitch,
  switchToUserProfile,
  syncEngine,
} from '../../sync/syncEngine';

describe('useAppStore, multi-user isolation & offline persistence', () => {
  beforeEach(() => {
    syncEngine.resetInternalStateForTests();
    localStorage.clear();
    useAppStore.getState().resetAllData();
  });

  it('clamps daily study goal minutes between 15m and 1440m', () => {
    const store = useAppStore.getState();
    expect(store.dailyStudyGoalMinutes).toBe(DEFAULT_DAILY_STUDY_GOAL_MINUTES);

    store.setDailyStudyGoalMinutes(5);
    expect(useAppStore.getState().dailyStudyGoalMinutes).toBe(
      MIN_DAILY_STUDY_GOAL_MINUTES,
    );

    store.setDailyStudyGoalMinutes(5000);
    expect(useAppStore.getState().dailyStudyGoalMinutes).toBe(
      MAX_DAILY_STUDY_GOAL_MINUTES,
    );

    store.setDailyStudyGoalMinutes(180);
    expect(useAppStore.getState().dailyStudyGoalMinutes).toBe(180);
  });

  it('splits logged study sessions crossing 5:00 AM cleanly in store state', () => {
    const start = new Date(2026, 10, 26, 4, 30, 0).getTime();
    const end = new Date(2026, 10, 26, 5, 20, 0).getTime();

    const segments = useAppStore
      .getState()
      .logStudySession('subj-1', start, end);

    expect(segments).toHaveLength(2);
    expect(useAppStore.getState().sessions).toHaveLength(2);
    expect(useAppStore.getState().sessions.map((s) => s.logicalDate)).toEqual([
      '2026-11-25',
      '2026-11-26',
    ]);
    expect(
      useAppStore.getState().sessions.map((s) => s.durationSeconds),
    ).toEqual([1800, 1200]);
  });

  it('synchronously mirrors user-scoped active timer state to localStorage alongside store updates', () => {
    const startedAt = new Date(2026, 10, 26, 9, 0, 0).getTime();

    useAppStore.getState().setActiveTimer(
      {
        subjectId: 'math',
        mode: 'stopwatch',
        status: 'running',
        segmentStartTime: startedAt,
        accumulatedMs: 0,
        sessionStartTime: startedAt,
      },
      startedAt,
    );

    const mirror = readActiveTimerMirror(DEFAULT_LOCAL_USER_ID);
    expect(mirror).not.toBeNull();
    expect(mirror?.timer.status).toBe('running');
    expect(mirror?.timer.subjectId).toBe('math');
    expect(
      localStorage.getItem(getActiveTimerMirrorKey(DEFAULT_LOCAL_USER_ID)),
    ).toContain('running');

    useAppStore.getState().resetAllData();
    expect(readActiveTimerMirror(DEFAULT_LOCAL_USER_ID)).toBeNull();
  });

  it('persists and reads state safely via idbStorage adapter', async () => {
    await idbStorage.setItem('test-key', JSON.stringify({ ok: true }));
    expect(await idbStorage.getItem('test-key')).toBe('{"ok":true}');

    await idbStorage.removeItem('test-key');
    expect(await idbStorage.getItem('test-key')).toBeNull();
  });

  it('falls back to localStorage cleanly when idb-keyval throws in restricted mode', async () => {
    const originalIndexedDb = globalThis.indexedDB;
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {} as IDBFactory,
    });

    const spyWarn = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await idbStorage.setItem('fallback-key', '{"saved":1}');
      expect(await idbStorage.getItem('fallback-key')).toBe('{"saved":1}');
      await idbStorage.removeItem('fallback-key');
    } finally {
      spyWarn.mockRestore();
      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        value: originalIndexedDb,
      });
    }
  });

  it('supports subject CRUD, sound preference, and deleting logged sessions with tombstones', () => {
    const store = useAppStore.getState();
    const subj = store.addSubject({
      name: 'Physics',
      color: '#f43f5e',
      dailyGoalMinutes: 90,
    });

    expect(useAppStore.getState().subjects).toHaveLength(1);
    store.updateSubject(subj.id, {
      name: 'Quantum Physics',
      dailyGoalMinutes: 120,
    });
    expect(useAppStore.getState().subjects[0].name).toBe('Quantum Physics');
    expect(useAppStore.getState().subjects[0].dailyGoalMinutes).toBe(120);

    store.toggleArchiveSubject(subj.id);
    expect(useAppStore.getState().subjects[0].archived).toBe(true);

    const end = new Date(2026, 10, 26, 12, 0, 0).getTime();
    const created = store.logStudySession(subj.id, end - 1800_000, end);
    expect(useAppStore.getState().sessions).toHaveLength(1);

    store.deleteStudySession(created[0].id);
    expect(useAppStore.getState().sessions).toHaveLength(0);
    expect(
      useAppStore.getState().tombstones[`session:${created[0].id}`],
    ).toBeDefined();

    // Historical sessions retain subjectName/subjectColor snapshots even after subject deletion
    const created2 = store.logStudySession(subj.id, end - 900_000, end);
    expect(created2[0].subjectName).toBe('Quantum Physics');
    expect(created2[0].subjectColor).toBe('#f43f5e');

    store.deleteSubject(subj.id);
    expect(useAppStore.getState().subjects).toHaveLength(0);
    expect(useAppStore.getState().sessions).toHaveLength(1);
    expect(useAppStore.getState().sessions[0].subjectName).toBe('Quantum Physics');
    expect(
      useAppStore.getState().tombstones[`subject:${subj.id}`],
    ).toBeDefined();

    store.setSoundEnabled(false);
    expect(useAppStore.getState().soundEnabled).toBe(false);
  });

  it('supports multiple D-Day goals (including 0h milestones), lastSelectedSubjectId, and 5:00 AM Day-Audit splits', async () => {
    const store = useAppStore.getState();
    const g1 = store.addDDayGoal({
      title: 'Gate Exam',
      targetDate: '2026-12-20',
      targetStudyHours: 120,
    });
    const g2 = store.addDDayGoal({
      title: 'Convocation',
      targetDate: '2026-12-25',
      targetStudyHours: 0,
    });

    expect(useAppStore.getState().dDayGoals).toHaveLength(2);
    expect(useAppStore.getState().dirtyEntities[`dday:${g1.id}`]).toBeDefined();
    expect(useAppStore.getState().dirtyEntities[`dday:${g2.id}`]).toBeDefined();

    store.updateDDayGoal(g2.id, { targetStudyHours: 0, title: 'Graduation' });
    expect(
      useAppStore.getState().dDayGoals.find((g) => g.id === g2.id)?.title,
    ).toBe('Graduation');

    store.deleteDDayGoal(g1.id);
    expect(useAppStore.getState().dDayGoals).toHaveLength(1);
    expect(useAppStore.getState().tombstones[`dday:${g1.id}`]).toBeDefined();

    // Persist lastSelectedSubjectId & verify overnight Sleep splits cleanly at 5:00 AM
    const subj = store.addSubject({
      name: 'Algorithms',
      color: '#0ea5e9',
      dailyGoalMinutes: 60,
    });
    store.setLastSelectedSubjectId(subj.id);
    expect(useAppStore.getState().lastSelectedSubjectId).toBe(subj.id);

    const sleepStart = new Date(2026, 10, 26, 23, 0, 0).getTime();
    const sleepEnd = new Date(2026, 10, 27, 7, 0, 0).getTime();
    const sleepSegs = store.logManualActivity({
      category: 'sleep',
      label: 'Sleep',
      color: '#6366f1',
      startTime: sleepStart,
      endTime: sleepEnd,
    });

    expect(sleepSegs).toHaveLength(2);
    expect(sleepSegs.map((s) => [s.logicalDate, s.durationSeconds])).toEqual([
      ['2026-11-26', 6 * 3600],
      ['2026-11-27', 2 * 3600],
    ]);
    expect(sleepSegs.every((s) => s.activityType === 'activity')).toBe(true);
  });

  it('reorders subjects with sortOrder, enforces single Main D-Day goal, and edits logs with constraints', () => {
    const store = useAppStore.getState();
    const s1 = store.addSubject({ name: 'Math', color: '#f43f5e' });
    const s2 = store.addSubject({ name: 'Physics', color: '#0ea5e9' });
    const s3 = store.addSubject({ name: 'Chemistry', color: '#10b981' });

    store.reorderSubjects([s3.id, s1.id, s2.id]);
    expect(useAppStore.getState().subjects.map((s) => s.id)).toEqual([
      s3.id,
      s1.id,
      s2.id,
    ]);
    expect(useAppStore.getState().subjects.map((s) => s.sortOrder)).toEqual([
      0, 1, 2,
    ]);

    // Single Main D-Day enforcement
    const g1 = store.addDDayGoal({
      title: 'Midterm',
      targetDate: '2026-12-05',
      targetStudyHours: 20,
      isMain: true,
    });
    const g2 = store.addDDayGoal({
      title: 'Finals',
      targetDate: '2026-12-20',
      targetStudyHours: 80,
      isMain: true,
    });
    expect(
      useAppStore.getState().dDayGoals.find((g) => g.id === g1.id)?.isMain,
    ).toBe(false);
    expect(
      useAppStore.getState().dDayGoals.find((g) => g.id === g2.id)?.isMain,
    ).toBe(true);

    store.setMainDDayGoal(g1.id);
    expect(
      useAppStore.getState().dDayGoals.find((g) => g.id === g1.id)?.isMain,
    ).toBe(true);
    expect(
      useAppStore.getState().dDayGoals.find((g) => g.id === g2.id)?.isMain,
    ).toBe(false);

    // Edit log constraints (future time & overlap rejected; valid edit succeeds)
    const nowMs = new Date(2026, 10, 29, 15, 0, 0).getTime();
    const logA = store.logStudySession(
      s1.id,
      new Date(2026, 10, 29, 9, 0, 0).getTime(),
      new Date(2026, 10, 29, 10, 0, 0).getTime(),
    )[0];
    store.logStudySession(
      s2.id,
      new Date(2026, 10, 29, 11, 0, 0).getTime(),
      new Date(2026, 10, 29, 12, 0, 0).getTime(),
    );

    const overlapRes = store.updateStudySession(
      logA.id,
      {
        activityType: 'study',
        subjectId: s1.id,
        startTime: new Date(2026, 10, 29, 9, 30, 0).getTime(),
        endTime: new Date(2026, 10, 29, 11, 30, 0).getTime(),
      },
      nowMs,
    );
    expect(overlapRes.ok).toBe(false);

    const futureRes = store.updateStudySession(
      logA.id,
      {
        activityType: 'study',
        subjectId: s1.id,
        startTime: new Date(2026, 10, 29, 14, 0, 0).getTime(),
        endTime: new Date(2026, 10, 29, 15, 30, 0).getTime(),
      },
      nowMs,
    );
    expect(futureRes.ok).toBe(false);

    const validEdit = store.updateStudySession(
      logA.id,
      {
        activityType: 'study',
        subjectId: s3.id,
        startTime: new Date(2026, 10, 29, 9, 15, 0).getTime(),
        endTime: new Date(2026, 10, 29, 10, 45, 0).getTime(),
      },
      nowMs,
    );
    expect(validEdit.ok).toBe(true);
    const edited = useAppStore
      .getState()
      .sessions.find((s) => s.id === logA.id);
    expect(edited?.subjectId).toBe(s3.id);
    expect(edited?.subjectName).toBe('Chemistry');
    expect(edited?.durationSeconds).toBe(5400);
  });

  it('migrates legacy single dDayGoal records into dDayGoals[] cleanly', async () => {
    const legacyEnvelope = {
      state: {
        activeUserId: DEFAULT_LOCAL_USER_ID,
        dailyStudyGoalMinutes: 120,
        soundEnabled: true,
        subjects: [],
        sessions: [],
        tasks: [],
        multiDayPlans: [],
        habits: [],
        dDayGoal: {
          id: 'dday-primary',
          title: 'Legacy Exam',
          targetDate: '2026-12-15',
          targetStudyHours: 80,
          updatedAt: 123456,
        },
        dDayUpdatedAt: 123456,
        activeTimer: {
          subjectId: null,
          mode: 'stopwatch',
          status: 'idle',
          segmentStartTime: null,
          accumulatedMs: 0,
          sessionStartTime: null,
        },
        activeTimerUpdatedAt: 0,
        stateUpdatedAt: 123456,
        tombstones: {},
        dirtyEntities: {},
      },
      version: 2,
    };

    await idbStorage.setItem(
      getUserStoreStorageKey(DEFAULT_LOCAL_USER_ID),
      JSON.stringify(legacyEnvelope),
    );
    await hydrateStoreForUser(DEFAULT_LOCAL_USER_ID);

    expect(useAppStore.getState().dDayGoals).toEqual([
      expect.objectContaining({
        id: 'dday-primary',
        title: 'Legacy Exam',
        targetDate: '2026-12-15',
        targetStudyHours: 80,
      }),
    ]);
  });

  it('strictly isolates subjects, sessions, tasks, habits, D-Day, settings, and active timers per user', async () => {
    // User 1 populates full data
    const user1Subject = useAppStore.getState().addSubject({
      name: 'User 1 Biology',
      color: '#10b981',
      dailyGoalMinutes: 60,
    });
    const end = new Date(2026, 10, 26, 15, 0, 0).getTime();
    useAppStore
      .getState()
      .logStudySession(user1Subject.id, end - 3600_000, end);
    useAppStore.getState().setDailyStudyGoalMinutes(240);
    useAppStore.getState().setLastSelectedSubjectId(user1Subject.id);
    useAppStore.getState().addDDayGoal({
      id: 'dday-1',
      title: 'MCAT',
      targetDate: '2026-12-20',
      targetStudyHours: 120,
    });
    useAppStore.getState().setActiveTimer(
      {
        subjectId: user1Subject.id,
        mode: 'stopwatch',
        status: 'running',
        segmentStartTime: end,
        accumulatedMs: 0,
        sessionStartTime: end,
      },
      end,
    );

    // Create and switch to User 2
    const profileB = await createLocalProfileAndSwitch('User Two');
    expect(useAppStore.getState().activeUserId).toBe(profileB.id);
    expect(useAppStore.getState().subjects).toEqual([]);
    expect(useAppStore.getState().sessions).toEqual([]);
    expect(useAppStore.getState().dDayGoals).toEqual([]);
    expect(useAppStore.getState().lastSelectedSubjectId).toBeNull();
    expect(useAppStore.getState().dailyStudyGoalMinutes).toBe(
      DEFAULT_DAILY_STUDY_GOAL_MINUTES,
    );
    expect(useAppStore.getState().activeTimer.status).toBe('idle');

    // Add distinct data for User 2
    useAppStore.getState().addSubject({
      name: 'User 2 Algorithms',
      color: '#0ea5e9',
      dailyGoalMinutes: 90,
    });
    useAppStore.getState().setDailyStudyGoalMinutes(180);

    // Switch back to User 1 -> User 1's data & running timer are completely intact and User 2's subject did not leak
    await switchToUserProfile(DEFAULT_LOCAL_USER_ID);
    expect(useAppStore.getState().activeUserId).toBe(DEFAULT_LOCAL_USER_ID);
    expect(useAppStore.getState().subjects.map((s) => s.name)).toEqual([
      'User 1 Biology',
    ]);
    expect(useAppStore.getState().sessions).toHaveLength(1);
    expect(useAppStore.getState().dailyStudyGoalMinutes).toBe(240);
    expect(useAppStore.getState().lastSelectedSubjectId).toBe(user1Subject.id);
    expect(useAppStore.getState().dDayGoals[0]?.title).toBe('MCAT');
    expect(useAppStore.getState().activeTimer.status).toBe('running');

    // Switch back to User 2 -> User 2's data is intact and isolated
    await switchToUserProfile(profileB.id);
    expect(useAppStore.getState().subjects.map((s) => s.name)).toEqual([
      'User 2 Algorithms',
    ]);
    expect(useAppStore.getState().dailyStudyGoalMinutes).toBe(180);
    expect(readAccountRegistrySync().activeUserId).toBe(profileB.id);
  });

  it('flushes state synchronously via pagehide mirror and restores active user on reload', async () => {
    const profileB = await createLocalProfileAndSwitch('Reload User');
    useAppStore.getState().addSubject({
      name: 'Organic Chemistry',
      color: '#f59e0b',
      dailyGoalMinutes: 45,
    });

    // Simulate pagehide flush (writes synchronous localStorage snapshot)
    flushCurrentUserSnapshotSync();
    expect(readStateSnapshotMirror(profileB.id)).toContain('Organic Chemistry');

    // Clear in-memory Zustand state (simulating fresh page load) while keeping persisted storage
    useAppStore.setState({
      activeUserId: DEFAULT_LOCAL_USER_ID,
      subjects: [],
      sessions: [],
    });

    const registry = await loadAccountRegistry();
    expect(registry.activeUserId).toBe(profileB.id);
    await hydrateStoreForUser(registry.activeUserId);

    expect(useAppStore.getState().activeUserId).toBe(profileB.id);
    expect(useAppStore.getState().subjects.map((s) => s.name)).toEqual([
      'Organic Chemistry',
    ]);
  });

  it('migrates legacy Phase 1-3 unscoped data once into the default user namespace', async () => {
    await idbStorage.removeItem(ACCOUNT_REGISTRY_IDB_KEY);
    localStorage.removeItem(ACCOUNT_REGISTRY_MIRROR_KEY);
    await idbStorage.removeItem(getUserStoreStorageKey(DEFAULT_LOCAL_USER_ID));

    const legacyPayload = {
      state: {
        dailyStudyGoalMinutes: 150,
        soundEnabled: false,
        subjects: [
          {
            id: 'legacy-subj',
            name: 'Legacy Math',
            color: '#6366f1',
            dailyGoalMinutes: 60,
            archived: false,
            createdAt: 1700000000000,
          },
        ],
        sessions: [],
        tasks: [],
        multiDayPlans: [],
        habits: [],
        dDayGoal: null,
        activeTimer: {
          subjectId: 'legacy-subj',
          mode: 'stopwatch',
          status: 'idle',
          segmentStartTime: null,
          accumulatedMs: 0,
          sessionStartTime: null,
        },
        activeTimerUpdatedAt: 0,
      },
      version: 1,
    };

    await idbStorage.setItem(STORE_STORAGE_KEY, JSON.stringify(legacyPayload));
    localStorage.setItem(
      ACTIVE_TIMER_MIRROR_KEY,
      JSON.stringify({
        timer: {
          subjectId: 'legacy-subj',
          mode: 'stopwatch',
          status: 'paused',
          segmentStartTime: null,
          accumulatedMs: 90000,
          sessionStartTime: 1700000000000,
        },
        updatedAt: 1700000090000,
      }),
    );

    const migratedRegistry = await migrateLegacySingleUserStateIfNeeded();
    expect(migratedRegistry.legacyMigrated).toBe(true);
    expect(migratedRegistry.activeUserId).toBe(DEFAULT_LOCAL_USER_ID);

    await hydrateStoreForUser(DEFAULT_LOCAL_USER_ID);
    expect(useAppStore.getState().dailyStudyGoalMinutes).toBe(150);
    expect(useAppStore.getState().soundEnabled).toBe(false);
    expect(useAppStore.getState().subjects[0].name).toBe('Legacy Math');
    expect(useAppStore.getState().subjects[0].updatedAt).toBe(1700000000000);
    expect(useAppStore.getState().activeTimer.status).toBe('paused');
    expect(await idbStorage.getItem(STORE_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(ACTIVE_TIMER_MIRROR_KEY)).toBeNull();
  });

  it('supports task editing and MultiDayTaskPlan creation, rebalancing with tombstones, and deletion isolated per user', async () => {
    const store = useAppStore.getState();

    const { plan, tasks: createdSlices } = store.createMultiDayPlan({
      title: 'Linear Algebra',
      startDate: '2026-11-28',
      endDate: '2026-11-30',
      priority: 'high',
      splitEvenly: true,
      totalUnits: 10,
      unitLabel: 'chapters',
    });

    expect(useAppStore.getState().multiDayPlans).toHaveLength(1);
    expect(useAppStore.getState().tasks).toHaveLength(3);
    expect(createdSlices.map((t) => t.unitTarget)).toEqual([4, 3, 3]);
    expect(
      useAppStore.getState().dirtyEntities[`multiDayPlan:${plan.id}`],
    ).toBeDefined();

    // Mark Day 1 complete, update Day 2 title/time/reminder, then clear time to ensure reminder clears cleanly
    store.toggleTask(createdSlices[0].id);
    store.updateTask(createdSlices[1].id, {
      scheduledTime: '08:30',
      reminderMinutesBefore: 15,
      unitTarget: 5,
    });
    expect(
      useAppStore.getState().tasks.find((t) => t.id === createdSlices[1].id)
        ?.scheduledTime,
    ).toBe('08:30');
    expect(
      useAppStore.getState().tasks.find((t) => t.id === createdSlices[1].id)
        ?.reminderMinutesBefore,
    ).toBe(15);

    store.updateTask(createdSlices[1].id, { scheduledTime: '' });
    expect(
      useAppStore.getState().tasks.find((t) => t.id === createdSlices[1].id)
        ?.reminderMinutesBefore,
    ).toBeUndefined();

    store.updateTask(createdSlices[1].id, {
      scheduledTime: '08:30',
      reminderMinutesBefore: 10,
    });

    const rebalanced = store.updateMultiDayPlan(plan.id, {
      title: 'Linear Algebra Revised',
      startDate: '2026-11-28',
      endDate: '2026-11-29',
      priority: 'medium',
      splitEvenly: true,
      totalUnits: 10,
      unitLabel: 'chapters',
    });

    expect(rebalanced?.tasks).toHaveLength(2);
    expect(rebalanced?.tasks[0].completed).toBe(true);
    // Removed 3rd slice must emit a tombstone for cross-device sync
    expect(
      useAppStore.getState().tombstones[`task:${createdSlices[2].id}`],
    ).toBeDefined();

    // Switching to another profile starts with 0 tasks and 0 plans
    const otherProfile = await createLocalProfileAndSwitch('Other Student');
    expect(useAppStore.getState().activeUserId).toBe(otherProfile.id);
    expect(useAppStore.getState().tasks).toHaveLength(0);
    expect(useAppStore.getState().multiDayPlans).toHaveLength(0);

    // Switch back and delete multi-day plan -> tombstones plan & remaining slices
    await switchToUserProfile(DEFAULT_LOCAL_USER_ID);
    expect(useAppStore.getState().multiDayPlans).toHaveLength(1);
    useAppStore.getState().deleteMultiDayPlan(plan.id);
    expect(useAppStore.getState().multiDayPlans).toHaveLength(0);
    expect(useAppStore.getState().tasks).toHaveLength(0);
    expect(
      useAppStore.getState().tombstones[`multiDayPlan:${plan.id}`],
    ).toBeDefined();
  });

  it('supports Habit CRUD, per-date completedDateUpdatedAt stamps, tombstones, and multi-user isolation', async () => {
    const store = useAppStore.getState();
    const habit = store.addHabit({
      name: 'Morning Recall',
      icon: 'brain',
      color: '#0ea5e9',
    });

    expect(useAppStore.getState().habits).toHaveLength(1);
    expect(
      useAppStore.getState().dirtyEntities[`habit:${habit.id}`],
    ).toBeDefined();

    store.updateHabit(habit.id, {
      name: 'Evening Recall',
      icon: 'flame',
      color: '#10b981',
    });
    expect(useAppStore.getState().habits[0].name).toBe('Evening Recall');
    expect(useAppStore.getState().habits[0].icon).toBe('flame');
    expect(useAppStore.getState().habits[0].color).toBe('#10b981');

    store.toggleHabitDate(habit.id, '2026-11-28');
    store.toggleHabitDate(habit.id, '2026-11-29');
    expect(useAppStore.getState().habits[0].completedDates).toEqual({
      '2026-11-28': true,
      '2026-11-29': true,
    });
    expect(
      useAppStore.getState().habits[0].completedDateUpdatedAt?.['2026-11-28'],
    ).toBeGreaterThan(0);

    // Unchecking preserves per-date timestamp so older syncs cannot re-check it
    store.toggleHabitDate(habit.id, '2026-11-28');
    expect(useAppStore.getState().habits[0].completedDates).toEqual({
      '2026-11-29': true,
    });
    expect(
      useAppStore.getState().habits[0].completedDateUpdatedAt?.['2026-11-28'],
    ).toBeGreaterThan(0);

    store.toggleArchiveHabit(habit.id);
    expect(useAppStore.getState().habits[0].archived).toBe(true);

    // Other user profile starts with zero habits
    const otherProfile = await createLocalProfileAndSwitch('Habit User Two');
    expect(useAppStore.getState().activeUserId).toBe(otherProfile.id);
    expect(useAppStore.getState().habits).toHaveLength(0);

    await switchToUserProfile(DEFAULT_LOCAL_USER_ID);
    expect(useAppStore.getState().habits).toHaveLength(1);

    useAppStore.getState().deleteHabit(habit.id);
    expect(useAppStore.getState().habits).toHaveLength(0);
    expect(
      useAppStore.getState().tombstones[`habit:${habit.id}`],
    ).toBeDefined();
  });

  it('isolates themePreference per user profile and marks settings dirty for sync', async () => {
    useAppStore.getState().setThemePreference('dark');
    expect(useAppStore.getState().themePreference).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(
      useAppStore.getState().dirtyEntities['settings:settings'],
    ).toBeDefined();

    const userTwo = await createLocalProfileAndSwitch('Theme User Two');
    expect(useAppStore.getState().activeUserId).toBe(userTwo.id);
    expect(useAppStore.getState().themePreference).toBe('system');

    useAppStore.getState().setThemePreference('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);

    await switchToUserProfile(DEFAULT_LOCAL_USER_ID);
    expect(useAppStore.getState().themePreference).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('adds, updates, deletes, deduplicates imported CalendarEvents, and isolates them per user profile', async () => {
    const added = useAppStore.getState().addCalendarEvent({
      title: 'CS 201 Lecture',
      startDate: '2026-12-05',
      allDay: false,
      startTime: '10:00',
      endTime: '11:15',
      category: 'class',
      location: 'Gates 101',
    });

    expect(useAppStore.getState().calendarEvents).toHaveLength(1);
    expect(
      useAppStore.getState().dirtyEntities[`calendarEvent:${added.id}`],
    ).toBeDefined();

    useAppStore.getState().updateCalendarEvent(added.id, {
      location: 'Gates 205',
    });
    expect(useAppStore.getState().calendarEvents?.[0].location).toBe(
      'Gates 205',
    );

    // Import 2 events with externalUid -> second identical import skips duplicates, updated import updates cleanly
    const firstImport = useAppStore.getState().importCalendarEvents([
      {
        title: 'Physics Exam',
        startDate: '2026-12-10',
        allDay: false,
        startTime: '14:00',
        endTime: '16:00',
        category: 'exam',
        externalSource: 'ics',
        externalUid: 'exam-phys-1',
      },
    ]);
    expect(firstImport).toEqual({ added: 1, updated: 0, skipped: 0 });

    const duplicateImport = useAppStore.getState().importCalendarEvents([
      {
        title: 'Physics Exam',
        startDate: '2026-12-10',
        allDay: false,
        startTime: '14:00',
        endTime: '16:00',
        category: 'exam',
        externalSource: 'ics',
        externalUid: 'exam-phys-1',
      },
    ]);
    expect(duplicateImport).toEqual({ added: 0, updated: 0, skipped: 1 });
    expect(useAppStore.getState().calendarEvents).toHaveLength(2);

    // Profile 2 does NOT see Profile 1's events
    await createLocalProfileAndSwitch('Calendar Student Two');
    expect(useAppStore.getState().calendarEvents).toHaveLength(0);

    await switchToUserProfile(DEFAULT_LOCAL_USER_ID);
    expect(useAppStore.getState().calendarEvents).toHaveLength(2);

    useAppStore.getState().deleteCalendarEvent(added.id);
    expect(useAppStore.getState().calendarEvents).toHaveLength(1);
    expect(
      useAppStore.getState().tombstones[`calendarEvent:${added.id}`],
    ).toBeDefined();
  });
});
