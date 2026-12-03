# PLAN.md — UProSC Phased Implementation Plan

## 1. Product Vision & Core Loop
Build **UProSC**, an offline-first Progressive Web App (PWA) combining **YPT (Yeolpumta)** study tracking, **Apple Health** activity rings, **HabitKit** streak heatmaps, and **Duolingo** behavioral reinforcement.

- **Target Platforms:** iOS (Safari Add to Home Screen), Android (Chrome PWA), macOS, and Windows.
- **Strict Layout Rule:** Strictly **3 primary tabs** (`Timer`, `To-Do`, `Habits`) plus a persistent **3-Ring Header** and top-right **9-dot App Launcher**.

---

## 2. Confirmed Design Decisions
- **Workspace Cleanup:** Approved to delete leftover `.next/` directory and replace the Next.js `.gitignore` when starting Phase 1.
- **Day-1 Hosting:** **Cloudflare Pages + GitHub** (user will supply/connect their own chosen accounts; do not auto-link any existing account).
- **Zero-Item Ring Behavior:** `0%` when 0 tasks are due or 0 habits are active.
- **Productivity Score:** `45% Focus + 35% To-Do + 20% Habits` (each ring capped at `100%`). Streak multiplier bonus is deferred for later.
- **5:00 AM Boundary Crossing:** Split study sessions cleanly at `5:00 AM` local time across the two logical days.
- **Theme:** **System-adaptive** (light & dark matching OS preference from Day 1).
- **Multi-User Isolation & Cross-Device Sync (Added 2026-11-27):** Support multiple distinct users with strictly isolated local & synced data, zero data loss on webpage close (auto-restoring the active user from IndexedDB + `pagehide` flush), and **low-traffic cross-device sync** (visibility-gated periodic sync + user-forced **Sync Now**, revision-checked so unchanged polls transfer near-zero bytes). Added as **Phase 3B (immediate priority before Phase 4)** and carried through Phases 4–6.
- **Sync Backend (Confirmed Option 1 — 2026-11-27):** **Cloudflare Worker API (`/api/auth/*`, `/api/sync/*`) + Cloudflare D1 (SQLite)** running on the same origin as the deployed PWA (`wrangler.jsonc` + static assets + D1 binding) — zero extra vendor accounts, no 7-day inactivity sleep, and zero CORS preflight overhead.
- **Execution Workflow:** Explain *"what is implemented / what is going to be implemented"* and wait for user approval before executing each phase.

---

## 3. System Architecture

```mermaid
flowchart TD
    Shell["App Shell (3-Tab Navigation + Safe Areas)"]
    Header["Persistent 3-Ring Header + User/Sync Pill + 9-Dot Launcher"]
    Store["Zustand Store + User-Scoped IndexedDB (uprosc-app-state:userId)"]
    Sync["Low-Traffic Delta Sync Engine (Periodic + Forced Sync Now)"]
    Cloud["Same-Origin Cloud Sync API + D1 SQLite (Cloudflare Worker + D1)"]
    Time["Time Engine (getLogicalStudyDate - 5:00 AM Rule)"]
    Tab1["Tab 1: Focus Timer + Wake Lock + Analytics + D-Day"]
    Tab2["Tab 2: To-Do + Multi-Day Split + Calendar + .ics"]
    Tab3["Tab 3: Habits + Streaks + 5-Step Heatmap"]
    Registry["Sub-App Registry (src/subapps/registry.ts)"]
    Drawer["Drawer / Bottom Sheet Overlay (Background Timer Uninterrupted)"]

    Shell --> Header
    Shell --> Tab1
    Shell --> Tab2
    Shell --> Tab3
    Header -->|"Cmd+K / 9-Dot"| Drawer
    Drawer --> Registry
    Header --> Store
    Header -->|"Sync Now / Account"| Sync
    Tab1 --> Store
    Tab2 --> Store
    Tab3 --> Store
    Store --> Time
    Store <-->|"Dirty Deltas + Revision Check"| Sync
    Sync <-->|"Same-Origin JSON / ETag"| Cloud
```

### Shared Core Domain Types (`src/types/domain.ts`)

```ts
export type LogicalDate = string; // "YYYY-MM-DD" shifted back by 5 hours (local time)

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  createdAt: number;
  lastSyncedAt: number | null;
  serverRevision: number;
}

export interface SyncableRecord {
  updatedAt: number;      // epoch ms for per-entity last-write-wins merge
  deletedAt?: number;     // tombstone epoch ms so cross-device deletes propagate cleanly
}

export interface Subject extends SyncableRecord {
  id: string;
  name: string;
  color: string;
  dailyGoalMinutes: number;
  archived: boolean;
  sortOrder?: number;
  createdAt: number;
}

export interface StudySession extends SyncableRecord {
  id: string;
  subjectId: string;
  subjectName?: string;        // historical snapshot preserved across archive/delete
  subjectColor?: string;       // historical snapshot preserved across archive/delete
  activityType?: 'study' | 'activity'; // defaults to 'study'; 'activity' excluded from Study Rings/Goals/Streaks
  activityCategory?: 'sleep' | 'gym' | 'other';
  activityLabel?: string;
  activityColor?: string;
  source?: 'timer' | 'manual';
  startTime: number; // epoch ms
  endTime: number;   // epoch ms
  durationSeconds: number;
  logicalDate: LogicalDate;
}

export interface DDayGoal extends SyncableRecord {
  id: string;
  title: string;
  targetDate: LogicalDate;
  targetStudyHours: number; // 0 = date-only milestone without study-hour target
  isMain?: boolean;         // at most one goal designated as primary Main D-Day
}

export interface TodoTask extends SyncableRecord {
  id: string;
  title: string;
  logicalDate: LogicalDate;
  completed: boolean;
  priority: 'low' | 'medium' | 'high';
  parentMultiDayId?: string;
  sliceIndex?: number;       // e.g., 1
  sliceTotal?: number;       // e.g., 10
  unitTarget?: number;       // e.g., 20 (pages)
  unitLabel?: string;        // e.g., "pages"
  scheduledTime?: string;    // "HH:mm" optional for .ics export
}

export interface MultiDayTaskPlan extends SyncableRecord {
  id: string;
  title: string;
  startDate: LogicalDate;
  endDate: LogicalDate;
  totalUnits?: number;
  unitLabel?: string;
  splitEvenly: boolean;
  priority: 'low' | 'medium' | 'high';
}

export interface Habit extends SyncableRecord {
  id: string;
  name: string;
  icon: string;
  color: string;
  archived: boolean;
  createdAt: number;
  completedDates: Record<LogicalDate, boolean>;
  completedDateUpdatedAt?: Record<LogicalDate, number>; // per-day merge timestamps
}
```

---

## 4. Phased Roadmap

### Phase 1: Project Scaffold, Strict 3-Tab Shell, PWA Setup & Day-1 Live Deployment
- **Goal:** Create a clean, installable Vite + React + TS + Tailwind PWA shell with strict 3-tab navigation and initialize local Git ready for Cloudflare Pages deployment.
- **Web Dev Concepts:** Vite bundling, TypeScript config, Tailwind utility layout & iOS `env(safe-area-inset-*)`, PWA `manifest.webmanifest` + Service Workers (`vite-plugin-pwa`), Git workflow & Cloudflare Pages CI/CD.
- **Files:**
  - `[DELETE]` `.next/`
  - `[MODIFY]` `.gitignore`
  - `[NEW]` `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `public/icons/*`
  - `[NEW]` `src/App.tsx`, `src/main.tsx`, `src/index.css`, `src/components/Header/AppHeader.tsx`
- **Hosting Step:** Initialize local `git init` and initial commit, then guide the user to push to their chosen GitHub repo and connect Cloudflare Pages for an immediate `https://...` PWA URL.

### Phase 2: Time Engine, IndexedDB Persistence & Interactive 3-Ring Header
- **Goal:** Build the 5:00 AM logical date engine, offline-first Zustand + IndexedDB store, and live interactive 3-Ring Global Header with `45/35/20` Productivity Score.
- **Web Dev Concepts:** Local vs UTC `Date` pitfalls, Vitest unit testing, IndexedDB (`idb-keyval`) vs `localStorage`, Zustand selectors, SVG circle progress geometry (`stroke-dasharray` / `stroke-dashoffset`), hover & touch-hold popovers.
- **Files:**
  - `[NEW]` `src/types/domain.ts`, `src/utils/date.ts`, `src/utils/score.ts`, `src/utils/__tests__/date.test.ts`, `src/utils/__tests__/score.test.ts`
  - `[NEW]` `src/store/idbStorage.ts`, `src/store/useAppStore.ts`
  - `[NEW]` `src/components/Header/ActivityRing.tsx`, `[MODIFY]` `AppHeader.tsx`

### Phase 3: Focus Timer, Wake Lock, Analytics, Behavioral Engine & D-Day Tracker (Tab 1)
- **Goal:** Implement count-up stopwatch + countdown Pomodoro/custom blocks, subject management, timestamp-accurate logging, Full-Screen + Screen Wake Lock API, D-Day goal tracker, SVG analytics charts, and Duolingo-inspired positive/loss-aversion companion.
- **Web Dev Concepts:** Timestamp-delta timing vs `setInterval` throttling, Screen Wake Lock & Page Visibility APIs, Web Audio synthesis chimes, custom SVG charts (timeline, donut, peak hours), behavioral pace derivation.
- **Files:**
  - `[NEW]` `src/hooks/useTimestampTimer.ts`, `src/hooks/useWakeLock.ts`, `src/utils/sound.ts`, `src/utils/focusAnalytics.ts`, `src/utils/behavioral.ts`
  - `[NEW]` `src/features/timer/TimerTab.tsx`, `FullScreenClock.tsx`, `SubjectManager.tsx`, `DDayTracker.tsx`, `BehavioralCompanion.tsx`, `FocusAnalytics.tsx`, `subjectColors.ts`
  - `[MODIFY]` `src/types/domain.ts`, `src/utils/score.ts`, `src/store/useAppStore.ts`, `src/components/Header/AppHeader.tsx`, `src/App.tsx`

### Phase 3B (Complete): Multi-User Profiles, Isolated Persistence & Low-Traffic Cross-Device Sync
- **Goal:** Support multiple users with strictly isolated local & cloud data, guarantee zero data loss across webpage closes (auto-restoring the active user immediately from IndexedDB + `pagehide` flush + seamless migration of any Phase 1–3 single-user data), and add low-traffic cross-device sync (visibility-gated periodic sync + user-forced **Sync Now** without hammering user bandwidth or server traffic).
- **Web Dev Concepts:** Multi-tenant client storage namespacing (`uprosc-app-state:${userId}`), WebCrypto PBKDF2 password hashing & signed HttpOnly/Bearer tokens on Cloudflare Workers, D1 SQLite schema & migrations, offline-first dirty tracking & tombstone deletions (`updatedAt` / `deletedAt`), delta sync & ETag/revision checks (zero payload when idle), `pagehide` + `keepalive` reliability, and entity-level conflict resolution.
- **Files:**
  - `[NEW]` `wrangler.jsonc` (Cloudflare Worker + Static Assets `./dist` + D1 database binding `DB`)
  - `[NEW]` `migrations/0001_multi_user_sync.sql` (D1 SQLite tables: `users`, `auth_sessions`, `user_revisions`, `sync_entities`)
  - `[NEW]` `worker/index.ts`, `worker/auth.ts`, `worker/sync.ts` (Cloudflare Worker routes `/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, `/api/sync/meta`, `/api/sync`)
  - `[NEW]` `src/store/accountManager.ts` (active user index, profile switching, one-time migration of legacy `uprosc-app-state` to first user)
  - `[NEW]` `src/sync/syncEngine.ts`, `src/sync/merge.ts`, `src/sync/types.ts`, `src/sync/apiClient.ts` (revision check, delta push/pull, per-entity last-write-wins + session/habit-date merge, visibility-gated periodic sync, forced sync cooldown)
  - `[NEW]` `src/sync/__tests__/merge.test.ts`, `src/sync/__tests__/syncEngine.test.ts`, `worker/__tests__/syncWorker.test.ts`
  - `[NEW]` `src/components/Header/AccountSyncModal.tsx` (sign-in/register/switch local or synced user, **Sync Now** button, last-synced & pending-changes status)
  - `[MODIFY]` `vite.config.ts` (local `/api` dev proxy + exclude `/api/*` from PWA navigation fallback), `src/types/domain.ts`, `src/store/idbStorage.ts`, `src/store/useAppStore.ts`, `src/components/Header/AppHeader.tsx`, `src/hooks/useTimestampTimer.ts`, `src/__tests__/crossPlatformLayout.test.tsx`

### Phase 3C (Complete): Study & Day-Audit Tracker Bug Fixes & UX Refinement
- **Goal:** Fix Phase 3 web header/navigation overlap, streamline the Timer view around Timer + Subjects while moving Goals and Analytics into non-interrupting modals/drawers, upgrade Subject quick-start & historical preservation, fix numeric input ergonomics, add multi-goal D-Day milestones (including date-only `0h` targets), and introduce manual 24-hour Day-Audit logging (Sleep, Gym, Other + Study backfills) isolated from Study totals while preserving Phase 3B D1 delta sync and 5:00 AM splitting.
- **Web Dev Concepts:** CSS stacking contexts (`z-index` + `backdrop-blur` isolation), non-blocking modal/drawer overlays over a running wall-clock timer, string-draft numeric form ergonomics with blur/submit validation, backward-compatible client/D1 entity migrations (`dDayGoal` -> `dDayGoals: DDayGoal[]`, `lastSelectedSubjectId`, session subject snapshots), and domain-separated Day-Audit vs. Study aggregation.
- **Implemented Fixes & Files:**
  1. **Header & Nav Overlap Fix:** `[MODIFY]` `src/components/Header/AppHeader.tsx`, `src/App.tsx` — fix stacking-context conflict (`<header>` `z-40` + popovers `z-50` above `<nav>` `z-20 md:z-10`) and responsive header wrapping/spacing so `<nav>` never overlaps the 3 Rings pill or breakdown popover on any web viewport.
  2. **Clean Timer-First Main Screen:** `[NEW]` `src/components/ModalDialog.tsx`, `[MODIFY]` `src/features/timer/TimerTab.tsx` — keep main Tab 1 focused on Timer + Subjects + Behavioral Companion + compact triggers (**Goals**, **Analytics / Day Audit**, **Manual Log**), opening Goals and Focus/Day-Audit Analytics inside accessible modals without interrupting an active timer.
  3. **Subject UX, Quick-Start & Historical Preservation:** `[MODIFY]` `src/features/timer/SubjectManager.tsx`, `src/hooks/useTimestampTimer.ts`, `src/store/useAppStore.ts`, `src/utils/focusAnalytics.ts`, `src/sync/merge.ts` — add icon-only Start button (`Play` icon, accessible `aria-label`) per subject row; persist & restore `lastSelectedSubjectId` via `settings` (defaulting to last chosen subject rather than "General Focus"); snapshot `subjectName`/`subjectColor` on `StudySession` so archiving or deleting a subject never deletes or collapses historical sessions/analytics locally or in D1.
  4. **Number Input Ergonomics & Validation:** `[NEW]` `src/utils/numberInput.ts`, `[MODIFY]` `src/index.css`, `src/features/timer/SubjectManager.tsx`, `src/features/timer/DDayTracker.tsx`, `src/features/timer/TimerTab.tsx` — remove `<input type="number">` up/down spinners via CSS; switch numeric fields to string drafts allowing clearing & typing `0` freely with clear inline blur/submit validation messages.
  5. **Multiple Goals & Zero-Study-Time Milestones:** `[MODIFY]` `src/types/domain.ts`, `src/sync/types.ts`, `src/store/useAppStore.ts`, `src/store/accountManager.ts`, `src/features/timer/DDayTracker.tsx`, `src/utils/focusAnalytics.ts`, `src/utils/behavioral.ts`, `src/sync/merge.ts`, `worker/sync.ts` — upgrade single `dDayGoal` to `dDayGoals: DDayGoal[]` (with backward-compatible migration of legacy single-goal records), allow `targetStudyHours === 0` for date-only countdown milestones (omitting study-hour progress bar and `h/day` pace), and sync each goal per ID via `entityType: 'dday'`.
  6. **Manual Day-Audit Logging (Sleep, Gym & Other):** `[NEW]` `src/features/timer/ManualLogModal.tsx`, `[MODIFY]` `src/types/domain.ts`, `src/utils/date.ts`, `src/store/useAppStore.ts`, `src/utils/score.ts`, `src/utils/behavioral.ts`, `src/utils/focusAnalytics.ts`, `src/features/timer/FocusAnalytics.tsx`, `src/sync/merge.ts` — add Manual Log modal supporting Study subjects and non-study Day-Audit presets (`Sleep`, `Gym`, `Other` custom label/color) with start/end date-time validation (including overnight ranges split at 5:00 AM), strictly excluding non-study activities from Ring 1, Focus Goal, D-Day hours, and Study Streaks while displaying all blocks together on the 5:00 AM–5:00 AM Day Audit Timeline & breakdown.
  7. **Verification:** `[MODIFY]` `src/features/timer/__tests__/TimerTab.test.tsx`, `src/utils/__tests__/focusAnalytics.test.ts`, `src/utils/__tests__/score.test.ts`, `src/utils/__tests__/behavioral.test.ts`, `src/store/__tests__/useAppStore.test.ts`, `src/sync/__tests__/merge.test.ts`, `worker/__tests__/syncWorker.test.ts`, `src/__tests__/App.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx` (8 macOS/Windows/iOS/Android Portrait & Landscape profiles) + `npx tsc --noEmit`, `npx vitest run`, and `npm run build`.

### Phase 4 (Complete): To-Do List, Multi-Day Auto-Split & Calendar / `.ics` Integration (Tab 2)
- **Goal:** Implement Today's Tasks (5:00 AM boundary) with priority tags feeding Ring 2, One-Time & Multi-Day tasks with *"Split Evenly Across Days"*, collapsible Monthly/Weekly Calendar view (task loads, spans, deadlines, D-Day), and one-click RFC 5545 `.ics` export — with all tasks and plans scoped strictly per active user (`userId`) and stamped (`updatedAt` / `deletedAt`) for low-traffic cross-device delta sync.
- **Web Dev Concepts:** Relational client state (`MultiDayTaskPlan` + daily `TodoTask` slices), remainder-balanced integer division, CSS Grid calendar layouts, client-side `Blob` download + `.ics` spec, and per-task sync dirty marking without per-click network calls.
- **Files:**
  - `[NEW]` `src/utils/taskSplit.ts`, `src/utils/icsExport.ts`, `src/utils/__tests__/taskSplit.test.ts`, `src/utils/__tests__/icsExport.test.ts`
  - `[NEW]` `src/features/todo/TodoTab.tsx`, `TaskComposerModal.tsx`, `CalendarView.tsx`, `src/features/todo/__tests__/TodoTab.test.tsx`
  - `[MODIFY]` `src/store/useAppStore.ts`, `src/sync/merge.ts`, `src/App.tsx`, `src/store/__tests__/useAppStore.test.ts`, `src/sync/__tests__/merge.test.ts`, `worker/__tests__/syncWorker.test.ts`, `src/__tests__/crossPlatformLayout.test.tsx`

### Phase 5 (Complete): Daily Habits, Streak Engine & 5-Step Consistency Heatmap (Tab 3)
- **Goal:** Implement Daily Habits checklist (one-tap checkboxes, custom icons/colors) feeding Ring 3, Current & Best Streak engine (5:00 AM boundary aware), and a GitHub/HabitKit-style 5-step intensity consistency heatmap — scoped strictly per active user (`userId`) with per-date check-in merge timestamps so concurrent habit check-ins on phone and desktop merge seamlessly without overwriting each other.
- **Web Dev Concepts:** Time-series streak calculation (avoiding morning false-zero resets), 5-step discrete intensity mapping (`0%` to `100%`), memoized grid aggregation, touch/hover heatmap tooltips, and per-date map CRDT/LWW merging across devices.
- **Files:**
  - `[NEW]` `src/utils/habitStats.ts`, `src/utils/__tests__/habitStats.test.ts`
  - `[NEW]` `src/features/habits/HabitsTab.tsx`, `ConsistencyHeatmap.tsx`, `HabitComposerModal.tsx`, `habitOptions.ts`, `src/features/habits/__tests__/HabitsTab.test.tsx`
  - `[MODIFY]` `src/store/useAppStore.ts` (`updateHabit`, `deleteHabit`, defensive habit normalization), `src/sync/merge.ts` (sorted deterministic `completedDateUpdatedAt` merge across devices), `worker/sync.ts` (authoritative stale-push convergence), `src/App.tsx`, `src/store/__tests__/useAppStore.test.ts`, `src/sync/__tests__/merge.test.ts`, `worker/__tests__/syncWorker.test.ts`, `src/__tests__/crossPlatformLayout.test.tsx`

### Phase 6 (Complete): Modular Sub-Apps Architecture, Landscape Optimization & Full PWA Audit
- **Goal:** Implement `src/subapps/registry.ts` plugin registry, 9-dot App Launcher (`Cmd/Ctrl + K`), responsive Drawer (desktop) / Bottom Sheet (mobile) overlay keeping active timers uninterrupted, starter sub-apps (Ambient Focus Audio + User-Scoped JSON Backup/Sync Diagnostics), **Landscape Optimization** across all 3 tabs + Header user/sync pill + Full-Screen Timer (handling short viewports, left/right notched safe areas `env(safe-area-inset-left/right)`, and split two-column layouts on mobile/tablet landscape), and full offline/cross-platform PWA audit.
- **Web Dev Concepts:** Plugin/registry architecture, `React.lazy` & `Suspense` code splitting, global keyboard shortcuts & accessible modals, Web Audio noise synthesis, responsive `orientation: landscape` & short-viewport (`max-height`) CSS/Tailwind layouts + safe-area insets, Lighthouse PWA & offline verification.
- **Files:**
  - `[NEW]` `src/subapps/types.ts`, `src/subapps/registry.ts`, `src/components/SubAppHost/AppLauncherPopover.tsx`, `src/components/SubAppHost/SubAppDrawer.tsx`
  - `[NEW]` `src/subapps/ambient-audio/ambientAudioEngine.ts`, `AmbientAudioSubApp.tsx`, `src/subapps/backup-sync/backupUtils.ts`, `BackupSyncSubApp.tsx` (user-scoped backup export/import + sync diagnostics/conflict inspector)
  - `[NEW]` `src/subapps/__tests__/registry.test.ts`, `src/subapps/ambient-audio/__tests__/ambientAudio.test.tsx`, `src/subapps/backup-sync/__tests__/backupSync.test.tsx`, `src/components/SubAppHost/__tests__/SubAppHost.test.tsx`, `src/__tests__/pwaAudit.test.ts`
  - `[MODIFY]` `src/App.tsx`, `src/components/Header/AppHeader.tsx`, `src/components/Header/AccountSyncModal.tsx`, `src/components/ModalDialog.tsx`, `src/features/timer/TimerTab.tsx`, `FullScreenClock.tsx`, `src/features/todo/TodoTab.tsx`, `CalendarView.tsx`, `src/features/habits/HabitsTab.tsx`, `ConsistencyHeatmap.tsx`, `src/store/useAppStore.ts`, `vite.config.ts` (`orientation: 'any'`, `id: '/'`, Rollup/Rolldown vendor chunking), `src/__tests__/App.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`

### Phase 7 (7A–7H): UX Overhaul, Reminders, Google Calendar OAuth Sync & UI Bug Fixes

Per the user's learning cadence, each sub-phase (`7A` through `7H`) requires a *"what is implemented / what is going to be implemented"* explanation and explicit user go-ahead before coding begins.

**Cross-Phase UI Design Priority (`Symbol > Student Language > Developer Language`):** Applied throughout the entire app in **7A** and enforced on every subsequent phase (`7B–7H` and beyond) — lead with clear icons/symbols/badges/color cues, use natural student copy where text is needed, and eliminate internal developer jargon (`PWA`, `IndexedDB`, `IDB`, `SW`, `Cache API`, `CSS`, `Wake Lock`, `tombstones`, `dirty`, `delta queue`, `CRDT`, `LWW`, `rev #`, `payload`, `JSON`, `localStorage`, `.ics`, `logical study day`, `rollover`, `Ring 1/2/3`, `Day-Audit`, `slices`, `rebalance`, `Web Audio API`, `Scope ID`, `sub-app`, `zero-item rule`, `overdrive`, and redundant `5:00 AM` reminders since the user already knows the day resets at 5 AM).

#### Phase 7A (Complete): Manual Theme Switcher & Exhaustive Symbol-First / Student-Language UI Overhaul
- **Goal:** Add manual `Light / Dark / System` theme switching (`@custom-variant dark` + icon-led toggle) and apply **`Symbol > Student Language > Developer Language`** exhaustively across the entire UI (replacing every developer, storage, sync, and internal product term — not just the initial examples). *(Note: Do **not** add a customizable day-reset hour setting — keep the fixed `5:00 AM` rollover.)*
- **Audit Scope — All Jargon Categories Identified for Replacement:**
  1. **Header, Account & Sync (`AppHeader`, `AccountSyncModal`, `syncEngine`):** Remove `PWA` badge, `5:00 AM Day ·`, `5:00 AM rollover`, `IndexedDB`, `low-traffic delta sync`, `rev #...`, `re-authentication`, `Isolated Local Profile`, `local workspace`, `Sync cooldown`, `X sent, Y received`, `Authentication request failed`, `zero-item rule`, and `45% weight` jargon; replace with status icons, plain `"Saved offline on this device"`, `"This Device Only"` / `"Cloud Account"`, `"Synced"`, and `"Score = 45% Focus + 35% To-Do + 20% Habits (max 100% each)"`.
  2. **Rings, Timer, Subjects & Goals (`score.ts`, `TimerTab`, `FullScreenClock`, `SubjectManager`, `DDayTracker`, `BehavioralCompanion`, `behavioral.ts`):** Replace `Ring 1/2/3`, `Ring 1 closed!`, `Timer Workspace`, `Study Day:`, `CSS Full-Screen`, `Wake Lock Standby`, `Screen Awake`, `Overdrive Mode`, `Gentle Pace Nudge`, `resets at 5:00 AM`, `logical study day`, `cumulative study targets`, `Date Milestone`, and `5:00 AM rollover` reminders with icons + `"Daily Focus Goal"`, `"Focus"`, `"Full-Screen"`, `"Screen On"`, `"Auto-Sleep Off"`, `"Bonus Focus"`, `"Pace Check"`, `"Countdown Goals"`, `"Primary Goal"`, `"Date Only"`.
  3. **24-Hour Activity & Analytics (`FocusAnalytics`, `ManualLogModal`):** Replace `Day-Audit` / `Audit` / `Analytics / Day Audit`, `5:00 AM – 5:00 AM Day Audit timeline`, `Day-Audit blocks`, `Manual Log & Day Audit`, `[Day Audit]`, `Logical day`, `blocks`, and `Crosses 5:00 AM — splits cleanly` with icons + `"Analytics"`, `"Daily Breakdown"`, `"24h Timeline"`, `"Log Time"`, `"Other Activity"`, `"Entries"`, and `"Spans 2 days"`.
  4. **To-Do, Multi-Day Plans & Calendar (`TodoTab`, `TaskComposerModal`, `CalendarView`, `taskSplit.ts`):** Replace `To-Do Workspace`, `Ring 2`, `Feeds Ring 2`, `Export .ics`, `Day .ics`, `Multi-Day Split` / `slices` / `rebalance`, `Multi-day span`, `Today (5a)`, `Study Today`, `logical study day`, `Total Units`, `Unit Label`, `Time (optional, for .ics)`, and `24-hour time (HH:mm)` with icons + `"To-Do"`, `"Tasks"`, `"Export Calendar"`, `"Export Day"`, `"Multi-Day Plan"`, `"Split by day"`, `"parts"` / `"days"`, `"Today"`, `"Goal Amount"`, `"Unit"`, `"Reminder / Time (optional)"`.
  5. **Habits & Heatmap (`HabitsTab`, `HabitComposerModal`, `ConsistencyHeatmap`):** Replace `Habits Workspace`, `Ring 3`, `Feeds Ring 3`, `5-Step Heatmap`, `5-step consistency scale (0% – 100%)`, `Step 0..4`, `Due before 5 AM`, `Locked in today`, `resets at 5:00 AM`, `5:00 AM logical day` with icons + `"Habits"`, `"Habit Grid"`, `"Less [swatches] More"`, `"Do today"`, `"Done today"`, `"One-tap daily check-in"`.
  6. **Tools, Focus Sounds & Backup (`registry.ts`, `AppLauncherPopover`, `SubAppDrawer`, `AmbientAudioSubApp`, `ambientAudioEngine.ts`, `BackupSyncSubApp`):** Replace `Sub-Apps Launcher`, `Modular tools`, `sub-app`, `100% Offline Web Audio`, `Synthesized Soundscapes`, `Play Soundscape`, `Master Volume`, `Alpha Drone`, `136Hz + 140Hz harmonic hum`, `Web Audio API`, `User-Scoped Isolation`, `Scope ID`, `JSON Backup & Restore`, `Copy JSON` / `Export JSON` / `.json` / `JSON payload`, `tombstones`, `Sync Diagnostics & Offline Health`, `Flush Mirrors`, `Rev #`, `0 cloud traffic`, `Conflict / Delta Queue`, `LWW timestamps + per-date habit CRDT merge`, `IndexedDB`, `SW Ready`, `Cache API`, `IDB:`, `DIRTY`, `TOMBSTONE` with symbols + `"More Tools"`, `"Focus Sounds"`, `"Works Offline"`, `"Play"`, `"Volume"`, `"Focus Hum"`, `"Backup & Data"`, `"Download Backup"`, `"Copy Backup"`, `"Sync & Device Status"`, `"Save to Device Now"`, `"Pending Sync Changes"`, and `"Offline Storage: Ready"` (hiding any raw diagnostic IDs behind an optional `"Technical Details"` toggle if kept at all).
- **Files:** `[NEW]` `src/utils/theme.ts`, `src/hooks/useThemeSync.ts`, `[MODIFY]` `src/index.css`, `index.html`, `src/types/domain.ts`, `src/sync/types.ts`, `src/store/useAppStore.ts`, `src/sync/merge.ts`, `worker/sync.ts`, `src/App.tsx`, and UI components/string utilities across `src/components/`, `src/features/`, `src/subapps/`, `src/utils/`, and `src/sync/`.

#### Phase 7B (Complete): Single-Row Header, Activity Rings Popover Fixes, Slim Tab Tops & Launcher Relocation (Option 1A)
- **Goal:** Prevent narrow-screen sticky header wrapping (`320px–360px`), place the compact icon-first Theme toggle + Account button in the single-row header, switch the Activity Rings popover to click/tap-only (removing hover flicker), enforce portrait + landscape `max-h` scrolling so the popover never clips, collapse oversized tab intro cards into single compact symbol-led rows, remove the standalone 9-dot/`⌘K` header launcher, and move **Backup & Data** plus a compact **"More Tools"** section (for future `src/subapps/registry.ts` tools) inside `AccountSyncModal` using `Symbol > Student Language > Developer Language`.
- **Files:** `[MODIFY]` `src/components/Header/AppHeader.tsx`, `AccountSyncModal.tsx`, `src/features/timer/TimerTab.tsx`, `src/features/todo/TodoTab.tsx`, `src/features/habits/HabitsTab.tsx`, `[DELETE]` `src/components/SubAppHost/AppLauncherPopover.tsx` (retaining `SubAppDrawer` for opening `"Backup & Data"` and `"More Tools"`).

#### Phase 7C (Complete): Timer & Subjects Polish — Inline Focus Sounds, Scrollable Subject Bar, `44×44px` Row Actions & Discard Safety
- **Goal:** Move Focus Sounds directly onto `TimerTab` as an icon-first Headphones toggle, de-duplicate wrapping subject pills into a single-row horizontal scrollable strip, protect `Discard` (elapsed `>= 10s`) with inline confirmation + Undo toast on both `TimerTab` and `FullScreenClock`, and move subject secondary actions into a `44×44px` `⋯` menu with Delete confirmation.
- **Files:** `[NEW]` `src/features/timer/TimerTransportControls.tsx`, `[MODIFY]` `src/hooks/useTimestampTimer.ts`, `src/features/timer/TimerTab.tsx`, `src/features/timer/FullScreenClock.tsx`, `src/features/timer/SubjectManager.tsx`.

#### Phase 7D (Complete): Task Due-Time Reminders, Browser/SW Notifications, In-App Alarms & Calendar Alarms
- **Goal:** Replace optional task time with working due-time reminders (`reminderMinutesBefore`) firing deduplicated in-app alert banners + chime alerts + Browser/Service Worker notifications and calendar file alarms (`.ics` `VALARM` under the hood, student-friendly UI labels).
- **Files:** `[NEW]` `src/utils/reminders.ts`, `src/hooks/useReminderScheduler.ts`, `[MODIFY]` `src/types/domain.ts`, `src/utils/taskSplit.ts`, `src/store/useAppStore.ts`, `src/sync/merge.ts`, `worker/sync.ts`, `src/subapps/backup-sync/backupUtils.ts`, `src/features/todo/TaskComposerModal.tsx`, `src/features/todo/TodoTab.tsx`, `src/App.tsx`, `src/utils/icsExport.ts`.

#### Phase 7E (Complete): Scheduled Calendar Events (`CalendarEvent`), Google Cloud OAuth 2.0 Two-Way Sync & Calendar Import/Export
- **Goal:** Support timed classes, exams, and club meetings (`CalendarEvent` synced per user via D1, isolated from To-Do Ring task counts), **two-way Google Calendar sync via Google Cloud OAuth 2.0** (Cloudflare Worker `/api/google-calendar/*` + encrypted refresh tokens & incremental `sync_token` in D1), and calendar file Import/Export (**Export Calendar** / **Import Calendar** labels in UI).
- **Files:** `[NEW]` `migrations/0002_calendar_events_and_google_oauth.sql`, `worker/googleCalendar.ts`, `worker/__tests__/googleCalendarWorker.test.ts`, `src/utils/calendarEvents.ts`, `src/features/todo/EventComposerModal.tsx`, `src/utils/icsImport.ts`, `src/utils/__tests__/icsImport.test.ts`, `[MODIFY]` `worker/types.ts`, `worker/index.ts`, `worker/sync.ts`, `src/types/domain.ts`, `src/sync/types.ts`, `src/sync/merge.ts`, `src/sync/apiClient.ts`, `src/store/useAppStore.ts`, `src/subapps/backup-sync/backupUtils.ts`, `src/subapps/backup-sync/BackupSyncSubApp.tsx`, `src/utils/icsExport.ts`, `src/features/todo/CalendarView.tsx`, `src/features/todo/TodoTab.tsx`, `src/components/Header/AccountSyncModal.tsx`.

#### Phase 7F (Complete): Readable Dot Calendar Grid, Upcoming 7-Day Schedule & `44×44px` Task Rows
- **Goal:** Replace cluttered `0/3` badges in narrow 7-column mobile cells with clean symbol/dot indicators, render an **"Upcoming This Week"** + selected-day schedule & tasks list directly underneath the calendar grid, and upgrade task checkboxes/buttons to `>= 44×44px` touch targets with confirmation on Multi-Day plan deletion.
- **Files:** `[MODIFY]` `src/features/todo/CalendarView.tsx`, `src/features/todo/TodoTab.tsx`, `src/features/todo/__tests__/TodoTab.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`.

#### Phase 7G (Complete): Habits `⋯` Safety Menu, Touch-Friendly Habit Grid & Bug Fixes
- **Goal:** Prevent overlapping month labels in `ConsistencyHeatmap` (`habitStats.ts` spacing + `whitespace-nowrap`), lock the Day Inspector strictly to the clicked date (eliminating hover jumps), enlarge mobile habit grid squares (`20px+` auto-scrolled to latest week) + add Day Inspector date steppers, and move Habit Edit/Archive/Delete into a `44×44px` `⋯` menu with Delete confirmation.
- **Files:** `[MODIFY]` `src/utils/habitStats.ts`, `src/features/habits/ConsistencyHeatmap.tsx`, `src/features/habits/HabitsTab.tsx`, `src/utils/__tests__/habitStats.test.ts`, `src/features/habits/__tests__/HabitsTab.test.tsx`, `src/__tests__/crossPlatformLayout.test.tsx`.

#### Phase 7H (Complete): Cross-Platform Matrix Tests, Full Audit & Shared Memory Sync
- **Goal:** Update and add unit, worker/OAuth, feature, and 8-profile (`macOS`, `Windows`, `iOS`, `Android` × `Portrait`, `Landscape` × `Light`/`Dark`) tests, audit all UI copy against **`Symbol > Student Language > Developer Language`**, run full `tsc`, `vitest`, and `vite build`, and update `AGENT.md`, `PLAN.md`, and `PROGRESS.md`.
- **Files:** `[MODIFY]` `src/subapps/ambient-audio/ambientAudioEngine.ts`, `src/subapps/backup-sync/backupUtils.ts`, `src/subapps/backup-sync/BackupSyncSubApp.tsx`, `src/subapps/backup-sync/__tests__/backupSync.test.tsx`, `src/__tests__/pwaAudit.test.ts`, `src/__tests__/crossPlatformLayout.test.tsx`, `AGENT.md`, `PLAN.md`, `PROGRESS.md`.

---

## 5. Verification Plan
- **Automated Tests (Vitest), Typecheck & Build:** Run `export PATH="/opt/homebrew/bin:$PATH" && npx tsc --noEmit && npx vitest run && npm run build` after every phase.
- **Per-Phase Cross-Platform Portrait & Landscape Tests:** After every phase, add/update automated tests covering **macOS, Windows, iOS, and Android** in **both Portrait and Landscape** layouts (verifying safe-area insets, short-viewport landscape rules, light/dark `prefers-color-scheme` support, and phase UI interactions across all 8 profiles in `src/__tests__/crossPlatformLayout.test.tsx` or feature tests).
- **Manual Cross-Platform PWA Verification:**
  - Install via iOS Safari (`Add to Home Screen`) and Chrome (`Install App`) using live Cloudflare HTTPS URL.
  - Verify strict 3-tab + 3-ring layout with safe-area padding (portrait & **Landscape Optimization** on mobile/tablet) on macOS, Windows, iOS, and Android, plus light/dark OS theme adaptation.
  - Verify multi-user data isolation (switching between 2 users keeps subjects, sessions, timers, tasks, and habits 100% separate), webpage close/reopen retention, periodic background sync (zero-byte/minimal traffic when unchanged), manual **Sync Now**, and cross-device consistency.
  - Test Airplane Mode offline reload, background timer wall-clock accuracy, Screen Wake Lock in full-screen, cross-tab Ring/Score updates, and uninterrupted background timer while opening Sub-Apps.
