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

describe('HabitsTab — Phase 5 Daily Habits, Streaks & 5-Step Consistency Heatmap', () => {
  it('anchors Today to the 5:00 AM logical day and updates Ring 3 & Productivity Score on check-in', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Habits' }));

    expect(screen.getByTitle('Today · 2026-11-29')).toBeInTheDocument();
    expect(screen.getByTestId('habits-ring3-pill')).toHaveTextContent(
      'Habits: 0/0 (0%)',
    );
    expect(
      screen.getByTestId('productivity-score-value'),
    ).toHaveTextContent('0');

    // Quick-add starter habit
    fireEvent.click(screen.getByRole('button', { name: '+ Morning Review' }));
    expect(useAppStore.getState().habits).toHaveLength(1);
    expect(screen.getByTestId('habits-ring3-pill')).toHaveTextContent(
      'Habits: 0/1 (0%)',
    );

    // Check off today (2026-11-29) -> Habits hits 100% and Score hits 20
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Mark "Morning Review" complete',
      }),
    );
    expect(screen.getByTestId('habits-ring3-pill')).toHaveTextContent(
      'Habits: 1/1 (100%)',
    );
    expect(
      screen.getByTestId('productivity-score-value'),
    ).toHaveTextContent('20');
    expect(screen.getByTestId('habits-current-streak')).toHaveTextContent('1d');
    expect(
      screen.getByTestId('heatmap-day-2026-11-29'),
    ).toHaveAttribute('data-level', '4');
  });

  it('supports custom habit CRUD (icon, color, validation, edit, archive, restore, delete)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Habits' }));

    fireEvent.click(screen.getByRole('button', { name: 'New Habit' }));
    const dialog = screen.getByRole('dialog', { name: 'New Habit' });

    // Blank submission triggers inline error
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Habit' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Enter a habit name.',
    );

    fireEvent.change(within(dialog).getByLabelText('Habit Name'), {
      target: { value: 'Daily Anki' },
    });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Icon Deep Review' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Color Emerald' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Habit' }));

    const created = useAppStore.getState().habits[0];
    expect(created.name).toBe('Daily Anki');
    expect(created.icon).toBe('brain');
    expect(created.color).toBe('#10b981');

    // 44x44px checkbox & ⋯ overflow menu (Phase 7G) -> Edit habit
    const activeCheckbox = screen.getByRole('checkbox', {
      name: 'Mark "Daily Anki" complete',
    });
    expect(activeCheckbox.className).toContain('min-h-[44px]');
    expect(activeCheckbox.className).toContain('min-w-[44px]');

    const menuTrigger = screen.getByRole('button', {
      name: 'More actions for Daily Anki',
    });
    expect(menuTrigger.className).toContain('min-h-[44px]');
    expect(menuTrigger.className).toContain('min-w-[44px]');
    fireEvent.click(menuTrigger);
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Edit habit Daily Anki' }),
    );
    const editDialog = screen.getByRole('dialog', { name: 'Edit Habit' });
    fireEvent.change(within(editDialog).getByLabelText('Habit Name'), {
      target: { value: 'Anki Recall' },
    });
    fireEvent.click(
      within(editDialog).getByRole('button', { name: 'Save Habit' }),
    );
    expect(useAppStore.getState().habits[0].name).toBe('Anki Recall');

    // Archive habit via ⋯ menu -> moves out of active list & Habits returns to 0/0 (0%)
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Anki Recall' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Archive habit Anki Recall' }),
    );
    expect(useAppStore.getState().habits[0].archived).toBe(true);
    expect(screen.getByTestId('habits-ring3-pill')).toHaveTextContent(
      'Habits: 0/0 (0%)',
    );

    // Show archived -> Restore -> Delete via ⋯ menu with Cancel safety & Confirm
    fireEvent.click(screen.getByRole('button', { name: 'Show Archived (1)' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Restore habit Anki Recall' }),
    );
    expect(useAppStore.getState().habits[0].archived).toBe(false);

    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Anki Recall' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Delete habit Anki Recall' }),
    );
    const confirmBar = screen.getByRole('alertdialog', {
      name: 'Confirm delete Anki Recall',
    });
    fireEvent.click(
      within(confirmBar).getByRole('button', {
        name: 'Cancel deleting Anki Recall',
      }),
    );
    expect(useAppStore.getState().habits).toHaveLength(1);

    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Anki Recall' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Delete habit Anki Recall' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm delete Anki Recall' }),
    );
    expect(useAppStore.getState().habits).toHaveLength(0);
  });

  it('preserves yesterday streak before today check-in and supports click-locked 20px+ heatmap inspection with date steppers', () => {
    const store = useAppStore.getState();
    const h1 = store.addHabit({
      name: 'Meditation',
      icon: 'sparkles',
      color: '#8b5cf6',
    });
    const h2 = store.addHabit({
      name: 'Coding Kata',
      icon: 'code',
      color: '#0ea5e9',
    });

    // H1 done on Nov 27 & Nov 28 (2-day streak intact on morning of Nov 29)
    store.toggleHabitDate(h1.id, '2026-11-27');
    store.toggleHabitDate(h1.id, '2026-11-28');
    // H2 done only on Nov 27 -> Nov 27 is 2/2 (100% level 4), Nov 28 is 1/2 (50% level 2)
    store.toggleHabitDate(h2.id, '2026-11-27');

    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Habits' }));

    expect(screen.getByTestId(`habit-streak-${h1.id}`)).toHaveTextContent(
      '2d streak',
    );
    expect(screen.getByText('Keep streak alive')).toBeInTheDocument();
    const cellNov27 = screen.getByTestId('heatmap-day-2026-11-27');
    const cellNov28 = screen.getByTestId('heatmap-day-2026-11-28');
    expect(cellNov27).toHaveAttribute('data-level', '4');
    expect(cellNov27.className).toContain('h-5');
    expect(cellNov27.className).toContain('w-5');
    expect(cellNov28).toHaveAttribute('data-level', '2');

    // Hovering Nov 27 does NOT jump the Day Inspector away from Today (Nov 29)
    const inspector = screen.getByTestId('heatmap-day-inspector');
    expect(within(inspector).getByText(/Nov 29/)).toBeInTheDocument();
    fireEvent.mouseEnter(cellNov27);
    fireEvent.focus(cellNov27);
    expect(within(inspector).getByText(/Nov 29/)).toBeInTheDocument();

    // Tap Nov 28 cell locks inspector to Nov 28, and stepping Previous -> Nov 27 works cleanly
    fireEvent.click(cellNov28);
    expect(within(inspector).getByText('Nov 28')).toBeInTheDocument();
    expect(within(inspector).getByText(/1\/2 · 50%/)).toBeInTheDocument();

    fireEvent.click(within(inspector).getByRole('button', { name: 'Previous day' }));
    expect(within(inspector).getByText('Nov 27')).toBeInTheDocument();
    fireEvent.click(within(inspector).getByRole('button', { name: 'Next day' }));
    expect(within(inspector).getByText('Nov 28')).toBeInTheDocument();

    fireEvent.click(within(inspector).getByRole('button', { name: 'Coding Kata' }));
    expect(screen.getByTestId('heatmap-day-2026-11-28')).toHaveAttribute(
      'data-level',
      '4',
    );

    // Filter heatmap to single habit and switch week range 16W -> 24W
    const filterGroup = screen.getByRole('group', {
      name: 'Filter heatmap by habit',
    });
    fireEvent.click(within(filterGroup).getByRole('button', { name: 'Meditation' }));
    expect(screen.getByText(/Meditation · 2 active days/)).toBeInTheDocument();

    const rangeGroup = screen.getByRole('group', {
      name: 'Heatmap week range',
    });
    fireEvent.click(within(rangeGroup).getByRole('button', { name: '24W' }));
    expect(within(rangeGroup).getByRole('button', { name: '24W' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
