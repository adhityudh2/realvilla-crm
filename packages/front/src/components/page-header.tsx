import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Title row of a page: title and a short line on the left, actions on the right (they wrap under on phones). */
export function PageHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="min-w-0">
        <h1 className="m-0">{title}</h1>
        {description != null && <p className="mt-1 mb-0 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-sm:[&>*:last-child]:ml-auto">{actions}</div>}
    </div>
  );
}
