import type { ReactElement, ReactNode } from 'react';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

/** Centered panel empty state (§5.8): motif icon, card-title, one line, optional CTA. */
export function EmptyState({ icon, title, description, action }: EmptyStateProps): ReactElement {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-card px-6 py-16 text-center">
      <div className="mx-auto flex max-w-[360px] flex-col items-center">
        <div className="text-muted-foreground/60" aria-hidden>
          {icon}
        </div>
        <h2 className="mt-4 font-display text-base font-semibold">{title}</h2>
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">{description}</p>
        {action ? <div className="mt-5">{action}</div> : null}
      </div>
    </div>
  );
}
