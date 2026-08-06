import type { ReactElement } from 'react';
import { Moon, Sun, SunMoon } from 'lucide-react';
import { useTheme } from '@/components/theme/theme-provider';
import type { ThemePreference } from '@/lib/theme-storage';

const CYCLE: Record<ThemePreference, ThemePreference> = { system: 'light', light: 'dark', dark: 'system' };

const LABEL: Record<ThemePreference, string> = {
  system: 'Theme: follow system',
  light: 'Theme: light',
  dark: 'Theme: dark',
};

/**
 * 3-state theme control (system → light → dark → system). A single cycling
 * button keeps the header compact; the current state is announced via
 * `aria-label` and shown in the tooltip (title).
 */
export function ThemeToggle(): ReactElement {
  const { preference, setPreference } = useTheme();
  const next = CYCLE[preference];

  return (
    <button
      type="button"
      onClick={() => setPreference(next)}
      aria-label={`${LABEL[preference]} — switch to ${next}`}
      title={LABEL[preference]}
      className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      {preference === 'system' ? <SunMoon className="h-4 w-4" aria-hidden /> : null}
      {preference === 'light' ? <Sun className="h-4 w-4" aria-hidden /> : null}
      {preference === 'dark' ? <Moon className="h-4 w-4" aria-hidden /> : null}
    </button>
  );
}
