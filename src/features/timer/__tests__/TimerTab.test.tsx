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
import { ambientAudioEngine } from '../../../subapps/ambient-audio/ambientAudioEngine';
import { TimerTab } from '../TimerTab';

describe('TimerTab — Phase 3 & 3C Focus Timer, Subjects, Multi-Goals, Day-Audit & Modals', () => {
  const originalWakeLockDescriptor = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    'wakeLock',
  );

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 26, 14, 0, 0));
    ambientAudioEngine.resetForTests();
    localStorage.clear();
    useAppStore.getState().resetAllData();
  });

  afterEach(() => {
    ambientAudioEngine.resetForTests();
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

    // Edit subject via 44x44px ⋯ overflow menu
    const moreBiologyBtn = screen.getByRole('button', {
      name: 'More actions for Biology',
    });
    expect(moreBiologyBtn.className).toContain('min-h-[44px]');
    expect(moreBiologyBtn.className).toContain('min-w-[44px]');
    fireEvent.click(moreBiologyBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Biology' }));
    const nameInput = screen.getByDisplayValue('Biology');
    fireEvent.change(nameInput, { target: { value: 'Cell Biology' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(useAppStore.getState().subjects[0].name).toBe('Cell Biology');

    // Archive and restore
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Cell Biology' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Archive Cell Biology' }),
    );
    expect(useAppStore.getState().subjects[0].archived).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Show Archived (1)' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Restore Cell Biology' }),
    );
    expect(useAppStore.getState().subjects[0].archived).toBe(false);

    // Delete via ⋯ menu requires confirmation (Cancel aborts, Confirm deletes)
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Cell Biology' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Delete Cell Biology' }),
    );
    expect(
      screen.getByRole('alertdialog', { name: 'Confirm delete Cell Biology' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Cancel deleting Cell Biology' }),
    );
    expect(useAppStore.getState().subjects).toHaveLength(1);

    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Cell Biology' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Delete Cell Biology' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm delete Cell Biology' }),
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
      screen.getByRole('button', { name: 'Analytics' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Study and Daily Breakdown Analytics' }),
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

    // Delete Mathematics subject via ⋯ menu + confirm -> historical session still shows "Mathematics" in Analytics modal!
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Mathematics' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Delete Mathematics' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm delete Mathematics' }),
    );
    expect(useAppStore.getState().subjects).toHaveLength(0);
    expect(useAppStore.getState().sessions).toHaveLength(1);

    fireEvent.click(
      screen.getByRole('button', { name: 'Analytics' }),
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
      'Screen On',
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

    // Open Goals modal -> add study-target goal + 0h date-only goal
    fireEvent.click(screen.getByRole('button', { name: 'Goals' }));
    const goalsDialog = screen.getByRole('dialog', { name: 'Countdown Goals' });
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
      within(goalsDialog).getByLabelText('Study Hours Goal (0 = date only)'),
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

    // Add second goal with 0h (date-only) -> mark it as Primary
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
      within(goalsDialog).getByLabelText('Study Hours Goal (0 = date only)'),
      {
        target: { value: '0' },
      },
    );
    fireEvent.click(within(goalsDialog).getByRole('button', { name: 'Save Goal' }));

    expect(within(goalsDialog).getByText('Results Day')).toBeInTheDocument();
    expect(within(goalsDialog).getByText('Date Only')).toBeInTheDocument();
    expect(within(goalsDialog).getAllByRole('progressbar')).toHaveLength(1);

    // Switch Primary goal to Results Day -> only Results Day is marked Primary & Goals pill reflects D-14
    fireEvent.click(
      within(goalsDialog).getByRole('button', {
        name: 'Star Results Day as primary goal',
      }),
    );
    expect(within(goalsDialog).getAllByText('Primary')).toHaveLength(1);
    expect(
      useAppStore
        .getState()
        .dDayGoals.find((g) => g.title === 'Results Day')?.isMain,
    ).toBe(true);
    expect(
      useAppStore
        .getState()
        .dDayGoals.find((g) => g.title === 'Gate Exam')?.isMain,
    ).toBe(false);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.getByRole('button', { name: /Goals/ }),
    ).toHaveTextContent('D-14');

    // Quick sprint button starts countdown immediately
    fireEvent.click(screen.getByRole('button', { name: /Start 25m Sprint/ }));
    expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
      'Focusing',
    );
  });

  it('reorders subjects via Move Up/Down, opens Manual Log inside Analytics, and edits previous logs with constraints', () => {
    render(<App />);

    // Add two subjects and rearrange their order
    fireEvent.click(screen.getByRole('button', { name: '+ Mathematics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Subject' }));
    fireEvent.change(screen.getByPlaceholderText('e.g. Organic Chemistry'), {
      target: { value: 'Coding' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Subject' }));
    expect(useAppStore.getState().subjects.map((s) => s.name)).toEqual([
      'Mathematics',
      'Coding',
    ]);

    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Coding' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move Coding up' }));
    expect(useAppStore.getState().subjects.map((s) => s.name)).toEqual([
      'Coding',
      'Mathematics',
    ]);

    // No separate Log Time button on main TimerTab header — lives inside Analytics modal
    expect(
      screen.queryByRole('button', { name: 'Log Time' }),
    ).not.toBeInTheDocument();

    // Seed a timer-logged study session (10:00 - 11:00 today)
    const mathId = useAppStore
      .getState()
      .subjects.find((s) => s.name === 'Mathematics')!.id;
    useAppStore
      .getState()
      .logStudySession(
        mathId,
        new Date(2026, 10, 26, 10, 0, 0).getTime(),
        new Date(2026, 10, 26, 11, 0, 0).getTime(),
      );

    // Open Analytics -> click Log Time inside it
    fireEvent.click(
      screen.getByRole('button', { name: 'Analytics' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Log Time' }));
    expect(
      screen.getByRole('dialog', { name: 'Log time' }),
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

    // Saving returns directly to Analytics modal -> Sleep shows in 24h breakdown, Study stays 1h
    const analyticsDialog = screen.getByRole('dialog', {
      name: 'Study and Daily Breakdown Analytics',
    });
    expect(
      within(analyticsDialog).getByTestId('day-audit-breakdown'),
    ).toHaveTextContent('Sleep');
    expect(
      within(analyticsDialog).getByTestId('day-audit-breakdown'),
    ).toHaveTextContent('2h');
    expect(
      within(analyticsDialog).getByTestId('day-audit-breakdown'),
    ).toHaveTextContent('Study: 1h');

    // Focus Goal & Score only reflect the 1h study session (50% of 2h => score 23), NOT the 2h Sleep
    expect(
      screen.getByTestId('productivity-score-value'),
    ).toHaveTextContent('23');

    // Edit the timer-logged Mathematics entry inside Analytics & verify constraints
    fireEvent.click(
      within(analyticsDialog).getByRole('button', {
        name: 'Edit Mathematics entry',
      }),
    );
    const editDialog = screen.getByRole('dialog', { name: 'Edit entry' });

    // Future end time (> 14:00 fake current time) rejected
    fireEvent.change(within(editDialog).getByLabelText('End Time'), {
      target: { value: '2026-11-26T15:00' },
    });
    fireEvent.click(
      within(editDialog).getByRole('button', { name: 'Save Changes' }),
    );
    expect(
      within(editDialog).getByText(
        'End time cannot be later than the current time.',
      ),
    ).toBeInTheDocument();

    // Overlapping Sleep (05:00 - 07:00) rejected
    fireEvent.change(within(editDialog).getByLabelText('Start Time'), {
      target: { value: '2026-11-26T06:30' },
    });
    fireEvent.change(within(editDialog).getByLabelText('End Time'), {
      target: { value: '2026-11-26T08:00' },
    });
    fireEvent.click(
      within(editDialog).getByRole('button', { name: 'Save Changes' }),
    );
    expect(
      within(editDialog).getByText(/Overlaps with existing log: Sleep/),
    ).toBeInTheDocument();

    // Valid edit (10:00 -> 12:00 = 2h) succeeds and closes Goal Ring 1 (score 45)
    fireEvent.change(within(editDialog).getByLabelText('Start Time'), {
      target: { value: '2026-11-26T10:00' },
    });
    fireEvent.change(within(editDialog).getByLabelText('End Time'), {
      target: { value: '2026-11-26T12:00' },
    });
    fireEvent.click(
      within(editDialog).getByRole('button', { name: 'Save Changes' }),
    );

    expect(
      screen.getByTestId('productivity-score-value'),
    ).toHaveTextContent('45');
  });

  it('supports inline Focus Sounds toggle, scrollable single-row subject strip, and >= 10s Discard confirm + Undo on TimerTab and FullScreenClock', async () => {
    render(<TimerTab />);

    // Single-row horizontally scrollable subject bar (non-wrapping)
    const strip = screen.getByTestId('subject-selector-strip');
    expect(strip.className).toContain('flex-nowrap');
    expect(strip.className).toContain('overflow-x-auto');

    // Start stopwatch, advance 15s, confirm Discard on FullScreenClock, then Undo
    fireEvent.click(screen.getByRole('button', { name: 'Start Focus' }));
    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(screen.getByTestId('timer-clock-readout')).toHaveTextContent(
      '00:15',
    );

    // Clicking Discard at >= 10s requires confirmation (Keep cancels cleanly)
    fireEvent.click(
      screen.getByRole('button', { name: 'Discard active session' }),
    );
    expect(
      screen.getByRole('group', { name: 'Confirm discard session' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Keep active session' }),
    );
    expect(useAppStore.getState().activeTimer.status).toBe('running');

    // Open FullScreenClock and test Discard confirm + Undo right inside FullScreenClock
    fireEvent.click(
      screen.getByRole('button', { name: 'Open full-screen focus clock' }),
    );
    const fsDialog = screen.getByRole('dialog', {
      name: 'Full-screen focus clock',
    });
    fireEvent.click(
      within(fsDialog).getByRole('button', { name: 'Discard active session' }),
    );
    fireEvent.click(
      within(fsDialog).getByRole('button', {
        name: 'Confirm discard session',
      }),
    );
    expect(useAppStore.getState().activeTimer.status).toBe('idle');
    expect(
      within(fsDialog).getByTestId('timer-discard-undo-banner'),
    ).toBeInTheDocument();

    fireEvent.click(
      within(fsDialog).getByRole('button', { name: 'Undo discard session' }),
    );
    expect(useAppStore.getState().activeTimer.status).toBe('paused');
    expect(
      within(fsDialog).getByTestId('fullscreen-clock-readout'),
    ).toHaveTextContent('00:15');

    fireEvent.keyDown(window, { key: 'Escape' });

    // Inline Focus Sounds Headphones toggle opens controls non-interruptingly
    vi.useRealTimers();
    fireEvent.click(screen.getByTestId('timer-focus-sounds-button'));
    const soundsDialog = await screen.findByRole('dialog', {
      name: 'Focus Sounds',
    });
    expect(soundsDialog).toBeInTheDocument();
    const playSoundsBtn = await within(soundsDialog).findByRole('button', {
      name: 'Play',
    });
    fireEvent.click(playSoundsBtn);
    expect(
      screen.getByTestId('timer-audio-active-dot'),
    ).toBeInTheDocument();
    expect(useAppStore.getState().activeTimer.status).toBe('paused');
  });
});
