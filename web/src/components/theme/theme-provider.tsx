import { createContext, useCallback, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import {
  readThemePreference,
  resolveTheme,
  writeThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from '@/lib/theme-storage';

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const LIGHT_QUERY = '(prefers-color-scheme: light)';

function prefersLight(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(LIGHT_QUERY).matches;
}

/**
 * Theme state: `:root` is dark by design (docs/design-guidelines.md); light
 * mode toggles the `.light` class on <html>. First paint is handled by the
 * inline script in index.html — this provider takes over from there.
 */
export function ThemeProvider({ children }: { children: ReactNode }): ReactElement {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => readThemePreference(window.localStorage));
  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme(readThemePreference(window.localStorage), prefersLight()));

  // Apply the resolved theme to <html> whenever it changes.
  useEffect(() => {
    document.documentElement.classList.toggle('light', resolved === 'light');
  }, [resolved]);

  // While on `system`, follow OS theme changes live.
  useEffect(() => {
    if (preference !== 'system') return;
    const media = window.matchMedia(LIGHT_QUERY);
    const onChange = (e: MediaQueryListEvent): void => setResolved(e.matches ? 'light' : 'dark');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    setResolved(resolveTheme(next, prefersLight()));
    writeThemePreference(window.localStorage, next);
  }, []);

  return <ThemeContext.Provider value={{ preference, resolved, setPreference }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
