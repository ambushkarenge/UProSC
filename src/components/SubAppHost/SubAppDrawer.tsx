import { Suspense, useEffect } from 'react';
import { X } from 'lucide-react';
import { SUBAPP_REGISTRY, getSubAppById } from '../../subapps/registry';

interface SubAppDrawerProps {
  activeSubAppId: string | null;
  onSelectSubApp: (subAppId: string) => void;
  onClose: () => void;
}

/**
 * Responsive Sub-App overlay host:
 * - Slide-over right drawer on desktop/tablet (`md:`)
 * - Safe-area-aware bottom sheet on mobile portrait & short landscape
 * Renders strictly on top of the active tab so running focus timers stay uninterrupted.
 */
export function SubAppDrawer({
  activeSubAppId,
  onSelectSubApp,
  onClose,
}: SubAppDrawerProps) {
  const activeSubApp = getSubAppById(activeSubAppId);

  useEffect(() => {
    if (!activeSubApp) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeSubApp, onClose]);

  if (!activeSubApp) {
    return null;
  }

  const ActiveIcon = activeSubApp.icon;
  const ActiveComponent = activeSubApp.component;

  return (
    <div
      data-testid="subapp-drawer-backdrop"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs md:items-stretch md:justify-end"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeSubApp.name}
        data-testid="subapp-drawer-panel"
        className="flex w-full max-h-[92dvh] flex-col overflow-hidden rounded-t-3xl border-t border-slate-200 bg-white shadow-2xl md:h-full md:max-h-dvh md:max-w-lg md:rounded-t-none md:rounded-l-3xl md:border-t-0 md:border-l [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[calc(100dvh-0.5rem)] [@media(orientation:landscape)_and_(max-height:500px)]:max-w-xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Drag Handle (Mobile Bottom Sheet Affordance) */}
        <div className="flex justify-center pt-2 md:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Drawer Header */}
        <div className="border-b border-slate-200/80 px-4 pt-3 pb-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] md:pt-[max(1.25rem,env(safe-area-inset-top))] dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${
                  activeSubApp.accentClass ??
                  'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                }`}
              >
                <ActiveIcon className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">
                  {activeSubApp.name}
                </h2>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {activeSubApp.description}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close sub-app drawer"
              className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Quick Sub-App Switcher */}
          {SUBAPP_REGISTRY.length > 1 && (
            <div
              role="group"
              aria-label="Switch sub-app"
              className="mt-2.5 flex flex-wrap gap-1.5"
            >
              {SUBAPP_REGISTRY.map((app) => {
                const SwitchIcon = app.icon;
                const isSelected = app.id === activeSubApp.id;
                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => onSelectSubApp(app.id)}
                    aria-pressed={isSelected}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition ${
                      isSelected
                        ? 'bg-slate-900 text-white shadow-2xs dark:bg-white dark:text-slate-950'
                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <SwitchIcon className="h-3 w-3" aria-hidden="true" />
                    <span>{app.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Scrollable Lazy Sub-App Body */}
        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
          <Suspense
            fallback={
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-6 text-center text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                Loading {activeSubApp.name}…
              </div>
            }
          >
            <ActiveComponent onClose={onClose} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
