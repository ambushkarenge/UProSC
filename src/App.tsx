import { useEffect, useState, type ComponentType } from 'react';
import { BellRing, Check, CheckSquare, Flame, Timer, X } from 'lucide-react';
import { AppHeader } from './components/Header/AppHeader';
import { HabitsTab } from './features/habits/HabitsTab';
import { TimerTab } from './features/timer/TimerTab';
import { TodoTab } from './features/todo/TodoTab';
import { useReminderScheduler } from './hooks/useReminderScheduler';
import { useThemeSync } from './hooks/useThemeSync';
import {
  initializeAppPersistence,
  teardownAppPersistence,
} from './sync/syncEngine';
import { formatReminderOffsetLabel } from './utils/reminders';

export type CoreTabId = 'timer' | 'todo' | 'habits';

interface CoreTabDefinition {
  id: CoreTabId;
  label: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

const CORE_TABS: readonly CoreTabDefinition[] = [
  { id: 'timer', label: 'Timer', icon: Timer },
  { id: 'todo', label: 'To-Do', icon: CheckSquare },
  { id: 'habits', label: 'Habits', icon: Flame },
];

/**
 * Root application shell enforcing UProSC's strict 3-tab navigation
 * (`Timer`, `To-Do`, `Habits`) and persistent 3-Ring header.
 */
export function App() {
  const [activeTab, setActiveTab] = useState<CoreTabId>('timer');
  useThemeSync();
  const { activeReminders, dismissReminder, completeReminderTask } =
    useReminderScheduler();

  useEffect(() => {
    void initializeAppPersistence();
    return () => {
      teardownAppPersistence();
    };
  }, []);

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <AppHeader />

      {/* Strict 3-Tab Navigation: floating segmented pill on desktop, safe-area bottom bar on mobile */}
      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200/90 bg-white/90 px-3 pt-1.5 pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] backdrop-blur-md md:static md:z-10 md:mx-auto md:mt-6 md:w-fit md:rounded-2xl md:border md:p-1.5 md:shadow-xs [@media(orientation:landscape)_and_(max-height:500px)]:md:mt-1.5 dark:border-slate-800/90 dark:bg-slate-900/90"
      >
        <div
          role="tablist"
          aria-label="Core views"
          className="mx-auto grid max-w-md grid-cols-3 gap-1 md:w-88"
        >
          {CORE_TABS.map((tab) => {
            const Icon = tab.icon;
            const isSelected = tab.id === activeTab;

            return (
              <button
                key={tab.id}
                id={`tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold transition md:flex-row md:gap-2 md:py-2 md:text-sm [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5 ${
                  isSelected
                    ? 'bg-slate-900 text-white shadow-xs dark:bg-white dark:text-slate-950'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Content Workspace */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pr-[max(1rem,env(safe-area-inset-right))] pb-28 pl-[max(1rem,env(safe-area-inset-left))] md:pb-12 [@media(orientation:landscape)_and_(max-height:500px)]:pt-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:pb-16 [@media(orientation:landscape)_and_(max-height:500px)]:md:pb-6">
        {activeReminders.length > 0 && (
          <div
            aria-label="Task due-time reminders"
            className="mb-3 space-y-2"
          >
            {activeReminders.map((reminder) => (
              <div
                key={reminder.dedupeKey}
                role="status"
                data-testid={`task-reminder-banner-${reminder.task.id}`}
                className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-amber-300/90 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 shadow-xs dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300">
                    <BellRing
                      className="h-4 w-4 animate-pulse"
                      aria-hidden={true}
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-bold text-slate-900 dark:text-white">
                      {reminder.task.title}
                    </p>
                    <p className="truncate text-[11px] font-medium text-amber-800 dark:text-amber-300">
                      {reminder.task.scheduledTime} ·{' '}
                      {formatReminderOffsetLabel(reminder.offsetMinutes)}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => completeReminderTask(reminder)}
                    aria-label={`Complete "${reminder.task.title}"`}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-500"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden={true} />
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissReminder(reminder.dedupeKey)}
                    aria-label={`Dismiss reminder for "${reminder.task.title}"`}
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-amber-200 bg-white/80 p-1.5 text-amber-800 transition hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-900"
                  >
                    <X className="h-4 w-4" aria-hidden={true} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'timer' ? (
          <section
            id="panel-timer"
            role="tabpanel"
            aria-labelledby="tab-timer"
          >
            <TimerTab />
          </section>
        ) : activeTab === 'todo' ? (
          <section
            id="panel-todo"
            role="tabpanel"
            aria-labelledby="tab-todo"
          >
            <TodoTab />
          </section>
        ) : (
          <section
            id="panel-habits"
            role="tabpanel"
            aria-labelledby="tab-habits"
          >
            <HabitsTab />
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
