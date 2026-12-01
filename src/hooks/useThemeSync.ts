import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import {
  applyThemePreference,
  normalizeThemePreference,
  subscribeToSystemThemeChange,
} from '../utils/theme';

/**
 * Keeps `document.documentElement` classes, browser theme-color metadata, and OS
 * `prefers-color-scheme` listeners synchronized with the active user's `themePreference`.
 */
export function useThemeSync(): void {
  const themePreference = useAppStore((state) =>
    normalizeThemePreference(state.themePreference),
  );

  useEffect(() => {
    applyThemePreference(themePreference);
    if (themePreference !== 'system') {
      return undefined;
    }
    return subscribeToSystemThemeChange(() => {
      applyThemePreference('system');
    });
  }, [themePreference]);
}
