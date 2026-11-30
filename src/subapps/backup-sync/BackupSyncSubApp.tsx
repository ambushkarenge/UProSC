import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Database,
  Download,
  FileJson,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  getActiveUserProfileSync,
  subscribeAccountRegistry,
} from '../../store/accountManager';
import {
  getActiveTimerMirrorKey,
  getUserStoreStorageKey,
} from '../../store/idbStorage';
import {
  extractPersistedAppData,
  flushCurrentUserToStorage,
  importBackupForActiveUser,
  useAppStore,
} from '../../store/useAppStore';
import { syncEngine, useSyncStatus } from '../../sync/syncEngine';
import { getLogicalStudyDate } from '../../utils/date';
import type { SubAppComponentProps } from '../types';
import {
  type BackupParseResult,
  type BackupRestoreMode,
  buildUserBackupPayload,
  downloadUserBackupJson,
  validateAndParseUserBackup,
} from './backupUtils';

function formatTimestampCompact(ts: number | null): string {
  if (!ts) return 'Never';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ts));
}

/**
 * User-Scoped JSON Backup/Restore & Sync Diagnostics sub-app.
 * Strictly scopes export/import to `activeUserId` and inspects dirty entities,
 * tombstones, IndexedDB mirrors, and PWA offline readiness.
 */
export function BackupSyncSubApp(_props: SubAppComponentProps) {
  const activeUserId = useAppStore((s) => s.activeUserId);
  const dailyStudyGoalMinutes = useAppStore((s) => s.dailyStudyGoalMinutes);
  const soundEnabled = useAppStore((s) => s.soundEnabled);
  const lastSelectedSubjectId = useAppStore((s) => s.lastSelectedSubjectId);
  const settingsUpdatedAt = useAppStore((s) => s.settingsUpdatedAt);
  const subjects = useAppStore((s) => s.subjects);
  const sessions = useAppStore((s) => s.sessions);
  const tasks = useAppStore((s) => s.tasks);
  const multiDayPlans = useAppStore((s) => s.multiDayPlans);
  const habits = useAppStore((s) => s.habits);
  const dDayGoals = useAppStore((s) => s.dDayGoals);
  const activeTimer = useAppStore((s) => s.activeTimer);
  const activeTimerUpdatedAt = useAppStore((s) => s.activeTimerUpdatedAt);
  const stateUpdatedAt = useAppStore((s) => s.stateUpdatedAt);
  const tombstones = useAppStore((s) => s.tombstones);
  const dirtyEntities = useAppStore((s) => s.dirtyEntities);

  const syncStatus = useSyncStatus();
  const [activeProfile, setActiveProfile] = useState(() =>
    getActiveUserProfileSync(),
  );
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true,
  );

  const [importDraft, setImportDraft] = useState('');
  const [importing, setImporting] = useState(false);
  const [showQueueDetails, setShowQueueDetails] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    setActiveProfile(getActiveUserProfileSync());
    return subscribeAccountRegistry((registry) => {
      const found =
        registry.profiles.find((p) => p.id === registry.activeUserId) ??
        registry.profiles[0];
      if (found) {
        setActiveProfile(found);
      }
    });
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Clear pending import draft when switching isolated users
  useEffect(() => {
    setImportDraft('');
    setFeedback(null);
  }, [activeUserId]);

  const parsedDraft: BackupParseResult | null = useMemo(() => {
    if (!importDraft.trim()) return null;
    return validateAndParseUserBackup(importDraft);
  }, [importDraft]);

  const dirtyList = useMemo(
    () =>
      Object.values(dirtyEntities).sort((a, b) => b.updatedAt - a.updatedAt),
    [dirtyEntities],
  );
  const tombstoneList = useMemo(
    () =>
      Object.values(tombstones).sort((a, b) => b.deletedAt - a.deletedAt),
    [tombstones],
  );

  const swSupported =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const cacheApiSupported = typeof window !== 'undefined' && 'caches' in window;
  const idbSupported = typeof indexedDB !== 'undefined';

  const buildCurrentJsonText = () => {
    const state = useAppStore.getState();
    const persisted = extractPersistedAppData(state);
    const payload = buildUserBackupPayload(persisted, activeProfile, Date.now());
    return JSON.stringify(payload, null, 2);
  };

  const handleDownloadBackup = () => {
    const jsonText = buildCurrentJsonText();
    const logicalDate = getLogicalStudyDate(Date.now());
    const safeSlug =
      activeProfile.username.replace(/[^a-z0-9._-]+/gi, '_') || 'user';
    const ok = downloadUserBackupJson(
      `uprosc-backup-${safeSlug}-${logicalDate}.json`,
      jsonText,
    );
    setFeedback({
      tone: ok ? 'success' : 'info',
      text: ok
        ? `Downloaded scoped JSON backup for "${activeProfile.displayName}".`
        : 'Generated backup JSON (use Copy JSON in headless mode).',
    });
  };

  const handleCopyBackup = async () => {
    const jsonText = buildCurrentJsonText();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(jsonText);
        setFeedback({
          tone: 'success',
          text: `Copied "${activeProfile.displayName}" JSON backup to clipboard.`,
        });
        return;
      }
    } catch {
      // Fall back to putting JSON into draft preview
    }
    setFeedback({
      tone: 'info',
      text: 'Clipboard access unavailable — use Download JSON instead.',
    });
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      setImportDraft(text);
      setFeedback(null);
    } catch {
      setFeedback({
        tone: 'error',
        text: 'Unable to read the selected JSON file.',
      });
    }
  };

  const handleApplyRestore = async (mode: BackupRestoreMode) => {
    const check = validateAndParseUserBackup(importDraft);
    if (!check.ok) {
      setFeedback({ tone: 'error', text: check.error });
      return;
    }

    setImporting(true);
    setFeedback(null);
    try {
      const result = await importBackupForActiveUser(check.backup, mode);
      setImportDraft('');
      setFeedback({
        tone: 'success',
        text:
          mode === 'merge'
            ? `Merged backup into "${activeProfile.displayName}" (${result.subjectsCount} subjects, ${result.sessionsCount} sessions, ${result.tasksCount} tasks, ${result.habitsCount} habits).`
            : `Replaced "${activeProfile.displayName}" data from backup (${result.subjectsCount} subjects, ${result.sessionsCount} sessions, ${result.tasksCount} tasks, ${result.habitsCount} habits).`,
      });
    } finally {
      setImporting(false);
    }
  };

  const handleFlushMirrors = async () => {
    await flushCurrentUserToStorage();
    setFeedback({
      tone: 'success',
      text: `Flushed IndexedDB and localStorage mirrors for ${activeUserId}.`,
    });
  };

  const handleSyncNow = async () => {
    setFeedback(null);
    const result = await syncEngine.syncNow({ force: true, reason: 'manual' });
    if (result.error) {
      setFeedback({ tone: 'error', text: result.error });
    } else if (result.skippedReason === 'cooldown') {
      setFeedback({
        tone: 'info',
        text: 'Sync cooldown active — wait a moment before retrying.',
      });
    } else if (result.synced) {
      setFeedback({
        tone: 'success',
        text: `Synced (${result.pushedCount} sent, ${result.pulledCount} received · rev #${result.serverRevision}).`,
      });
    }
  };

  // Keep reactive reference to all fields used in display counts
  const _statsUnusedGuard =
    dailyStudyGoalMinutes +
    (soundEnabled ? 1 : 0) +
    (lastSelectedSubjectId ? 1 : 0) +
    settingsUpdatedAt +
    activeTimerUpdatedAt +
    stateUpdatedAt +
    (activeTimer.status === 'idle' ? 0 : 1);
  void _statsUnusedGuard;

  return (
    <div className="space-y-4">
      {/* 1. Active User Scope Banner */}
      <section
        aria-label="Active profile backup scope"
        className="rounded-2xl border border-slate-200/90 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                User-Scoped Isolation
              </span>
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {activeProfile.mode === 'cloud' ? 'Cloud Profile' : 'Local Profile'}
              </span>
            </div>
            <h3
              data-testid="backup-active-profile-name"
              className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white"
            >
              {activeProfile.displayName} (@{activeProfile.username})
            </h3>
            <p className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
              Scope ID: {activeUserId}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
            <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
              {subjects.length} subj
            </span>
            <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
              {sessions.length} logs
            </span>
            <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
              {tasks.length} tasks
            </span>
            <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
              {habits.length} habits
            </span>
            <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
              {dDayGoals.length} goals
            </span>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
            feedback.tone === 'error'
              ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
              : feedback.tone === 'success'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 2. Export & Restore JSON Backup */}
      <section
        aria-label="JSON backup export and restore"
        className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileJson className="h-4 w-4 text-sky-500" aria-hidden="true" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              JSON Backup &amp; Restore
            </h4>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopyBackup()}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
              Copy JSON
            </button>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export JSON
            </button>
          </div>
        </div>

        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Exports include only <strong>{activeProfile.displayName}</strong>&apos;s
          subjects, sessions, Day-Audit logs, tasks, multi-day plans ({multiDayPlans.length}),
          habits, D-Day goals, and tombstones.
        </p>

        {/* Import / Restore */}
        <div className="mt-3 border-t border-slate-200/80 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="backup-json-textarea"
              className="text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Restore into {activeProfile.displayName}
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800">
              <Upload className="h-3 w-3" aria-hidden="true" />
              Choose .json file
              <input
                type="file"
                accept=".json,application/json"
                aria-label="Upload JSON backup file"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
            </label>
          </div>

          <textarea
            id="backup-json-textarea"
            rows={4}
            value={importDraft}
            onChange={(e) => setImportDraft(e.target.value)}
            placeholder='Paste a "uprosc-user-backup" JSON payload or upload a .json file above...'
            className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
          />

          {parsedDraft && !parsedDraft.ok && (
            <p
              role="alert"
              className="mt-2 flex items-center gap-1.5 rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {parsedDraft.error}
            </p>
          )}

          {parsedDraft && parsedDraft.ok && (
            <div
              data-testid="backup-import-preview"
              className="mt-2.5 rounded-xl border border-sky-200 bg-sky-50/70 p-3 dark:border-sky-900/70 dark:bg-sky-950/30"
            >
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Ready to restore from {parsedDraft.summary.sourceDisplayName} (@
                {parsedDraft.summary.sourceUsername})
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                {parsedDraft.summary.counts.subjects} subjects ·{' '}
                {parsedDraft.summary.counts.sessions} sessions ·{' '}
                {parsedDraft.summary.counts.tasks} tasks ·{' '}
                {parsedDraft.summary.counts.multiDayPlans} plans ·{' '}
                {parsedDraft.summary.counts.habits} habits ·{' '}
                {parsedDraft.summary.counts.dDayGoals} goals
              </p>

              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleApplyRestore('merge')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-sky-500 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Merge into Profile
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleApplyRestore('replace')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  Replace Profile Data
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. Sync Diagnostics & Conflict Inspector */}
      <section
        aria-label="Sync diagnostics and conflict inspector"
        className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-emerald-500" aria-hidden="true" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Sync Diagnostics &amp; Offline Health
            </h4>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleFlushMirrors()}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <HardDrive className="h-3 w-3" aria-hidden="true" />
              Flush Mirrors
            </button>
            {activeProfile.mode === 'cloud' && (
              <button
                type="button"
                onClick={() => void handleSyncNow()}
                disabled={syncStatus.status === 'syncing'}
                className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-sky-500 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3 w-3 ${
                    syncStatus.status === 'syncing' ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                Sync Now
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Network &amp; Sync State
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                {isOnline ? (
                  <Wifi className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-3 w-3 text-amber-500" aria-hidden="true" />
                )}
                {isOnline ? 'Online' : 'Offline'} · {syncStatus.status}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {activeProfile.mode === 'cloud' ? (
                <span className="inline-flex items-center gap-1">
                  <Cloud className="h-3 w-3 text-sky-500" aria-hidden="true" />
                  Rev #{syncStatus.serverRevision} · Last sync:{' '}
                  {formatTimestampCompact(syncStatus.lastSyncedAt)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <CloudOff className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  Local-only profile (0 cloud traffic)
                </span>
              )}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Conflict / Delta Queue
              </span>
              <span
                data-testid="diagnostics-queue-summary"
                className="tabular-nums font-semibold text-slate-800 dark:text-slate-200"
              >
                {dirtyList.length} pending · {tombstoneList.length} tombstones
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              LWW timestamps + per-date habit CRDT merge active
            </p>
          </div>
        </div>

        {syncStatus.lastError && (
          <p className="mt-2 rounded-xl bg-rose-500/10 px-3 py-2 text-[11px] font-medium text-rose-700 dark:text-rose-300">
            Last sync error: {syncStatus.lastError}
          </p>
        )}

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            Storage: {idbSupported ? 'IndexedDB' : 'Memory/Fallback'} ·{' '}
            {swSupported ? 'SW Ready' : 'SW Unavailable'} ·{' '}
            {cacheApiSupported ? 'Cache API' : 'No Cache API'}
          </span>

          {(dirtyList.length > 0 || tombstoneList.length > 0) && (
            <button
              type="button"
              onClick={() => setShowQueueDetails((open) => !open)}
              className="font-semibold text-sky-600 hover:underline dark:text-sky-400"
            >
              {showQueueDetails ? 'Hide delta queue' : 'Inspect delta queue'}
            </button>
          )}
        </div>

        <p className="mt-1 font-mono text-[10px] text-slate-400 dark:text-slate-500">
          IDB: {getUserStoreStorageKey(activeUserId)} · Mirror:{' '}
          {getActiveTimerMirrorKey(activeUserId)}
        </p>

        {showQueueDetails && (
          <div className="mt-2.5 max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
            {dirtyList.slice(0, 15).map((item) => (
              <div
                key={`dirty:${item.entityType}:${item.entityId}`}
                className="flex items-center justify-between gap-2 font-mono text-[10px]"
              >
                <span className="truncate text-amber-700 dark:text-amber-300">
                  DIRTY {item.entityType}:{item.entityId}
                </span>
                <span className="shrink-0 text-slate-400">
                  {formatTimestampCompact(item.updatedAt)}
                </span>
              </div>
            ))}
            {tombstoneList.slice(0, 15).map((tomb) => (
              <div
                key={`tomb:${tomb.entityType}:${tomb.entityId}`}
                className="flex items-center justify-between gap-2 font-mono text-[10px]"
              >
                <span className="truncate text-rose-700 dark:text-rose-300">
                  TOMBSTONE {tomb.entityType}:{tomb.entityId}
                </span>
                <span className="shrink-0 text-slate-400">
                  {formatTimestampCompact(tomb.deletedAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default BackupSyncSubApp;
