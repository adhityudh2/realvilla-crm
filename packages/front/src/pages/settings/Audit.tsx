import { ariaSort, nextSort, SortButton, sortParam, type SortState } from '@/components/sort';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import type { AuditEntry, User } from '../../types';
import { ErrorAlert, Loading } from '../../ui';
import { SelectField } from '@/components/select-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon } from 'lucide-react';
import { SettingsHeader } from './Layout';

export function AuditPage() {
  const { tx, formatDate } = useI18n();
  const [page, setPage] = useState(1);
  const [userId, setUserId] = useState('');
  const [action, setAction] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<SortState | null>(null);
  const onSort = (key: string) => (setSort(nextSort(sort, key, key === 'when' ? 'desc' : 'asc')), setPage(1));
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') });
  const params = new URLSearchParams({ page: String(page), pageSize: '50' });
  if (userId) params.set('userId', userId);
  if (action) params.set('action', action);
  if (sort) params.set('sort', sortParam(sort));
  const q = useQuery({
    queryKey: ['audit', page, userId, action, sortParam(sort)],
    queryFn: () => api.get<{ items: AuditEntry[]; total: number }>(`/audit?${params}`),
    placeholderData: (prev) => prev,
  });
  const who = (id: string | null) => {
    const u = users.data?.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : id ? '—' : tx('System', 'Sistema');
  };
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / 50));
  return (
    <div className="flex flex-col gap-4">
      <SettingsHeader title={tx('Activity log', 'Registro de actividad')} description={tx('Every sign-in and change, kept for good. Nobody can edit or delete it.', 'Cada acceso y cambio, guardado para siempre. Nadie puede editarlo ni borrarlo.')} />
      <div className="flex flex-wrap gap-2">
        <SelectField
          className="w-full sm:w-60"
          aria-label={tx('Who', 'Quién')}
          value={userId}
          onChange={(v) => (setUserId(v), setPage(1))}
          emptyLabel={tx('Everyone', 'Todos')}
          options={(users.data ?? []).map((u) => ({ value: u.id, label: `${u.firstName} ${u.lastName}`.trim() }))}
        />
        <div className="relative w-full sm:w-64">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder={tx('Action, e.g. auth.sign_in', 'Acción, p. ej. auth.sign_in')} value={action} onChange={(e) => (setAction(e.target.value), setPage(1))} />
        </div>
      </div>
      <ErrorAlert error={q.error} />
      {q.isLoading ? (
        <Loading />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4" aria-sort={ariaSort(sort, 'when')}><SortButton label={tx('When', 'Cuándo')} sortKey="when" sort={sort} onSort={onSort} /></TableHead>
                <TableHead aria-sort={ariaSort(sort, 'who')}><SortButton label={tx('Who', 'Quién')} sortKey="who" sort={sort} onSort={onSort} /></TableHead>
                <TableHead aria-sort={ariaSort(sort, 'what')}><SortButton label={tx('What', 'Qué')} sortKey="what" sort={sort} onSort={onSort} /></TableHead>
                <TableHead className="pr-4 max-md:hidden">IP</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data?.items.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">{tx('Nothing matches these filters.', 'Nada coincide con estos filtros.')}</TableCell>
                </TableRow>
              )}
              {q.data?.items.map((a) => (
                <Fragment key={a.id}>
                  <TableRow className="cursor-pointer" data-state={open === a.id ? 'selected' : undefined} onClick={() => setOpen(open === a.id ? null : a.id)}>
                    <TableCell className="pl-4 text-xs whitespace-nowrap text-muted-foreground">{formatDate(a.at, true)}</TableCell>
                    <TableCell className="whitespace-nowrap">{who(a.userId)}</TableCell>
                    <TableCell className="whitespace-normal">
                      <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{a.action}</code>
                      {a.summary && <div className="mt-1 text-xs text-muted-foreground">{a.summary}</div>}
                    </TableCell>
                    <TableCell className="pr-4 text-xs text-muted-foreground max-md:hidden">{a.ip}</TableCell>
                  </TableRow>
                  {open === a.id && (a.before || a.after) ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={4} className="bg-muted/40 px-4 whitespace-normal">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div><div className="text-xs font-medium">{tx('Before', 'Antes')}</div><pre className="m-0 text-xs whitespace-pre-wrap">{JSON.stringify(a.before, null, 2) ?? '—'}</pre></div>
                          <div><div className="text-xs font-medium">{tx('After', 'Después')}</div><pre className="m-0 text-xs whitespace-pre-wrap">{JSON.stringify(a.after, null, 2) ?? '—'}</pre></div>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <div className="flex items-center justify-center gap-2">
        <Button variant="outline" size="icon-sm" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label={tx('Previous page', 'Página anterior')}><ChevronLeftIcon /></Button>
        <span className="text-sm text-muted-foreground tabular-nums">{page} / {pages}</span>
        <Button variant="outline" size="icon-sm" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label={tx('Next page', 'Página siguiente')}><ChevronRightIcon /></Button>
      </div>
    </div>
  );
}
