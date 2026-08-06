import type { HTMLAttributes, ReactElement } from 'react';
import { cn } from '@/lib/utils';

/** Loading placeholder block — pulse is gated behind prefers-reduced-motion in index.css. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactElement {
  return <div className={cn('animate-pulse rounded-lg bg-muted', className)} {...props} />;
}
