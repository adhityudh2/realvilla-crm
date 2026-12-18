import { stageOptions } from '@/components/status-options';
import { userOption } from '@/components/record-select';
import { nextSort, parseSortParam, sortParam } from '@/components/sort';
import { useIsMobile } from '@/hooks/use-mobile';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ContactObject } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { DownloadIcon, KanbanIcon, ListIcon, PlusIcon, UploadIcon, UserRoundPenIcon, UserRoundXIcon, UsersIcon, WorkflowIcon } from 'lucide-react';
import { DataList, Pager, type Column } from '@/components/data-list';
import { SavedViews } from '@/components/saved-views';
import { FilterBar, FilterChip } from '@/components/filter-bar';
import { Kanban } from '@/components/kanban';
import { PageHeader, PageMenu } from '@/components/page-header';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { BulkBar } from '@/components/bulk-bar';
import { downloadCsv, fetchAllPages } from '@/lib/csv';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { OptionRow, SelectField } from '@/components/select-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api, ApiError } from '../../api';
import { useSession } from '../../auth';
import { NewDealModal } from '../deals/shared';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { wallYmd } from '../../lib/zone';
import { formatPrice, useDirectory } from '../properties/shared';
import { OBJECTS, StageBadge, useAgentName, useStages, type ContactRow, type DuplicateMatch } from './shared';
import { useOpenFromUrl } from '../../hooks/use-open-from-url';
import { listIcon, useOptions } from '../../components/list-options';

const PAGE_SIZE = 50;

function DuplicateList({ matches, onAsk, asked = [] }: { matches: DuplicateMatch[]; onAsk?: (m: DuplicateMatch) => void; asked?: string[] }) {
  const { tx, formatDate } = useI18n();
  const agent = useAgentName();
  return (
    <ul className="stack tight" style={{ margin: 0, paddingLeft: 18 }}>
      {matches.map((m) => (
        <li key={`${m.objectKey}-${m.id}`} className="small">
          {m.canOpen ? <Link to={`${OBJECTS[m.objectKey].path}/${m.id}`}>{m.name ?? tx('A contact', 'Un contacto')}</Link> : <strong>{m.name ?? tx('A contact you cannot open', 'Un contacto que no puedes abrir')}</strong>}
          {' · '}
          {tx(OBJECTS[m.objectKey].one[0], OBJECTS[m.objectKey].one[1])}
          {m.responsibleUserId && ` · ${agent(m.responsibleUserId) || tx('another agent', 'otro agente')}`}
          {' · '}
          {tx('same', 'mismo')} {m.matchedOn.map((x) => (x === 'phone' ? tx('phone', 'teléfono') : x === 'name' ? tx('name', 'nombre') : 'email')).join(' + ')}
          {' · '}
          {tx('since', 'desde')} {formatDate(m.createdAt)}
          {!m.canOpen && onAsk && (
            <>
              {' · '}
              <button type="button" className="btn ghost small" disabled={asked.includes(m.id)} onClick={() => onAsk(m)}>
                {asked.includes(m.id) ? tx('Request sent', 'Petición enviada') : tx('Ask to collaborate', 'Pedir colaborar')}
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function NewContactModal({ object, onClose }: { object: ContactObject; onClose: () => void }) {
  const { tx, errorText } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const opts = useOptions();
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '', email: '', leadSource: '', preferredLanguage: '' });
  const [found, setFound] = useState<DuplicateMatch[]>([]);
  const [blocked, setBlocked] = useState<{ code: string; message: string } | null>(null);
  const toast = useToast();
  const [asked, setAsked] = useState<string[]>([]);
  const ask = useMutation({
    mutationFn: (d: DuplicateMatch) => api.post<{ status: string }>(`${OBJECTS[d.objectKey].api}/${d.id}/join`, {}),
    onSuccess: (r, d) => {
      setAsked((a) => [...a, d.id]);
      if (r.status === 'member') {
        qc.invalidateQueries({ queryKey: ['contacts', d.objectKey] });
        navigate(`${OBJECTS[d.objectKey].path}/${d.id}`);
      } else toast(tx('Request sent. The client’s agent will answer.', 'Petición enviada. El agente del cliente te responderá.'));
    },
    onError: (e) => toast(e instanceof Error ? e.message : String(e), true),
  });
  const check = async () => {
    const named = form.firstName.trim() && form.lastName.trim();
    if (!form.phone && !form.email && !named) return setFound([]);
    const q = new URLSearchParams();
    if (form.phone) q.set('phone', form.phone);
    if (form.email) q.set('email', form.email);
    if (named) {
      q.set('firstName', form.firstName.trim());
      q.set('lastName', form.lastName.trim());
    }
    try {
      setFound(await api.get<DuplicateMatch[]>(`/contacts/duplicates?${q}`));
    } catch {
      /* the save checks again */
    }
  };
  const m = useMutation({
    mutationFn: (allowDuplicate: boolean) => {
      const values: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(form)) if (v.trim()) values[k] = v.trim();
      return api.post<{ id: string }>(OBJECTS[object].api, { values, allowDuplicate });
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['contacts', object] });
      navigate(`${OBJECTS[object].path}/${r.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        setBlocked({ code: e.code, message: errorText(e) });
        if (Array.isArray(e.details.matches)) setFound(e.details.matches as DuplicateMatch[]);
      }
    },
  });
  const canForce = blocked?.code === 'DUPLICATE' || (!blocked && found.length > 0);
  return (
    <Modal
      title={tx(`New ${OBJECTS[object].one[0].toLowerCase()}`, `Nuevo ${OBJECTS[object].one[1].toLowerCase()}`)}
      onClose={onClose}
      footer={
        <>
          {canForce && (
            <Button variant="outline" disabled={m.isPending} onClick={() => m.mutate(true)}>
              {tx('It is another person: add anyway', 'Es otra persona: añadir igualmente')}
            </Button>
          )}
          <Button type="submit" form="new-contact" disabled={m.isPending || (blocked !== null && blocked.code !== 'DUPLICATE')}>{tx('Add', 'Añadir')}</Button>
        </>
      }
    >
      <form id="new-contact" className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate(false))}>
        <div className="grid2">
          <Field label={tx('First name', 'Nombre')}><input className="input" required value={form.firstName} onChange={(e) => (setForm({ ...form, firstName: e.target.value }), setBlocked(null))} onBlur={check} autoFocus /></Field>
          <Field label={tx('Last name', 'Apellidos')}><input className="input" value={form.lastName} onChange={(e) => (setForm({ ...form, lastName: e.target.value }), setBlocked(null))} onBlur={check} /></Field>
          <Field label={tx('Phone', 'Teléfono')}><input className="input" type="tel" value={form.phone} onChange={(e) => (setForm({ ...form, phone: e.target.value }), setBlocked(null))} onBlur={check} /></Field>
          <Field label="Email"><input className="input" type="email" value={form.email} onChange={(e) => (setForm({ ...form, email: e.target.value }), setBlocked(null))} onBlur={check} /></Field>
          <Field label={tx('Lead source', 'Origen del lead')}>
            <SelectField value={form.leadSource} emptyLabel="—" onChange={(v) => setForm({ ...form, leadSource: v })} options={opts.list('lead_sources')} />
          </Field>
          <Field label={tx('Language', 'Idioma')}>
            <SelectField value={form.preferredLanguage} emptyLabel="—" onChange={(v) => setForm({ ...form, preferredLanguage: v })} options={opts.fixed(['es', 'en', 'fr', 'de', 'it', 'nl', 'ru', 'other'])} />
          </Field>
        </div>
        {found.length > 0 && !blocked && (
          <div className="alert warn stack tight">
            <strong>
              {found.every((f) => f.matchedOn.length === 1 && f.matchedOn[0] === 'name')
                ? tx('Someone with this name is already in the CRM. Check it is not the same person:', 'Ya hay alguien con este nombre en el CRM. Comprueba que no sea la misma persona:')
                : tx('This phone or email is already in the CRM:', 'Este teléfono o email ya está en el CRM:')}
            </strong>
            <DuplicateList matches={found} onAsk={(d) => ask.mutate(d)} asked={asked} />
          </div>
        )}
        {blocked && (
          <div className="alert error stack tight">
            <strong>
              {blocked.code === 'DUPLICATE_OWNED'
                ? tx('This person is already a colleague’s client. Ask to collaborate and their agent will answer.', 'Esta persona ya es cliente de un compañero. Pide colaborar y su agente te responderá.')
                : blocked.code === 'DUPLICATE'
                  ? tx('This person may already be in the CRM.', 'Puede que esta persona ya esté en el CRM.')
                  : blocked.message}
            </strong>
            <DuplicateList matches={found} onAsk={(d) => ask.mutate(d)} asked={asked} />
          </div>
        )}
        {!blocked && <ErrorAlert error={m.error} />}
        <p className="small muted" style={{ margin: 0 }}>{tx('You can fill in the rest on the next screen.', 'El resto se rellena en la siguiente pantalla.')}</p>
      </form>
    </Modal>
  );
}

function Board({ object, items }: { object: ContactObject; items: ContactRow[] }) {
  const { tx, errorText } = useI18n();
  const { stages, item } = useStages(object);
  const agent = useAgentName();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const [dealFor, setDealFor] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) => api.patch(`${OBJECTS[object].api}/${id}`, { stage }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['contacts', object] }),
    onError: (e, v) => {
      // Stages that need a reason, a date or more fields are finished on the record.
      if (e instanceof ApiError && ['REASON_REQUIRED', 'REQUIRED_FIELDS'].includes(e.code)) navigate(`${OBJECTS[object].path}/${v.id}?stage=${v.stage}`);
      else if (e instanceof ApiError && e.code === 'STAGE_FOLLOWS_DEAL' && can('deal', 'create')) {
        // Put the card back and open the new deal form: the buyer or owner moves there with the deal.
        qc.invalidateQueries({ queryKey: ['contacts', object] });
        setDealFor(v.id);
      } else toast(errorText(e), true);
    },
  });
  const dealRow = dealFor ? items.find((i) => i.id === dealFor) : undefined;
  return (
    <>
    {dealFor && (
      <NewDealModal defaults={object === 'buyer' && dealRow ? { buyer: { id: dealRow.id, name: dealRow.name } } : undefined} onClose={() => setDealFor(null)} />
    )}
    <Kanban
      columns={stages.filter((s) => s.isActive).map((s) => ({ key: s.key!, header: <StageBadge object={object} stage={s.key!} /> }))}
      items={items}
      columnOf={(c) => c.stage}
      itemKey={(c) => c.id}
      href={(c) => `${OBJECTS[object].path}/${c.id}`}
      canDrag={(c) => c.visibility === 'full'}
      onMove={(c, stage) => {
        // Show the move at once; the server confirms or the list reloads.
        qc.setQueriesData<{ items: ContactRow[]; total: number }>({ queryKey: ['contacts', object] }, (d) =>
          d ? { ...d, items: d.items.map((i) => (i.id === c.id ? { ...i, stage } : i)) } : d,
        );
        move.mutate({ id: c.id, stage });
      }}
      emptyText={tx('Drop here', 'Suelta aquí')}
      renderCard={(c) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-start justify-between gap-2">
            <strong className="font-semibold">{c.name}</strong>
            {c.escalatedAt && !c.contactedAt && <Badge variant="destructive">{tx('Waiting', 'Esperando')}</Badge>}
          </div>
          <span className="text-xs text-muted-foreground">{agent(c.responsibleUserId) || tx('Unassigned', 'Sin asignar')}</span>
          {c.leadSource && <span className="text-xs text-muted-foreground">{item('lead_sources', c.leadSource)}</span>}
        </div>
      )}
    />
    </>
  );
}

export function ContactsPage({ object }: { object: ContactObject }) {
  const { tx, pick, locale, formatDate } = useI18n();
  const { me, can, flag } = useSession();
  const labels = useStages(object);
  const directory = useDirectory();
  const agent = useAgentName();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  useOpenFromUrl(() => setCreating(true), can(object, 'create'));
  const view = params.get('view') === 'board' ? 'board' : 'list';
  const mobile = useIsMobile();
  const filters = {
    q: params.get('q') ?? '',
    stage: params.get('stage') ?? '',
    responsibleUserId: params.get('agent') ?? '',
    leadSource: params.get('source') ?? '',
    needsContact: params.get('needsContact') ?? '',
    review: params.get('review') ?? '',
    sort: params.get('sort') ?? 'updated',
    page: Number(params.get('page') ?? 1),
  };
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const clearFilters = () => {
    const next = new URLSearchParams();
    if (view === 'board') next.set('view', 'board');
    if (filters.q) next.set('q', filters.q);
    setParams(next, { replace: true });
  };
  const active = [filters.stage && view === 'list', filters.responsibleUserId, filters.leadSource, filters.needsContact, filters.review].filter(Boolean).length;
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...filters, page: view === 'board' ? '1' : String(filters.page), pageSize: String(view === 'board' ? 500 : PAGE_SIZE) })) if (v) query.set(k, v);
  const list = useQuery({
    queryKey: ['contacts', object, query.toString()],
    queryFn: () => api.get<{ items: ContactRow[]; total: number }>(`${OBJECTS[object].api}?${query}`),
    placeholderData: keepPreviousData,
  });
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;
  const many = OBJECTS[object].many;
  const one = OBJECTS[object].one;
  const qc = useQueryClient();
  const toast = useToast();

  // Ticked rows for bulk actions. A new search, filter or page starts a fresh selection.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const queryKey = query.toString();
  useEffect(() => setSelected(new Set()), [queryKey]);
  const rows = list.data?.items ?? [];
  const picked = rows.filter((r) => selected.has(r.id));
  const canAssign = can(object, 'assign') || flag('records.reassign');
  const canExport = can(object, 'export');
  // The whole list at once is the role's "bulk export" switch; ticked rows only need export.
  const canExportAll = canExport && flag('records.bulk_export');
  const [bulkBusy, setBulkBusy] = useState(false);
  const runBulk = async (label: string, run: (r: ContactRow) => Promise<unknown>) => {
    setBulkBusy(true);
    let ok = 0;
    const failed: string[] = [];
    for (const r of picked) {
      try {
        await run(r);
        ok++;
      } catch {
        failed.push(r.name);
      }
    }
    setBulkBusy(false);
    qc.invalidateQueries({ queryKey: ['contacts', object] });
    if (failed.length) {
      toast(
        tx(`${label}: ${ok} done. Not changed: ${failed.join(', ')}. Open them to see why.`, `${label}: ${ok} hechos. Sin cambiar: ${failed.join(', ')}. Ábrelos para ver por qué.`),
        true,
      );
    } else {
      toast(tx(`${label}: ${ok} done`, `${label}: ${ok} hechos`));
      setSelected(new Set());
    }
  };
  const csvRows = (items: ContactRow[]) =>
    items.map((c) => [
      c.name,
      c.phone ?? '',
      c.email ?? '',
      labels.stage(c.stage) ? pick(labels.stage(c.stage)!.labelEn, labels.stage(c.stage)!.labelEs) : c.stage,
      agent(c.responsibleUserId) || '',
      c.leadSource ? labels.item('lead_sources', c.leadSource) : '',
      ...(object === 'buyer' ? [c.maxBudget ?? ''] : []),
      c.nextStep?.title ?? '',
      c.nextStep?.dueAt ? formatDate(c.nextStep.dueAt, !c.nextStep.dueAllDay) : '',
      c.createdAt ? formatDate(c.createdAt) : '',
    ]);
  const csvHeaders = [
    tx('Name', 'Nombre'),
    tx('Phone', 'Teléfono'),
    'Email',
    tx('Stage', 'Etapa'),
    tx('Agent', 'Agente'),
    tx('Lead source', 'Origen del lead'),
    ...(object === 'buyer' ? [tx('Budget (EUR)', 'Presupuesto (EUR)')] : []),
    tx('Next step', 'Próximo paso'),
    tx('Next step date', 'Fecha del próximo paso'),
    tx('Added', 'Alta'),
  ];
  const fileName = tx(many[0], many[1]).toLowerCase();
  const exportSelected = () => downloadCsv(fileName, csvHeaders, csvRows(picked), locale);
  const [exporting, setExporting] = useState(false);
  // The whole filtered list, a page of 500 at a time, so the file matches what the filters show.
  const exportAll = async () => {
    setExporting(true);
    try {
      const all = await fetchAllPages((q) => api.get<{ items: ContactRow[]; total: number }>(`${OBJECTS[object].api}?${q}`), query, 500);
      downloadCsv(fileName, csvHeaders, csvRows(all), locale);
      toast(tx(`${all.length} rows exported`, `${all.length} filas exportadas`));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setExporting(false);
    }
  };

  const now = new Date();
  const isLate = (n: NonNullable<ContactRow['nextStep']>) =>
    !!n.dueAt && (n.dueAllDay ? wallYmd(new Date(n.dueAt)) < wallYmd(now) : new Date(n.dueAt) < now);
  const columns: Column<ContactRow>[] = [
    {
      key: 'name',
      header: tx('Name', 'Nombre'),
      mobile: 'title',
      sort: true,
      cell: (c) => (
        <div className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link to={`${OBJECTS[object].path}/${c.id}`} className="font-semibold text-foreground no-underline hover:underline">{c.name}</Link>
            {c.ownershipReview && <Badge variant="outline" className="border-warning/40 text-warning">{tx('Registered twice', 'Registrado dos veces')}</Badge>}
            {c.escalatedAt && !c.contactedAt && <Badge variant="destructive">{tx('Waiting', 'Esperando')}</Badge>}
          </div>
          {c.visibility === 'limited' ? (
            <span className="text-xs text-muted-foreground">{tx('A colleague’s client', 'Cliente de un compañero')}</span>
          ) : (
            (c.phone || c.email) && <span className="truncate text-xs text-muted-foreground tabular-nums">{[c.phone, c.email].filter(Boolean).join(' · ')}</span>
          )}
        </div>
      ),
    },
    { key: 'stage', header: tx('Stage', 'Etapa'), mobile: 'badge', sort: true, cell: (c) => <StageBadge object={object} stage={c.stage} /> },
    {
      key: 'next',
      header: tx('Next step', 'Próximo paso'),
      mobile: 'line',
      cell: (c) =>
        c.nextStep ? (
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-[13px]">{c.nextStep.title}</span>
            {c.nextStep.dueAt && (
              <span className={`text-xs tabular-nums ${isLate(c.nextStep) ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>
                {isLate(c.nextStep) && `${tx('Late', 'Atrasado')} · `}
                {formatDate(c.nextStep.dueAt, !c.nextStep.dueAllDay)}
              </span>
            )}
          </div>
        ) : c.visibility === 'limited' ? (
          ''
        ) : (
          <span className="text-xs text-muted-foreground">{tx('No next step', 'Sin próximo paso')}</span>
        ),
    },
    ...(object === 'buyer'
      ? [{ key: 'budget', header: tx('Budget', 'Presupuesto'), align: 'right' as const, mobile: 'meta' as const, sort: true as const, className: 'tabular-nums', cell: (c: ContactRow) => (c.maxBudget ? formatPrice(c.maxBudget, locale) : '') }]
      : []),
    { key: 'agent', header: tx('Agent', 'Agente'), hideBelow: 'lg', mobile: 'meta', sort: true, className: 'text-[13px]', cell: (c) => agent(c.responsibleUserId) || <span className="text-muted-foreground">{tx('Unassigned', 'Sin asignar')}</span> },
  ];
  // Ready-made views as tabs (audit, "Compradores/Propietarios"). Each sets the same three filters.
  const viewKeys = ['agent', 'needsContact', 'review'] as const;
  const views = [
    { key: 'all', label: tx('All', 'Todos'), params: {} as Record<string, string> },
    { key: 'mine', label: tx('Mine', object === 'buyer' ? 'Mis compradores' : 'Mis propietarios'), params: { agent: 'me' } },
    { key: 'new', label: tx('Not contacted', 'Sin contactar'), params: { needsContact: 'true' } },
    { key: 'unassigned', label: tx('Unassigned', 'Sin asignar'), params: { agent: 'none' } },
    { key: 'review', label: tx('Registered twice', 'Duplicados'), params: { review: 'true' } },
  ];
  const currentView = views.find((v) => viewKeys.every((k) => (params.get(k) ?? '') === (v.params[k] ?? '')))?.key ?? '';
  const pickView = (key: string) => {
    const v = views.find((x) => x.key === key);
    if (!v) return;
    const next = new URLSearchParams(params);
    for (const k of viewKeys) next.delete(k);
    for (const [k, val] of Object.entries(v.params)) next.set(k, val);
    next.delete('page');
    setParams(next, { replace: true });
  };

  return (
    <div className="page wide">
      <PageHeader
        title={tx(many[0], many[1])}
        description={list.data ? tx(`${list.data.total} ${many[0].toLowerCase()}`, `${list.data.total} ${many[1].toLowerCase()}`) : ' '}
        actions={
          <>
            {(flag('settings.manage') || canExportAll) && (
              <PageMenu label={tx('More', 'Más')}>
                {canExportAll && (
                  <DropdownMenuItem disabled={exporting || !list.data?.total} onSelect={() => void exportAll()}>
                    <DownloadIcon />
                    {active || filters.q ? tx('Export these to CSV', 'Exportar estos a CSV') : tx('Export all to CSV', 'Exportar todos a CSV')}
                  </DropdownMenuItem>
                )}
                {flag('settings.manage') && (
                  <DropdownMenuItem asChild>
                    <Link to="/settings/import"><UploadIcon />{tx('Import a spreadsheet', 'Importar hoja de cálculo')}</Link>
                  </DropdownMenuItem>
                )}
              </PageMenu>
            )}
            {can(object, 'create') && (
              <Button onClick={() => setCreating(true)}>
                <PlusIcon />
                {tx(`New ${one[0].toLowerCase()}`, `Nuevo ${one[1].toLowerCase()}`)}
              </Button>
            )}
          </>
        }
      />

      <Tabs value={currentView} onValueChange={pickView} className="mb-3">
        <TabsList className="max-w-full justify-start overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {views.map((v) => <TabsTrigger key={v.key} value={v.key} className="flex-none">{v.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      <FilterBar
        search={filters.q}
        onSearch={(q) => set('q', q)}
        placeholder={tx('Name, phone or email', 'Nombre, teléfono o email')}
        active={active}
        onClear={clearFilters}
        sort={
          view === 'list' && mobile && (
            <SelectField
              size="default"
              className="w-auto min-w-0"
              value={filters.sort}
              onChange={(v) => set('sort', v === 'updated' ? '' : v)}
              aria-label={tx('Sort', 'Ordenar')}
              options={[
                { value: 'updated', label: tx('Recently changed', 'Cambios recientes') },
                { value: 'created', label: tx('Newest', 'Más recientes') },
                { value: 'name', label: tx('Name', 'Nombre') },
              ]}
            />
          )
        }
        extra={
          <>
          <SavedViews page={object === 'buyer' ? 'buyers' : 'owners'} />
          <ToggleGroup type="single" variant="outline" value={view} onValueChange={(v) => v && set('view', v === 'board' ? 'board' : '')} className="bg-card">
            <ToggleGroupItem value="list" aria-label={tx('List', 'Lista')}><ListIcon /><span className="max-sm:sr-only">{tx('List', 'Lista')}</span></ToggleGroupItem>
            <ToggleGroupItem value="board" aria-label={tx('Board', 'Tablero')}><KanbanIcon /><span className="max-sm:sr-only">{tx('Board', 'Tablero')}</span></ToggleGroupItem>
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
            { ...(me && userOption(me.user)), value: 'me', label: tx('Mine', 'Míos') },
            { value: 'none', icon: <UserRoundXIcon />, label: tx('Unassigned', 'Sin asignar') },
            ...(directory.data ?? []).map((u, i) => ({ ...userOption(u), separator: i === 0 })),
          ]}
        />
        <SelectField
          value={filters.leadSource}
          onChange={(v) => set('source', v)}
          aria-label={tx('Lead source', 'Origen del lead')}
          emptyLabel={tx('Every source', 'Todos los orígenes')}
          options={labels.list('lead_sources').map((i) => ({ value: i.key!, label: pick(i.labelEn, i.labelEs), icon: listIcon('lead_sources', i.key!) }))}
        />
        <FilterChip checked={!!filters.needsContact} onChange={(v) => set('needsContact', v ? 'true' : '')}>{tx('Not contacted yet', 'Sin contactar')}</FilterChip>
        <FilterChip checked={!!filters.review} onChange={(v) => set('review', v ? 'true' : '')}>{tx('Registered twice', 'Registrado dos veces')}</FilterChip>
      </FilterBar>

      <ErrorAlert error={list.error} />
      {list.isLoading || !labels.ready ? (
        <Loading />
      ) : list.data && list.data.items.length === 0 ? (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon"><UsersIcon /></EmptyMedia>
            <EmptyTitle>{active || filters.q ? tx('Nobody matches', 'Nadie coincide') : tx(`No ${many[0].toLowerCase()} yet`, `Aún no hay ${many[1].toLowerCase()}`)}</EmptyTitle>
            <EmptyDescription>
              {active || filters.q
                ? tx('Try other words or clear the filters.', 'Prueba con otras palabras o quita los filtros.')
                : tx('Add someone, import a spreadsheet in Settings, or wait for the website forms.', 'Añade a alguien, importa una hoja de cálculo en Ajustes o espera a los formularios de la web.')}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {active || filters.q ? (
              <Button variant="outline" onClick={() => setParams(new URLSearchParams(view === 'board' ? { view: 'board' } : {}), { replace: true })}>{tx('Clear filters', 'Quitar filtros')}</Button>
            ) : (
              can(object, 'create') && <Button onClick={() => setCreating(true)}><PlusIcon />{tx(`New ${one[0].toLowerCase()}`, `Nuevo ${one[1].toLowerCase()}`)}</Button>
            )}
          </EmptyContent>
        </Empty>
      ) : view === 'board' ? (
        <Board object={object} items={list.data?.items ?? []} />
      ) : (
        <DataList
          rows={list.data?.items ?? []}
          columns={columns}
          rowKey={(c) => c.id}
          href={(c) => `${OBJECTS[object].path}/${c.id}`}
          sort={parseSortParam(filters.sort)}
          onSort={(key) => set('sort', sortParam(nextSort(parseSortParam(filters.sort), key)))}
          footer={<Pager page={filters.page} pages={pages} onPage={(p) => set('page', String(p))} label={(p, n) => tx(`Page ${p} of ${n}`, `Página ${p} de ${n}`)} />}
          selection={
            canAssign || canExport || can(object, 'edit')
              ? {
                  selected,
                  onChange: setSelected,
                  canSelect: (c) => c.visibility === 'full',
                  rowLabel: (c) => tx(`Select ${c.name}`, `Seleccionar a ${c.name}`),
                  allLabel: tx('Select all on this page', 'Seleccionar todos en esta página'),
                }
              : undefined
          }
        />
      )}
      {view === 'list' && (
        <BulkBar
          count={picked.length}
          label={tx(`${picked.length} selected`, `${picked.length} seleccionados`)}
          clearLabel={tx('Clear selection', 'Quitar selección')}
          onClear={() => setSelected(new Set())}
        >
          {canAssign && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={bulkBusy}><UserRoundPenIcon />{tx('Assign', 'Asignar')}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" side="top" className="max-h-80 overflow-y-auto">
                <DropdownMenuLabel>{tx('Responsible agent', 'Agente responsable')}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {(directory.data ?? []).map((u) => {
                  const member = userOption(u);
                  const who = member.label;
                  return (
                    <DropdownMenuItem
                      key={u.id}
                      onSelect={() => void runBulk(tx(`Assigned to ${who}`, `Asignados a ${who}`), (r) => (r.responsibleUserId === u.id ? Promise.resolve() : api.put(`${OBJECTS[object].api}/${r.id}/responsible`, { userId: u.id })))}
                    >
                      <OptionRow o={member} />
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {can(object, 'edit') && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={bulkBusy}><WorkflowIcon />{tx('Stage', 'Etapa')}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" side="top" className="max-h-80 overflow-y-auto">
                <DropdownMenuLabel>{tx('Move to', 'Mover a')}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {stageOptions(labels.stages.filter((st) => st.isActive), pick).map((option) => {
                  const { label: name, value: stage } = option;
                  return (
                    <DropdownMenuItem
                      key={stage}
                      onSelect={() => void runBulk(tx(`Moved to ${name}`, `Movidos a ${name}`), (r) => (r.stage === stage ? Promise.resolve() : api.patch(`${OBJECTS[object].api}/${r.id}`, { stage })))}
                    >
                      <OptionRow o={option} />
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {canExport && <Button variant="outline" size="sm" onClick={exportSelected}><DownloadIcon />CSV</Button>}
        </BulkBar>
      )}
      {creating && <NewContactModal object={object} onClose={() => setCreating(false)} />}
    </div>
  );
}
