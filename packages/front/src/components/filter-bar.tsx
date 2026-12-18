import { SearchIcon, SlidersHorizontalIcon, XIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { useI18n } from '../i18n';

/**
 * Search box plus filters. On a computer the filters sit in one row beside the search; on a phone they fold
 * into a "Filters" button that opens a sheet, with the number of filters in use on it.
 */
export function FilterBar({
  search,
  onSearch,
  placeholder,
  active = 0,
  onClear,
  children,
  extra,
  sort,
  className,
}: {
  /** The search text as the page holds it. Leave out for a bar with filters only. */
  search?: string;
  onSearch?: (q: string) => void;
  placeholder?: string;
  /** How many filters are in use, shown on the phone button and enabling "Clear". */
  active?: number;
  onClear?: () => void;
  children?: ReactNode;
  /** Controls that always stay in the row, also on phones (for example a sort order). */
  extra?: ReactNode;
  /** The sort order: in the row on a computer, inside the filters sheet on a phone so the row never gets cut. */
  sort?: ReactNode;
  className?: string;
}) {
  const { tx } = useI18n();
  const mobile = useIsMobile();
  const [text, setText] = useState(search ?? '');
  const [open, setOpen] = useState(false);
  useEffect(() => setText(search ?? ''), [search]);
  // Search as the person types, after a short pause.
  useEffect(() => {
    if (!onSearch || text === (search ?? '')) return;
    const t = setTimeout(() => onSearch(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const box = onSearch && (
    <div className={cn('relative min-w-0', mobile ? 'basis-full' : 'max-w-sm min-w-56 flex-[1_1_14rem]')}>
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={text}
        placeholder={placeholder ?? tx('Search', 'Buscar')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onSearch(text.trim())}
        className="bg-card pl-8"
      />
    </div>
  );
  const clear = onClear && active > 0 && (
    <Button variant="ghost" size="sm" onClick={onClear} className="text-muted-foreground">
      <XIcon />
      {tx('Clear', 'Quitar filtros')}
    </Button>
  );
  if (!children) {
    return <div className={cn('mb-4 flex items-center gap-2', className)}>{box}{sort}{extra}</div>;
  }
  if (mobile) {
    return (
      <div className={cn('mb-4 flex flex-wrap items-center gap-2', className)}>
        {box}
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" className="shrink-0 bg-card">
              <SlidersHorizontalIcon />
              {tx('Filters', 'Filtros')}
              {active > 0 && <Badge className="ml-0.5 h-5 min-w-5 rounded-full px-1 tabular-nums">{active}</Badge>}
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85dvh] rounded-t-xl">
            <SheetHeader>
              <SheetTitle>{tx('Filters', 'Filtros')}</SheetTitle>
              <SheetDescription className="sr-only">{tx('Narrow down the list', 'Acota la lista')}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-3 overflow-y-auto px-4 [&>*]:w-full [&_[data-slot=select-trigger]]:w-full">
              {sort && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium">{tx('Sort by', 'Ordenar por')}</span>
                  {sort}
                </div>
              )}
              {children}
            </div>
            <SheetFooter className="flex-row gap-2">
              {onClear && (
                <Button variant="outline" className="flex-1" disabled={!active} onClick={onClear}>
                  {tx('Clear', 'Quitar filtros')}
                </Button>
              )}
              <Button className="flex-1" onClick={() => setOpen(false)}>
                {tx('Show results', 'Ver resultados')}
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>
        <div className="flex min-w-0 flex-1 justify-end gap-2">{extra}</div>
      </div>
    );
  }
  // One row on a computer too: search, then every filter behind one "Filters" button, then sort (audit, rule 2).
  return (
    <div className={cn('mb-4 flex flex-wrap items-center gap-2', className)}>
      {box}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className={cn('shrink-0 bg-card', active > 0 && 'border-brand')}>
            <SlidersHorizontalIcon />
            {tx('Filters', 'Filtros')}
            {active > 0 && <Badge className="ml-0.5 h-5 min-w-5 rounded-full px-1 tabular-nums">{active}</Badge>}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 p-3">
          <div className="flex flex-col gap-2 [&_[data-slot=select-trigger]]:w-full [&>*]:w-full [&>button]:justify-start">{children}</div>
          {onClear && active > 0 && (
            <div className="mt-3 flex justify-end border-t pt-2">
              <Button variant="ghost" size="sm" onClick={onClear} className="text-muted-foreground">
                <XIcon />
                {tx('Clear', 'Quitar filtros')}
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
      {clear}
      {(sort || extra) && <div className="ml-auto flex items-center gap-2">{sort}{extra}</div>}
    </div>
  );
}

/** A yes/no filter drawn as a small toggle chip. */
export function FilterChip({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={checked}
      onClick={() => onChange(!checked)}
      className={cn('bg-card font-normal', checked && 'border-brand bg-accent text-accent-foreground')}
    >
      {children}
    </Button>
  );
}
