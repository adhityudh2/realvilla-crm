import { stageOptions, statusOption } from '@/components/status-options';
import { userOption } from '@/components/record-select';
import { nextSort, parseSortParam, sortParam } from '@/components/sort';
import { useIsMobile } from '@/hooks/use-mobile';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Building2Icon, DownloadIcon, LayoutGridIcon, ListIcon, PlusIcon } from 'lucide-react';
import { DataList, Pager, type Column } from '@/components/data-list';
import { SavedViews } from '@/components/saved-views';
import { FilterBar } from '@/components/filter-bar';
import { PageHeader, PageMenu } from '@/components/page-header';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { downloadCsv, fetchAllPages } from '@/lib/csv';
import { SelectField } from '@/components/select-field';
import { listIcon, useOptions } from '@/components/list-options';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { formatPrice, ListingBadge, PropertyImage, useDirectory, useLabels, type PropertyRow } from './shared';
import { useOpenFromUrl } from '../../hooks/use-open-from-url';

const PAGE_SIZE = 24;

export function NewPropertyModal({ onClose, owner }: { onClose: () => void; owner?: { id: string; name: string } }) {
  const qc = useQueryClient();
  const { tx } = useI18n();
  const navigate = useNavigate();
  const opts = useOptions();
  const [form, setForm] = useState({ titleEn: '', titleEs: '', propertyType: '', municipality: '', price: '' });
  const m = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/properties', {
        ownerId: owner?.id,
        titleEn: form.titleEn || undefined,
        titleEs: form.titleEs || undefined,
        propertyType: form.propertyType || undefined,
        municipality: form.municipality || undefined,
        price: form.price ? Number(form.price) : undefined,
      }),
    onSuccess: (p) => {
      if (owner) void qc.invalidateQueries({ queryKey: ['contact', 'owner', owner.id] });
      void qc.invalidateQueries({ queryKey: ['properties'] });
      navigate(`/properties/${p.id}`);
    },
  });
  return (
    <Modal
      title={tx('New property', 'Nuevo inmueble')}
      onClose={onClose}
      footer={<Button type="submit" form="new-property" disabled={m.isPending}>{tx('Create', 'Crear')}</Button>}
    >
      <form id="new-property" className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <p className="muted small" style={{ margin: 0 }}>
          {tx('The property starts as a draft with the next RV reference. Nothing goes to the website until you publish it.', 'El inmueble empieza como borrador con la siguiente referencia RV. No se envía nada a la web hasta que lo publiques.')}
        </p>
        {owner && <div className="alert info">{owner.name} · {tx('The property will use this owner’s responsible agent.', 'El inmueble tendrá el agente de este propietario.')}</div>}
        <Field label={tx('Title (English)', 'Título (inglés)')}><input className="input" value={form.titleEn} onChange={(e) => setForm({ ...form, titleEn: e.target.value })} autoFocus /></Field>
        <Field label={tx('Title (Spanish)', 'Título (español)')}><input className="input" value={form.titleEs} onChange={(e) => setForm({ ...form, titleEs: e.target.value })} /></Field>
        <div className="grid2">
          <Field label={tx('Property type', 'Tipo de inmueble')}>
            <SelectField value={form.propertyType} onChange={(v) => setForm({ ...form, propertyType: v })} emptyLabel="—" placeholder={tx('Choose a type', 'Elige un tipo')} options={opts.list('property_types', form.propertyType)} />
          </Field>
          <Field label={tx('Municipality', 'Municipio')}>
            <SelectField value={form.municipality} onChange={(v) => setForm({ ...form, municipality: v })} emptyLabel="—" placeholder={tx('Choose a municipality', 'Elige un municipio')} searchable options={opts.list('municipalities', form.municipality)} />
          </Field>
        </div>
        <Field label={tx('Price (€)', 'Precio (€)')}><input className="input" type="number" min={0} step={1000} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
        <ErrorAlert error={m.error} />
      </form>
    </Modal>
  );
}

export function PropertiesPage() {
  const { tx, count, pick, locale } = useI18n();
  const { can, flag } = useSession();
  const labels = useLabels();
  const toast = useToast();
  const directory = useDirectory();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  useOpenFromUrl(() => setCreating(true), can('property', 'create'));
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('rv-properties-view') === 'list' ? 'list' : 'grid'));
  const changeView = (v: 'grid' | 'list') => {
    localStorage.setItem('rv-properties-view', v);
    setView(v);
  };

  const mobile = useIsMobile();
  const filters = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    municipality: params.get('municipality') ?? '',
    propertyType: params.get('propertyType') ?? '',
    responsibleUserId: params.get('agent') ?? '',
    website: params.get('website') ?? '',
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
  const active = [filters.status, filters.municipality, filters.propertyType, filters.responsibleUserId, filters.website].filter(Boolean).length;
  const clearFilters = () => setParams(filters.q ? new URLSearchParams({ q: filters.q }) : new URLSearchParams(), { replace: true });
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...filters, page: String(filters.page), pageSize: String(PAGE_SIZE) })) if (v) query.set(k, v);
  const list = useQuery({
    queryKey: ['properties', query.toString()],
    queryFn: () => api.get<{ items: PropertyRow[]; total: number; page: number; pageSize: number }>(`/properties?${query}`),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
  });
  const agentName = (id: string) => {
    const u = directory.data?.find((d) => d.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : '';
  };
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;
  const title = (p: PropertyRow) => pick(p.titleEn, p.titleEs) || tx('Untitled', 'Sin título');
  const place = (p: PropertyRow) => [p.reference, p.municipality && labels.item('municipalities', p.municipality), p.complexName].filter(Boolean).join(' · ');
  const details = (p: PropertyRow) =>
    [
      p.propertyType && labels.item('property_types', p.propertyType),
      p.bedrooms !== null && tx(`${p.bedrooms} bed`, `${p.bedrooms} dorm.`),
      p.bathrooms !== null && count(p.bathrooms, ['bath', 'baths'], ['baño', 'baños']),
      p.builtArea !== null && `${p.builtArea} m²`,
    ]
      .filter(Boolean)
      .join(' · ');
  const pager = <Pager page={filters.page} pages={pages} onPage={(n) => set('page', String(n))} label={(n, of) => tx(`Page ${n} of ${of}`, `Página ${n} de ${of}`)} />;

  const columns: Column<PropertyRow>[] = [
    { key: 'photo', header: '', className: 'w-[84px]', cell: (p) => <PropertyImage img={p.cover} width={200} className="h-12 w-[72px] rounded-md" /> },
    {
      key: 'title',
      header: tx('Property', 'Inmueble'),
      mobile: 'title',
      sort: true,
      cell: (p) => (
        <div className="min-w-0">
          <Link to={`/properties/${p.id}`} className="line-clamp-1 font-semibold text-foreground no-underline hover:underline">{title(p)}</Link>
          <div className="truncate text-xs text-muted-foreground tabular-nums">{place(p)}</div>
          {details(p) && <div className="truncate text-xs text-muted-foreground xl:hidden">{details(p)}</div>}
        </div>
      ),
    },
    { key: 'details', header: tx('Details', 'Detalles'), hideBelow: 'xl', mobile: 'meta', sort: true, className: 'whitespace-nowrap text-[13px] text-muted-foreground', cell: details },
    { key: 'status', header: tx('Status', 'Estado'), mobile: 'badge', sort: true, cell: (p) => <ListingBadge p={p} /> },
    { key: 'price', header: tx('Price', 'Precio'), align: 'right', mobile: 'line', sort: true, className: 'whitespace-nowrap text-base font-semibold tabular-nums lining-nums', cell: (p) => formatPrice(p.price, locale) },
    { key: 'agent', header: tx('Agent', 'Agente'), hideBelow: 'lg', sort: true, className: 'text-[13px]', cell: (p) => agentName(p.responsibleUserId) || <span className="text-muted-foreground">{tx('Unassigned', 'Sin asignar')}</span> },
  ];

  const canExportAll = can('property', 'export') && flag('records.bulk_export');
  const [exporting, setExporting] = useState(false);
  const exportAll = async () => {
    setExporting(true);
    try {
      const all = await fetchAllPages((q) => api.get<{ items: PropertyRow[]; total: number }>(`/properties?${q}`), query, 200);
      downloadCsv(
        tx('properties', 'inmuebles'),
        [tx('Reference', 'Referencia'), tx('Title', 'Título'), tx('Status', 'Estado'), tx('Price (EUR)', 'Precio (EUR)'), tx('Type', 'Tipo'), tx('Municipality', 'Municipio'), tx('Complex', 'Urbanización'), tx('Bedrooms', 'Dormitorios'), tx('Bathrooms', 'Baños'), tx('Built area (m²)', 'Superficie construida (m²)'), tx('Agent', 'Agente'), tx('On the website', 'En la web')],
        all.map((p) => {
          const st = labels.stages.find((x) => x.key === p.status);
          return [
            p.reference,
            title(p),
            st ? pick(st.labelEn, st.labelEs) : p.status,
            p.price,
            p.propertyType ? labels.item('property_types', p.propertyType) : '',
            p.municipality ? labels.item('municipalities', p.municipality) : '',
            p.complexName ?? '',
            p.bedrooms,
            p.bathrooms,
            p.builtArea,
            agentName(p.responsibleUserId),
            p.websiteState === 'published' ? tx('Yes', 'Sí') : tx('No', 'No'),
          ];
        }),
        locale,
      );
      toast(tx(`${all.length} rows exported`, `${all.length} filas exportadas`));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="page wide">
      <PageHeader
        title={tx('Properties', 'Inmuebles')}
        description={list.data ? count(list.data.total, ['property', 'properties'], ['inmueble', 'inmuebles']) : ' '}
        actions={
          <>
            {canExportAll && (
              <PageMenu label={tx('More', 'Más')}>
                <DropdownMenuItem disabled={exporting || !list.data?.total} onSelect={() => void exportAll()}>
                  <DownloadIcon />
                  {active || filters.q ? tx('Export these to CSV', 'Exportar estos a CSV') : tx('Export all to CSV', 'Exportar todos a CSV')}
                </DropdownMenuItem>
              </PageMenu>
            )}
            {can('property', 'create') && <Button onClick={() => setCreating(true)}><PlusIcon />{tx('New property', 'Nuevo inmueble')}</Button>}
          </>
        }
      />

      <FilterBar
        search={filters.q}
        onSearch={(q) => set('q', q)}
        placeholder={tx('Reference, title, complex or address', 'Referencia, título, urbanización o dirección')}
        active={active}
        onClear={clearFilters}
        sort={
          mobile && <SelectField
            className="w-auto min-w-0"
            value={filters.sort}
            onChange={(v) => set('sort', v === 'updated' ? '' : v)}
            aria-label={tx('Sort', 'Ordenar')}
            options={[
              { value: 'updated', label: tx('Recently changed', 'Cambios recientes') },
              { value: 'reference', label: tx('Reference', 'Referencia') },
              { value: 'price_asc', label: tx('Price, low to high', 'Precio, de menor a mayor') },
              { value: 'price_desc', label: tx('Price, high to low', 'Precio, de mayor a menor') },
            ]}
          />
        }
        extra={
          <>
          <SavedViews page="properties" />
          <ToggleGroup type="single" variant="outline" value={view} onValueChange={(v) => v && changeView(v as 'grid' | 'list')} className="bg-card">
            <ToggleGroupItem value="grid" aria-label={tx('Photos', 'Fotos')}><LayoutGridIcon /><span className="max-sm:sr-only">{tx('Photos', 'Fotos')}</span></ToggleGroupItem>
            <ToggleGroupItem value="list" aria-label={tx('List', 'Lista')}><ListIcon /><span className="max-sm:sr-only">{tx('List', 'Lista')}</span></ToggleGroupItem>
          </ToggleGroup>
          </>
        }
      >
        <SelectField value={filters.status} onChange={(v) => set('status', v)} aria-label={tx('Status', 'Estado')} emptyLabel={tx('Every status', 'Todos los estados')} options={stageOptions(labels.stages.filter((st) => st.isActive || st.key === filters.status), pick)} />
        <SelectField value={filters.municipality} onChange={(v) => set('municipality', v)} aria-label={tx('Municipality', 'Municipio')} emptyLabel={tx('Every municipality', 'Todos los municipios')} options={labels.list('municipalities').map((i) => ({ value: i.key!, label: pick(i.labelEn, i.labelEs), icon: listIcon('municipalities', i.key!) }))} />
        <SelectField value={filters.propertyType} onChange={(v) => set('propertyType', v)} aria-label={tx('Property type', 'Tipo de inmueble')} emptyLabel={tx('Every type', 'Todos los tipos')} options={labels.list('property_types').map((i) => ({ value: i.key!, label: pick(i.labelEn, i.labelEs), icon: listIcon('property_types', i.key!) }))} />
        <SelectField value={filters.responsibleUserId} onChange={(v) => set('agent', v)} aria-label={tx('Agent', 'Agente')} emptyLabel={tx('Every agent', 'Todos los agentes')} options={(directory.data ?? []).map(userOption)} />
        <SelectField
          value={filters.website}
          onChange={(v) => set('website', v)}
          aria-label={tx('Website', 'Web')}
          emptyLabel={tx('On the website or not', 'En la web o no')}
          options={[
            statusOption('published', tx('On the website', 'En la web')),
            statusOption('not_published', tx('Not on the website', 'No está en la web')),
            statusOption('error', tx('Not sent: problem', 'No enviado: error')),
            statusOption('unsent', tx('Changes not sent', 'Cambios sin enviar')),
          ]}
        />
      </FilterBar>

      <ErrorAlert error={list.error} />
      {list.isLoading || !labels.ready ? (
        <Loading />
      ) : list.data && list.data.items.length === 0 ? (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Building2Icon /></EmptyMedia>
            <EmptyTitle>{active || filters.q ? tx('No property matches', 'Ningún inmueble coincide') : tx('No properties yet', 'Aún no hay inmuebles')}</EmptyTitle>
            <EmptyDescription>
              {active || filters.q
                ? tx('Try other words or clear the filters.', 'Prueba con otras palabras o quita los filtros.')
                : tx('Import them from the website in Settings, or create one.', 'Impórtalos desde la web en Ajustes, o crea uno.')}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {active || filters.q ? (
              <Button variant="outline" onClick={() => setParams(new URLSearchParams(), { replace: true })}>{tx('Clear filters', 'Quitar filtros')}</Button>
            ) : (
              can('property', 'create') && <Button onClick={() => setCreating(true)}><PlusIcon />{tx('New property', 'Nuevo inmueble')}</Button>
            )}
          </EmptyContent>
        </Empty>
      ) : view === 'grid' ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {list.data?.items.map((p) => (
              <Link key={p.id} to={`/properties/${p.id}`} className="group overflow-hidden rounded-xl border bg-card text-inherit no-underline shadow-xs transition-shadow hover:shadow-md">
                <div className="relative">
                  <PropertyImage img={p.cover} width={640} className="aspect-[4/3] w-full transition-transform duration-300 group-hover:scale-[1.02]" />
                  <div className="absolute top-2 left-2 max-w-[calc(100%-1rem)] rounded-full bg-background shadow-sm"><ListingBadge p={p} /></div>
                </div>
                <div className="flex flex-col gap-1 p-3.5">
                  <div className="text-lg font-bold tabular-nums lining-nums">{formatPrice(p.price, locale)}</div>
                  <div className="line-clamp-1 font-semibold">{title(p)}</div>
                  <div className="line-clamp-1 text-xs text-muted-foreground">{place(p)}</div>
                  {details(p) && <div className="line-clamp-1 text-xs text-muted-foreground">{details(p)}</div>}
                  <div className="mt-1 truncate text-xs text-muted-foreground">{agentName(p.responsibleUserId) || tx('Unassigned', 'Sin asignar')}</div>
                </div>
              </Link>
            ))}
          </div>
          {pages > 1 && <div className="mt-4 overflow-hidden rounded-xl border bg-card">{pager}</div>}
        </>
      ) : (
        <DataList
          rows={list.data?.items ?? []}
          columns={columns}
          rowKey={(p) => p.id}
          href={(p) => `/properties/${p.id}`}
          footer={pager}
          sort={parseSortParam(filters.sort)}
          onSort={(key) => set('sort', sortParam(nextSort(parseSortParam(filters.sort), key)))}
        />
      )}
      {creating && <NewPropertyModal onClose={() => setCreating(false)} />}
    </div>
  );
}
