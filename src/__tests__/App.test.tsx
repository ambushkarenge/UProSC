import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { useAppStore } from '../store/useAppStore';
import { ambientAudioEngine } from '../subapps/ambient-audio/ambientAudioEngine';

beforeEach(() => {
  ambientAudioEngine.resetForTests();
  localStorage.clear();
  useAppStore.getState().resetAllData();
});

afterEach(() => {
  ambientAudioEngine.resetForTests();
  cleanup();
});

describe('UProSC Phase 1 App Shell', () => {
  it('renders strictly 3 primary navigation tabs plus the 3-ring header', () => {
    render(<App />);

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Timer',
      'To-Do',
      'Habits',
    ]);

    expect(
      screen.getByLabelText('Daily activity rings summary'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Theme' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open tools' }),
    ).toBeInTheDocument();
  });

  it('switches cleanly between Timer, To-Do, and Habits workspaces', () => {
    render(<App />);

    expect(
      screen.getByRole('heading', { name: 'Focus Timer' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'To-Do' }));
    expect(
      screen.getByRole('heading', {
        name: 'Tasks & Calendar',
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Habits' }));
    expect(
      screen.getByRole('heading', {
        name: 'Daily Habits & Streaks',
      }),
    ).toBeInTheDocument();
  });

  it('toggles the study tools popover and opens a tool without affecting the active tab', async () => {
    render(<App />);

    const launcherButton = screen.getByRole('button', {
      name: 'Open tools',
    });
    expect(launcherButton).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(launcherButton);
    expect(launcherButton).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('dialog', { name: 'Study Tools' }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Focus Sounds/i }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'Focus Sounds' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Focus Timer' }),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.queryByRole('dialog', { name: 'Focus Sounds' }),
    ).not.toBeInTheDocument();
    expect(launcherButton).toHaveAttribute('aria-expanded', 'false');
  });
});
