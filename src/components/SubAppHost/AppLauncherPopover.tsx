import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Search, Sparkles, X } from 'lucide-react';
import { useAmbientAudioState } from '../../subapps/ambient-audio/ambientAudioEngine';
import { SUBAPP_REGISTRY } from '../../subapps/registry';

interface AppLauncherPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSubApp: (subAppId: string) => void;
  activeSubAppId: string | null;
}

/**
 * Compact 9-dot / `Cmd/Ctrl + K` App Launcher popover listing registered modular
 * sub-apps with instant keyword filtering and live background-audio status.
 */
export function AppLauncherPopover({
  isOpen,
  onClose,
  onSelectSubApp,
  activeSubAppId,
}: AppLauncherPopoverProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const ambientAudio = useAmbientAudioState();

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SUBAPP_REGISTRY;
    return SUBAPP_REGISTRY.filter((app) => {
      const haystacks = [
        app.name,
        app.description,
        app.badge ?? '',
        ...(app.keywords ?? []),
      ];
      return haystacks.some((text) => text.toLowerCase().includes(q));
    });
  }, [query]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      id="subapp-launcher-popover"
      role="dialog"
      aria-label="Sub-App Launcher"
      className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-4.5rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Sub-Apps Launcher
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Modular tools · <kbd className="font-mono">⌘/Ctrl+K</kbd>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close app launcher"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Quick Filter */}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (filteredApps.length > 0) {
            onSelectSubApp(filteredApps[0].id);
          }
        }}
        className="mt-2.5"
      >
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Filter sub-apps"
            placeholder="Search sub-apps..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/80 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>
      </form>

      {/* Registered Sub-Apps */}
      {filteredApps.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          No sub-apps match &ldquo;{query.trim()}&rdquo;.
        </p>
      ) : (
        <ul className="mt-2.5 space-y-1.5">
          {filteredApps.map((app) => {
            const Icon = app.icon;
            const isOpenInDrawer = activeSubAppId === app.id;
            const isAudioPlaying =
              app.id === 'ambient-audio' && ambientAudio.isPlaying;

            return (
              <li key={app.id}>
                <button
                  type="button"
                  onClick={() => onSelectSubApp(app.id)}
                  className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition ${
                    isOpenInDrawer
                      ? 'border-sky-400 bg-sky-50/70 dark:border-sky-700 dark:bg-sky-950/30'
                      : 'border-slate-200/80 bg-slate-50/70 hover:bg-slate-100/90 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                      app.accentClass ??
                      'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {app.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {isAudioPlaying && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                            Playing
                          </span>
                        )}
                        <ChevronRight
                          className="h-3.5 w-3.5 text-slate-400"
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                      {app.description}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-2.5 border-t border-slate-200/80 pt-2 text-[10px] leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Opens over your active tab without interrupting a running timer.
      </p>
    </div>
  );
}
