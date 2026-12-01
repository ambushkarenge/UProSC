import { describe, expect, it } from 'vitest';
import { DEFAULT_ACTIVE_TIMER } from '../../store/useAppStore';
import type {
  CalendarEvent,
  Habit,
  MultiDayTaskPlan,
  StudySession,
  Subject,
  TodoTask,
} from '../../types/domain';
import {
  applyRemoteEnvelopesToCollections,
  buildSyncChangesFromCollections,
  collectAllDirtyRefs,
  makeEntityKey,
  mergeHabitRecords,
  mergeSyncEntityEnvelopes,
} from '../merge';
import type { MergeableAppCollections, SyncEntityEnvelope } from '../types';

function createEmptyCollections(): MergeableAppCollections {
  return {
    dailyStudyGoalMinutes: 120,
    soundEnabled: true,
    lastSelectedSubjectId: null,
    settingsUpdatedAt: 0,
    subjects: [],
    sessions: [],
    tasks: [],
    multiDayPlans: [],
    habits: [],
    dDayGoals: [],
    calendarEvents: [],
    activeTimer: { ...DEFAULT_ACTIVE_TIMER },
    activeTimerUpdatedAt: 0,
    tombstones: {},
    dirtyEntities: {},
  };
}

describe('sync/merge — LWW, Tombstones & Per-Date Habit Merging', () => {
  it('merges concurrent habit check-ins on different dates across devices without data loss', () => {
    const phoneHabit: Habit = {
      id: 'h1',
      name: 'Flashcards',
      icon: 'flame',
      color: '#0ea5e9',
      archived: false,
      createdAt: 1000,
      updatedAt: 2000,
      completedDates: { '2026-11-26': true },
      completedDateUpdatedAt: { '2026-11-26': 2000 },
    };

    const laptopHabit: Habit = {
      id: 'h1',
      name: 'Anki Flashcards',
      icon: 'flame',
      color: '#0ea5e9',
      archived: false,
      createdAt: 1000,
      updatedAt: 3000,
      completedDates: { '2026-11-27': true },
      completedDateUpdatedAt: { '2026-11-27': 3000 },
    };

    const merged = mergeHabitRecords(phoneHabit, laptopHabit);
    expect(merged.name).toBe('Anki Flashcards');
    expect(merged.completedDates).toEqual({
      '2026-11-26': true,
      '2026-11-27': true,
    });
    expect(merged.completedDateUpdatedAt).toEqual({
      '2026-11-26': 2000,
      '2026-11-27': 3000,
    });

    // Unchecking on one device with a newer timestamp beats an older check
    const uncheckedRemote: Habit = {
      ...merged,
      updatedAt: 4000,
      completedDates: { '2026-11-27': true },
      completedDateUpdatedAt: { '2026-11-26': 4000, '2026-11-27': 3000 },
    };
    const afterUncheck = mergeHabitRecords(merged, uncheckedRemote);
    expect(afterUncheck.completedDates).toEqual({ '2026-11-27': true });
    expect(afterUncheck.completedDateUpdatedAt?.['2026-11-26']).toBe(4000);
  });

  it('resolves updates vs tombstones cleanly and allows newer resurrection', () => {
    const subj: Subject = {
      id: 's1',
      name: 'Physics',
      color: '#f43f5e',
      dailyGoalMinutes: 60,
      archived: false,
      createdAt: 1000,
      updatedAt: 2000,
    };

    const existing: SyncEntityEnvelope<Subject> = {
      entityType: 'subject',
      entityId: 's1',
      data: subj,
      updatedAt: 2000,
      deletedAt: null,
    };

    const newerDelete: SyncEntityEnvelope<Subject> = {
      entityType: 'subject',
      entityId: 's1',
      data: null,
      updatedAt: 3000,
      deletedAt: 3000,
    };

    const deleteOutcome = mergeSyncEntityEnvelopes(existing, newerDelete);
    expect(deleteOutcome.envelope.deletedAt).toBe(3000);
    expect(deleteOutcome.envelope.data).toBeNull();

    // Older edit arriving late does not resurrect a newer tombstone
    const staleEdit: SyncEntityEnvelope<Subject> = {
      entityType: 'subject',
      entityId: 's1',
      data: { ...subj, name: 'Stale', updatedAt: 2500 },
      updatedAt: 2500,
      deletedAt: null,
    };
    const staleOutcome = mergeSyncEntityEnvelopes(
      deleteOutcome.envelope,
      staleEdit,
    );
    expect(staleOutcome.winner).toBe('existing');
    expect(staleOutcome.envelope.deletedAt).toBe(3000);
  });

  it('serializes ONLY dirty entities and merges remote sessions + deletes cleanly', () => {
    const localSession: StudySession = {
      id: 'sess-local',
      subjectId: 'math',
      startTime: 1000,
      endTime: 3601000,
      durationSeconds: 3600,
      logicalDate: '2026-11-26',
      updatedAt: 5000,
    };
    const cleanSubject: Subject = {
      id: 'math',
      name: 'Math',
      color: '#3b82f6',
      dailyGoalMinutes: 60,
      archived: false,
      createdAt: 1000,
      updatedAt: 1000,
    };
    const dirtySubject: Subject = {
      id: 'chem',
      name: 'Chemistry',
      color: '#10b981',
      dailyGoalMinutes: 45,
      archived: false,
      createdAt: 1000,
      updatedAt: 6000,
    };

    const base = createEmptyCollections();
    base.subjects = [cleanSubject, dirtySubject];
    base.sessions = [localSession];
    base.dirtyEntities = {
      [makeEntityKey('subject', 'chem')]: {
        entityType: 'subject',
        entityId: 'chem',
        updatedAt: 6000,
      },
    };

    // Only dirty subject is serialized — clean subject & clean session are NOT pushed
    const changes = buildSyncChangesFromCollections(base);
    expect(changes).toHaveLength(1);
    expect(changes[0].entityId).toBe('chem');

    // Remote sends another session from Device B and deletes cleanSubject 'math'
    const remoteEnvelopes: SyncEntityEnvelope[] = [
      {
        entityType: 'session',
        entityId: 'sess-remote',
        data: {
          id: 'sess-remote',
          subjectId: 'chem',
          startTime: 4000000,
          endTime: 5800000,
          durationSeconds: 1800,
          logicalDate: '2026-11-26',
          updatedAt: 7000,
        },
        updatedAt: 7000,
        deletedAt: null,
      },
      {
        entityType: 'subject',
        entityId: 'math',
        data: null,
        updatedAt: 8000,
        deletedAt: 8000,
      },
    ];

    const merged = applyRemoteEnvelopesToCollections(base, remoteEnvelopes);
    expect(merged.sessions.map((s) => s.id)).toEqual([
      'sess-local',
      'sess-remote',
    ]);
    expect(merged.subjects.map((s) => s.id)).toEqual(['chem']);
    expect(merged.tombstones['subject:math']?.deletedAt).toBe(8000);
  });

  it('syncs multiple D-Day goals per ID (including 0h milestones), legacy dday migration, and lastSelectedSubjectId', () => {
    const base = createEmptyCollections();
    base.subjects = [
      {
        id: 'subj-1',
        name: 'Math',
        color: '#f43f5e',
        dailyGoalMinutes: 60,
        archived: false,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ];
    base.dDayGoals = [
      {
        id: 'goal-1',
        title: 'Finals',
        targetDate: '2026-12-10',
        targetStudyHours: 40,
        updatedAt: 2000,
      },
      {
        id: 'goal-2',
        title: 'Graduation',
        targetDate: '2026-12-20',
        targetStudyHours: 0,
        updatedAt: 2500,
      },
    ];
    base.lastSelectedSubjectId = 'subj-1';
    base.settingsUpdatedAt = 3000;
    base.dirtyEntities = {
      [makeEntityKey('dday', 'goal-2')]: {
        entityType: 'dday',
        entityId: 'goal-2',
        updatedAt: 2500,
      },
      [makeEntityKey('settings', 'settings')]: {
        entityType: 'settings',
        entityId: 'settings',
        updatedAt: 3000,
      },
    };

    const outgoing = buildSyncChangesFromCollections(base);
    expect(outgoing).toHaveLength(2);
    const goal2Envelope = outgoing.find((e) => e.entityId === 'goal-2');
    expect((goal2Envelope?.data as { targetStudyHours?: number })?.targetStudyHours).toBe(0);
    const settingsEnvelope = outgoing.find((e) => e.entityType === 'settings');
    expect((settingsEnvelope?.data as { lastSelectedSubjectId?: string })?.lastSelectedSubjectId).toBe('subj-1');

    // Apply remote legacy 'dday' goal + deletion of 'goal-1' + remote settings update
    const remote: SyncEntityEnvelope[] = [
      {
        entityType: 'dday',
        entityId: 'dday',
        data: {
          id: 'dday-primary',
          title: 'Legacy Milestone',
          targetDate: '2026-12-05',
          targetStudyHours: 0,
          updatedAt: 4000,
        },
        updatedAt: 4000,
        deletedAt: null,
      },
      {
        entityType: 'dday',
        entityId: 'goal-1',
        data: null,
        updatedAt: 4500,
        deletedAt: 4500,
      },
      {
        entityType: 'settings',
        entityId: 'settings',
        data: {
          id: 'settings',
          dailyStudyGoalMinutes: 150,
          soundEnabled: true,
          lastSelectedSubjectId: 'subj-1',
          themePreference: 'dark',
          updatedAt: 5000,
        },
        updatedAt: 5000,
        deletedAt: null,
      },
    ];

    const merged = applyRemoteEnvelopesToCollections(base, remote);
    expect(merged.dDayGoals.map((g) => g.id)).toEqual(['goal-2', 'dday-primary']);
    expect(merged.dDayGoals.find((g) => g.id === 'dday-primary')?.targetStudyHours).toBe(0);
    expect(merged.tombstones['dday:goal-1']?.deletedAt).toBe(4500);
    expect(merged.activeTimer.subjectId).toBe('subj-1');
    expect(merged.themePreference).toBe('dark');
  });

  it('sorts subjects by sortOrder and keeps only the newest Main D-Day goal after sync', () => {
    const base = createEmptyCollections();
    const remote: SyncEntityEnvelope[] = [
      {
        entityType: 'subject',
        entityId: 's-b',
        data: {
          id: 's-b',
          name: 'Beta',
          color: '#0ea5e9',
          dailyGoalMinutes: 60,
          archived: false,
          sortOrder: 1,
          createdAt: 100,
          updatedAt: 500,
        },
        updatedAt: 500,
        deletedAt: null,
      },
      {
        entityType: 'subject',
        entityId: 's-a',
        data: {
          id: 's-a',
          name: 'Alpha',
          color: '#f43f5e',
          dailyGoalMinutes: 60,
          archived: false,
          sortOrder: 0,
          createdAt: 200,
          updatedAt: 600,
        },
        updatedAt: 600,
        deletedAt: null,
      },
      {
        entityType: 'dday',
        entityId: 'g1',
        data: {
          id: 'g1',
          title: 'Older Main',
          targetDate: '2026-12-05',
          targetStudyHours: 20,
          isMain: true,
          updatedAt: 1000,
        },
        updatedAt: 1000,
        deletedAt: null,
      },
      {
        entityType: 'dday',
        entityId: 'g2',
        data: {
          id: 'g2',
          title: 'Newer Main',
          targetDate: '2026-12-10',
          targetStudyHours: 30,
          isMain: true,
          updatedAt: 2000,
        },
        updatedAt: 2000,
        deletedAt: null,
      },
    ];

    const merged = applyRemoteEnvelopesToCollections(base, remote);
    expect(merged.subjects.map((s) => s.id)).toEqual(['s-a', 's-b']);
    expect(merged.dDayGoals.find((g) => g.id === 'g1')?.isMain).toBe(false);
    expect(merged.dDayGoals.find((g) => g.id === 'g2')?.isMain).toBe(true);
  });

  it('syncs dirty TodoTasks and MultiDayTaskPlans and propagates deletions via tombstones', () => {
    const plan: MultiDayTaskPlan = {
      id: 'plan-1',
      title: 'Bio Split',
      startDate: '2026-11-28',
      endDate: '2026-11-30',
      totalUnits: 30,
      unitLabel: 'pages',
      splitEvenly: true,
      priority: 'high',
      updatedAt: 2000,
    };
    const slice1: TodoTask = {
      id: 'task-1',
      title: 'Bio Split',
      logicalDate: '2026-11-28',
      completed: false,
      priority: 'high',
      parentMultiDayId: 'plan-1',
      sliceIndex: 1,
      sliceTotal: 3,
      unitTarget: 10,
      unitLabel: 'pages',
      updatedAt: 2000,
    };
    const cleanTask: TodoTask = {
      id: 'task-clean',
      title: 'Clean Task',
      logicalDate: '2026-11-29',
      completed: false,
      priority: 'low',
      updatedAt: 1000,
    };

    const base = createEmptyCollections();
    base.multiDayPlans = [plan];
    base.tasks = [slice1, cleanTask];
    base.dirtyEntities = {
      [makeEntityKey('multiDayPlan', 'plan-1')]: {
        entityType: 'multiDayPlan',
        entityId: 'plan-1',
        updatedAt: 2000,
      },
      [makeEntityKey('task', 'task-1')]: {
        entityType: 'task',
        entityId: 'task-1',
        updatedAt: 2000,
      },
    };

    const outgoing = buildSyncChangesFromCollections(base);
    expect(outgoing).toHaveLength(2);
    expect(outgoing.map((e) => e.entityType).sort()).toEqual([
      'multiDayPlan',
      'task',
    ]);

    const remote: SyncEntityEnvelope[] = [
      {
        entityType: 'task',
        entityId: 'task-1',
        data: { ...slice1, completed: true, updatedAt: 4000 },
        updatedAt: 4000,
        deletedAt: null,
      },
      {
        entityType: 'task',
        entityId: 'task-clean',
        data: null,
        updatedAt: 5000,
        deletedAt: 5000,
      },
    ];

    const merged = applyRemoteEnvelopesToCollections(base, remote);
    expect(merged.tasks).toHaveLength(1);
    expect(merged.tasks[0].id).toBe('task-1');
    expect(merged.tasks[0].completed).toBe(true);
    expect(merged.tombstones['task:task-clean']?.deletedAt).toBe(5000);
  });

  it('keeps independent habit metadata edits and concurrent per-date check-ins/unchecks intact across sync', () => {
    const base = createEmptyCollections();
    const localHabit: Habit = {
      id: 'h-concurrent',
      name: 'Read 20 Pages',
      icon: 'book',
      color: '#8b5cf6',
      archived: false,
      createdAt: 1000,
      updatedAt: 5000, // renamed later
      completedDates: { '2026-11-28': true },
      completedDateUpdatedAt: { '2026-11-28': 1500 },
    };
    base.habits = [localHabit];

    const remote: SyncEntityEnvelope[] = [
      {
        entityType: 'habit',
        entityId: 'h-concurrent',
        updatedAt: 4000,
        deletedAt: null,
        data: {
          id: 'h-concurrent',
          name: 'Read',
          icon: 'book',
          color: '#8b5cf6',
          archived: false,
          createdAt: 1000,
          updatedAt: 4000,
          // Older check-in on Nov 29 + newer uncheck on Nov 28
          completedDates: { '2026-11-29': true },
          completedDateUpdatedAt: {
            '2026-11-28': 3000,
            '2026-11-29': 4000,
          },
        },
      },
    ];

    const merged = applyRemoteEnvelopesToCollections(base, remote);
    expect(merged.habits).toHaveLength(1);
    expect(merged.habits[0].name).toBe('Read 20 Pages'); // Newer metadata preserved
    expect(merged.habits[0].completedDates).toEqual({
      '2026-11-29': true, // Nov 28 uncheck (3000 > 1500) + Nov 29 check (4000) both applied
    });
    expect(merged.habits[0].completedDateUpdatedAt).toEqual({
      '2026-11-28': 3000,
      '2026-11-29': 4000,
    });
  });

  it('merges CalendarEvent envelopes via LWW, handles remote tombstones, and collects dirty refs', () => {
    const base = createEmptyCollections();
    const localEv: CalendarEvent = {
      id: 'ev-1',
      title: 'Chemistry Lecture',
      startDate: '2026-12-03',
      allDay: false,
      startTime: '09:00',
      endTime: '10:00',
      category: 'class',
      updatedAt: 2000,
    };
    base.calendarEvents = [localEv];
    const dirtyRefs = collectAllDirtyRefs(base, 2500);
    expect(dirtyRefs['calendarEvent:ev-1']).toBeDefined();

    const remote: SyncEntityEnvelope[] = [
      {
        entityType: 'calendarEvent',
        entityId: 'ev-1',
        updatedAt: 5000,
        deletedAt: null,
        data: {
          ...localEv,
          title: 'Organic Chemistry Lab',
          location: 'Lab 4B',
          updatedAt: 5000,
        },
      },
      {
        entityType: 'calendarEvent',
        entityId: 'ev-2',
        updatedAt: 4000,
        deletedAt: null,
        data: {
          id: 'ev-2',
          title: 'Midterm Review',
          startDate: '2026-12-04',
          allDay: true,
          category: 'exam',
          updatedAt: 4000,
        },
      },
    ];

    const afterPull = applyRemoteEnvelopesToCollections(base, remote);
    expect(afterPull.calendarEvents).toHaveLength(2);
    expect(afterPull.calendarEvents?.[0].title).toBe('Organic Chemistry Lab');
    expect(afterPull.calendarEvents?.[0].location).toBe('Lab 4B');

    const afterDelete = applyRemoteEnvelopesToCollections(afterPull, [
      {
        entityType: 'calendarEvent',
        entityId: 'ev-2',
        data: null,
        updatedAt: 6000,
        deletedAt: 6000,
      },
    ]);
    expect(afterDelete.calendarEvents).toHaveLength(1);
    expect(afterDelete.tombstones['calendarEvent:ev-2']?.deletedAt).toBe(6000);
  });
});
