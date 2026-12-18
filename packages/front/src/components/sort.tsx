import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useI18n } from '../i18n';

/*
 * Sorting a table by any of its columns: click a heading to sort by it, click again to reverse.
 * useSort sorts rows that are already in the browser; lists paged by the server pass sort and onSort to DataList
 * and send the choice to the server instead.
 */

export type SortDir = 'asc' | 'desc';
export interface SortState {
  key: string;
  dir: SortDir;
}
export type SortValue = string | number | boolean | Date | null | undefined;

const toComparable = (v: SortValue): number | string | null => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return Number.isNaN(v) ? null : v;
  // ISO dates and plain numbers kept as text still sort as dates and numbers.
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) {
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return t;
  }
  if (/^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return v;
};

/** Compares two values; empty ones always go last, whichever way the column is sorted. */
export function compareValues(a: SortValue, b: SortValue, dir: SortDir, locale = 'es'): number {
  const x = toComparable(a);
  const y = toComparable(b);
  if (x === null && y === null) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), locale, { numeric: true, sensitivity: 'base' });
  return dir === 'asc' ? r : -r;
}

/** Sorts rows held in the browser by the column picked in the heading. */
export function useSort<T>(rows: T[], getters: Record<string, (row: T) => SortValue>, initial: SortState | null = null) {
  const { locale } = useI18n();
  const [sort, setSort] = useState<SortState | null>(initial);
  const sorted = useMemo(() => {
    const get = sort ? getters[sort.key] : undefined;
    if (!sort || !get) return rows;
    // A stable sort, so rows that tie keep their order from the server.
    return rows
      .map((r, i) => ({ r, i }))
      .sort((a, b) => compareValues(get(a.r), get(b.r), sort.dir, locale) || a.i - b.i)
      .map((x) => x.r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort, locale]);
  return { sorted, sort, onSort: (key: string) => setSort(nextSort(sort, key)) };
}

/** Clicking a heading: first ascending, then descending, then back to the list's own order. */
export function nextSort(current: SortState | null, key: string, firstDir: SortDir = 'asc'): SortState | null {
  if (!current || current.key !== key) return { key, dir: firstDir };
  if (current.dir === firstDir) return { key, dir: firstDir === 'asc' ? 'desc' : 'asc' };
  return null;
}

/** The clickable part of a column heading. Put it inside the th. */
export function SortButton({ label, sortKey, sort, onSort, align }: { label: ReactNode; sortKey: string; sort: SortState | null; onSort: (key: string) => void; align?: 'right' }) {
  const { tx } = useI18n();
  const on = sort?.key === sortKey;
  const Icon = !on ? ArrowUpDownIcon : sort!.dir === 'asc' ? ArrowUpIcon : ArrowDownIcon;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      title={tx('Sort by this column', 'Ordenar por esta columna')}
      className={cn(
        '-mx-1.5 inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-inherit hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [&_svg]:size-3.5',
        align === 'right' && 'flex-row-reverse',
        on && 'text-foreground',
      )}
    >
      <span>{label}</span>
      <Icon className={cn('shrink-0', !on && 'opacity-40')} />
    </button>
  );
}

/** aria-sort for a th, so screen readers say how the column is sorted. */
export const ariaSort = (sort: SortState | null, key: string): 'ascending' | 'descending' | undefined =>
  sort?.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined;

/** A column sort kept in the address, as `column:asc` or `column:desc`, which is what the server reads too. */
export const parseSortParam = (v: string | null | undefined): SortState | null => {
  const [key, dir] = (v ?? '').split(':');
  return key && (dir === 'asc' || dir === 'desc') ? { key, dir } : null;
};
export const sortParam = (s: SortState | null): string => (s ? `${s.key}:${s.dir}` : '');

/** A sortable heading for the plain tables in reports. */
export function SortTh({ label, sortKey, sort, onSort, className }: { label: ReactNode; sortKey: string; sort: SortState | null; onSort: (key: string) => void; className?: string }) {
  const right = className?.split(' ').includes('num');
  return (
    <th className={className} aria-sort={ariaSort(sort, sortKey)}>
      <SortButton label={label} sortKey={sortKey} sort={sort} onSort={onSort} align={right ? 'right' : undefined} />
    </th>
  );
}
