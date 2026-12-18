import { XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/**
 * The bar that appears at the bottom of a list once rows are ticked: how many, what can be done to all of
 * them, and a way to clear the selection. It floats over the list so the actions stay in reach while scrolling.
 */
export function BulkBar({ count, label, clearLabel, onClear, children }: { count: number; label: string; clearLabel: string; onClear: () => void; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 pb-[env(safe-area-inset-bottom)]" role="region" aria-label={label}>
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-xl border bg-popover px-3 py-2 text-popover-foreground shadow-lg">
        <span className="px-1 text-sm font-medium tabular-nums">{label}</span>
        <span className="h-5 w-px bg-border" aria-hidden />
        {children}
        <Button variant="ghost" size="icon" className="size-8" onClick={onClear} aria-label={clearLabel}>
          <XIcon />
        </Button>
      </div>
    </div>
  );
}
