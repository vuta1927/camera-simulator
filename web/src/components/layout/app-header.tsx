import { useState, type ReactElement } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { BrandLogo } from '@/components/layout/brand-logo';
import { LiveIndicator } from '@/components/layout/live-indicator';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { StreamFormDialog } from '@/features/streams/stream-form-dialog';

const NAV_ITEMS = [
  { to: '/', label: 'Streams' },
  { to: '/library', label: 'Library' },
] as const;

/** Sticky app header: logo + wordmark, nav, SSE indicator, "+ New Stream" CTA. */
export function AppHeader(): ReactElement {
  const [createOpen, setCreateOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-6 px-4 md:px-6">
        <Link
          to="/"
          className="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <BrandLogo className="text-primary" />
          <span className="flex flex-col leading-none">
            <span className="font-display text-[17px] font-bold tracking-tight">CamSim</span>
            <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-muted-foreground/70">
              rtsp simulator
            </span>
          </span>
        </Link>

        <nav className="flex items-center gap-1" aria-label="Main">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'rounded-md px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  isActive
                    ? 'bg-accent font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-4">
          <ThemeToggle />
          <LiveIndicator />
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            New Stream
          </Button>
        </div>
      </div>
      <StreamFormDialog open={createOpen} onOpenChange={setCreateOpen} />
    </header>
  );
}
