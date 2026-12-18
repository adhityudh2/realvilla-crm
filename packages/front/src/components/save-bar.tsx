import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useI18n } from '../i18n';

/**
 * The bar that stays at the bottom of a long page while there are unsaved changes (audit, rule 9): what changed,
 * then Discard and Save, so saving never means scrolling back to the top.
 */
export function SaveBar({
  show,
  onSave,
  onDiscard,
  pending,
  disabled,
  error,
  note,
  saveLabel,
  className,
}: {
  show: boolean;
  onSave: () => void;
  onDiscard?: () => void;
  pending?: boolean;
  disabled?: boolean;
  /** Shown on the bar when saving failed. */
  error?: ReactNode;
  /** A second line, such as what saving also does. */
  note?: ReactNode;
  saveLabel?: string;
  className?: string;
}) {
  const { tx } = useI18n();
  if (!show) return null;
  return (
    <div
      role="region"
      aria-label={tx('Unsaved changes', 'Cambios sin guardar')}
      className={cn(
        'sticky bottom-3 z-10 mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-foreground px-4 py-3 text-background shadow-lg',
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="m-0 text-sm font-medium">{tx('You have unsaved changes.', 'Tienes cambios sin guardar.')}</p>
        {note && <p className="m-0 text-xs opacity-75">{note}</p>}
      </div>
      {error && <div className="basis-full text-sm [&_.alert]:m-0 sm:order-none sm:basis-auto">{error}</div>}
      <div className="flex items-center gap-2 max-sm:ml-auto">
        {onDiscard && (
          <Button variant="ghost" size="sm" className="text-background hover:bg-background/10 hover:text-background" onClick={onDiscard}>
            {tx('Discard', 'Descartar')}
          </Button>
        )}
        <Button size="sm" className="bg-brand text-brand-foreground hover:bg-brand/90" disabled={pending || disabled} onClick={onSave}>
          {saveLabel ?? tx('Save', 'Guardar')}
        </Button>
      </div>
    </div>
  );
}
