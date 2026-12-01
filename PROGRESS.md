# PROGRESS.md — UProSC Live Status & Memory Log

**Current Status:** **Phase 7B Complete — Paused Before Phase 7C** (waiting for user's go-ahead for **Phase 7C**).  
**Last Updated:** 2026-12-01

---

## 1. Current Workspace & Environment State
- **Workspace Path:** `/Users/varuntejbhukya/Documents/UProSC`
- **Git & Live Hosting:**
  - GitHub Remote (`origin`): `https://github.com/ambushkarenge/UProSC.git` (`main`)
  - GitHub Actions CI: `.github/workflows/ci.yml` (`Typecheck, Test & Build` on `main`)
  - Live Cloudflare Deployment: `https://uprosc.ambush-darth.workers.dev` (auto-deploys from GitHub `main`)
- **Phase 1 Implemented Files:**
  - `.gitignore`, `.node-version` (`22` for Cloudflare compatibility)
  - `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `index.html`
  - `public/icons/icon.svg`, `icon-192.png`, `icon-512.png`, `maskable-icon-512.png`, `apple-touch-icon.png`
  - `src/index.css`, `src/main.tsx`, `src/App.tsx`, `src/components/Header/AppHeader.tsx`
  - `src/test/setup.ts`, `src/__tests__/App.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`
- **Phase 2 Implemented Files & Packages:**
  - Installed `zustand` (`^5.1.0`) and `idb-keyval` (`^6.3.0`)
  - `src/types/domain.ts` (shared types: `LogicalDate`, `Subject`, `StudySession`, `TodoTask`, `MultiDayTaskPlan`, `Habit`, `DDayGoal`, `ActiveTimerState`, `RingMetric`, `ProductivityScoreBreakdown`)
  - `src/utils/date.ts` (`getLogicalStudyDate`, 5:00 AM boundaries, `splitSessionByLogicalDay`, compact duration formatters)
  - `src/utils/score.ts` (`calculateDailyProductivity`, `calculateProductivityScore` 45/35/20 weights, zero-item 0% rule, live active-timer 5:00 AM overlap)
  - `src/store/idbStorage.ts` (`idb-keyval` IndexedDB adapter with `localStorage` fallback + synchronous `activeTimer` mirror)
  - `src/store/useAppStore.ts` (Zustand persisted store for goals, subjects, sessions, tasks, habits, D-Day, and active timer)
  - `src/components/Header/ActivityRing.tsx` (SVG `stroke-dasharray` / `stroke-dashoffset` single & concentric 3-ring gauges)
  - Updated `src/components/Header/AppHeader.tsx` (live 3-ring readouts, hover/click/touch-hold breakdown popover, daily goal quick-presets & steppers)
  - Tests added/updated: `src/utils/__tests__/date.test.ts`, `src/utils/__tests__/score.test.ts`, `src/store/__tests__/useAppStore.test.ts`, `src/components/Header/__tests__/AppHeader.test.tsx`, `src/__tests__/App.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`
- **Phase 3 Implemented Files & Features:**
  - Extended `src/types/domain.ts` (`TimerSegment`, `completedSegments`), `src/utils/score.ts` (`completedSegments` & countdown cap), and `src/store/useAppStore.ts` (`soundEnabled`, `deleteSubject`, `deleteStudySession`, `DEFAULT_COUNTDOWN_DURATION_MS`)
  - `src/utils/sound.ts` (offline Web Audio synthesis completion & celebration chimes)
  - `src/utils/focusAnalytics.ts` (`computeSubjectBreakdown`, `computeDailyTimeline` 5:00 AM–5:00 AM, `computePeakHours`, `computeDDayProgress`)
  - `src/utils/behavioral.ts` (`computeStudyStreak` without morning false-zero reset, `deriveBehavioralInsight` positive/loss-aversion companion)
  - `src/hooks/useWakeLock.ts` (Screen Wake Lock API + `visibilitychange` re-acquisition + fallback status)
  - `src/hooks/useTimestampTimer.ts` (wall-clock delta stopwatch + Pomodoro/custom countdown, pause/resume segment tracking, countdown auto-completion)
  - `src/features/timer/`: `TimerTab.tsx`, `FullScreenClock.tsx`, `SubjectManager.tsx`, `DDayTracker.tsx`, `BehavioralCompanion.tsx`, `FocusAnalytics.tsx`, `subjectColors.ts`
  - Wired `TimerTab` into `src/App.tsx` and immediate clock sync on status change in `src/components/Header/AppHeader.tsx`
  - Tests added/updated: `src/utils/__tests__/focusAnalytics.test.ts`, `src/utils/__tests__/behavioral.test.ts`, `src/utils/__tests__/score.test.ts`, `src/store/__tests__/useAppStore.test.ts`, `src/hooks/__tests__/useWakeLock.test.ts`, `src/hooks/__tests__/useTimestampTimer.test.ts`, `src/features/timer/__tests__/TimerTab.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`
- **Phase 3B Implemented Files & Features:**
  - `wrangler.jsonc` (Cloudflare Worker + Static Assets `./dist` + `run_worker_first: ["/api/*"]` + D1 binding `DB`) and `migrations/0001_multi_user_sync.sql` (`users`, `auth_sessions`, `user_revisions`, `sync_entities`)
  - `worker/types.ts`, `worker/auth.ts` (PBKDF2-SHA256 100k iterations, SHA-256 session tokens, HttpOnly `uprosc_session` cookies, `/api/auth/*`), `worker/sync.ts` (`/api/sync/meta` with `ETag`/`304`, `/api/sync` push/pull + `X-UProSC-User-Id` mismatch guard), `worker/index.ts`
  - Extended `src/types/domain.ts` (`UserProfile`, `SyncableRecord`, `SyncEntityType`, `SyncTombstone`, `DirtyEntityRef`, `UserSettingsData`, `Habit.completedDateUpdatedAt`) and `src/sync/types.ts`
  - `src/store/idbStorage.ts` (user-scoped `uprosc-app-state:${userId}`, `uprosc:active-timer-mirror:${userId}`, `uprosc:state-mirror:${userId}` safety snapshot, legacy key helpers)
  - `src/store/accountManager.ts` (multi-user profile registry + synchronous mirror + one-time Phase 1–3 legacy data migration)
  - `src/store/useAppStore.ts` (per-user storage adapter, `updatedAt`/`deletedAt` tombstones, dirty entity tracking, safe `switchActiveUserStore`, `flushCurrentUserSnapshotSync`, explicit optional local-to-cloud migration)
  - `src/sync/merge.ts` (shared client/server LWW, tombstones, and per-date habit `completedDateUpdatedAt` merging), `src/sync/apiClient.ts`, `src/sync/syncEngine.ts` (visibility-gated 60s poll, 3s manual `Sync Now` cooldown, `pagehide` + `keepalive` exit flush, `useSyncStatus` hook)
  - `src/components/Header/AccountSyncModal.tsx`, updated `src/components/Header/AppHeader.tsx` (compact User/Sync pill beside 9-dot launcher), `src/App.tsx` (lifecycle init/teardown), `src/hooks/useTimestampTimer.ts` (`activeUserId` switch cleanup + `pagehide` flush), `vite.config.ts` (`/api` proxy + Workbox `navigateFallbackDenylist`), `tsconfig.json` (`worker` included)
  - Tests added/updated: `src/sync/__tests__/merge.test.ts`, `src/sync/__tests__/syncEngine.test.ts`, `worker/__tests__/syncWorker.test.ts`, `src/store/__tests__/useAppStore.test.ts`, `src/components/Header/__tests__/AppHeader.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`
- **Phase 3C Implemented Files & Features:**
  - Fixed header/nav stacking-context overlap (`<header>` `z-40`, popovers `z-50`, `<nav>` `z-20 md:z-10`) and responsive header wrapping in `src/components/Header/AppHeader.tsx` and `src/App.tsx`
  - Added reusable `src/components/ModalDialog.tsx`, `src/utils/numberInput.ts` (`parseNumericDraft`), and hidden `<input type="number">` spinners in `src/index.css`
  - Streamlined `src/features/timer/TimerTab.tsx` around Timer + Subjects + Behavioral Companion + non-interrupting triggers (**Goals** prioritizing Main D-Day badge, **Analytics / Day Audit**) and string-draft countdown validation
  - Extended `src/types/domain.ts`, `src/sync/types.ts`, `src/utils/date.ts` (`formatDateTimeLocalValue`, `parseDateTimeLocalValue`, session metadata splitting), `src/utils/sessionValidation.ts` (`validateLogTimeRange`, `findOverlappingSession`), `src/store/useAppStore.ts`, `src/store/accountManager.ts`, `src/sync/merge.ts`, and `worker/sync.ts`: `lastSelectedSubjectId` persistence/restoration, `Subject.sortOrder` & `reorderSubjects`, `StudySession` `subjectName`/`subjectColor` snapshot preservation across archive/delete, `dDayGoals: DDayGoal[]` with single `isMain` Main D-Day support & per-ID D1 sync, `createManualLogEntry`, and `updateStudySession` (enforcing `end > start`, `<= nowMs`, max 24h, and no overlaps with other logs)
  - Upgraded `src/features/timer/ManualLogModal.tsx` (creating Study/Sleep/Gym/Other entries + editing previous manual or timer logs), `src/features/timer/SubjectManager.tsx` (drag/drop + Move Up/Down reordering, icon-only `Play`, draft validation), `src/features/timer/DDayTracker.tsx` (multiple goals, single Main D-Day star toggle, `0h` date-only milestones), `src/features/timer/BehavioralCompanion.tsx`, `src/utils/score.ts`, `src/utils/behavioral.ts`, `src/utils/focusAnalytics.ts` (`computeDayAuditBreakdown`, `resolveSessionDisplayMeta`), and `src/features/timer/FocusAnalytics.tsx` (Day-Audit breakdown, combined 5a–5a Timeline, `Manual Log` trigger, and editable logged entries across range)
  - Tests added/updated: `src/utils/__tests__/score.test.ts`, `src/utils/__tests__/behavioral.test.ts`, `src/utils/__tests__/focusAnalytics.test.ts`, `src/utils/__tests__/sessionValidation.test.ts`, `src/store/__tests__/useAppStore.test.ts`, `src/sync/__tests__/merge.test.ts`, `worker/__tests__/syncWorker.test.ts`, `src/features/timer/__tests__/TimerTab.test.tsx`, `src/__tests__/App.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`
- **Phase 4 Implemented Files & Features:**
  - `src/utils/taskSplit.ts` (inclusive local date-range expansion up to `365` days, remainder-balanced `distributeUnitsEvenly`, `buildMultiDayPlanAndTasks` supporting split slices or deadline spans while preserving existing completed slices on rebalance, `formatTaskSliceSummary`, `sortTasksForDisplay`, and `formatMultiDaySplitPreview`)
  - `src/utils/icsExport.ts` (RFC 5545 `.ics` generator with CRLF `\r\n` endings, UTF-8 byte-aware 75-octet `foldIcsLine`, `escapeIcsText`, all-day exclusive `DTEND;VALUE=DATE`, timed `HH:mm` floating local events with midnight rollover, D-Day milestone events, and `downloadIcsFile` `Blob` download)
  - `src/features/todo/TodoTab.tsx`, `src/features/todo/TaskComposerModal.tsx`, and `src/features/todo/CalendarView.tsx` (5:00 AM Today logical-date anchoring feeding Ring 2 & Productivity Score, quick-add priority bar, All/Active/Done filtering, One-Time & Multi-Day Split composer modal with live split preview, Multi-Day Plans summary with rebalance/delete, collapsible Monthly & Weekly CSS Grid Calendar showing task loads, multi-day spans, and D-Day markers, plus one-click `.ics` export)
  - Extended `src/store/useAppStore.ts` (`updateTask`, `createMultiDayPlan`, `updateMultiDayPlan`, `deleteMultiDayPlan` with per-entity `updatedAt` / `deletedAt` tombstones and user-scoped dirty tracking), `src/sync/merge.ts` (preserving `updatedAt` on merged `task` and `multiDayPlan` records), and wired `TodoTab` into `src/App.tsx`
  - Tests added/updated: `src/utils/__tests__/taskSplit.test.ts`, `src/utils/__tests__/icsExport.test.ts`, `src/features/todo/__tests__/TodoTab.test.tsx`, `src/store/__tests__/useAppStore.test.ts`, `src/sync/__tests__/merge.test.ts`, `worker/__tests__/syncWorker.test.ts`, `src/__tests__/crossPlatformLayout.test.tsx`
- **Phase 5 Implemented Files & Features:**
  - `src/utils/habitStats.ts` (`getHeatmapLevel` 5-step `0..4` scale, `computeHabitStreak` without morning false-zero resets, `computeOverallHabitSummary`, and `buildConsistencyHeatmap` 7-row Sun–Sat grid with single-habit and active-habits filtering)
  - `src/features/habits/habitOptions.ts`, `src/features/habits/HabitComposerModal.tsx`, `src/features/habits/ConsistencyHeatmap.tsx`, and `src/features/habits/HabitsTab.tsx` (5:00 AM Today logical-day habit checklist feeding Ring 3 & Productivity Score, custom Lucide icons & colors, quick-starter presets, Edit/Archive/Restore/Delete, 7-day cadence dots, 12W/16W/24W 5-step heatmap with hover/touch Day Inspector & backfill toggles)
  - Extended `src/store/useAppStore.ts` (`updateHabit`, `deleteHabit`, defensive `completedDates`/`completedDateUpdatedAt` hydration normalization), `src/sync/merge.ts` (chronologically deterministic `mergeHabitRecords` & remote habit normalization), `worker/sync.ts` (authoritative server habit return when stale per-date habit push is superseded), and wired `HabitsTab` into `src/App.tsx`
  - Tests added/updated: `src/utils/__tests__/habitStats.test.ts`, `src/features/habits/__tests__/HabitsTab.test.tsx`, `src/store/__tests__/useAppStore.test.ts`, `src/sync/__tests__/merge.test.ts`, `worker/__tests__/syncWorker.test.ts`, `src/__tests__/crossPlatformLayout.test.tsx`
- **Phase 6 Implemented Files & Features:**
  - `src/subapps/types.ts` and `src/subapps/registry.ts` (`{ id, name, icon, description, component }` plugin registry with `React.lazy` code-split sub-app bundles)
  - `src/components/SubAppHost/AppLauncherPopover.tsx` and `src/components/SubAppHost/SubAppDrawer.tsx` (9-dot App Launcher + global `Cmd/Ctrl + K` shortcut, live keyword filter, responsive slide-over right drawer on desktop / safe-area bottom sheet on mobile rendered over the active tab without interrupting running timers)
  - `src/subapps/ambient-audio/ambientAudioEngine.ts` and `AmbientAudioSubApp.tsx` (100% offline Web Audio API brown noise, pink noise, modulated steady rain, and 136Hz+140Hz alpha focus drone with master volume ramping, optional auto-pause with focus timer, and uninterrupted background playback after closing the drawer)
  - `src/subapps/backup-sync/backupUtils.ts`, `BackupSyncSubApp.tsx`, and `importBackupForActiveUser` in `src/store/useAppStore.ts` (strictly user-scoped JSON export/restore with schema validation, Merge CRDT/LWW vs Replace modes, and Sync Diagnostics inspecting network/sync status, dirty delta queue, tombstones, IndexedDB mirrors, and Service Worker/Cache API readiness)
  - **Landscape Optimization & PWA Audit:** Updated `AppHeader.tsx` (compact short-landscape brand/controls + live audio indicator dot), `App.tsx`, `ModalDialog.tsx`, `AccountSyncModal.tsx`, `TimerTab.tsx`, `FullScreenClock.tsx`, `TodoTab.tsx`, `CalendarView.tsx`, `HabitsTab.tsx`, `ConsistencyHeatmap.tsx` (two-column landscape grids at `>= 640px` landscape, 3-column habit KPI strip in landscape, short-viewport height compaction, and all 4 `env(safe-area-inset-*)` margins), and `vite.config.ts` (`manifest.orientation: 'any'`, `id: '/'`, and vendor chunk splitting producing 16 precached SW entries with zero chunk-size warnings)
  - Tests added/updated: `src/subapps/__tests__/registry.test.ts`, `src/subapps/ambient-audio/__tests__/ambientAudio.test.tsx`, `src/subapps/backup-sync/__tests__/backupSync.test.tsx`, `src/components/SubAppHost/__tests__/SubAppHost.test.tsx`, `src/__tests__/pwaAudit.test.ts`, `src/__tests__/App.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`
- **Phase 7A Implemented Files & Features:**
  - `src/utils/theme.ts` (`THEME_STORAGE_KEY`, `normalizeThemePreference`, `resolveThemePreference`, `applyThemePreference`, `subscribeToSystemThemeChange`) and `src/hooks/useThemeSync.ts`
  - Updated `src/index.css` (`@custom-variant dark (&:where(.dark, .dark *));`, `html.light`/`html.dark` `color-scheme`) and `index.html` (pre-paint theme script + student-friendly meta description)
  - Extended `src/types/domain.ts` (`ThemePreference`), `src/sync/types.ts`, `src/store/useAppStore.ts` (`setThemePreference`, per-user isolation, rehydration/sync/backup application), `src/sync/merge.ts`, `worker/sync.ts` (settings `themePreference` sanitization), `src/subapps/backup-sync/backupUtils.ts`, `src/App.tsx`, `src/components/Header/AppHeader.tsx` (icon-led Theme Switcher button + `Auto / Light / Dark` popover), and `src/components/Header/AccountSyncModal.tsx` (in-modal `Auto / Light / Dark` Theme segmented bar)
  - Applied **`Symbol > Student Language > Developer Language`** exhaustively across `AppHeader.tsx`, `AccountSyncModal.tsx`, `syncEngine.ts`, `score.ts`, `behavioral.ts`, `TimerTab.tsx`, `FullScreenClock.tsx`, `SubjectManager.tsx`, `DDayTracker.tsx`, `FocusAnalytics.tsx`, `ManualLogModal.tsx`, `TodoTab.tsx`, `TaskComposerModal.tsx`, `CalendarView.tsx`, `HabitsTab.tsx`, `HabitComposerModal.tsx`, `ConsistencyHeatmap.tsx`, `registry.ts`, `AppLauncherPopover.tsx`, `SubAppDrawer.tsx`, `ambientAudioEngine.ts`, `AmbientAudioSubApp.tsx`, `BackupSyncSubApp.tsx`, and `backupUtils.ts` (keeping fixed `5:00 AM` rollover without a customizable reset hour)
  - Tests added/updated: `src/utils/__tests__/theme.test.ts` (3 tests), `src/store/__tests__/useAppStore.test.ts`, `src/sync/__tests__/merge.test.ts`, `worker/__tests__/syncWorker.test.ts`, `src/components/Header/__tests__/AppHeader.test.tsx`, `src/__tests__/pwaAudit.test.ts`, `src/__tests__/App.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx` (Light/Dark/Auto theme toggle across all 8 macOS/Windows/iOS/Android Portrait & Landscape profiles), `src/components/SubAppHost/__tests__/SubAppHost.test.tsx`, `src/subapps/__tests__/registry.test.ts`, `src/subapps/ambient-audio/__tests__/ambientAudio.test.tsx`, `src/subapps/backup-sync/__tests__/backupSync.test.tsx`, `src/utils/__tests__/behavioral.test.ts`, `src/features/timer/__tests__/TimerTab.test.tsx`, `src/features/todo/__tests__/TodoTab.test.tsx`, and `src/features/habits/__tests__/HabitsTab.test.tsx`
- **Phase 7B Implemented Files & Features (Option 1A):**
  - Updated `src/components/Header/AppHeader.tsx` (strict `flex-nowrap` single-row `320px+` sticky header with compact Theme + Account buttons, click/tap-only Activity Rings popover with portrait + short-landscape `max-h` scrolling, and removed 9-dot/`Cmd+K` launcher clutter)
  - Deleted `src/components/SubAppHost/AppLauncherPopover.tsx` (retained `SubAppDrawer.tsx` & `src/subapps/registry.ts` overlay drawer host)
  - Updated `src/components/Header/AccountSyncModal.tsx` (added **Backup & Data** quick action + compact **"More Tools"** section launching tools into `SubAppDrawer` with live playing indicator dot, and updated offline profile wording under `Symbol > Student Language > Developer Language`)
  - Updated `src/features/timer/TimerTab.tsx`, `src/features/todo/TodoTab.tsx`, and `src/features/habits/HabitsTab.tsx` (collapsed oversized top intro banner cards into compact single-row symbol-led status strips)
  - Tests updated: `src/components/Header/__tests__/AppHeader.test.tsx` (narrow `320px` single-row header, click-only popover, Option 1A modal tools launch), `src/components/SubAppHost/__tests__/SubAppHost.test.tsx`, `src/__tests__/App.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`, `src/features/todo/__tests__/TodoTab.test.tsx`, and `src/features/habits/__tests__/HabitsTab.test.tsx`
- **Removed:** Leftover `.next/` directory deleted, Next.js `.gitignore` replaced, and standalone `src/components/SubAppHost/AppLauncherPopover.tsx` removed (relocated to `AccountSyncModal`).
- **Verified Local Toolchain & Phase 7B Checks:**
  - Node.js `v26.12.0` (`/opt/homebrew/bin/node`), npm `11.20.0`, Git `2.54.0`
  - `npx tsc --noEmit` passing (including `src` and `worker`)
  - `npx vitest run` passing (`119` tests across `26` test files, verified across `UTC`, `America/New_York`, `Asia/Kolkata` and `8` cross-platform macOS/Windows/iOS/Android Portrait & Landscape profiles in light/dark/auto themes)
  - `npm run build` passing (code-split vendor + lazy sub-app chunks, `dist/manifest.webmanifest` with `orientation: "any"`, `dist/sw.js` precaching `16` entries totaling `615.43 KiB` with `/api/` excluded from navigation fallback, and `dist/registerSW.js`)

---

## 2. Phase Checklist

- [x] **Phase 1: Project Scaffold, Strict 3-Tab Shell, PWA Setup & Day-1 Live Deployment**
  - [x] Delete `.next/` and replace `.gitignore`
  - [x] Initialize Vite + React + TypeScript + Tailwind CSS + Vitest
  - [x] Configure `vite-plugin-pwa`, `manifest.webmanifest`, icons, and iOS meta tags
  - [x] Build System-Adaptive 3-Tab Shell (`Timer`, `To-Do`, `Habits`) + Header Skeleton
  - [x] Add cross-platform Portrait & Landscape tests (macOS, Windows, iOS, Android)
  - [x] Initialize local Git repository & commit #1
  - [x] Push to chosen GitHub account & deploy via Cloudflare Pages
- [x] **Phase 2: Time Engine, IndexedDB Persistence & Interactive 3-Ring Header**
  - [x] Domain types (`src/types/domain.ts`)
  - [x] 5:00 AM `getLogicalStudyDate` + boundary session splitting + unit tests
  - [x] `45/35/20` Productivity Score + zero-item ring rules + unit tests
  - [x] Zustand + IndexedDB (`idb-keyval`) persisted store
  - [x] Interactive SVG 3-Ring Header + hover/long-press popovers
  - [x] Cross-platform Portrait & Landscape tests (macOS, Windows, iOS, Android)
- [x] **Phase 3: Focus Timer, Wake Lock, Analytics, Behavioral Engine & D-Day Tracker (Tab 1)**
  - [x] Subject manager (CRUD, color, archive, daily goal, daily totals)
  - [x] Timestamp-accurate Stopwatch + Countdown Pomodoro/custom timer
  - [x] Full-Screen Mode + Screen Wake Lock API + Web Audio chime
  - [x] D-Day target date & cumulative study-hour goal tracker
  - [x] Daily timeline, subject donut, peak hours SVG analytics
  - [x] Duolingo-inspired positive celebrations & pace/streak-at-risk companion
  - [x] Cross-platform Portrait & Landscape tests (macOS, Windows, iOS, Android)
- [x] **Phase 3B (Complete): Multi-User Profiles, Isolated Persistence & Low-Traffic Cross-Device Sync**
  - [x] User profile registry & per-user namespaced IndexedDB + `localStorage` active-timer mirror (zero leakage across users + legacy data migration)
  - [x] Persistent login/active-user session + `pagehide` / `visibilitychange` flush (zero data loss when closing webpage)
  - [x] Low-traffic delta sync engine (`updatedAt` + `deletedAt` tombstones, compact revision/ETag check, visibility-gated periodic sync, forced **Sync Now** with cooldown)
  - [x] Cloud sync backend & auth endpoints (**Option 1 Confirmed:** Cloudflare Worker `/api/auth/*` + `/api/sync/*` + Cloudflare D1 SQLite + `wrangler.jsonc` + D1 migrations)
  - [x] Header Account Switcher + compact Sync Status/Force-Sync controls (preserving strict 3-tab layout)
  - [x] Cross-platform Portrait & Landscape tests (macOS, Windows, iOS, Android) + multi-user isolation & merge unit tests
- [x] **Phase 3C (Complete): Study & Day-Audit Tracker Bug Fixes & UX Refinement**
  - [x] Fix web header/nav stacking-context overlap over the 3 Rings & breakdown popover (`AppHeader.tsx` + `App.tsx`)
  - [x] Streamline Tab 1 (`TimerTab.tsx`) to Timer + Subjects + triggers; move Goals & Analytics into non-interrupting modals/drawers
  - [x] Subject UX: icon-only Start button per subject, persist/default to `lastSelectedSubjectId`, and snapshot subject metadata on sessions to preserve historical analytics on archive/delete
  - [x] Number input ergonomics: hide spinners in `src/index.css`, use string draft state with inline blur/submit validation
  - [x] Upgrade D-Day to multiple goals (`dDayGoals: DDayGoal[]`, backward-compatible sync) + support `targetStudyHours: 0` date-only milestones
  - [x] Manual Day-Audit logging modal (Study subjects + Sleep, Gym, Other; 5:00 AM splitting; Day-Audit Timeline + breakdown strictly isolated from Study Ring 1 / Goals / Streaks)
  - [x] Unit, sync/worker, component, and cross-platform Portrait & Landscape tests (`macOS`, `Windows`, `iOS`, `Android`) + `tsc`, `vitest`, and `build`
- [x] **Phase 4: To-Do List, Multi-Day Auto-Split & Calendar / `.ics` Integration (Tab 2)**
  - [x] Today's Tasks (5:00 AM boundary) + priority tags + Ring 2 sync (scoped per user & syncable)
  - [x] One-Time & Multi-Day tasks with *"Split Evenly Across Days"* + unit tests
  - [x] Collapsible Monthly & Weekly Calendar view with task loads, spans, deadlines & D-Day
  - [x] One-click RFC 5545 `.ics` export + unit tests
  - [x] Per-entity `updatedAt` / `deletedAt` delta-sync wiring for tasks & multi-day plans
  - [x] Cross-platform Portrait & Landscape tests (macOS, Windows, iOS, Android)
- [x] **Phase 5: Daily Habits, Streak Engine & 5-Step Consistency Heatmap (Tab 3)**
  - [x] Daily habits checklist (custom icons/colors, edit/archive) + Ring 3 sync (scoped per user & syncable)
  - [x] Current Streak & Best Streak engine (5:00 AM aware) + unit tests
  - [x] 5-step (`0%` to `100%`) GitHub/HabitKit consistency heatmap
  - [x] Per-date habit check-in merge timestamps (`completedDateUpdatedAt`) for conflict-free multi-device sync
  - [x] Cross-platform Portrait & Landscape tests (macOS, Windows, iOS, Android)
- [x] **Phase 6: Modular Sub-Apps Architecture, Landscape Optimization & Full PWA Audit**
  - [x] `src/subapps/registry.ts` plugin contract & 9-dot / `Cmd+K` launcher
  - [x] Slide-over drawer (desktop) / full-height bottom sheet (mobile) keeping timer uninterrupted
  - [x] Starter sub-apps (Ambient Focus Audio, User-Scoped JSON Backup/Restore + Sync Diagnostics)
  - [x] **Landscape Optimization** (compact short-viewport header/nav + user/sync controls, left/right safe areas, two-column landscape layouts across tabs & full-screen clock)
  - [x] Cross-platform Portrait & Landscape tests (macOS, Windows, iOS, Android)
  - [x] Automated offline PWA, manifest/SW, multi-user isolation & sync diagnostics audit (`pwaAudit.test.ts`, `backupSync.test.tsx`, `syncWorker.test.ts`; live physical device / Airplane Mode / Lighthouse verification on `https://uprosc.ambush-darth.workers.dev` remains manual after push)
- [ ] **Phase 7 (7A–7H): UX Overhaul, Reminders, Google Calendar OAuth Sync & UI Bug Fixes** *(UI Priority across all phases: `Symbol > Student Language > Developer Language`)*
  - [x] **Phase 7A:** Manual `Light / Dark / System` theme switcher + exhaustive symbol-first, plain-student-language UI overhaul across every screen/component (eliminating all developer/internal jargon; fixed `5:00 AM` rollover retained without a reset-hour setting)
  - [x] **Phase 7B (Option 1A):** Single-row `320px+` sticky header, click-only Activity Rings popover + portrait `max-h` scrolling, slim tab header strips, remove 9-dot/`⌘K` header clutter, and move Backup & Data + **"More Tools"** inside `AccountSyncModal`
  - [ ] **Phase 7C:** Focus Sounds toggle on Timer screen, single-row scrollable subject selector, `44×44px` subject `⋯` menu + Delete confirmation, and Discard confirmation/Undo on Timer & Full-Screen Clock
  - [ ] **Phase 7D:** Task due-time reminders (`reminderMinutesBefore`), in-app alarm/chime, Browser/SW notifications, and calendar file alarms (`.ics` `VALARM`)
  - [ ] **Phase 7E:** Scheduled `CalendarEvent`s (classes/exams/meetings synced via D1), two-way **Google Calendar OAuth 2.0** sync (`worker/googleCalendar.ts` + D1 `migrations/0002_calendar_events_and_google_oauth.sql`), and Calendar Import/Export
  - [ ] **Phase 7F:** Clean symbol/dot indicators on Calendar grid, Upcoming 7-Day schedule & tasks list directly below calendar, and `44×44px` task row controls
  - [ ] **Phase 7G:** Habits `⋯` safety menu + Delete confirmation, larger touch-friendly mobile Habit Grid squares + Day Inspector date steppers, fix colliding month labels, and lock Day Inspector on click (no hover jump)
  - [ ] **Phase 7H:** Cross-platform Portrait & Landscape matrix tests (`macOS`, `Windows`, `iOS`, `Android` × `Light`/`Dark`), UI `Symbol > Student Language > Developer Language` audit, full `tsc`/`vitest`/`build` pass, and updated `AGENT.md`/`PLAN.md`/`PROGRESS.md`

---

## 3. Decision & Change Log

- **2026-11-25 — Initial Audit & Plan Created:** Inspected workspace; identified Homebrew Node (`v26.12.0`), leftover `.next/` artifacts, and absence of `.git`. Designed 6-phase roadmap.
- **2026-11-25 — User Decisions Confirmed:**
  - Approved deleting leftover `.next/` and replacing `.gitignore`.
  - Chose **Cloudflare Pages + GitHub** for Day-1 hosting; user is new to both and requested **not** linking any existing local/browser account (user will supply/connect their chosen account when deploying).
  - Confirmed `0%` ring state when 0 tasks or 0 active habits exist.
  - Confirmed splitting study sessions crossing `5:00 AM` cleanly across the two logical days.
  - Confirmed **System-adaptive** light/dark theme from Day 1.
  - Confirmed **45% Focus + 35% To-Do + 20% Habits** score formula (deferred streak multiplier bonus for later).
  - Confirmed learning cadence: before each phase, explain what is implemented & what is next, then pause for explicit user go-ahead.
- **2026-11-26 — Shared Memory Docs Created:** Added `AGENT.md`, `PLAN.md`, and `PROGRESS.md` to workspace root prior to Phase 1.
- **2026-11-26 — Phase 1 Implemented & Verified:** Cleaned `.next/`, replaced `.gitignore`, added `.node-version` (`22`), scaffolded Vite 8 + React 19 + TypeScript 7 + Tailwind CSS v4 + Vitest 5 + `vite-plugin-pwa` 2, generated PNG/SVG PWA icons, built responsive 3-tab shell + 3-ring header skeleton, verified tests/build, and initialized local Git on `main`.
- **2026-11-26 — Scope Update (Phase 6):** Added **Landscape Optimization** explicitly to Phase 6 in `PLAN.md` and `PROGRESS.md` (covering mobile/tablet landscape layouts, short viewports, left/right notched safe areas, and full-screen landscape clock ergonomics).
- **2026-11-26 — Day-1 Deployment Live & Cross-Platform Portrait/Landscape Testing Rule Added:** User linked GitHub (`ambushkarenge/UProSC`) + Cloudflare (`https://uprosc.ambush-darth.workers.dev`). Added mandatory per-phase testing rule across **macOS, Windows, iOS, and Android** in **both Portrait and Landscape** layouts in `AGENT.md`, `PLAN.md`, and `PROGRESS.md`, plus `src/__tests__/crossPlatformLayout.test.tsx` (8 profiles) and landscape safe-area polish.
- **2026-11-26 — Phase 2 Implemented & Verified:** Installed `zustand` and `idb-keyval`; built `src/types/domain.ts`, 5:00 AM local logical-date & boundary-splitting engine (`src/utils/date.ts`), `45/35/20` Productivity Score + zero-item ring engine (`src/utils/score.ts`), offline IndexedDB + `localStorage` active-timer mirror store (`src/store/idbStorage.ts`, `src/store/useAppStore.ts`), and interactive SVG 3-Ring Header + hover/click/touch-hold breakdown popover with daily goal controls (`src/components/Header/ActivityRing.tsx`, `src/components/Header/AppHeader.tsx`). Verified `tsc --noEmit`, `vitest run` (`30` tests across `6` files and 3 timezones), and `npm run build`.
- **2026-11-26 — Phase 2 Wrap-Up & CI Setup:** Added `.github/workflows/ci.yml` and updated `AGENT.md` with the End-of-Phase `commit` + `git push origin main` checklist before Phase 3.
- **2026-11-26 — Phase 3 Implemented & Verified:** Built Tab 1 (`TimerTab`, `FullScreenClock`, `SubjectManager`, `DDayTracker`, `BehavioralCompanion`, `FocusAnalytics`), timestamp-delta timer hook (`useTimestampTimer`), Screen Wake Lock hook (`useWakeLock`), Web Audio chimes (`sound.ts`), analytics/streak engines (`focusAnalytics.ts`, `behavioral.ts`), and 18 new unit/feature/cross-platform tests (`48` tests passing across `11` files).
- **2026-11-27 — Scope Update (Multi-User Isolation & Low-Traffic Sync Added as Immediate Priority):** Added **Phase 3B** (before Phase 4) in `AGENT.md`, `PLAN.md`, and `PROGRESS.md`, and propagated user-scoped persistence + delta-sync metadata across Phases 4–6 (`TodoTask`, `MultiDayTaskPlan`, `Habit` per-date merge, user-scoped backup/sync sub-app, and landscape header polish).
- **2026-11-27 — Sync Backend Confirmed (Option 1):** User selected **Option 1: Cloudflare Worker API (`/api/auth/*`, `/api/sync/*`) + Cloudflare D1 (SQLite)** in `PLAN.md` and `PROGRESS.md`; paused with zero project code edits pending explicit user command to start Phase 3B.
- **2026-11-27 — Phase 3B Implemented, Configured & Verified:** Built Cloudflare Worker API + D1 migration (`wrangler.jsonc`, `migrations/0001_multi_user_sync.sql`, `worker/*`), user-scoped IndexedDB + `localStorage` mirror persistence & legacy migration (`accountManager.ts`, `idbStorage.ts`, `useAppStore.ts`), low-traffic CRDT/LWW delta sync (`src/sync/*`), `AccountSyncModal` + header sync pill (`AppHeader.tsx`), Workbox `/api/` exclusion (`vite.config.ts`), and 14 new unit/worker/UI/cross-platform tests (`62` tests passing across `14` files). Configured `uprosc-db` (`39de7fe8-4ea0-4a34-819c-72098973e60d`) in `wrangler.jsonc` and verified deployment.
- **2026-11-29 — Scope Update (Phase 3C Added Before Phase 4):** Added **Phase 3C: Study & Day-Audit Tracker Bug Fixes & UX Refinement** to `AGENT.md`, `PLAN.md`, and `PROGRESS.md` covering web header/nav overlap, Timer/Subject-centric Tab 1 cleanup (modal/drawer Goals & Analytics), subject icon-only quick-start, `lastSelectedSubjectId` persistence, historical session subject preservation across archive/delete, spinnerless numeric input drafts & validation, multi-goal `dDayGoals` with `0h` date-only milestones, and manual 24-hour Day-Audit logging (Sleep/Gym/Other isolated from Study Ring 1/Goals/Streaks). Paused pending user's explicit command to start.

- **2026-11-29 — Phase 3C Implemented & Verified:** Fixed header/nav z-index overlap (`header` `z-40`, popovers `z-50`, `nav` `z-20 md:z-10`); added `ModalDialog` and streamlined `TimerTab` around Timer + Subjects + non-interrupting Goals / Analytics / Manual Log modals; added icon-only subject quick-start `Play`, `lastSelectedSubjectId` persistence, and `StudySession` subject metadata snapshots; hid number spinners and added string-draft validation (`parseNumericDraft`); upgraded `DDayTracker` & D1 sync to multi-goal `dDayGoals` with `0h` date-only milestones; added `ManualLogModal` & `computeDayAuditBreakdown` for 24-hour Day-Audit logging strictly isolated from Study Ring 1, D-Day hours, and Study Streaks. Verified `npx tsc --noEmit`, `npx vitest run` (`71` tests across `14` files and 3 timezones), and `npm run build`.
- **2026-11-30 — Phase 3C Follow-Up Enhancements Implemented & Verified:** Added `Subject.sortOrder` + `reorderSubjects` (Move Up/Down + drag-and-drop) synced via D1; added single Main D-Day goal designation (`isMain` + `setMainDDayGoal` star toggle + `TimerTab` pill badge & behavioral prioritization); consolidated Manual Log trigger solely inside `FocusAnalytics` (returning smoothly to Analytics on save/cancel); added `validateLogTimeRange` (`sessionValidation.ts`) and `updateStudySession` enabling editing of previous manual or timer logs while enforcing `end > start`, `start/end <= current time`, and zero overlaps with other logs. Re-verified `npx tsc --noEmit`, `npx vitest run` (`76` tests across `15` files and 3 timezones), and `npm run build`.
- **2026-11-30 — Phase 4 Implemented & Verified:** Built Tab 2 (`TodoTab.tsx`, `TaskComposerModal.tsx`, `CalendarView.tsx`) plus `taskSplit.ts` and `icsExport.ts`; added user-scoped `updateTask`, `createMultiDayPlan`, `updateMultiDayPlan`, and `deleteMultiDayPlan` store actions with per-entity tombstones/dirty sync tracking; wired `TodoTab` into `App.tsx`; verified `npx tsc --noEmit`, `npx vitest run` (`90` tests across `18` files and 3 timezones + 8 cross-platform Portrait & Landscape profiles), and `npm run build`.
- **2026-11-30 — Phase 5 Implemented & Verified:** Built Tab 3 (`HabitsTab.tsx`, `ConsistencyHeatmap.tsx`, `HabitComposerModal.tsx`, `habitOptions.ts`) and `habitStats.ts`; added `updateHabit` & `deleteHabit` store actions with tombstones and defensive normalization; refined deterministic per-date `completedDateUpdatedAt` merging (`merge.ts`) and stale-push convergence (`worker/sync.ts`); wired `HabitsTab` into `App.tsx`; verified `npx tsc --noEmit`, `npx vitest run` (`100` tests across `20` files and 3 timezones + 8 cross-platform Portrait & Landscape profiles), and `npm run build`.

- **2026-11-30 — Phase 6 Implemented & Verified:** Built modular sub-app plugin registry (`src/subapps/types.ts`, `registry.ts`), 9-dot/`Cmd+K` launcher (`AppLauncherPopover.tsx`), and responsive slide-over drawer / mobile bottom sheet (`SubAppDrawer.tsx`) layered cleanly over active tabs without interrupting running timers; added offline Web Audio Ambient Focus Audio (`ambientAudioEngine.ts`, `AmbientAudioSubApp.tsx`) and strictly user-scoped JSON Backup/Restore + Sync Diagnostics (`backupUtils.ts`, `BackupSyncSubApp.tsx`, `importBackupForActiveUser`); implemented Landscape Optimization across App shell, Header, Modals, Full-Screen Clock, Tab 1, Tab 2/Calendar, and Tab 3/Heatmap; updated PWA manifest (`orientation: 'any'`, `id: '/'`) and vendor/sub-app code splitting (`16` SW precache entries); verified `npx tsc --noEmit`, `npx vitest run` (`112` tests across `25` files, 3 timezones, and 8 cross-platform Portrait & Landscape profiles), and `npm run build`.
- **2026-12-01 — Scope Update (Phase 7A–7H Added):** Broke 5 categories of UX polish, plain student language, manual Light/Dark theme, task reminders/notifications (local/SW `Notification` + chime + `VALARM`), real `CalendarEvent` scheduling + Google Cloud OAuth 2.0 two-way sync + `.ics` import/export, timer/habit safety protections, and heatmap/header/popover bug fixes into **Phase 7A–7H** in `PLAN.md` and `PROGRESS.md`. Confirmed **Option 1A** (remove 9-dot/`⌘K` header clutter; place Focus Sounds on Timer, Backup & Data + **"More Tools"** inside `AccountSyncModal`) and updated `AGENT.md`. Paused awaiting user input for **Phase 7A**.
- **2026-12-01 — Phase 7A Scope Refined & UI Priority Rule Confirmed:** Removed the customizable day-reset hour (`dayResetHour`) deliverable because the user already knows the study day resets at `5:00 AM`. Completed an exhaustive audit of all developer/internal UI jargon across `src/` and established the permanent UI hierarchy **`Symbol > Student Language > Developer Language`** in `AGENT.md`, `PLAN.md`, and `PROGRESS.md` for Phase 7A and all future phases (`7B–7H` and beyond). Remaining paused before starting Phase 7A.
- **2026-12-01 — Phase 7A Implemented & Verified:** Built manual `Light / Dark / System` theme switcher (`src/utils/theme.ts`, `src/hooks/useThemeSync.ts`, `@custom-variant dark` in `src/index.css`, pre-paint script in `index.html`, per-user persisted & D1-synced `themePreference`, icon-first `AppHeader` Theme switcher popover, and `AccountSyncModal` Theme control); applied **`Symbol > Student Language > Developer Language`** exhaustively across every screen, modal, tool, and feedback message; added/updated unit, worker, store, sync, and 8-profile cross-platform tests (`118` tests across `26` files, 3 timezones, and `npm run build` passing).
- **2026-12-01 — Phase 7B Implemented & Verified (Option 1A):** Locked `AppHeader.tsx` to a strict non-wrapping single row (`320px+`) with icon-first Theme + Account controls, switched Activity Rings popover to click/tap-only with portrait + short-landscape `max-h` scrolling, slimmed Tab 1/2/3 top intro bars into single compact symbol-led rows, deleted `AppLauncherPopover.tsx`, and added **Backup & Data** + **"More Tools"** inside `AccountSyncModal.tsx` (opening cleanly into `SubAppDrawer` while focus timers continue uninterrupted). Verified `npx tsc --noEmit`, `npx vitest run` (`119` tests across `26` files, 3 timezones, and 8 cross-platform Portrait & Landscape profiles), and `npm run build`.

---

## 4. Next Immediate Step
Paused before **Phase 7C** (inline Focus Sounds toggle on `TimerTab`, single-row scrollable Subject strip, `44×44px` subject `⋯` menu + Delete confirmation, and Discard confirmation/Undo on `TimerTab` & `FullScreenClock`) — awaiting the user's explicit go-ahead to start Phase 7C.
