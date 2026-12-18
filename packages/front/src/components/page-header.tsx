import type { ReactNode } from 'react';
import { EllipsisIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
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

/**
 * The "…" button beside a page's one primary action. Everything that isn't the main thing to do on the page
 * goes in here (audit, rule 1), so the header shows one clear choice.
 */
export function PageMenu({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label={label ?? 'More'} className="bg-card">
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
