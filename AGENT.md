# AGENT.md — UProSC Working Memory & Guidelines

Read `AGENT.md`, `PLAN.md`, and `PROGRESS.md` at the start of every new conversation before proposing or executing changes.

---

## 1. Project Identity & Stack
- **Project:** **UProSC** — Offline-first, cross-platform Productivity & Study PWA combining **YPT** study tracking, **Apple Health** activity rings, **HabitKit** consistency heatmaps, and **Duolingo** behavioral reinforcement.
- **Target Platforms:** iOS Safari (Add to Home Screen), Android Chrome (PWA), macOS, and Windows.
- **Tech Stack:** React + TypeScript + Vite + Tailwind CSS + Zustand + IndexedDB (`idb-keyval`) + `vite-plugin-pwa` + Lucide icons + Vitest.

---

## 2. Mandatory Pedagogical Cadence (User Learning Mode)
The user is learning web development simultaneously while building UProSC. Follow this rule strictly on **every phase**:
1. **Before writing code for any phase**, explain clearly:
   - **What is currently implemented** (which files exist and how the moving parts work together).
   - **What is going to be implemented** in the upcoming phase (files, architecture, and web development concepts covered).
2. **Pause and wait for the user's explicit go-ahead** before implementing that phase.
3. Keep explanations clear, practical, and tied directly to the code being built.
4. **End-of-Phase Checklist:** After `npx tsc --noEmit`, `npx vitest run`, and `npm run build` pass and `PROGRESS.md` (and `PLAN.md` if any design changed) is updated, commit locally and run `git push origin main`. *(Note: `git push` requires network access outside the terminal sandbox, so prompt the user once for approval unless they run `git push origin main` themselves.)*

---

## 3. Non-Negotiable Architecture & Product Rules
1. **Strict 3-Tab Layout:** Navigation must strictly contain **3 primary tabs** (`Timer`, `To-Do`, `Habits`) plus a persistent **3-Ring Header**. Never add extra tabs to the main navigation bar.
2. **Modular Tools & Zero Header Clutter (Option 1A):**
   - Keep the sticky header strictly single-row (`Logo`, `3-Ring Summary`, `Theme Toggle`, `Account / Menu`). Do **NOT** re-add a standalone 9-dot header button or `⌘K` search pop-up.
   - **Focus Sounds** (`AmbientAudioSubApp`) lives directly on the **Timer** tab via a Headphones toggle; **Backup & Data** lives inside `AccountSyncModal`; any future modular tools from `src/subapps/registry.ts` appear inside a compact **"More Tools"** section of `AccountSyncModal` and open over the active tab without interrupting a running timer.
3. **5:00 AM Logical Day Rollover (`getLogicalStudyDate`):**
   - Subtract 5 hours (`STUDY_DAY_ROLLOVER_HOUR = 5`) from the timestamp before extracting **local** `YYYY-MM-DD` (never use `.toISOString()` UTC date slicing, which shifts days in non-UTC timezones like IST `+05:30`).
   - Both timer-logged study sessions and manual non-study activity logs crossing 5:00 AM are split cleanly at the boundary into two logical-day records.
   - Apply this rule consistently across Focus Sessions, Daily Activity logs, Today's To-Do tasks, Habits/Streaks/Heatmap, and Study Pace warnings. (Do **not** add a customizable day-reset setting — the user knows the day resets at 5:00 AM.)
4. **Rings & Productivity Score:**
   - **Ring 1 (Focus Time):** `loggedStudyMinutesToday / dailyStudyGoalMinutes` (includes live active session progress; strictly excludes non-study Day-Audit activities such as Sleep, Gym, or Other).
   - **Ring 2 (Tasks):** `completedTasksToday / totalTasksDueToday` (scheduled `CalendarEvent` classes, exams, and meetings remain strictly isolated from Ring 2 counts and Productivity Score).
   - **Ring 3 (Habits):** `completedHabitsToday / totalActiveHabitsToday`.
   - **Zero-Item Rule:** When `totalTasksDueToday === 0` or `totalActiveHabitsToday === 0`, that ring displays `0%` (never `100%`).
   - **Productivity Score (0–100):** `45% Focus + 35% To-Do + 20% Habits` (each ring capped at `100%`). Streak multiplier bonus is currently deferred (keep `score.ts` cleanly structured to allow adding it later).
5. **Timer & Hardware API Accuracy:**
   - Compute elapsed time from wall-clock timestamp deltas (`Date.now() - segmentStartTime + accumulatedMs`), never from `setInterval` tick counts.
   - Persist active timer state to both IndexedDB and `localStorage` so reloads/force-quits never lose running sessions.
   - Full-Screen Mode uses the Screen Wake Lock API (`navigator.wakeLock`) with `visibilitychange` re-acquisition and a CSS `inset-0` full-screen fallback (for iPhone Safari).
6. **Visual Theme:**
   - **System-adaptive + Manual Toggle (`system` / `light` / `dark`)** via Tailwind class-based `.dark` (`@custom-variant dark`), respecting `env(safe-area-inset-*)` for mobile notches/home indicators and landscape short viewports.
7. **Multi-User Isolation & Low-Traffic Sync:**
   - All persisted data (`uprosc-app-state:${userId}`, `uprosc:active-timer-mirror:${userId}`, subjects, sessions, tasks, reminders, calendar events, multi-day plans, habits, D-Day, settings) MUST be strictly isolated per `userId` — switching users must never leak data.
   - Persist locally first (IndexedDB + `localStorage` active-timer mirror + `pagehide`/`visibilitychange` flush) and keep the active user signed in across browser/tab closes so zero data is lost.
   - Sync across devices via **lightweight periodic sync + user-forced "Sync Now"** without excessive traffic: never sync on every timer second or UI tap; use dirty flags, revision/ETag checks (zero payload when unchanged), visibility-gated periodic intervals, and per-entity `updatedAt` / `deletedAt` tombstone deltas.
   - Account switcher & Sync status pill live in the persistent header/popover/modal — never add extra navigation tabs.
8. **UI Copy & Visual Hierarchy (`Symbol > Student Language > Developer Language`):**
   - Apply strictly across the entire app (Phase 7A) and enforce on **all future phases (`7B–7H` and beyond)**:
     1. **Symbols / Visuals first:** Prefer clear icons, colored dots, badges, progress bars/rings, and compact numeric readouts over verbose text labels.
     2. **Student Language second:** When text is required, use natural, plain student wording (`"Export Calendar"`, `"Backup & Data"`, `"Focus Goal"`, `"Daily Breakdown"`, `"Saved on this device"`, `"Works offline"`).
     3. **Developer Language last (avoid in UI):** Never expose internal engineering terms (`PWA`, `IndexedDB`, `IDB`, `SW`, `Cache API`, `CSS`, `Wake Lock`, `tombstones`, `dirty`, `delta queue`, `CRDT`, `LWW`, `rev #`, `payload`, `JSON`, `localStorage`, `.ics`, `logical study day`, `rollover`, `Ring 1/2/3`, `Day-Audit`, `slices`, `rebalance`, `Web Audio API`, `Scope ID`, `sub-app`, `zero-item rule`, `overdrive`) in student-facing UI; keep `5:00 AM` implicit unless a countdown/split edge case genuinely needs a minimal cue.

---

## 4. Environment, Git & Deployment Guardrails
- **Node/npm `PATH`:** Node (`v26.12.0`) and npm (`11.20.0`) are installed via Homebrew at `/opt/homebrew/bin`, which is not on default non-interactive sandbox `PATH`. Always prefix shell commands with `export PATH="/opt/homebrew/bin:$PATH"`.
- **Hosting & Sync Backend Target:** **GitHub + Cloudflare Workers (Static Assets + Worker API `/api/*`, including `/api/auth/*`, `/api/sync*`, and `/api/google-calendar/*` + Cloudflare D1 SQLite via `migrations/0001_multi_user_sync.sql` & `migrations/0002_calendar_events_and_google_oauth.sql`)** — Option 1 confirmed for sync and Day-1 hosting (unlimited static assets + 100k Worker req/day + 5M D1 reads/day free, never sleeps, same-origin; Service Worker + IndexedDB make the app run 100% offline once cached).
- **Git Remote & Account Guardrail:** Do **NOT** reconfigure `origin` or modify GitHub/Cloudflare account settings automatically. Follow the **End-of-Phase Checklist** above (`commit` locally and `git push origin main`, prompting once for sandbox network approval unless the user runs it themselves).
- **Verification & Cross-Platform Testing Discipline:**
  - Run `npx tsc --noEmit`, `npx vitest run`, and `npm run build` after changes and never mark a phase done with failing checks.
  - **After every phase**, add/update tests covering **macOS, Windows, iOS, and Android** in **both Portrait and Landscape** layouts (responsive layout/safe-area/orientation checks plus interactive behavior across all 8 platform × orientation profiles).
