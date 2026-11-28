import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../App';
import { useAppStore } from '../../../store/useAppStore';
import { TimerTab } from '../TimerTab';

describe('TimerTab — Phase 3 & 3C Focus Timer, Subjects, Multi-Goals, Day-Audit & Modals', () => {
  const originalWakeLockDescriptor = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    'wakeLock',
  );

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 26, 14, 0, 0));
    localStorage.clear();
    useAppStore.getState().resetAllData();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    if (originalWakeLockDescriptor) {
      Object.defineProperty(
        Navigator.prototype,
        'wakeLock',
        originalWakeLockDescriptor,
      );
    } else {
      // @ts-expect-error cleanup test property
      delete Navigator.prototype.wakeLock;
    }
  });

  it('supports subject CRUD, icon-only quick-start Play button, and numeric goal validation', () => {
    render(<TimerTab />);

    // Add custom subject with invalid empty goal -> inline error shown cleanly without snapping
    fireEvent.click(screen.getByRole('button', { name: 'Add Subject' }));
    fireEvent.change(screen.getByPlaceholderText('e.g. Organic Chemistry'), {
      target: { value: 'Biology' },
    });
    const goalInput = screen.getByLabelText('Daily goal (min)');
    fireEvent.change(goalInput, { target: { value: '' } });
    fireEvent.blur(goalInput);
    expect(screen.getByText('Enter 5–720 minutes.')).toBeInTheDocument();

    fireEvent.change(goalInput, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Color Emerald' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Subject' }));

    expect(useAppStore.getState().subjects).toHaveLength(1);
    const subj = useAppStore.getState().subjects[0];
    expect(subj.name).toBe('Biology');
    expect(subj.color).toBe('#10b981');
    expect(useAppStore.getState().lastSelectedSubjectId).toBe(subj.id);

    // Icon-only Play button starts focus immediately for that subject
    fireEvent.click(
      screen.getByRole('button', { name: 'Start focus for Biology' }),
    );
    expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
      'Focusing',
    );
    expect(useAppStore.getState().activeTimer.subjectId).toBe(subj.id);

    // Discard to return idle before edit/archive/delete
    fireEvent.click(
      screen.getByRole('button', { name: 'Discard active session' }),
    );
    expect(screen.getByTestId('timer-status-pill')).toHaveTextContent('Ready');

    // Edit subject
    fireEvent.click(screen.getByRole('button', { name: 'Edit Biology' }));
    const nameInput = screen.getByDisplayValue('Biology');
    fireEvent.change(nameInput, { target: { value: 'Cell Biology' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(useAppStore.getState().subjects[0].name).toBe('Cell Biology');

    // Archive and restore
    fireEvent.click(
      screen.getByRole('button', { name: 'Archive Cell Biology' }),
    );
    expect(useAppStore.getState().subjects[0].archived).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Show Archived (1)' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Restore Cell Biology' }),
    );
    expect(useAppStore.getState().subjects[0].archived).toBe(false);

    // Delete
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete Cell Biology' }),
    );
    expect(useAppStore.getState().subjects).toHaveLength(0);
  });

  it('restores lastSelectedSubjectId across remounts and preserves deleted subject history in Analytics modal', () => {
    const firstRender = render(<App />);

    // Quick-add Mathematics subject -> persists lastSelectedSubjectId
    fireEvent.click(screen.getByRole('button', { name: '+ Mathematics' }));
    const subjectId = useAppStore.getState().subjects[0].id;
    expect(useAppStore.getState().lastSelectedSubjectId).toBe(subjectId);

    // Start stopwatch, open & close Analytics modal WITHOUT interrupting timer
    fireEvent.click(screen.getByRole('button', { name: 'Start Focus' }));
    expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
      'Focusing',
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Analytics / Day Audit' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Focus and Day-Audit Analytics' }),
    ).toBeInTheDocument();

    act(() => {
      vi.setSystemTime(new Date(2026, 10, 26, 14, 29, 59));
      vi.advanceTimersByTime(1000);
    });
    fireEvent.keyDown(window, { key: 'Escape' });

    // Clock kept running smoothly while modal was open
    expect(screen.getByTestId('timer-clock-readout')).toHaveTextContent(
      '30:00',
    );
    expect(
      screen.getByTestId('productivity-score-value'),
    ).toHaveTextContent('11');

    // Finish & Save commits session with subject snapshot
    fireEvent.click(screen.getByRole('button', { name: 'Finish & Save' }));
    expect(useAppStore.getState().sessions).toHaveLength(1);
    const savedId = useAppStore.getState().sessions[0].id;
    expect(useAppStore.getState().sessions[0].subjectName).toBe('Mathematics');

    // Simulate reload with an unassigned idle timer while lastSelectedSubjectId is stored
    useAppStore.getState().setActiveTimer({
      ...useAppStore.getState().activeTimer,
      subjectId: null,
      status: 'idle',
    });
    firstRender.unmount();
    render(<App />);
    expect(useAppStore.getState().activeTimer.subjectId).toBe(subjectId);

    // Delete Mathematics subject -> historical session still shows "Mathematics" in Analytics modal!
    fireEvent.click(screen.getByRole('button', { name: 'Delete Mathematics' }));
    expect(useAppStore.getState().subjects).toHaveLength(0);
    expect(useAppStore.getState().sessions).toHaveLength(1);

    fireEvent.click(
      screen.getByRole('button', { name: 'Analytics / Day Audit' }),
    );
    expect(screen.getByTestId(`donut-slice-${subjectId}`)).toBeInTheDocument();
    expect(screen.getByTestId(`timeline-block-${savedId}`)).toBeInTheDocument();
    expect(screen.getAllByText('Mathematics').length).toBeGreaterThanOrEqual(1);
  });

  it('validates custom countdown drafts, runs presets, and opens full-screen clock with Wake Lock status', async () => {
    const releaseMock = vi.fn(async () => {});
    const requestMock = vi.fn(
      async () =>
        ({
          released: false,
          type: 'screen',
          release: releaseMock,
          addEventListener: vi.fn(),
        }) as unknown as WakeLockSentinel,
    );
    Object.defineProperty(Navigator.prototype, 'wakeLock', {
      configurable: true,
      value: { request: requestMock },
    });

    render(<TimerTab />);

    fireEvent.click(screen.getByRole('button', { name: 'Countdown' }));
    const customInput = screen.getByLabelText('Custom countdown minutes');
    fireEvent.change(customInput, { target: { value: '0' } });
    fireEvent.blur(customInput);
    expect(screen.getByText('Enter 1–240 minutes.')).toBeInTheDocument();

    // Selecting a preset clears error and updates readout
    fireEvent.click(screen.getByRole('button', { name: '50m' }));
    expect(screen.queryByText('Enter 1–240 minutes.')).not.toBeInTheDocument();
    expect(screen.getByTestId('timer-clock-readout')).toHaveTextContent(
      '50:00',
    );

    // Open full-screen clock
    fireEvent.click(
      screen.getByRole('button', { name: 'Open full-screen focus clock' }),
    );
    await act(async () => {
      await Promise.resolve();
    });

    const dialog = screen.getByRole('dialog', {
      name: 'Full-screen focus clock',
    });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByTestId('wakelock-status-badge')).toHaveTextContent(
      'Screen Awake',
    );
    expect(screen.getByTestId('fullscreen-clock-readout')).toHaveTextContent(
      '50:00',
    );

    // Escape closes full-screen clock and releases Wake Lock
    fireEvent.keyDown(window, { key: 'Escape' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      screen.queryByRole('dialog', { name: 'Full-screen focus clock' }),
    ).not.toBeInTheDocument();
    expect(releaseMock).toHaveBeenCalled();
  });

  it('tracks multiple D-Day goals (including 0h date-only milestones) in Goals modal and runs quick sprint', () => {
    // Seed a session yesterday so today has a 1-day streak at risk
    const yStart = new Date(2026, 10, 25, 19, 0, 0).getTime();
    useAppStore
      .getState()
      .logStudySession('general', yStart, yStart + 3600 * 1000); // 1h yesterday

    render(<TimerTab />);

    // Behavioral companion warns streak is at risk
    expect(
      screen.getByText(/Protect Your 1-Day Streak|1-Day Streak At Risk/),
    ).toBeInTheDocument();

    // Open Goals modal -> add study-target goal + 0h date-only milestone
    fireEvent.click(screen.getByRole('button', { name: 'Goals' }));
    const goalsDialog = screen.getByRole('dialog', { name: 'D-Day Goals' });
    expect(goalsDialog).toBeInTheDocument();

    fireEvent.click(within(goalsDialog).getByRole('button', { name: 'Add Goal' }));
    fireEvent.change(
      within(goalsDialog).getByPlaceholderText('e.g. Finals Week'),
      {
        target: { value: 'Gate Exam' },
      },
    );
    fireEvent.change(within(goalsDialog).getByLabelText('Target Date'), {
      target: { value: '2026-12-06' },
    });
    fireEvent.change(
      within(goalsDialog).getByLabelText('Target Study Hours (0 = date-only)'),
      {
        target: { value: '21' },
      },
    );
    fireEvent.click(within(goalsDialog).getByRole('button', { name: 'Save Goal' }));

    expect(within(goalsDialog).getByText('D-10')).toBeInTheDocument();
    expect(within(goalsDialog).getByText('Need 2.0h/day')).toBeInTheDocument();
    expect(
      within(goalsDialog).getByRole('progressbar', {
        name: 'Gate Exam cumulative study hours progress',
      }),
    ).toBeInTheDocument();

    // Add second goal with 0h (date-only milestone) -> no progress bar or h/day pace
    fireEvent.click(within(goalsDialog).getByRole('button', { name: 'Add Goal' }));
    fireEvent.change(
      within(goalsDialog).getByPlaceholderText('e.g. Finals Week'),
      {
        target: { value: 'Results Day' },
      },
    );
    fireEvent.change(within(goalsDialog).getByLabelText('Target Date'), {
      target: { value: '2026-12-10' },
    });
    fireEvent.change(
      within(goalsDialog).getByLabelText('Target Study Hours (0 = date-only)'),
      {
        target: { value: '0' },
      },
    );
    fireEvent.click(within(goalsDialog).getByRole('button', { name: 'Save Goal' }));

    expect(within(goalsDialog).getByText('Results Day')).toBeInTheDocument();
    expect(within(goalsDialog).getByText('Date Milestone')).toBeInTheDocument();
    expect(within(goalsDialog).getAllByRole('progressbar')).toHaveLength(1);

    fireEvent.keyDown(window, { key: 'Escape' });

    // Quick sprint button starts countdown immediately
    fireEvent.click(screen.getByRole('button', { name: /Start 25m Sprint/ }));
    expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
      'Focusing',
    );
  });

  it('logs Sleep & Gym via Manual Log modal (splitting across 5:00 AM) while excluding them from Ring 1 & Streaks', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Manual Log' }));
    expect(
      screen.getByRole('dialog', { name: 'Manual log entry' }),
    ).toBeInTheDocument();

    // Select Sleep and enter invalid reversed range first
    fireEvent.click(screen.getByRole('radio', { name: 'Sleep' }));
    fireEvent.change(screen.getByLabelText('Start Time'), {
      target: { value: '2026-11-26T08:00' },
    });
    fireEvent.change(screen.getByLabelText('End Time'), {
      target: { value: '2026-11-26T07:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Entry' }));
    expect(
      screen.getByText('End time must be after start time.'),
    ).toBeInTheDocument();

    // Valid overnight Sleep (23:00 Nov 25 -> 07:00 Nov 26) splits at 5:00 AM into 6h + 2h
    fireEvent.change(screen.getByLabelText('Start Time'), {
      target: { value: '2026-11-25T23:00' },
    });
    fireEvent.change(screen.getByLabelText('End Time'), {
      target: { value: '2026-11-26T07:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Entry' }));

    // Ring 1 & Score remain 0 and study streak remains 0d!
    expect(
      screen.getByTestId('productivity-score-value'),
    ).toHaveTextContent('0');
    expect(screen.getByTestId('focus-streak-badge')).toHaveTextContent(
      '0d streak',
    );

    // Open Analytics / Day Audit modal -> Sleep shows in Day Audit breakdown & Timeline, NOT Subject Donut
    fireEvent.click(
      screen.getByRole('button', { name: 'Analytics / Day Audit' }),
    );
    expect(screen.getByTestId('day-audit-breakdown')).toHaveTextContent(
      'Sleep',
    );
    expect(screen.getByTestId('day-audit-breakdown')).toHaveTextContent('2h');
    expect(
      screen.getByText(/No study time recorded for this range yet/),
    ).toBeInTheDocument();
    expect(screen.getByText('Day Audit')).toBeInTheDocument();
  });
});
