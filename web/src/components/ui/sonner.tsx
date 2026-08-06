import type { ReactElement } from 'react';
import { Toaster as SonnerToaster } from 'sonner';
import { useTheme } from '@/components/theme/theme-provider';

/** App-wide toast host (§5.6) — bottom-right, popover surface, semantic accent handled by sonner's rich colors. */
export function Toaster(): ReactElement {
  const { resolved } = useTheme();
  return (
    <SonnerToaster
      position="bottom-right"
      theme={resolved}
      richColors
      closeButton
      toastOptions={{
        style: {
          background: 'hsl(var(--popover))',
          border: '1px solid hsl(var(--border))',
          color: 'hsl(var(--popover-foreground))',
        },
        classNames: {
          description: 'font-mono text-xs',
        },
      }}
    />
  );
}
