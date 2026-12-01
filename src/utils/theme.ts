import type { ThemePreference } from '../types/domain';

export const THEME_STORAGE_KEY = 'uprosc:theme-preference';
export const LIGHT_THEME_COLOR = '#f8fafc';
export const DARK_THEME_COLOR = '#090d16';

/** Normalizes any untrusted value into `'system' | 'light' | 'dark'`. */
export function normalizeThemePreference(value: unknown): ThemePreference {
  if (value === 'light' || value === 'dark' || value === 'system') {
    return value;
  }
  return 'system';
}

/** Checks OS dark-mode preference safely across browser and test environments. */
export function isSystemDarkMode(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Resolves `'system' | 'light' | 'dark'` to concrete `'light' | 'dark'`. */
export function resolveThemePreference(
  preference: ThemePreference,
): 'light' | 'dark' {
  if (preference === 'light' || preference === 'dark') {
    return preference;
  }
  return isSystemDarkMode() ? 'dark' : 'light';
}

/**
 * Applies `.dark` / `.light` classes, caches the preference for pre-paint script
 * hydration, and updates browser `theme-color` meta tags cleanly.
 */
export function applyThemePreference(
  preference: ThemePreference,
): 'light' | 'dark' {
  const normalized = normalizeThemePreference(preference);
  const resolved = resolveThemePreference(normalized);

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle('dark', resolved === 'dark');
    root.classList.toggle('light', resolved === 'light');
    root.dataset.themePreference = normalized;

    const lightMeta = document.querySelector(
      'meta[name="theme-color"][media="(prefers-color-scheme: light)"]',
    );
    const darkMeta = document.querySelector(
      'meta[name="theme-color"][media="(prefers-color-scheme: dark)"]',
    );
    if (lightMeta) {
      lightMeta.setAttribute(
        'content',
        normalized === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR,
      );
    }
    if (darkMeta) {
      darkMeta.setAttribute(
        'content',
        normalized === 'light' ? LIGHT_THEME_COLOR : DARK_THEME_COLOR,
      );
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage quota or private-browsing errors
  }

  return resolved;
}

/** Subscribes to OS `prefers-color-scheme` updates with Safari fallback. */
export function subscribeToSystemThemeChange(
  onChange: () => void,
): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', onChange);
    return () => mediaQuery.removeEventListener('change', onChange);
  }
  if (typeof mediaQuery.addListener === 'function') {
    mediaQuery.addListener(onChange);
    return () => mediaQuery.removeListener(onChange);
  }
  return () => {};
}
