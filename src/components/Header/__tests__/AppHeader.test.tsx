import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../../store/useAppStore';
import { syncEngine } from '../../../sync/syncEngine';
import { getLogicalStudyDate } from '../../../utils/date';
import { AppHeader } from '../AppHeader';

describe('AppHeader — Interactive 3-Ring Header & SVG Geometry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 26, 14, 0, 0));
    syncEngine.resetInternalStateForTests();
    localStorage.clear();
    useAppStore.getState().resetAllData();
  });

  afterEach(() => {
    syncEngine.resetInternalStateForTests();
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders 0% rings and 0/100 score initially under the zero-item rule', () => {
    render(<AppHeader />);

    expect(screen.getByTestId('productivity-score-value')).toHaveTextContent(
      '0',
    );
    expect(
      screen.getByRole('img', {
        name: 'Activity rings: Focus 0%, To-Do 0%, Habits 0%',
      }),
    ).toBeInTheDocument();

    const focusArc = screen.getByTestId('ring-progress-focus');
    const circumference = Number(focusArc.getAttribute('stroke-dasharray'));
    const offset = Number(focusArc.getAttribute('stroke-dashoffset'));
    expect(circumference).toBeCloseTo(2 * Math.PI * 17, 2);
    expect(offset).toBeCloseTo(circumference, 2);
  });

  it('updates SVG stroke-dashoffset and score live when store sessions, tasks, and habits change', () => {
    const today = getLogicalStudyDate(Date.now());
    render(<AppHeader />);

    act(() => {
      const store = useAppStore.getState();
      // 60m logged out of 120m goal => 50% Focus (22.5 pts)
      const end = Date.now();
      const start = end - 60 * 60 * 1000;
      store.logStudySession('math', start, end);

      // 1 of 2 tasks done => 50% To-Do (17.5 pts)
      const t1 = store.addTask({
        title: 'Problem set',
        logicalDate: today,
        priority: 'high',
      });
      store.addTask({
        title: 'Reading',
        logicalDate: today,
        priority: 'medium',
      });
      store.toggleTask(t1.id);

      // 1 of 1 habits done => 100% Habits (20 pts)
      const h1 = store.addHabit({
        name: 'Review flashcards',
        icon: 'flame',
        color: '#0ea5e9',
      });
      store.toggleHabitDate(h1.id, today);
    });

    expect(screen.getByTestId('productivity-score-value')).toHaveTextContent(
      '60',
    );

    const focusArc = screen.getByTestId('ring-progress-focus');
    const focusCirc = Number(focusArc.getAttribute('stroke-dasharray'));
    const focusOffset = Number(focusArc.getAttribute('stroke-dashoffset'));
    expect(focusOffset).toBeCloseTo(focusCirc * 0.5, 2);

    const habitsArc = screen.getByTestId('ring-progress-habits');
    const habitsOffset = Number(habitsArc.getAttribute('stroke-dashoffset'));
    expect(habitsOffset).toBeCloseTo(0, 2);
  });

  it('opens breakdown popover strictly on click/tap with portrait + landscape scroll bounds and updates daily goal', () => {
    render(<AppHeader />);

    // Single-row sticky header (never wraps on 320px-360px widths) without 9-dot header launcher
    const headerRow = document.querySelector('header > div');
    expect(headerRow?.className).toContain('flex-nowrap');
    expect(headerRow?.className).not.toContain('flex-wrap');
    expect(
      screen.queryByRole('button', { name: 'Open tools' }),
    ).not.toBeInTheDocument();

    const summaryButton = screen.getByRole('button', {
      name: 'Daily activity rings summary',
    });
    expect(summaryButton).toHaveAttribute('aria-expanded', 'false');

    // Hovering does NOT flicker or auto-open the breakdown popover
    fireEvent.mouseEnter(summaryButton);
    expect(summaryButton).toHaveAttribute('aria-expanded', 'false');

    // Click/tap toggles popover open with portrait + landscape scroll bounds
    fireEvent.click(summaryButton);
    expect(summaryButton).toHaveAttribute('aria-expanded', 'true');
    const dialog = screen.getByRole('dialog', {
      name: 'Daily activity rings breakdown',
    });
    expect(dialog).toBeInTheDocument();
    expect(dialog.className).toContain('max-h-[calc(100dvh-4.5rem)]');
    expect(dialog.className).toContain('overflow-y-auto');

    fireEvent.click(screen.getByRole('button', { name: '4h' }));
    expect(useAppStore.getState().dailyStudyGoalMinutes).toBe(240);

    fireEvent.click(
      screen.getByRole('button', { name: 'Increase daily study goal' }),
    );
    expect(useAppStore.getState().dailyStudyGoalMinutes).toBe(255);

    // Escape dismisses popover cleanly
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(summaryButton).toHaveAttribute('aria-expanded', 'false');

    // Re-open on click and close via explicit close button
    fireEvent.click(summaryButton);
    expect(summaryButton).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(
      screen.getByRole('button', { name: 'Close rings breakdown' }),
    );
    expect(summaryButton).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens AccountSyncModal, registers a cloud account with optional local data copy, and runs Sync Now', async () => {
    vi.useRealTimers();
    useAppStore.getState().addSubject({
      name: 'Local Subject',
      color: '#10b981',
      dailyGoalMinutes: 60,
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/register') {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_alice',
              username: 'alice',
              displayName: 'Alice',
              createdAt: 1000,
              serverRevision: 0,
            },
          }),
          { status: 201 },
        );
      }
      if (url === '/api/sync') {
        return new Response(
          JSON.stringify({
            serverRevision: 1,
            serverTime: 2000,
            acceptedCount: 1,
            entities: [],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/sync/meta')) {
        return new Response(null, { status: 304 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    render(<AppHeader />);
    fireEvent.click(screen.getByTestId('account-sync-pill'));
    expect(
      screen.getByRole('dialog', { name: 'Accounts and cloud sync' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Create Cloud' }));
    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: 'alice' },
    });
    fireEvent.change(screen.getByLabelText('Display Name (optional)'), {
      target: { value: 'Alice' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'password123' },
    });

    const copyCheckbox = screen.getByRole('checkbox');
    fireEvent.click(copyCheckbox);

    fireEvent.click(
      screen.getByRole('button', { name: 'Create Account & Sync' }),
    );

    await waitFor(() => {
      expect(useAppStore.getState().activeUserId).toBe('usr_alice');
    });
    expect(useAppStore.getState().subjects.map((s) => s.name)).toEqual([
      'Local Subject',
    ]);
    expect(screen.getByRole('button', { name: 'Sync Now' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/register',
      expect.anything(),
    );
  });

  it('switches between Light, Dark, and Auto theme modes from the header and updates root classes', () => {
    render(<AppHeader />);

    const themeBtn = screen.getByTestId('theme-switcher-button');
    fireEvent.click(themeBtn);
    expect(
      screen.getByRole('dialog', { name: 'Theme mode' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(useAppStore.getState().themePreference).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);

    fireEvent.click(themeBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(useAppStore.getState().themePreference).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    fireEvent.click(themeBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Auto' }));
    expect(useAppStore.getState().themePreference).toBe('system');
  });

  it('keeps the 320px narrow header single-row and launches Backup & Data and More Tools via Account modal', async () => {
    vi.useRealTimers();
    const origWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 320,
    });

    try {
      render(<AppHeader />);

      const headerRow = document.querySelector('header > div');
      expect(headerRow?.className).toContain('flex-nowrap');
      expect(headerRow?.className).not.toContain('flex-wrap');
      expect(screen.getByTestId('theme-switcher-button')).toBeInTheDocument();
      expect(screen.getByTestId('account-sync-pill')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Open tools' }),
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId('account-sync-pill'));
      expect(
        screen.getByRole('button', { name: /Backup & Data/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Focus Sounds/i }),
      ).toBeInTheDocument();

      fireEvent.click(
        screen.getByRole('button', { name: /Backup & Data/i }),
      );
      expect(
        await screen.findByRole('dialog', { name: 'Backup & Data' }),
      ).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: origWidth,
      });
    }
  });

  it('shows Google Calendar link/sync/disconnect controls in AccountSyncModal for cloud accounts and applies synced CalendarEvents', async () => {
    vi.useRealTimers();
    let connected = true;

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/register') {
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_gcal',
              username: 'gcalstudent',
              displayName: 'Grace',
              createdAt: 1000,
              serverRevision: 0,
            },
          }),
          { status: 201 },
        );
      }
      if (url === '/api/sync') {
        return new Response(
          JSON.stringify({
            serverRevision: 1,
            serverTime: 2000,
            acceptedCount: 0,
            entities: [],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/sync/meta')) {
        return new Response(null, { status: 304 });
      }
      if (url === '/api/google-calendar/status') {
        return new Response(
          JSON.stringify({
            configured: true,
            connected,
            googleEmail: connected ? 'grace@gmail.com' : null,
            calendarId: 'primary',
            lastSyncedAt: connected ? 5000 : null,
            lastSyncStatus: 'ok',
            lastSyncError: null,
          }),
          { status: 200 },
        );
      }
      if (url === '/api/google-calendar/sync') {
        return new Response(
          JSON.stringify({
            ok: true,
            pushed: 1,
            pulled: 1,
            deleted: 0,
            serverRevision: 2,
            lastSyncedAt: 9000,
            googleEmail: 'grace@gmail.com',
            events: [
              {
                entityType: 'calendarEvent',
                entityId: 'gcal-ev-9',
                updatedAt: 8000,
                deletedAt: null,
                data: {
                  id: 'gcal-ev-9',
                  title: 'Organic Chemistry Lab',
                  startDate: '2026-12-06',
                  allDay: false,
                  startTime: '13:00',
                  endTime: '15:00',
                  category: 'class',
                  externalSource: 'google',
                  googleEventId: 'ev-9',
                  updatedAt: 8000,
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === '/api/google-calendar/disconnect') {
        connected = false;
        return new Response(
          JSON.stringify({ ok: true, disconnected: true }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    render(<AppHeader />);
    fireEvent.click(screen.getByTestId('account-sync-pill'));
    expect(
      screen.getByText(/Sign in to a Cloud account to connect and sync Google Calendar/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Create Cloud' }));
    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: 'gcalstudent' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Create Account & Sync' }),
    );

    expect(
      await screen.findByText(/Connected as grace@gmail\.com/i),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Sync Google Calendar' }),
    );
    await waitFor(() => {
      expect(useAppStore.getState().calendarEvents).toHaveLength(1);
    });
    expect(useAppStore.getState().calendarEvents?.[0].title).toBe(
      'Organic Chemistry Lab',
    );
    expect(
      await screen.findByText(/Google Calendar synced \(1 uploaded, 1 updated\)\./i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(
      await screen.findByRole('button', { name: 'Connect Google Calendar' }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/google-calendar/disconnect',
      expect.anything(),
    );
  });
});
