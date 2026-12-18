import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RowCheck } from '@/components/ui/checkbox';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { ariaSort, SortButton, useSort, type SortState, type SortValue } from './sort';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  align?: 'right';
  /** Hidden on narrower computer screens. */
  hideBelow?: 'lg' | 'xl';
  /**
   * How the column shows on a phone, where each row becomes a card: the title, a badge at the right of the
   * title, a line under it, or nothing. Columns without a value are left out on phones.
   */
  mobile?: 'title' | 'badge' | 'line' | 'meta';
  /**
   * Makes the heading sort the table. Rows held in the browser give the value to sort by; a list paged by the
   * server gives `true` and sorts through DataList's `sort` and `onSort`, by the column's key.
   */
  sort?: ((row: T) => SortValue) | true;
}

/** Ticking rows for bulk actions. Rows that can't be changed by this person can be left out with `canSelect`. */
export interface Selection<T> {
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  canSelect?: (row: T) => boolean;
  /** Read by screen readers for each row's box, e.g. the person's name. */
  rowLabel: (row: T) => string;
  allLabel: string;
}

/**
 * A list of records: a table on a computer, a stack of cards on a phone. Rows with a link open the record when
 * clicked anywhere, not only on the name.
 */
export function DataList<T>({
  rows,
  columns,
  rowKey,
  href,
  onOpen,
  rowClassName,
  footer,
  className,
  selection,
  sort: serverSort,
  onSort: onServerSort,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  href?: (row: T) => string | undefined;
  /** For rows that open a dialog instead of a page. */
  onOpen?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  footer?: ReactNode;
  className?: string;
  selection?: Selection<T>;
  /** For lists the server sorts and pages: the current sort, and what to do when a heading is clicked. */
  sort?: SortState | null;
  onSort?: (key: string) => void;
}) {
  const mobile = useIsMobile();
  const getters = Object.fromEntries(columns.flatMap((c) => (typeof c.sort === 'function' ? [[c.key, c.sort]] : []))) as Record<string, (row: T) => SortValue>;
  const local = useSort(rows, getters);
  const server = !!onServerSort;
  const sort = server ? (serverSort ?? null) : local.sort;
  const onSort = server ? onServerSort! : local.onSort;
  if (!server) rows = local.sorted;
  const sortable = (c: Column<T>) => (server ? c.sort === true : typeof c.sort === 'function');
  const navigate = useNavigate();
  const selectable = selection ? rows.filter((r) => selection.canSelect?.(r) ?? true) : [];
  const allOn = !!selection && selectable.length > 0 && selectable.every((r) => selection.selected.has(rowKey(r)));
  const someOn = !!selection && selectable.some((r) => selection.selected.has(rowKey(r)));
  const toggle = (r: T, on: boolean) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (on) next.add(rowKey(r));
    else next.delete(rowKey(r));
    selection.onChange(next);
  };
  const toggleAll = (on: boolean) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    for (const r of selectable) (on ? next.add(rowKey(r)) : next.delete(rowKey(r)));
    selection.onChange(next);
  };
  const box = (r: T) =>
    selection && (selection.canSelect?.(r) ?? true) ? (
      <RowCheck checked={selection.selected.has(rowKey(r))} onChange={(on) => toggle(r, on)} label={selection.rowLabel(r)} />
    ) : null;
  if (mobile) {
    const title = columns.filter((c) => c.mobile === 'title');
    const badge = columns.filter((c) => c.mobile === 'badge');
    const lines = columns.filter((c) => c.mobile === 'line');
    const meta = columns.filter((c) => c.mobile === 'meta');
    return (
      <div className={cn('overflow-hidden rounded-xl border bg-card', className)}>
        <ul className="divide-y">
          {rows.map((r) => {
            const to = href?.(r);
            const body = (
              <>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 font-semibold [&_a]:text-inherit [&_a]:no-underline">{title.map((c) => <span key={c.key}>{c.cell(r)}</span>)}</div>
                    {badge.length > 0 && <div className="flex shrink-0 flex-wrap justify-end gap-1">{badge.map((c) => <span key={c.key}>{c.cell(r)}</span>)}</div>}
                  </div>
                  {lines.map((c) => {
                    const v = c.cell(r);
                    return v == null || v === '' ? null : <div key={c.key} className="mt-0.5 truncate text-[13px] text-muted-foreground">{v}</div>;
                  })}
                  {meta.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      {meta.map((c) => {
                        const v = c.cell(r);
                        return v == null || v === '' ? null : <span key={c.key}>{v}</span>;
                      })}
                    </div>
                  )}
                </div>
                {(to || onOpen) && <ChevronRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
              </>
            );
            return (
              <li key={rowKey(r)} className={cn(selection && 'flex items-start', rowClassName?.(r))}>
                {selection && <div className="flex w-12 shrink-0 justify-end pt-1.5 pl-1">{box(r)}</div>}
                {to ? (
                  <Link to={to} className={cn('flex min-w-0 flex-1 gap-2 py-3 pr-4 text-inherit no-underline active:bg-muted', selection ? 'pl-3' : 'pl-4')}>
                    {body}
                  </Link>
                ) : onOpen ? (
                  <button type="button" onClick={() => onOpen(r)} className="flex w-full gap-2 px-4 py-3 text-left active:bg-muted">
                    {body}
                  </button>
                ) : (
                  <div className="flex gap-2 px-4 py-3">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
        {footer}
      </div>
    );
  }
  const hide = (c: Column<T>) => (c.hideBelow === 'lg' ? 'hidden lg:table-cell' : c.hideBelow === 'xl' ? 'hidden xl:table-cell' : '');
  return (
    <div className={cn('overflow-hidden rounded-xl border bg-card', className)}>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {selection && (
              <TableHead className="w-14 py-0 pr-0 pl-2">
                <RowCheck checked={allOn ? true : someOn ? 'indeterminate' : false} onChange={toggleAll} label={selection.allLabel} disabled={!selectable.length} />
              </TableHead>
            )}
            {columns.map((c) => (
              <TableHead
                key={c.key}
                aria-sort={sortable(c) ? ariaSort(sort, c.key) : undefined}
                className={cn('h-11 px-3 text-xs font-medium text-muted-foreground first:pl-4 last:pr-4', c.align === 'right' && 'text-right', hide(c), c.className)}
              >
                {sortable(c) && c.header ? <SortButton label={c.header} sortKey={c.key} sort={sort} onSort={onSort} align={c.align} /> : c.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const to = href?.(r);
            return (
              <TableRow
                key={rowKey(r)}
                className={cn((to || onOpen) && 'cursor-pointer', selection?.selected.has(rowKey(r)) && 'bg-muted/60', rowClassName?.(r))}
                tabIndex={onOpen ? 0 : undefined}
                onKeyDown={(e) => onOpen && e.key === 'Enter' && e.target === e.currentTarget && onOpen(r)}
                onClick={(e) => {
                  // Leave clicks on links, buttons and boxes inside the row to them.
                  if ((e.target as HTMLElement).closest('a,button,input,select,label,[role=menuitem]')) return;
                  if (onOpen) return onOpen(r);
                  if (!to) return;
                  if (e.metaKey || e.ctrlKey) window.open(to, '_blank');
                  else navigate(to);
                }}
              >
                {selection && <TableCell className="w-14 py-0 pr-0 pl-2">{box(r)}</TableCell>}
                {columns.map((c) => (
                  <TableCell key={c.key} className={cn('px-3 py-2.5 first:pl-4 last:pr-4', c.align === 'right' && 'text-right tabular-nums', hide(c), c.className)}>
                    {c.cell(r)}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {footer}
    </div>
  );
}

/** Previous / next buttons under a list. */
export function Pager({ page, pages, onPage, label }: { page: number; pages: number; onPage: (p: number) => void; label: (page: number, pages: number) => string }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-2 border-t px-4 py-2.5">
      <Button variant="outline" size="icon" className="size-8" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="‹">
        <ChevronLeftIcon />
      </Button>
      <span className="text-xs text-muted-foreground tabular-nums">{label(page, pages)}</span>
      <Button variant="outline" size="icon" className="size-8" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="›">
        <ChevronRightIcon />
      </Button>
    </div>
  );
}
