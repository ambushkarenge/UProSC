import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LOCAL_USER_ID } from '../../../store/idbStorage';
import {
  extractPersistedAppData,
  useAppStore,
} from '../../../store/useAppStore';
import {
  createLocalProfileAndSwitch,
  switchToUserProfile,
  syncEngine,
} from '../../../sync/syncEngine';
import { BackupSyncSubApp } from '../BackupSyncSubApp';
import {
  BACKUP_FORMAT,
  buildUserBackupPayload,
  validateAndParseUserBackup,
} from '../backupUtils';

describe('User-Scoped Backup & Sync Diagnostics Sub-App', () => {
  beforeEach(() => {
    syncEngine.resetInternalStateForTests();
    localStorage.clear();
    useAppStore.getState().resetAllData();
  });

  afterEach(() => {
    syncEngine.resetInternalStateForTests();
    cleanup();
    vi.restoreAllMocks();
  });

  it('rejects invalid JSON or mismatched backup formats cleanly', () => {
    expect(validateAndParseUserBackup('').ok).toBe(false);
    expect(validateAndParseUserBackup('{not-json').ok).toBe(false);
    expect(
      validateAndParseUserBackup(
        JSON.stringify({ format: 'other-app', version: 1, data: {} }),
      ).ok,
    ).toBe(false);
    expect(
      validateAndParseUserBackup(
        JSON.stringify({ format: BACKUP_FORMAT, version: 1, data: {} }),
      ).ok,
    ).toBe(false);
  });

  it('keeps multi-user backups strictly isolated and supports merge + replace restore modes', async () => {
    const storeA = useAppStore.getState();
    storeA.addSubject({ name: 'Physics', color: '#0ea5e9', dailyGoalMinutes: 90 });
    const hA = storeA.addHabit({
      name: 'Morning Drill',
      icon: 'flame',
      color: '#f43f5e',
    });
    storeA.toggleHabitDate(hA.id, '2026-11-26');
    const taskA = storeA.addTask({
      title: 'Solve Kinematics',
      logicalDate: '2026-11-26',
      priority: 'high',
    });
    storeA.toggleTask(taskA.id);
    storeA.addCalendarEvent({
      title: 'Mechanics Lab',
      startDate: '2026-11-27',
      allDay: false,
      startTime: '10:00',
      endTime: '11:30',
      category: 'class',
    });

    const backupA = buildUserBackupPayload(
      extractPersistedAppData(useAppStore.getState()),
      {
        id: DEFAULT_LOCAL_USER_ID,
        username: 'local',
        displayName: 'Local Study Profile',
      },
      1_700_000_000_000,
    );

    // Switch to isolated User B
    const userB = await createLocalProfileAndSwitch('User B');
    useAppStore
      .getState()
      .addSubject({ name: 'Literature', color: '#10b981', dailyGoalMinutes: 45 });

    render(<BackupSyncSubApp />);
    expect(
      screen.getByTestId('backup-active-profile-name'),
    ).toHaveTextContent('User B');

    // Paste malformed backup text shows inline alert
    const textarea = screen.getByLabelText(`Restore into ${userB.displayName}`);
    fireEvent.change(textarea, { target: { value: '{broken' } });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'That does not look like a valid backup file.',
    );

    // Paste User A's backup -> preview appears -> Merge into User B
    fireEvent.change(textarea, { target: { value: JSON.stringify(backupA) } });
    expect(screen.getByTestId('backup-import-preview')).toHaveTextContent(
      '1 subjects',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Merge into Profile' }));

    await waitFor(() => {
      expect(useAppStore.getState().subjects.map((s) => s.name).sort()).toEqual([
        'Literature',
        'Physics',
      ]);
    });
    // User B stays active and retains its own userId
    expect(useAppStore.getState().activeUserId).toBe(userB.id);
    expect(useAppStore.getState().habits[0]?.completedDates['2026-11-26']).toBe(
      true,
    );
    expect(useAppStore.getState().calendarEvents?.map((e) => e.title)).toEqual([
      'Mechanics Lab',
    ]);

    // Replace mode replaces User B's data with backupA only (removing Literature)
    fireEvent.change(textarea, { target: { value: JSON.stringify(backupA) } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Replace Profile Data' }),
    );

    await waitFor(() => {
      expect(useAppStore.getState().subjects.map((s) => s.name)).toEqual([
        'Physics',
      ]);
    });
    expect(useAppStore.getState().activeUserId).toBe(userB.id);

    // Switching back to User A confirms User A's workspace was untouched
    await switchToUserProfile(DEFAULT_LOCAL_USER_ID);
    expect(useAppStore.getState().activeUserId).toBe(DEFAULT_LOCAL_USER_ID);
    expect(useAppStore.getState().subjects.map((s) => s.name)).toEqual([
      'Physics',
    ]);
  });

  it('exports scoped JSON via Blob download and inspects dirty delta queue + tombstones', () => {
    const createObjectURL = vi.fn(() => 'blob:uprosc-backup-test');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    const store = useAppStore.getState();
    store.addSubject({
      name: 'Algorithms',
      color: '#6366f1',
      dailyGoalMinutes: 60,
    });
    const task = store.addTask({
      title: 'Delete me',
      logicalDate: '2026-11-26',
      priority: 'low',
    });
    store.deleteTask(task.id);

    render(<BackupSyncSubApp />);
    expect(screen.getByTestId('diagnostics-queue-summary')).toHaveTextContent(
      '2 updates · 1 removed',
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'View pending changes' }),
    );
    expect(screen.getByText('Update · Subject')).toBeInTheDocument();
    expect(screen.getByText('Removed · Task')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Download Backup' }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});
