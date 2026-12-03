/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(__dirname, '../..');

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

describe('Phase 6 PWA, Offline & Landscape Audit', () => {
  it('declares safe-area viewport, iOS standalone meta tags, and system-adaptive theme colors in index.html', () => {
    const html = readProjectFile('index.html');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="mobile-web-app-capable" content="yes"');
    expect(html).toContain('prefers-color-scheme: light');
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('apple-touch-icon.png');
  });

  it('ships all required PWA icon assets cleanly in public/icons', () => {
    const requiredIcons = [
      'public/icons/icon.svg',
      'public/icons/icon-192.png',
      'public/icons/icon-512.png',
      'public/icons/maskable-icon-512.png',
      'public/icons/apple-touch-icon.png',
    ];
    for (const relPath of requiredIcons) {
      const fullPath = path.join(ROOT_DIR, relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(200);
    }
  });

  it('configures standalone landscape-capable manifest and NetworkOnly /api/ exclusions in vite.config.ts', () => {
    const viteConfig = readProjectFile('vite.config.ts');
    expect(viteConfig).toContain("display: 'standalone'");
    expect(viteConfig).toContain("orientation: 'any'");
    expect(viteConfig).toContain("id: '/'");
    expect(viteConfig).toContain('navigateFallbackDenylist: [/^\\/api\\//]');
    expect(viteConfig).toContain("handler: 'NetworkOnly'");
    expect(viteConfig).toContain('/icons/icon-192.png');
    expect(viteConfig).toContain('/icons/icon-512.png');
    expect(viteConfig).toContain('/icons/maskable-icon-512.png');
  });

  it('routes /api/* to Worker first and serves SPA assets from dist in wrangler.jsonc', () => {
    const wrangler = readProjectFile('wrangler.jsonc');
    expect(wrangler).toContain('"run_worker_first": ["/api/*"]');
    expect(wrangler).toContain('"not_found_handling": "single-page-application"');
    expect(wrangler).toContain('"directory": "./dist"');
  });

  it('enables class-based dark variant, OS-adaptive color-scheme, and spinnerless number inputs in src/index.css', () => {
    const css = readProjectFile('src/index.css');
    expect(css).toContain('@custom-variant dark');
    expect(css).toContain('color-scheme: light dark');
    expect(css).toContain('input[type="number"]');
  });

  it('ships Phase 7E D1 OAuth/calendar migration, pre-paint theme script, and keeps UI copy free of developer jargon', () => {
    const html = readProjectFile('index.html');
    expect(html).toContain('uprosc:theme-preference');
    expect(
      fs.existsSync(
        path.join(ROOT_DIR, 'migrations/0001_multi_user_sync.sql'),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          ROOT_DIR,
          'migrations/0002_calendar_events_and_google_oauth.sql',
        ),
      ),
    ).toBe(true);

    const uiFilesToAudit = [
      'src/components/Header/AppHeader.tsx',
      'src/components/Header/AccountSyncModal.tsx',
      'src/features/timer/TimerTab.tsx',
      'src/features/timer/FullScreenClock.tsx',
      'src/features/timer/SubjectManager.tsx',
      'src/features/todo/TodoTab.tsx',
      'src/features/todo/CalendarView.tsx',
      'src/features/todo/TaskComposerModal.tsx',
      'src/features/todo/EventComposerModal.tsx',
      'src/features/habits/HabitsTab.tsx',
      'src/features/habits/ConsistencyHeatmap.tsx',
      'src/subapps/backup-sync/BackupSyncSubApp.tsx',
      'src/subapps/ambient-audio/ambientAudioEngine.ts',
    ];
    const forbiddenUserCopy = [
      'Wake Lock',
      'IndexedDB',
      'Cache API',
      'OAuth 2.0',
      'PKCE',
      'VALARM',
      'CRDT',
      'Web Audio',
      'Scope ID',
      'zero-item rule',
    ];

    for (const relPath of uiFilesToAudit) {
      // Strip comments so JSDoc technical notes don't trigger false positives on UI text checks
      const raw = readProjectFile(relPath);
      const codeWithoutComments = raw
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '');
      for (const term of forbiddenUserCopy) {
        expect(codeWithoutComments).not.toContain(term);
      }
    }
  });
});
