import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../App';
import { useAppStore } from '../../../store/useAppStore';
import { getLogicalStudyDate } from '../../../utils/date';

beforeEach(() => {
  vi.useFakeTimers();
  // 2026-11-30 03:30 AM local time -> 5:00 AM logical study day is 2026-11-29
  vi.setSystemTime(new Date(2026, 10, 30, 3, 30, 0));
  localStorage.clear();
  useAppStore.getState().resetAllData();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('TodoTab — Phase 4 Tasks, Multi-Day Split, Calendar & .ics Export', () => {
  it('anchors Today to the 5:00 AM logical study day and updates Ring 2 & Productivity Score on check-off', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('tab', { name: 'To-Do' }));
    expect(screen.getByTitle('Today · 2026-11-29')).toBeInTheDocument();
    expect(screen.getByText("Today's Tasks")).toBeInTheDocument();
    expect(screen.getByTestId('todo-ring2-pill')).toHaveTextContent(
      'Tasks: 0/0 (0%)',
    );
    expect(
      screen.getByTestId('productivity-score-value'),
    ).toHaveTextContent('0');

    // Quick-add high-priority task for Today (2026-11-29)
    fireEvent.change(screen.getByLabelText('Quick add task title'), {
      target: { value: 'Practice Physics Set' },
    });
    const prioGroup = screen.getByRole('group', { name: 'Quick add priority' });
    fireEvent.click(within(prioGroup).getByRole('button', { name: 'High' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(useAppStore.getState().tasks).toHaveLength(1);
    expect(useAppStore.getState().tasks[0].logicalDate).toBe('2026-11-29');
    expect(useAppStore.getState().tasks[0].priority).toBe('high');
    expect(screen.getByTestId('todo-ring2-pill')).toHaveTextContent(
      'Tasks: 0/1 (0%)',
    );

    // Check off task -> 44x44px touch target, Tasks hits 100%, Score = 35% of 100 = 35
    const taskCheckbox = screen.getByRole('checkbox', {
      name: 'Mark "Practice Physics Set" complete',
    });
    expect(taskCheckbox.className).toContain('min-h-[44px]');
    expect(taskCheckbox.className).toContain('min-w-[44px]');
    expect(
      screen.getByRole('button', { name: 'Edit task Practice Physics Set' })
        .className,
    ).toContain('min-h-[44px]');
    expect(
      screen.getByRole('button', { name: 'Delete task Practice Physics Set' })
        .className,
    ).toContain('min-h-[44px]');

    fireEvent.click(taskCheckbox);
    expect(screen.getByTestId('todo-ring2-pill')).toHaveTextContent(
      'Tasks: 1/1 (100%)',
    );
    expect(
      screen.getByTestId('productivity-score-value'),
    ).toHaveTextContent('35');

    // Filter Done vs Active inside Tasks panel
    const tasksSection = screen.getByLabelText('Tasks for selected day');
    const filterGroup = screen.getByRole('group', { name: 'Filter tasks' });
    fireEvent.click(within(filterGroup).getByRole('button', { name: 'active' }));
    expect(
      within(tasksSection).queryByText('Practice Physics Set'),
    ).not.toBeInTheDocument();

    fireEvent.click(within(filterGroup).getByRole('button', { name: 'done' }));
    expect(
      within(tasksSection).getByText('Practice Physics Set'),
    ).toBeInTheDocument();
  });

  it('creates a Multi-Day Split plan, previews division, shows calendar spans, edits, and deletes cleanly', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'To-Do' }));

    fireEvent.click(screen.getByRole('button', { name: 'Multi-Day' }));
    const modal = screen.getByRole('dialog', { name: 'New Multi-Day Plan' });

    fireEvent.change(within(modal).getByLabelText('Task Title'), {
      target: { value: 'Read Organic Chem' },
    });
    fireEvent.change(within(modal).getByLabelText('Start Date'), {
      target: { value: '2026-11-28' },
    });
    fireEvent.change(within(modal).getByLabelText('End / Deadline Date'), {
      target: { value: '2026-11-30' },
    });
    fireEvent.change(within(modal).getByLabelText('Total Amount (optional)'), {
      target: { value: '10' },
    });
    fireEvent.change(within(modal).getByLabelText('Unit (pages, problems...)'), {
      target: { value: 'pages' },
    });

    expect(
      within(modal).getByTestId('multiday-split-preview'),
    ).toHaveTextContent('3 days · 4 pages for 1 day, then 3 pages/day');

    fireEvent.click(within(modal).getByRole('button', { name: 'Create Plan' }));

    expect(useAppStore.getState().multiDayPlans).toHaveLength(1);
    expect(useAppStore.getState().tasks).toHaveLength(3);

    // Navigate calendar to Nov 30 and verify Day 3/3 · 3 pages appears
    fireEvent.click(screen.getByTestId('calendar-day-2026-11-30'));
    expect(
      screen.getByRole('heading', { name: 'Tasks for Nov 30' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Day 3/3 · 3 pages')).toBeInTheDocument();

    // Jump back to Today (Nov 29 -> Day 2/3 · 3 pages)
    fireEvent.click(screen.getByRole('button', { name: 'Jump to Today' }));
    expect(screen.getByText('Day 2/3 · 3 pages')).toBeInTheDocument();

    // Delete Multi-Day Plan asks for confirmation first; Cancel keeps plan + tasks; Confirm removes both
    const deletePlanTrigger = screen.getByRole('button', {
      name: 'Delete multi-day plan Read Organic Chem',
    });
    expect(deletePlanTrigger.className).toContain('min-h-[44px]');
    fireEvent.click(deletePlanTrigger);

    expect(
      screen.getByText('Delete this plan and its tasks?'),
    ).toBeInTheDocument();
    expect(useAppStore.getState().multiDayPlans).toHaveLength(1);
    expect(useAppStore.getState().tasks).toHaveLength(3);

    fireEvent.click(
      within(screen.getByLabelText('Multi-day task plans')).getByRole(
        'button',
        { name: 'Cancel' },
      ),
    );
    expect(useAppStore.getState().multiDayPlans).toHaveLength(1);

    fireEvent.click(deletePlanTrigger);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Confirm delete multi-day plan Read Organic Chem',
      }),
    );
    expect(useAppStore.getState().multiDayPlans).toHaveLength(0);
    expect(useAppStore.getState().tasks).toHaveLength(0);
  });

  it('supports collapsing/expanding Calendar, Month/Week toggling, D-Day markers, and .ics export', () => {
    useAppStore.getState().addDDayGoal({
      title: 'Finals',
      targetDate: '2026-11-29',
      targetStudyHours: 40,
      isMain: true,
    });
    useAppStore.getState().addTask({
      title: 'Mock Test',
      logicalDate: '2026-11-29',
      priority: 'high',
      scheduledTime: '10:00',
    });

    const createObjectURL = vi.fn(() => 'blob:uprosc-ics');
    const revokeObjectURL = vi.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      render(<App />);
      fireEvent.click(screen.getByRole('tab', { name: 'To-Do' }));

      // Goal marker appears on selected date Nov 29
      expect(screen.getByText('Goal: Finals')).toBeInTheDocument();

      // Switch Month -> Week (7 day cells)
      const modeGroup = screen.getByRole('group', {
        name: 'Calendar view mode',
      });
      fireEvent.click(within(modeGroup).getByRole('button', { name: 'Week' }));
      const weekCells = screen.getAllByTestId(/^calendar-day-/);
      expect(weekCells).toHaveLength(7);

      // Collapse & expand calendar
      fireEvent.click(screen.getByRole('button', { name: 'Collapse calendar' }));
      expect(screen.queryByRole('grid')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Expand calendar' }));
      expect(screen.getByRole('grid')).toBeInTheDocument();

      // Export Calendar button creates Blob and triggers download
      fireEvent.click(screen.getByRole('button', { name: 'Export Calendar' }));
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText(/Calendar exported \(1 task & 1 goal\)\./i),
      ).toBeInTheDocument();
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('schedules task due-time reminders, fires deduplicated in-app alert banner + chime, and allows 1-tap completion', async () => {
    const origNotification = globalThis.Notification;
    const requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
    const notifCtor = vi.fn();
    Object.defineProperty(notifCtor, 'permission', {
      configurable: true,
      writable: true,
      value: 'default',
    });
    Object.defineProperty(notifCtor, 'requestPermission', {
      configurable: true,
      value: requestPermission,
    });
    vi.stubGlobal('Notification', notifCtor);

    try {
      render(<App />);
      fireEvent.click(screen.getByRole('tab', { name: 'To-Do' }));

      // Open New Task composer and schedule a reminder for 2026-11-30 at 04:00 AM (30m from 03:30 AM)
      fireEvent.click(screen.getByRole('button', { name: 'New Task' }));
      const modal = screen.getByRole('dialog', { name: 'New Task' });

      fireEvent.change(within(modal).getByLabelText('Task Title'), {
        target: { value: 'Biology Formula Flashcards' },
      });
      fireEvent.change(within(modal).getByLabelText('Due Date'), {
        target: { value: '2026-11-30' },
      });
      fireEvent.change(within(modal).getByLabelText('Due Time (optional)'), {
        target: { value: '04:00' },
      });

      // Smart default sets 10m reminder; click Enable device alerts and pick 15 min before (triggers at 03:45)
      fireEvent.click(
        within(modal).getByRole('button', { name: 'Enable device alerts' }),
      );
      fireEvent.click(
        within(modal).getByRole('button', { name: '15 min before' }),
      );
      fireEvent.click(within(modal).getByRole('button', { name: 'Add Task' }));

      expect(requestPermission).toHaveBeenCalledTimes(1);
      const created = useAppStore.getState().tasks[0];
      expect(created.scheduledTime).toBe('04:00');
      expect(created.reminderMinutesBefore).toBe(15);
      expect(
        screen.getByTestId(`task-reminder-pill-${created.id}`),
      ).toHaveTextContent('15m before');

      // Advance 15m -> 03:45 triggers the reminder banner!
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
      const banner = screen.getByTestId(`task-reminder-banner-${created.id}`);
      expect(banner).toBeInTheDocument();
      expect(banner).toHaveTextContent('Biology Formula Flashcards');
      expect(banner).toHaveTextContent('15 min before');

      // Advancing further does NOT duplicate the reminder banner
      await vi.advanceTimersByTimeAsync(60 * 1000);
      expect(
        screen.getAllByTestId(`task-reminder-banner-${created.id}`),
      ).toHaveLength(1);

      // 1-tap Done completes the task and clears the banner
      fireEvent.click(
        within(banner).getByRole('button', {
          name: 'Complete "Biology Formula Flashcards"',
        }),
      );
      expect(useAppStore.getState().tasks[0].completed).toBe(true);
      expect(
        screen.queryByTestId(`task-reminder-banner-${created.id}`),
      ).not.toBeInTheDocument();
    } finally {
      vi.stubGlobal('Notification', origNotification);
    }
  });

  it('adds, edits, imports, and deletes CalendarEvents while keeping Ring 2 task goal strictly isolated', async () => {
    vi.useRealTimers();
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'To-Do' }));

    // Add a timed Class event via EventComposerModal
    fireEvent.click(screen.getByRole('button', { name: 'Add Event' }));
    const eventModal = screen.getByRole('dialog', {
      name: 'Add Calendar Event',
    });
    fireEvent.click(within(eventModal).getByRole('button', { name: 'Exam' }));
    fireEvent.change(within(eventModal).getByLabelText('Event Title'), {
      target: { value: 'Biology Final Exam' },
    });
    fireEvent.change(within(eventModal).getByLabelText('Start Time'), {
      target: { value: '09:30' },
    });
    fireEvent.change(within(eventModal).getByLabelText('End Time (Optional)'), {
      target: { value: '11:30' },
    });
    fireEvent.change(within(eventModal).getByLabelText('Location (Optional)'), {
      target: { value: 'Auditorium 1' },
    });
    fireEvent.click(within(eventModal).getByRole('button', { name: 'Add Event' }));

    const todayStr = getLogicalStudyDate(Date.now());
    const eventsSection = screen.getByLabelText('Classes and events');
    expect(within(eventsSection).getByText('Biology Final Exam')).toBeInTheDocument();
    expect(within(eventsSection).getByText('Auditorium 1')).toBeInTheDocument();
    expect(screen.getByTestId(`calendar-dot-event-${todayStr}`)).toBeInTheDocument();
    expect(
      within(screen.getByTestId('calendar-selected-day-list')).getByText(
        'Biology Final Exam',
      ),
    ).toBeInTheDocument();
    // Ring 2 To-Do ratio remains untouched (0/0)!
    expect(screen.getByTestId('todo-ring2-pill')).toHaveTextContent(
      'Tasks: 0/0 (0%)',
    );

    // Edit event title
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit event Biology Final Exam' }),
    );
    const editModal = screen.getByRole('dialog', {
      name: 'Edit Calendar Event',
    });
    fireEvent.change(within(editModal).getByLabelText('Event Title'), {
      target: { value: 'Biology Lab Final' },
    });
    fireEvent.click(within(editModal).getByRole('button', { name: 'Save Event' }));
    expect(within(eventsSection).getByText('Biology Lab Final')).toBeInTheDocument();

    // Import an .ics calendar file cleanly
    const icsPayload = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:ext-club@campus.edu',
      'DTSTART:20261204T170000',
      'DTEND:20261204T180000',
      'SUMMARY:Robotics Club Meeting',
      'LOCATION:Maker Space',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const file = new File([icsPayload], 'schedule.ics', {
      type: 'text/calendar',
    });
    const fileInput = screen.getByLabelText('Import calendar file');
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(
      await screen.findByText(/Imported 1 new and 0 updated event/i),
    ).toBeInTheDocument();
    expect(within(eventsSection).getByText('Robotics Club Meeting')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('calendar-upcoming-week')).getByText(
        'Robotics Club Meeting',
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId('todo-ring2-pill')).toHaveTextContent(
      'Tasks: 0/0 (0%)',
    );

    // Delete imported event
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete event Robotics Club Meeting' }),
    );
    expect(
      within(eventsSection).queryByText('Robotics Club Meeting'),
    ).not.toBeInTheDocument();
  });

  it('renders readable dot indicators on calendar cells, selected-day agenda, and Upcoming This Week 7-day lookahead', () => {
    useAppStore.getState().addTask({
      title: 'Today Calculus Prep',
      logicalDate: '2026-11-29',
      priority: 'high',
    });
    useAppStore.getState().addTask({
      title: 'Week Day 4 Essay',
      logicalDate: '2026-12-03',
      priority: 'medium',
      scheduledTime: '18:00',
    });
    useAppStore.getState().addTask({
      title: 'Far Future Beyond 7d',
      logicalDate: '2026-12-10',
      priority: 'low',
    });

    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'To-Do' }));

    // Calendar cell uses clean dot indicator (no cluttered 0/1 fraction box)
    const todayCell = screen.getByTestId('calendar-day-2026-11-29');
    expect(todayCell).not.toHaveTextContent('0/1');
    const todayTaskDot = screen.getByTestId('calendar-dot-task-2026-11-29');
    expect(todayTaskDot.className).toContain('bg-rose-500');

    // Quick toggle from Selected Day Agenda completes Today's task and turns dot emerald
    fireEvent.click(
      screen.getByRole('button', { name: 'Quick toggle "Today Calculus Prep"' }),
    );
    expect(screen.getByTestId('calendar-dot-task-2026-11-29').className).toContain(
      'bg-emerald-500',
    );

    // Upcoming This Week shows items inside Today..+6 and omits day +11
    const upcoming = screen.getByTestId('calendar-upcoming-week');
    expect(within(upcoming).getByText('Week Day 4 Essay')).toBeInTheDocument();
    expect(
      within(upcoming).queryByText('Far Future Beyond 7d'),
    ).not.toBeInTheDocument();

    // Clicking the day inside Upcoming This Week selects Dec 3
    fireEvent.click(within(upcoming).getByRole('button', { name: /Dec 3/i }));
    expect(
      screen.getByRole('heading', { name: 'Tasks for Dec 3' }),
    ).toBeInTheDocument();
  });
});
