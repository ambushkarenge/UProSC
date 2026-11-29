import { describe, expect, it } from 'vitest';
import {
  buildMultiDayPlanAndTasks,
  distributeUnitsEvenly,
  formatMultiDaySplitPreview,
  formatTaskSliceSummary,
  getInclusiveDayRange,
  MAX_MULTI_DAY_SPAN_DAYS,
  sortTasksForDisplay,
} from '../taskSplit';

describe('taskSplit — Multi-Day Range & Remainder-Balanced Auto-Split', () => {
  it('distributes total units evenly with remainder allocated to earlier days', () => {
    expect(distributeUnitsEvenly(100, 5)).toEqual([20, 20, 20, 20, 20]);
    expect(distributeUnitsEvenly(10, 3)).toEqual([4, 3, 3]);
    expect(distributeUnitsEvenly(2, 5)).toEqual([1, 1, 0, 0, 0]);
    expect(distributeUnitsEvenly(0, 3)).toEqual([0, 0, 0]);
  });

  it('generates inclusive local date ranges across month & leap-year boundaries', () => {
    expect(getInclusiveDayRange('2024-02-28', '2024-03-02')).toEqual([
      '2024-02-28',
      '2024-02-29',
      '2024-03-01',
      '2024-03-02',
    ]);

    expect(() => getInclusiveDayRange('2026-12-05', '2026-12-01')).toThrow(
      /after start date/i,
    );
    expect(() =>
      getInclusiveDayRange('2026-01-01', '2027-01-05'),
    ).toThrow(new RegExp(`${MAX_MULTI_DAY_SPAN_DAYS}`));
  });

  it('builds split multi-day plan + daily slice tasks and preserves existing completed slices on update', () => {
    let seq = 0;
    const createId = (prefix: string) => `${prefix}-${++seq}`;

    const initial = buildMultiDayPlanAndTasks(
      {
        title: 'Organic Chemistry Review',
        startDate: '2026-11-28',
        endDate: '2026-11-30',
        priority: 'high',
        splitEvenly: true,
        totalUnits: 10,
        unitLabel: 'pages',
        scheduledTime: '09:30',
      },
      { nowMs: 1000, createId },
    );

    expect(initial.plan.id).toBe('plan-1');
    expect(initial.tasks).toHaveLength(3);
    expect(initial.tasks.map((t) => t.logicalDate)).toEqual([
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
    ]);
    expect(initial.tasks.map((t) => t.unitTarget)).toEqual([4, 3, 3]);
    expect(initial.tasks.map((t) => formatTaskSliceSummary(t))).toEqual([
      'Day 1/3 · 4 pages',
      'Day 2/3 · 3 pages',
      'Day 3/3 · 3 pages',
    ]);

    // Simulate Day 1 completed, then rebalance plan across 2 days
    const existingWithCompletion = initial.tasks.map((t, idx) =>
      idx === 0 ? { ...t, completed: true } : t,
    );

    const updated = buildMultiDayPlanAndTasks(
      {
        title: 'Organic Chemistry Review',
        startDate: '2026-11-28',
        endDate: '2026-11-29',
        priority: 'medium',
        splitEvenly: true,
        totalUnits: 10,
        unitLabel: 'pages',
      },
      {
        planId: initial.plan.id,
        existingTasks: existingWithCompletion,
        nowMs: 2000,
        createId,
      },
    );

    expect(updated.tasks).toHaveLength(2);
    expect(updated.tasks[0].id).toBe(initial.tasks[0].id);
    expect(updated.tasks[0].completed).toBe(true);
    expect(updated.tasks[0].unitTarget).toBe(5);
    expect(updated.tasks[1].completed).toBe(false);
    expect(updated.tasks[1].unitTarget).toBe(5);
  });

  it('builds a single deadline task on endDate when splitEvenly is false', () => {
    const result = buildMultiDayPlanAndTasks(
      {
        title: 'Lab Report',
        startDate: '2026-11-26',
        endDate: '2026-11-30',
        priority: 'medium',
        splitEvenly: false,
        totalUnits: 2500,
        unitLabel: 'words',
      },
      { nowMs: 5000, createId: (prefix) => `${prefix}-single` },
    );

    expect(result.plan.splitEvenly).toBe(false);
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0].logicalDate).toBe('2026-11-30');
    expect(result.tasks[0].parentMultiDayId).toBe(result.plan.id);
    expect(result.tasks[0].unitTarget).toBe(2500);
    expect(result.tasks[0].sliceIndex).toBeUndefined();
  });

  it('sorts tasks deterministically and formats live split previews', () => {
    const sorted = sortTasksForDisplay([
      {
        id: 't-done',
        title: 'Done High',
        logicalDate: '2026-11-30',
        completed: true,
        priority: 'high',
      },
      {
        id: 't-low',
        title: 'Low Priority',
        logicalDate: '2026-11-30',
        completed: false,
        priority: 'low',
      },
      {
        id: 't-high-late',
        title: 'High Late',
        logicalDate: '2026-11-30',
        completed: false,
        priority: 'high',
        scheduledTime: '14:00',
      },
      {
        id: 't-high-early',
        title: 'High Early',
        logicalDate: '2026-11-30',
        completed: false,
        priority: 'high',
        scheduledTime: '08:00',
      },
    ]);

    expect(sorted.map((t) => t.id)).toEqual([
      't-high-early',
      't-high-late',
      't-low',
      't-done',
    ]);

    const preview = formatMultiDaySplitPreview({
      startDate: '2026-11-28',
      endDate: '2026-11-30',
      splitEvenly: true,
      totalUnits: 10,
      unitLabel: 'pages',
    });
    expect(preview).toEqual({
      valid: true,
      dayCount: 3,
      summaryText: '3 days · 4 pages for 1 day, then 3 pages/day',
    });
  });
});
