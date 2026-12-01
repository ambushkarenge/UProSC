import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyThemePreference,
  DARK_THEME_COLOR,
  LIGHT_THEME_COLOR,
  normalizeThemePreference,
  resolveThemePreference,
  THEME_STORAGE_KEY,
} from '../theme';

describe('theme.ts — Manual Light / Dark / System Theme Switching', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark', 'light');
    delete document.documentElement.dataset.themePreference;
    document.head.innerHTML = `
      <meta name="theme-color" media="(prefers-color-scheme: light)" content="${LIGHT_THEME_COLOR}" />
      <meta name="theme-color" media="(prefers-color-scheme: dark)" content="${DARK_THEME_COLOR}" />
    `;
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  function mockSystemColorScheme(scheme: 'light' | 'dark') {
    window.matchMedia = (query: string) =>
      ({
        matches: query.includes('prefers-color-scheme: dark')
          ? scheme === 'dark'
          : scheme === 'light',
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }

  it('normalizes invalid preferences safely back to system', () => {
    expect(normalizeThemePreference('light')).toBe('light');
    expect(normalizeThemePreference('dark')).toBe('dark');
    expect(normalizeThemePreference('system')).toBe('system');
    expect(normalizeThemePreference('unexpected')).toBe('system');
    expect(normalizeThemePreference(null)).toBe('system');
  });

  it('resolves system preference from OS media query and honors explicit overrides', () => {
    mockSystemColorScheme('dark');
    expect(resolveThemePreference('system')).toBe('dark');
    expect(resolveThemePreference('light')).toBe('light');

    mockSystemColorScheme('light');
    expect(resolveThemePreference('system')).toBe('light');
    expect(resolveThemePreference('dark')).toBe('dark');
  });

  it('toggles root .dark/.light classes, caches preference, and updates theme-color meta tags', () => {
    mockSystemColorScheme('light');

    expect(applyThemePreference('dark')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(
      document
        .querySelector(
          'meta[name="theme-color"][media="(prefers-color-scheme: light)"]',
        )
        ?.getAttribute('content'),
    ).toBe(DARK_THEME_COLOR);

    expect(applyThemePreference('light')).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(
      document
        .querySelector(
          'meta[name="theme-color"][media="(prefers-color-scheme: dark)"]',
        )
        ?.getAttribute('content'),
    ).toBe(LIGHT_THEME_COLOR);

    expect(applyThemePreference('system')).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
  });
});
