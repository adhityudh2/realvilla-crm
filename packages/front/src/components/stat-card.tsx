import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** One headline figure with its label. With href the whole card opens the list behind the figure. */
export function StatCard({
  label,
  value,
  hint,
  href,
  tone,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  href?: string;
  tone?: 'danger' | 'success' | 'warning';
  className?: string;
}) {
  const body = (
    <>
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <strong
        className={cn(
          'text-2xl font-bold tracking-tight tabular-nums',
          tone === 'danger' && 'text-destructive',
          tone === 'success' && 'text-[var(--success)]',
          tone === 'warning' && 'text-[var(--warning)]',
        )}
      >
        {value}
      </strong>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </>
  );
  const cls = cn('flex flex-col gap-1 rounded-xl border bg-card px-4 py-3.5 text-card-foreground shadow-xs', className);
  return href ? (
    <Link to={href} className={cn(cls, 'no-underline transition-colors hover:border-brand focus-visible:border-brand focus-visible:outline-none')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** A row of StatCards that wraps on small screens. */
export function StatGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]', className)}>{children}</div>;
}
