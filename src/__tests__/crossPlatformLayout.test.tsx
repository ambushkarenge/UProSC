import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { DEFAULT_LOCAL_USER_ID } from '../store/idbStorage';
import { useAppStore } from '../store/useAppStore';
import { ambientAudioEngine } from '../subapps/ambient-audio/ambientAudioEngine';
import { syncEngine } from '../sync/syncEngine';
import { getLogicalStudyDate } from '../utils/date';

interface PlatformProfile {
  name: string;
  os: 'macOS' | 'Windows' | 'iOS' | 'Android';
  orientation: 'portrait' | 'landscape';
  width: number;
  height: number;
  platform: string;
  userAgent: string;
}

const PLATFORM_PROFILES: readonly PlatformProfile[] = [
  {
    name: 'macOS Portrait (Split / Vertical Display)',
    os: 'macOS',
    orientation: 'portrait',
    width: 900,
    height: 1440,
    platform: 'MacIntel',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15',
  },
  {
    name: 'macOS Landscape (Desktop)',
    os: 'macOS',
    orientation: 'landscape',
    width: 1440,
    height: 900,
    platform: 'MacIntel',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15',
  },
  {
    name: 'Windows Portrait (Tablet / Vertical Monitor)',
    os: 'Windows',
    orientation: 'portrait',
    width: 768,
    height: 1280,
    platform: 'Win32',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
  },
  {
    name: 'Windows Landscape (Laptop / Desktop)',
    os: 'Windows',
    orientation: 'landscape',
    width: 1366,
    height: 768,
    platform: 'Win32',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
  },
  {
    name: 'iOS Portrait (iPhone)',
    os: 'iOS',
    orientation: 'portrait',
    width: 390,
    height: 844,
    platform: 'iPhone',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
  },
  {
    name: 'iOS Landscape (iPhone)',
    os: 'iOS',
    orientation: 'landscape',
    width: 844,
    height: 390,
    platform: 'iPhone',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
  },
  {
    name: 'Android Portrait (Phone)',
    os: 'Android',
    orientation: 'portrait',
    width: 360,
    height: 800,
    platform: 'Linux armv8l',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
  },
  {
    name: 'Android Landscape (Phone)',
    os: 'Android',
    orientation: 'landscape',
    width: 800,
    height: 360,
    platform: 'Linux armv8l',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
  },
];

const originalInnerWidth = window.innerWidth;
const originalInnerHeight = window.innerHeight;
const originalMatchMedia = window.matchMedia;
const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(
  Navigator.prototype,
  'userAgent',
);
const originalPlatformDescriptor = Object.getOwnPropertyDescriptor(
  Navigator.prototype,
  'platform',
);

function evaluateMediaQuery(
  query: string,
  width: number,
  height: number,
  colorScheme: 'light' | 'dark',
): boolean {
  const normalized = query.toLowerCase();
  if (normalized.includes('orientation: portrait')) {
    return height >= width;
  }
  if (normalized.includes('orientation: landscape')) {
    const landscapeMatches = width > height;
    const maxHeightMatch = normalized.match(/max-height:\s*(\d+)px/);
    if (maxHeightMatch) {
      return landscapeMatches && height <= Number(maxHeightMatch[1]);
    }
    return landscapeMatches;
  }
  if (normalized.includes('prefers-color-scheme: dark')) {
    return colorScheme === 'dark';
  }
  if (normalized.includes('prefers-color-scheme: light')) {
    return colorScheme === 'light';
  }
  const minWidthMatch = normalized.match(/min-width:\s*(\d+)px/);
  if (minWidthMatch) {
    return width >= Number(minWidthMatch[1]);
  }
  return false;
}

function applyEnvironment(
  profile: PlatformProfile,
  colorScheme: 'light' | 'dark' = 'light',
) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: profile.width,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: profile.height,
  });
  Object.defineProperty(Navigator.prototype, 'userAgent', {
    configurable: true,
    get: () => profile.userAgent,
  });
  Object.defineProperty(Navigator.prototype, 'platform', {
    configurable: true,
    get: () => profile.platform,
  });
  window.matchMedia = (query: string) =>
    ({
      matches: evaluateMediaQuery(
        query,
        profile.width,
        profile.height,
        colorScheme,
      ),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 26, 14, 0, 0));
  ambientAudioEngine.resetForTests();
  syncEngine.resetInternalStateForTests();
  localStorage.clear();
  useAppStore.getState().resetAllData();
});

afterEach(() => {
  ambientAudioEngine.resetForTests();
  syncEngine.resetInternalStateForTests();
  localStorage.clear();
  useAppStore.getState().resetAllData();
  cleanup();
  vi.useRealTimers();
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: originalInnerWidth,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: originalInnerHeight,
  });
  window.matchMedia = originalMatchMedia;
  if (originalUserAgentDescriptor) {
    Object.defineProperty(
      Navigator.prototype,
      'userAgent',
      originalUserAgentDescriptor,
    );
  }
  if (originalPlatformDescriptor) {
    Object.defineProperty(
      Navigator.prototype,
      'platform',
      originalPlatformDescriptor,
    );
  }
});

describe('Cross-Platform Portrait & Landscape Layout Matrix', () => {
  describe.each(PLATFORM_PROFILES)('$name ($width x $height)', (profile) => {
    it(
      'renders strict 3-tab shell, safe-area guards, and landscape compact rules in light & dark themes',
      async () => {
        for (const scheme of ['light', 'dark'] as const) {
        useAppStore.getState().resetAllData();
        applyEnvironment(profile, scheme);
        expect(
          window.matchMedia(`(orientation: ${profile.orientation})`).matches,
        ).toBe(true);
        expect(
          window.matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
        ).toBe(true);

        const { unmount } = render(<App />);

        // Strict 3-tab navigation & header presence
        const tabs = screen.getAllByRole('tab');
        expect(tabs.map((t) => t.textContent)).toEqual([
          'Timer',
          'To-Do',
          'Habits',
        ]);
        expect(
          screen.getByLabelText('Daily activity rings summary'),
        ).toBeInTheDocument();

        // Safe-area inset & landscape layout guards on shell landmarks
        const header = document.querySelector('header');
        const nav = screen.getByRole('navigation', {
          name: 'Primary navigation',
        });
        const main = screen.getByRole('main');

        expect(header?.className).toContain('env(safe-area-inset-top)');
        expect(header?.className).toContain('z-40');
        expect(header?.firstElementChild?.className).toContain('flex-nowrap');
        expect(header?.firstElementChild?.className).not.toContain('flex-wrap');
        expect(header?.firstElementChild?.className).toContain(
          'env(safe-area-inset-left)',
        );
        expect(header?.firstElementChild?.className).toContain(
          'env(safe-area-inset-right)',
        );
        expect(
          screen.queryByRole('button', { name: 'Open tools' }),
        ).not.toBeInTheDocument();
        expect(nav.className).toContain('env(safe-area-inset-bottom)');
        expect(nav.className).toContain('env(safe-area-inset-left)');
        expect(nav.className).toContain('env(safe-area-inset-right)');
        expect(nav.className).toContain('z-20');
        expect(nav.className).toContain('md:z-10');
        expect(main.className).toContain('orientation:landscape');

        // Phase 3 & 3C: Clean Timer-First main screen, Subject quick-add, Modals, Full-Screen Clock & Landscape safe-area checks
        expect(
          screen.getByRole('heading', {
            name: 'Focus Timer',
          }),
        ).toBeInTheDocument();
        expect(
          screen.getByRole('heading', { name: 'Subjects' }),
        ).toBeInTheDocument();

        // Phase 7A: Manual Theme Switcher adapts to OS and toggles Light / Dark / Auto cleanly across all 8 profiles
        expect(
          document.documentElement.classList.contains(scheme),
        ).toBe(true);
        const themeBtn = screen.getByTestId('theme-switcher-button');
        fireEvent.click(themeBtn);
        const oppositeTheme = scheme === 'dark' ? 'Light' : 'Dark';
        fireEvent.click(screen.getByRole('button', { name: oppositeTheme }));
        expect(
          document.documentElement.classList.contains(
            oppositeTheme.toLowerCase(),
          ),
        ).toBe(true);
        fireEvent.click(themeBtn);
        fireEvent.click(screen.getByRole('button', { name: 'Auto' }));
        expect(
          document.documentElement.classList.contains(scheme),
        ).toBe(true);

        // Goals, Analytics, and Log Time modals stay viewport-bounded across portrait & landscape
        fireEvent.click(screen.getByRole('button', { name: 'Goals' }));
        const goalsDialog = screen.getByRole('dialog', { name: 'Countdown Goals' });
        expect(goalsDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
        fireEvent.keyDown(window, { key: 'Escape' });

        fireEvent.click(
          screen.getByRole('button', { name: 'Analytics' }),
        );
        const analyticsDialog = screen.getByRole('dialog', {
          name: 'Study and Daily Breakdown Analytics',
        });
        expect(analyticsDialog.className).toContain('max-h-[calc(100dvh-2rem)]');

        // Log Time opens cleanly from inside Analytics and stays viewport-bounded
        fireEvent.click(screen.getByRole('button', { name: 'Log Time' }));
        const manualDialog = screen.getByRole('dialog', {
          name: 'Log time',
        });
        expect(manualDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
        fireEvent.keyDown(window, { key: 'Escape' });
        // Returns to Analytics dialog -> close Analytics
        fireEvent.keyDown(window, { key: 'Escape' });

        fireEvent.click(screen.getByRole('button', { name: '+ Coding' }));
        // Phase 7C: Single-row horizontally scrollable subject selector strip + Focus Sounds toggle + 44x44px ⋯ subject menu
        const subjectStrip = screen.getByTestId('subject-selector-strip');
        expect(subjectStrip.className).toContain('flex-nowrap');
        expect(subjectStrip.className).toContain('overflow-x-auto');
        expect(
          screen.getByTestId('timer-focus-sounds-button'),
        ).toBeInTheDocument();
        expect(
          screen.getByRole('button', { name: 'More actions for Coding' })
            .className,
        ).toContain('min-h-[44px]');

        fireEvent.click(screen.getByRole('button', { name: 'Start Focus' }));
        expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
          'Focusing',
        );

        fireEvent.click(
          screen.getByRole('button', { name: 'Open full-screen focus clock' }),
        );
        const fsDialog = screen.getByRole('dialog', {
          name: 'Full-screen focus clock',
        });
        expect(fsDialog.className).toContain('inset-0');
        expect(fsDialog.className).toContain('env(safe-area-inset-top)');
        expect(fsDialog.className).toContain('env(safe-area-inset-bottom)');
        expect(fsDialog.className).toContain('env(safe-area-inset-left)');
        expect(fsDialog.className).toContain('env(safe-area-inset-right)');
        expect(fsDialog.innerHTML).toContain('orientation:landscape');

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(
          screen.queryByRole('dialog', { name: 'Full-screen focus clock' }),
        ).not.toBeInTheDocument();

        act(() => {
          vi.advanceTimersByTime(60000);
        });
        fireEvent.click(screen.getByRole('button', { name: 'Finish & Save' }));
        expect(useAppStore.getState().sessions).toHaveLength(1);

        // Interactive tab switching works across all 3 tabs + Phase 4 To-Do workflows across portrait & landscape
        fireEvent.click(screen.getByRole('tab', { name: 'To-Do' }));
        expect(screen.getByRole('tab', { name: 'To-Do' })).toHaveAttribute(
          'aria-selected',
          'true',
        );
        expect(
          screen.getByRole('heading', {
            name: 'Tasks & Calendar',
          }),
        ).toBeInTheDocument();

        // New Task / Multi-Day Composer + Add Event modals stay viewport-bounded across all 8 profiles
        expect(
          screen.getByRole('button', { name: 'Import Calendar' }),
        ).toBeInTheDocument();
        expect(
          screen.getByRole('button', { name: 'Add Event' }),
        ).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Add Event' }));
        const eventDialog = screen.getByRole('dialog', {
          name: 'Add Calendar Event',
        });
        expect(eventDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
        fireEvent.keyDown(window, { key: 'Escape' });

        fireEvent.click(screen.getByRole('button', { name: 'New Task' }));
        const taskDialog = screen.getByRole('dialog', { name: 'New Task' });
        expect(taskDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
        expect(
          within(taskDialog).getByLabelText('Due Time (optional)'),
        ).toBeInTheDocument();
        expect(within(taskDialog).getByText('Reminder')).toBeInTheDocument();
        fireEvent.keyDown(window, { key: 'Escape' });

        // Quick-add task, Phase 7F 44x44px touch targets, dot calendar indicator, Upcoming This Week & Calendar collapse/expand
        fireEvent.change(screen.getByLabelText('Quick add task title'), {
          target: { value: 'Profile Check Task' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        const profileTaskCheckbox = screen.getByRole('checkbox', {
          name: 'Mark "Profile Check Task" complete',
        });
        expect(profileTaskCheckbox.className).toContain('min-h-[44px]');
        expect(profileTaskCheckbox.className).toContain('min-w-[44px]');
        expect(
          screen.getByRole('button', { name: 'Edit task Profile Check Task' })
            .className,
        ).toContain('min-h-[44px]');
        expect(
          screen.getByRole('button', { name: 'Delete task Profile Check Task' })
            .className,
        ).toContain('min-h-[44px]');
        expect(
          screen.getByTestId('calendar-dot-task-2026-11-26'),
        ).toBeInTheDocument();
        expect(
          screen.getByTestId('calendar-upcoming-week'),
        ).toBeInTheDocument();
        fireEvent.click(profileTaskCheckbox);
        expect(screen.getByTestId('todo-ring2-pill')).toHaveTextContent(
          'Tasks: 1/1 (100%)',
        );
        fireEvent.click(
          screen.getByRole('button', { name: 'Collapse calendar' }),
        );
        expect(screen.queryByRole('grid')).not.toBeInTheDocument();
        fireEvent.click(
          screen.getByRole('button', { name: 'Expand calendar' }),
        );
        expect(screen.getByRole('grid')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('tab', { name: 'Habits' }));
        expect(
          screen.getByRole('heading', {
            name: 'Daily Habits & Streaks',
          }),
        ).toBeInTheDocument();

        // Phase 5: New Habit composer stays viewport-bounded & habit check-in updates Habits + habit grid
        fireEvent.click(screen.getByRole('button', { name: 'New Habit' }));
        const habitDialog = screen.getByRole('dialog', { name: 'New Habit' });
        expect(habitDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
        fireEvent.keyDown(window, { key: 'Escape' });

        fireEvent.click(
          screen.getByRole('button', { name: '+ Morning Review' }),
        );
        const habitCheckbox = screen.getByRole('checkbox', {
          name: 'Mark "Morning Review" complete',
        });
        expect(habitCheckbox.className).toContain('min-h-[44px]');
        expect(habitCheckbox.className).toContain('min-w-[44px]');
        expect(
          screen.getByRole('button', { name: 'More actions for Morning Review' })
            .className,
        ).toContain('min-h-[44px]');
        fireEvent.click(habitCheckbox);
        expect(screen.getByTestId('habits-ring3-pill')).toHaveTextContent(
          'Habits: 1/1 (100%)',
        );
        expect(
          screen.getByRole('grid', { name: 'Daily habit consistency grid' }),
        ).toBeInTheDocument();
        const heatmapTodayCell = screen.getByTestId('heatmap-day-2026-11-26');
        expect(heatmapTodayCell.className).toContain('h-5');
        expect(heatmapTodayCell.className).toContain('w-5');
        const inspector = screen.getByTestId('heatmap-day-inspector');
        expect(
          within(inspector).getByRole('button', { name: 'Previous day' }),
        ).toBeInTheDocument();
        expect(
          within(inspector).getByRole('button', { name: 'Next day' }),
        ).toBeInTheDocument();

        // Phase 2 + 7B: Click/tap-only 3-Ring Header breakdown popover with portrait + landscape scroll bounds
        const ringsButton = screen.getByRole('button', {
          name: 'Daily activity rings summary',
        });

        act(() => {
          useAppStore.getState().resetAllData();
        });
        expect(
          screen.getByTestId('productivity-score-value'),
        ).toHaveTextContent('0');

        act(() => {
          const today = getLogicalStudyDate(Date.now());
          const now = Date.now();
          useAppStore
            .getState()
            .logStudySession('focus-test', now - 60 * 60 * 1000, now);
          const task = useAppStore.getState().addTask({
            title: 'Cross-platform task',
            logicalDate: today,
            priority: 'high',
          });
          useAppStore.getState().toggleTask(task.id);
        });

        // 50% Focus (22.5) + 100% To-Do (35) + 0% Habits (0) = 58
        expect(
          screen.getByTestId('productivity-score-value'),
        ).toHaveTextContent('58');

        // Hover does not flicker open; click opens with portrait + landscape scroll caps
        fireEvent.mouseEnter(ringsButton);
        expect(ringsButton).toHaveAttribute('aria-expanded', 'false');

        fireEvent.click(ringsButton);
        const ringsDialog = screen.getByRole('dialog', {
          name: 'Daily activity rings breakdown',
        });
        expect(ringsDialog.className).toContain('z-50');
        expect(ringsDialog.className).toContain('max-w-[calc(100vw-2rem)]');
        expect(ringsDialog.className).toContain('max-h-[calc(100dvh-4.5rem)]');
        expect(ringsDialog.className).toContain(
          '[@media(orientation:landscape)_and_(max-height:500px)]:max-h-[calc(100dvh-3.75rem)]',
        );
        expect(ringsDialog.className).toContain('overflow-y-auto');

        // Updating goal inside popover recalculates score live
        fireEvent.click(screen.getByRole('button', { name: '1h' }));
        // 100% Focus (45) + 100% To-Do (35) = 80
        expect(
          screen.getByTestId('productivity-score-value'),
        ).toHaveTextContent('80');

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(ringsButton).toHaveAttribute('aria-expanded', 'false');

        // Phase 3B + 7B: Header Account Pill, viewport-bounded modal, Backup & More Tools, isolated user switching
        vi.useRealTimers();
        const accountButton = screen.getByTestId('account-sync-pill');
        expect(accountButton).toBeInTheDocument();
        fireEvent.click(accountButton);

        const accountDialog = screen.getByRole('dialog', {
          name: 'Accounts and cloud sync',
        });
        expect(accountDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
        expect(accountDialog.className).toContain('overflow-y-auto');
        expect(
          screen.getByRole('button', { name: /Backup & Data/i }),
        ).toBeInTheDocument();
        expect(
          screen.getByRole('button', { name: /Focus Sounds/i }),
        ).toBeInTheDocument();
        expect(
          within(accountDialog).getByRole('region', {
            name: 'Google Calendar sync',
          }),
        ).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText('Offline Profile Name'), {
          target: { value: 'Study Buddy' },
        });
        fireEvent.click(
          screen.getByRole('button', { name: 'Create Profile' }),
        );
        await waitFor(() => {
          expect(useAppStore.getState().activeUserId).not.toBe(
            DEFAULT_LOCAL_USER_ID,
          );
        });
        // New user profile starts clean without leaking User 1's tasks, events, habits, or sessions
        expect(useAppStore.getState().sessions).toHaveLength(0);
        expect(useAppStore.getState().tasks).toHaveLength(0);
        expect(useAppStore.getState().habits).toHaveLength(0);
        expect(useAppStore.getState().calendarEvents ?? []).toHaveLength(0);

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(
          screen.queryByRole('dialog', { name: 'Accounts and cloud sync' }),
        ).not.toBeInTheDocument();

        // Phase 6 + 7B: Landscape two-column optimization + SubAppDrawer opened from Account modal (keeps timer uninterrupted)
        fireEvent.click(screen.getByRole('tab', { name: 'Timer' }));
        const timerGrid = document.querySelector('#panel-timer .grid');
        expect(timerGrid?.className).toContain('orientation:landscape');
        expect(timerGrid?.className).toContain('grid-cols-12');

        fireEvent.click(screen.getByRole('button', { name: 'Start Focus' }));
        expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
          'Focusing',
        );

        fireEvent.click(accountButton);
        fireEvent.click(
          screen.getByRole('button', { name: /Backup & Data/i }),
        );
        const drawerPanel = await screen.findByTestId('subapp-drawer-panel');
        expect(drawerPanel.className).toContain('md:rounded-l-3xl');
        expect(drawerPanel.className).toContain('max-h-[92dvh]');
        expect(drawerPanel.className).toContain('orientation:landscape');
        expect(drawerPanel.innerHTML).toContain('env(safe-area-inset-bottom)');
        expect(
          await screen.findByTestId('backup-active-profile-name'),
        ).toBeInTheDocument();

        // Running timer stays active underneath SubAppDrawer
        expect(useAppStore.getState().activeTimer.status).toBe('running');
        fireEvent.keyDown(window, { key: 'Escape' });
        await waitFor(() => {
          expect(
            screen.queryByTestId('subapp-drawer-panel'),
          ).not.toBeInTheDocument();
        });
        expect(screen.getByTestId('timer-status-pill')).toHaveTextContent(
          'Focusing',
        );
        fireEvent.click(
          screen.getByRole('button', { name: 'Discard active session' }),
        );

        // Two-column landscape optimization classes verified on To-Do and Habits tabs too
        fireEvent.click(screen.getByRole('tab', { name: 'To-Do' }));
        const todoGrid = document.querySelector('#panel-todo .grid');
        expect(todoGrid?.className).toContain('orientation:landscape');
        expect(todoGrid?.className).toContain('grid-cols-12');

        fireEvent.click(screen.getByRole('tab', { name: 'Habits' }));
        const habitKpis = document.querySelector('#panel-habits .grid');
        expect(habitKpis?.className).toContain('orientation:landscape');

        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 10, 26, 14, 0, 0));
        localStorage.clear();
        syncEngine.resetInternalStateForTests();
        useAppStore.getState().resetAllData();

        unmount();
      }
      },
      30_000,
    );
  });
});
