import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../App';
import { useAppStore } from '../../../store/useAppStore';
import { ambientAudioEngine } from '../../../subapps/ambient-audio/ambientAudioEngine';
import { syncEngine } from '../../../sync/syncEngine';

describe('Sub-App Launcher & Responsive Drawer Host', () => {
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

  it('toggles launcher with Cmd+K / Ctrl+K, filters sub-apps, and opens Drawer without interrupting a running timer', async () => {
    render(<App />);

    // Start a live running timer on Tab 1
    fireEvent.click(screen.getByRole('button', { name: 'Start Focus' }));
    expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
      'Focusing',
    );
    const startedAt = useAppStore.getState().activeTimer.segmentStartTime;
    expect(startedAt).not.toBeNull();

    // Open tools launcher via Cmd+K
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const launcher = screen.getByRole('dialog', { name: 'Study Tools' });
    expect(launcher).toBeInTheDocument();

    // Filter tools
    const filterInput = screen.getByLabelText('Search tools');
    fireEvent.change(filterInput, { target: { value: 'backup' } });
    expect(
      screen.getByRole('button', { name: /Backup & Data/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Focus Sounds/i }),
    ).not.toBeInTheDocument();

    // Open Backup & Data in SubAppDrawer
    fireEvent.click(
      screen.getByRole('button', { name: /Backup & Data/i }),
    );
    const drawerDialog = await screen.findByRole('dialog', {
      name: 'Backup & Data',
    });
    expect(drawerDialog).toBeInTheDocument();
    expect(
      await screen.findByTestId('backup-active-profile-name'),
    ).toBeInTheDocument();

    // Running timer under the drawer remains completely uninterrupted!
    expect(useAppStore.getState().activeTimer.status).toBe('running');
    expect(useAppStore.getState().activeTimer.segmentStartTime).toBe(startedAt);
    expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
      'Focusing',
    );

    // Switch directly inside the drawer to Focus Sounds
    fireEvent.click(
      screen.getByRole('button', { name: 'Focus Sounds' }),
    );
    expect(
      await screen.findByTestId('ambient-audio-status'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));

    // Pressing Ctrl+K while drawer is open closes drawer and reveals launcher cleanly
    act(() => {
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    });
    expect(
      screen.queryByRole('dialog', { name: 'Focus Sounds' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: 'Study Tools' }),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('launcher-audio-active-dot'),
    ).toBeInTheDocument();
    expect(useAppStore.getState().activeTimer.status).toBe('running');

    // Pressing Ctrl+K again toggles launcher closed
    act(() => {
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    });
    expect(
      screen.queryByRole('dialog', { name: 'Study Tools' }),
    ).not.toBeInTheDocument();
  });
});
