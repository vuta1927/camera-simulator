import type { ReactElement } from 'react';
import { Outlet } from 'react-router-dom';
import { AppHeader } from '@/components/layout/app-header';

/** App frame: sticky header + centered 1280px content column (§3 spacing). */
export function AppShell(): ReactElement {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppHeader />
      <main className="mx-auto max-w-[1280px] px-4 py-8 md:px-6">
        <Outlet />
      </main>
    </div>
  );
}
