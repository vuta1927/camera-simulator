import { describe, expect, it } from 'vitest';
import { readThemePreference, resolveTheme, THEME_STORAGE_KEY, writeThemePreference } from '@/lib/theme-storage';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

describe('readThemePreference', () => {
  it('absent key -> system', () => {
    expect(readThemePreference(memoryStorage())).toBe('system');
  });

  it('invalid value -> system', () => {
    expect(readThemePreference(memoryStorage({ [THEME_STORAGE_KEY]: 'neon' }))).toBe('system');
  });

  it('round-trips each preference', () => {
    for (const pref of ['light', 'dark', 'system'] as const) {
      const storage = memoryStorage();
      writeThemePreference(storage, pref);
      expect(readThemePreference(storage)).toBe(pref);
    }
  });

  it('a throwing storage does not crash the read (Safari private mode)', () => {
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readThemePreference(throwing)).toBe('system');
    expect(() => writeThemePreference(throwing, 'dark')).not.toThrow();
  });
});

describe('resolveTheme', () => {
  it('system follows the OS preference', () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
  });

  it('an explicit preference ignores the OS', () => {
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
  });
});
