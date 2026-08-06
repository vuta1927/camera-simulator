import { useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/common/empty-state';
import { BrandLogo } from '@/components/layout/brand-logo';
import { StatsRow } from '@/features/streams/stats-row';
import { StreamFormDialog } from '@/features/streams/stream-form-dialog';
import { StreamGrid } from '@/features/streams/stream-grid';
import { useStreams } from '@/hooks/use-streams';
import { useSystemInfo } from '@/hooks/use-system-info';

function DashboardSkeleton(): ReactElement {
  return (
    <>
      <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[88px]" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-[380px]" />
        ))}
      </div>
    </>
  );
}

/** `/` — stats row + stream grid, SSE-live, empty-state CTA opens the create dialog. */
export function DashboardPage(): ReactElement {
  const { streams, isLoading, isError, error } = useStreams();
  const system = useSystemInfo();
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <>
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h1 className="font-display text-[28px] font-bold leading-[34px] tracking-tight">Streams</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Simulated RTSP cameras served from{' '}
            <span className="font-mono text-xs">{system.data?.rtspBase ?? 'rtsp://…'}</span>
          </p>
        </div>
      </div>

      {isLoading ? (
        <DashboardSkeleton />
      ) : isError ? (
        <EmptyState
          icon={<BrandLogo size={48} />}
          title="Could not load streams"
          description={error instanceof Error ? error.message : 'The API is unreachable.'}
        />
      ) : streams.length === 0 ? (
        <EmptyState
          icon={<BrandLogo size={48} />}
          title="No streams yet"
          description="Create your first simulated camera stream."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              New Stream
            </Button>
          }
        />
      ) : (
        <>
          <StatsRow streams={streams} />
          <StreamGrid streams={streams} />
        </>
      )}
      <StreamFormDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}
