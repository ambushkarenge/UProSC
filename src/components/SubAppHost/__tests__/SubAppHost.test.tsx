import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../App';
import { useAppStore } from '../../../store/useAppStore';
import { ambientAudioEngine } from '../../../subapps/ambient-audio/ambientAudioEngine';
import { syncEngine } from '../../../sync/syncEngine';

describe('Account Tools Entry & Responsive Drawer Host (Option 1A)', () => {
  beforeEach(() => {
    ambientAudioEngine.resetForTests();
    syncEngine.resetInternalStateForTests();
    localStorage.clear();
    useAppStore.getState().resetAllData();
  });

  afterEach(() => {
    ambientAudioEngine.resetForTests();
    syncEngine.resetInternalStateForTests();
    cleanup();
  });

  it('opens Backup & Data and More Tools from Account modal inside Drawer without interrupting a running timer', async () => {
    render(<App />);

    // Start a live running timer on Tab 1
    fireEvent.click(screen.getByRole('button', { name: 'Start Focus' }));
    expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
      'Focusing',
    );
    const startedAt = useAppStore.getState().activeTimer.segmentStartTime;
    expect(startedAt).not.toBeNull();

    // Open Account & Sync modal to access Backup & Data and More Tools
    fireEvent.click(screen.getByTestId('account-sync-pill'));
    const accountModal = screen.getByRole('dialog', {
      name: 'Accounts and cloud sync',
    });
    expect(accountModal).toBeInTheDocument();
    expect(
      within(accountModal).getByRole('button', { name: /Backup & Data/i }),
    ).toBeInTheDocument();
    expect(
      within(accountModal).getByRole('button', { name: /Focus Sounds/i }),
    ).toBeInTheDocument();

    // Open Backup & Data in SubAppDrawer (closes Account modal cleanly)
    fireEvent.click(
      within(accountModal).getByRole('button', { name: /Backup & Data/i }),
    );
    expect(
      screen.queryByRole('dialog', { name: 'Accounts and cloud sync' }),
    ).not.toBeInTheDocument();

    const drawerDialog = await screen.findByRole('dialog', {
      name: 'Backup & Data',
    });
    expect(drawerDialog).toBeInTheDocument();
    expect(
      await screen.findByTestId('backup-active-profile-name'),
    ).toBeInTheDocument();

    // Running timer under the drawer remains completely uninterrupted
    expect(useAppStore.getState().activeTimer.status).toBe('running');
    expect(useAppStore.getState().activeTimer.segmentStartTime).toBe(startedAt);
    expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
      'Focusing',
    );

    // Switch directly inside the drawer to Focus Sounds and start playback
    fireEvent.click(
      within(drawerDialog).getByRole('button', { name: 'Focus Sounds' }),
    );
    expect(
      await screen.findByTestId('ambient-audio-status'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));

    // Close drawer via Escape -> re-open Account modal and verify active indicator dot inside More Tools
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.queryByRole('dialog', { name: 'Focus Sounds' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('account-sync-pill'));
    expect(
      screen.getByTestId('account-audio-active-dot'),
    ).toBeInTheDocument();
    expect(useAppStore.getState().activeTimer.status).toBe('running');
  });
});
