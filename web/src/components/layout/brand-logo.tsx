import type { ReactElement } from 'react';

/** Camera body + lens + broadcast arcs — inline, currentColor-friendly (docs/design-guidelines.md §4). */
export function BrandLogo({ className, size = 28 }: { className?: string; size?: number }): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role="img"
      aria-label="CamSim logo"
      className={className}
    >
      <rect x="1.5" y="6.5" width="21" height="19" rx="5" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="16" r="4.5" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="16" r="1.5" fill="currentColor" />
      <path d="M26 10.5a8.5 8.5 0 0 1 0 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M23.5 13.5a5 5 0 0 1 0 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
