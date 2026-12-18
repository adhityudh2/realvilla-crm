import { stageOptions } from '@/components/status-options';
import { userOption } from '@/components/record-select';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CoinsIcon, DownloadIcon, HandshakeIcon, KanbanIcon, ListIcon, PlusIcon } from 'lucide-react';
import { DataList, type Column } from '@/components/data-list';
import { SavedViews } from '@/components/saved-views';
import { FilterBar, FilterChip } from '@/components/filter-bar';
import { Kanban } from '@/components/kanban';
import { PageHeader, PageMenu } from '@/components/page-header';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { downloadCsv } from '@/lib/csv';
import { SelectField } from '@/components/select-field';
import { StatCard, StatGrid } from '@/components/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api, ApiError } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, useToast } from '../../ui';
import { formatPrice, useDirectory } from '../properties/shared';
import { DealStageBadge, DeadlineCell, NewDealModal, dealPrice, nextDeadline, useDealStages, useOptionLabel, type DealRow } from './shared';
import { useOpenFromUrl } from '../../hooks/use-open-from-url';
import { DateField } from '@/components/date-field';

function Board({ items }: { items: DealRow[] }) {
  const { tx, locale } = useI18n();
  const { stages } = useDealStages();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const move = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) => api.patch(`/deals/${id}`, { stage }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['deals'] }),
    onError: (e, v) => {
      // Stages that need dates, amounts or a reason are finished on the deal.
      if (e instanceof ApiError && ['REASON_REQUIRED', 'REQUIRED_FIELDS'].includes(e.code)) navigate(`/deals/${v.id}?stage=${v.stage}`);
      else toast(e instanceof Error ? e.message : String(e), true);
    },
  });
  const active = stages.filter((s) => s.isActive);
  return (
    <Kanban
      columns={active.map((s) => {
        const cards = items.filter((i) => i.stage === s.key);
        const total = cards.reduce((t, c) => t + (dealPrice(c) ?? 0), 0);
        return {
          key: s.key!,
          header: <DealStageBadge stage={s.key!} />,
          footer: total ? <span className="tabular-nums">{formatPrice(total, locale)}</span> : undefined,
        };
      })}
      items={items}
      columnOf={(d) => d.stage}
      itemKey={(d) => d.id}
      href={(d) => `/deals/${d.id}`}
      // Only people who may change the stage get to drag the card.
      canDrag={(d) => d.canChangeStage !== false}
      onMove={(d, stage) => {
        qc.setQueriesData<{ items: DealRow[] }>({ queryKey: ['deals', 'list'] }, (data) =>
          data ? { ...data, items: data.items.map((i) => (i.id === d.id ? { ...i, stage } : i)) } : data,
        );
        move.mutate({ id: d.id, stage });
      }}
      emptyText={tx('Drop here', 'Suelta aquí')}
      renderCard={(d) => {
        const price = dealPrice(d);
        return (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-start justify-between gap-2">
              <strong className="font-semibold tabular-nums">{d.property?.reference ?? d.title}</strong>
              {price !== null && <span className="text-[13px] font-semibold tabular-nums">{formatPrice(price, locale)}</span>}
            </div>
            <span className="truncate text-[13px]">{d.buyerName}</span>
            <span className="text-xs text-muted-foreground">{d.responsibleName || tx('Unassigned', 'Sin asignar')}</span>
          </div>
        );
      }}
    />
  );
}

function Commissions() {
  const { tx, locale, formatDate } = useI18n();
  const option = useOptionLabel();
  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const q = useQuery({ queryKey: ['deals', 'commissions', from, to], queryFn: () => api.get<{ items: DealRow[]; totals: { net: number; mine: number } }>(`/deals/commissions?from=${from}&to=${to}`) });
  const money = (n: number | undefined) => formatPrice(n ?? 0, locale);
  const { stages: stageList } = useDealStages();
  const stageOrder = (k: string) => stageList.findIndex((s) => s.key === k);
  const byStatus = (s: string) => (q.data?.items ?? []).filter((d) => (d.commissionStatus ?? 'expected') === s).reduce((t, d) => t + (d.commission?.net ?? 0), 0);
  const columns: Column<DealRow>[] = [
    {
      key: 'deal',
      header: tx('Deal', 'Operación'),
      mobile: 'title',
      sort: (d) => d.title,
      cell: (d) => (
        <div className="min-w-0">
          <div className="font-medium">{d.title}</div>
          {d.deedDate ? <div className="text-xs text-muted-foreground">{formatDate(d.deedDate as string)}</div> : null}
        </div>
      ),
    },
    { key: 'stage', header: tx('Stage', 'Etapa'), mobile: 'badge', sort: (d) => stageOrder(d.stage), cell: (d) => <DealStageBadge stage={d.stage} /> },
    { key: 'price', header: tx('Price', 'Precio'), align: 'right', mobile: 'meta', className: 'tabular-nums', sort: (d) => d.commission?.price, cell: (d) => money(d.commission?.price) },
    {
      key: 'fees',
      header: tx('Fees', 'Honorarios'),
      align: 'right',
      sort: (d) => d.commission?.net,
      mobile: 'line',
      className: 'tabular-nums font-medium',
      // A deal with no fee is usually a form left half filled, so it should not pass as a real zero.
      cell: (d) => (d.commission?.net ? money(d.commission.net) : <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400">{tx('No fee set', 'Sin honorarios')}</Badge>),
    },
    {
      key: 'shares',
      header: tx('Shares', 'Reparto'),
      hideBelow: 'lg',
      className: 'text-[13px] tabular-nums',
      cell: (d) => d.commission?.lines.filter((l) => l.amount).map((l) => `${l.userId ? '' : tx('Agency', 'Agencia')} ${money(l.amount)}`.trim()).join(' · '),
    },
    {
      key: 'status',
      header: tx('Status', 'Estado'),
      mobile: 'meta',
      className: 'text-[13px]',
      sort: (d) => (d.commissionStatus as string) ?? 'expected',
      cell: (d) => {
        const status = (d.commissionStatus as string) ?? 'expected';
        // A completed sale whose fee is still "expected" is the one to invoice next.
        if (d.stage === 'completed' && status === 'expected') return <span className="font-medium text-amber-700 dark:text-amber-400">{tx('To invoice', 'Por facturar')}</span>;
        return option(status);
      },
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <div className="grid gap-1.5">
          <Label htmlFor="com-from">{tx('From', 'Desde')}</Label>
          <DateField id="com-from" value={from} onChange={setFrom} className="w-44" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="com-to">{tx('To', 'Hasta')}</Label>
          <DateField id="com-to" value={to} onChange={setTo} min={from || undefined} className="w-44" />
        </div>
        <p className="basis-full text-xs text-muted-foreground sm:basis-auto sm:flex-1">
          {tx('By deed date, or last change for deals not yet completed.', 'Por fecha de escritura, o último cambio si aún no se ha escriturado.')}
        </p>
      </div>
      <ErrorAlert error={q.error} />
      {q.isLoading ? (
        <Loading />
      ) : (
        <>
          <StatGrid>
            <StatCard label={tx('Fees before tax', 'Honorarios sin impuestos')} value={money(q.data?.totals.net)} />
            <StatCard label={tx('Your share', 'Tu parte')} value={money(q.data?.totals.mine)} />
            <StatCard label={tx('Received', 'Cobrado')} value={money(byStatus('received'))} tone="success" />
            <StatCard label={tx('Still to collect', 'Pendiente de cobro')} value={money(byStatus('expected') + byStatus('invoiced'))} />
          </StatGrid>
          {q.data?.items.length ? (
            <DataList rows={q.data.items} columns={columns} rowKey={(d) => d.id} href={(d) => `/deals/${d.id}`} />
          ) : (
            <Empty className="border bg-card">
              <EmptyHeader>
                <EmptyMedia variant="icon"><CoinsIcon /></EmptyMedia>
                <EmptyTitle>{tx('No commissions in this period', 'No hay comisiones en este periodo')}</EmptyTitle>
                <EmptyDescription>{tx('Pick other dates above.', 'Elige otras fechas arriba.')}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </>
      )}
    </div>
  );
}

export function DealsPage() {
  const { tx, count, pick, locale, formatDate } = useI18n();
  const { me, can, flag } = useSession();
  const toast = useToast();
  const labels = useDealStages();
  const directory = useDirectory();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  useOpenFromUrl(() => setCreating(true), can('deal', 'create'));
  const view = (['board', 'commissions'] as const).find((v) => v === params.get('view')) ?? 'list';
  // Running deals by default; closed and fallen-through ones only on request (audit, "Operaciones").
  const includeClosed = params.get('closed') === '1';
  const filters = { q: params.get('q') ?? '', stage: params.get('stage') ?? '', responsibleUserId: params.get('agent') ?? '', open: includeClosed ? '' : 'true' };
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const active = [view === 'list' && filters.stage, filters.responsibleUserId, includeClosed].filter(Boolean).length;
  const clearFilters = () => {
    const next = new URLSearchParams(params);
    for (const k of ['stage', 'agent', 'closed', 'q']) next.delete(k);
    setParams(next, { replace: true });
  };
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...filters, stage: view === 'board' ? '' : filters.stage })) if (v) query.set(k, v);
  const list = useQuery({
    queryKey: ['deals', 'list', query.toString()],
    queryFn: () => api.get<{ items: DealRow[] }>(`/deals?${query}`),
    placeholderData: keepPreviousData,
    enabled: view !== 'commissions',
  });
  const items = list.data?.items ?? [];

  const columns: Column<DealRow>[] = [
    {
      key: 'property',
      header: tx('Property', 'Inmueble'),
      mobile: 'title',
      sort: (d) => d.property?.reference ?? d.title,
      cell: (d) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-medium">
            <span className="font-sans tabular-nums">{d.property?.reference ?? d.title}</span>
            {d.source === 'website' && <Badge variant="outline" className="border-brand/40 bg-accent text-accent-foreground">{tx('Website', 'Web')}</Badge>}
          </div>
          {d.property?.title && <div className="truncate text-xs font-normal text-muted-foreground">{d.property.title}</div>}
        </div>
      ),
    },
    { key: 'buyer', header: tx('Buyer', 'Comprador'), mobile: 'line', sort: (d) => d.buyerName, className: 'text-[13px]', cell: (d) => d.buyerName || <span className="text-muted-foreground">—</span> },
    { key: 'stage', header: tx('Stage', 'Etapa'), mobile: 'badge', sort: (d) => labels.stages.findIndex((s) => s.key === d.stage), cell: (d) => <DealStageBadge stage={d.stage} /> },
    { key: 'deadline', header: tx('Next deadline', 'Próximo plazo'), mobile: 'meta', sort: (d) => nextDeadline(d)?.days, className: 'text-[13px]', cell: (d) => <DeadlineCell d={d} /> },
    {
      key: 'price',
      header: tx('Price', 'Precio'),
      align: 'right',
      sort: (d) => dealPrice(d),
      className: 'tabular-nums lining-nums font-medium',
      cell: (d) => (dealPrice(d) !== null ? formatPrice(dealPrice(d), locale) : ''),
    },
    {
      key: 'agent',
      header: tx('Agent', 'Agente'),
      hideBelow: 'lg',
      className: 'text-[13px]',
      sort: (d) => d.responsibleName,
      cell: (d) => d.responsibleName || <span className="text-muted-foreground">{tx('Unassigned', 'Sin asignar')}</span>,
    },
  ];

  // The server sends the whole filtered list (up to 500), so the file is what the list shows.
  const canExportAll = can('deal', 'export') && flag('records.bulk_export');
  const exportAll = () => {
    downloadCsv(
      tx('deals', 'operaciones'),
      [tx('Reference', 'Referencia'), tx('Property', 'Inmueble'), tx('Buyer', 'Comprador'), tx('Owner', 'Propietario'), tx('Stage', 'Etapa'), tx('Price (EUR)', 'Precio (EUR)'), tx('Agent', 'Agente'), tx('Selling agent', 'Agente vendedor'), tx('Source', 'Origen'), tx('Stage since', 'En la etapa desde'), tx('Added', 'Alta')],
      items.map((d) => {
        const st = labels.stage(d.stage);
        return [
          d.property?.reference ?? '',
          d.property?.title ?? d.title,
          d.buyerName,
          d.ownerName,
          st ? pick(st.labelEn, st.labelEs) : d.stage,
          dealPrice(d),
          d.responsibleName,
          d.sellingAgentName,
          d.source === 'website' ? tx('Website', 'Web') : tx('Manual', 'Manual'),
          formatDate(d.stageChangedAt),
          formatDate(d.createdAt),
        ];
      }),
      locale,
    );
    toast(tx(`${items.length} rows exported`, `${items.length} filas exportadas`));
  };

  return (
    <div className="page wide">
      <PageHeader
        title={tx('Deals', 'Operaciones')}
        description={view !== 'commissions' && list.data ? count(items.length, ['deal', 'deals'], ['operación', 'operaciones']) : ' '}
        actions={
          <>
            {canExportAll && view !== 'commissions' && (
              <PageMenu label={tx('More', 'Más')}>
                <DropdownMenuItem disabled={!items.length} onSelect={exportAll}>
                  <DownloadIcon />
                  {tx('Export these to CSV', 'Exportar estas a CSV')}
                </DropdownMenuItem>
              </PageMenu>
            )}
            {can('deal', 'create') && (
              <Button onClick={() => setCreating(true)}>
                <PlusIcon />
                {tx('New deal', 'Nueva operación')}
              </Button>
            )}
          </>
        }
      />

      <Tabs value={view === 'commissions' ? 'commissions' : 'deals'} onValueChange={(v) => set('view', v === 'commissions' ? 'commissions' : '')} className="mb-3">
        <TabsList>
          <TabsTrigger value="deals">{tx('Deals', 'Operaciones')}</TabsTrigger>
          <TabsTrigger value="commissions">{tx('Commissions', 'Comisiones')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {view === 'commissions' ? (
        <Commissions />
      ) : (
        <>
          <FilterBar
            search={filters.q}
            onSearch={(q) => set('q', q)}
            placeholder={tx('Title, reference or buyer', 'Título, referencia o comprador')}
            active={active}
            onClear={clearFilters}
            extra={
              <>
              <SavedViews page="deals" />
              <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={(v) => v && set('view', v === 'list' ? '' : v)} className="bg-card">
                <ToggleGroupItem value="list" aria-label={tx('List', 'Lista')}><ListIcon /><span className="hidden sm:inline">{tx('List', 'Lista')}</span></ToggleGroupItem>
                <ToggleGroupItem value="board" aria-label={tx('Board', 'Tablero')}><KanbanIcon /><span className="hidden sm:inline">{tx('Board', 'Tablero')}</span></ToggleGroupItem>
              </ToggleGroup>
              </>
            }
          >
            {view === 'list' && (
              <SelectField
                value={filters.stage}
                onChange={(v) => set('stage', v)}
                aria-label={tx('Stage', 'Etapa')}
                emptyLabel={tx('Every stage', 'Todas las etapas')}
                options={stageOptions(labels.stages, pick)}
              />
            )}
            <SelectField
              value={filters.responsibleUserId}
              onChange={(v) => set('agent', v)}
              aria-label={tx('Agent', 'Agente')}
              emptyLabel={tx('Every agent', 'Todos los agentes')}
              options={[
                { ...(me && userOption(me.user)), value: 'me', label: tx('Mine', 'Mías') },
                ...(directory.data ?? []).map((u, i) => ({ ...userOption(u), separator: i === 0 })),
              ]}
            />
            <FilterChip checked={includeClosed} onChange={(v) => set('closed', v ? '1' : '')}>{tx('Include closed and fallen through', 'Incluir cerradas y caídas')}</FilterChip>
          </FilterBar>

          <ErrorAlert error={list.error} />
          {list.isLoading || !labels.ready ? (
            <Loading />
          ) : items.length === 0 && view === 'list' ? (
            <Empty className="border bg-card">
              <EmptyHeader>
                <EmptyMedia variant="icon"><HandshakeIcon /></EmptyMedia>
                <EmptyTitle>{active || filters.q ? tx('No deal matches', 'Ninguna operación coincide') : tx('No deals yet', 'Aún no hay operaciones')}</EmptyTitle>
                <EmptyDescription>
                  {active || filters.q
                    ? tx('Try other words or clear the filters.', 'Prueba con otras palabras o quita los filtros.')
                    : tx('Start one from a buyer, a property or with New deal. Offers from the website open one by themselves.', 'Abre una desde un comprador, un inmueble o con Nueva operación. Las ofertas de la web abren una solas.')}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                {active || filters.q ? (
                  <Button variant="outline" onClick={clearFilters}>{tx('Clear filters', 'Quitar filtros')}</Button>
                ) : (
                  can('deal', 'create') && <Button onClick={() => setCreating(true)}><PlusIcon />{tx('New deal', 'Nueva operación')}</Button>
                )}
              </EmptyContent>
            </Empty>
          ) : view === 'board' ? (
            <Board items={items} />
          ) : (
            <DataList rows={items} columns={columns} rowKey={(d) => d.id} href={(d) => `/deals/${d.id}`} />
          )}
        </>
      )}
      {creating && <NewDealModal onClose={() => setCreating(false)} />}
    </div>
  );
}
