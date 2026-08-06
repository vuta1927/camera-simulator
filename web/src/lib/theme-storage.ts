/**
 * Pure theme-preference persistence + resolution. Storage is injected (any
 * `Storage`-shaped object) so the module is testable without a DOM, and every
 * access is throw-tolerant (Safari private mode throws on localStorage use).
 * Mirrored by the inline pre-paint script in `web/index.html` — keep the key
 * and resolution rules in sync.
 */

export const THEME_STORAGE_KEY = 'camsim.theme';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system'];

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Invalid/absent/throwing reads all fall back to `system`. */
export function readThemePreference(storage: StorageLike): ThemePreference {
  try {
    const value = storage.getItem(THEME_STORAGE_KEY);
    return PREFERENCES.includes(value as ThemePreference) ? (value as ThemePreference) : 'system';
  } catch {
    return 'system';
  }
}

export function writeThemePreference(storage: StorageLike, preference: ThemePreference): void {
  try {
    storage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Best-effort — an unwritable storage just means the choice doesn't survive a reload.
  }
}

/** An explicit preference wins; `system` follows the OS (`prefersLight`). */
export function resolveTheme(preference: ThemePreference, prefersLight: boolean): ResolvedTheme {
  if (preference === 'system') return prefersLight ? 'light' : 'dark';
  return preference;
}
