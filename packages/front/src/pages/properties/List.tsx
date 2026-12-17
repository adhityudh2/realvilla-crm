import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal } from '../../ui';
import { formatPrice, StatusBadge, useDirectory, useImageSrc, useLabels, WebsiteBadge, type PropertyRow } from './shared';

const PAGE_SIZE = 25;

function NewPropertyModal({ onClose }: { onClose: () => void }) {
  const { tx, pick } = useI18n();
  const navigate = useNavigate();
  const labels = useLabels();
  const [form, setForm] = useState({ titleEn: '', titleEs: '', propertyType: '', municipality: '', price: '' });
  const m = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/properties', {
        titleEn: form.titleEn || undefined,
        titleEs: form.titleEs || undefined,
        propertyType: form.propertyType || undefined,
        municipality: form.municipality || undefined,
        price: form.price ? Number(form.price) : undefined,
      }),
    onSuccess: (p) => navigate(`/properties/${p.id}`),
  });
  return (
    <Modal
      title={tx('New property', 'Nuevo inmueble')}
      onClose={onClose}
      footer={<button className="btn primary" form="new-property" disabled={m.isPending}>{tx('Create', 'Crear')}</button>}
    >
      <form id="new-property" className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <p className="muted small" style={{ margin: 0 }}>
          {tx('The property starts as a draft with the next RV reference. Nothing goes to the website until you publish it.', 'El inmueble empieza como borrador con la siguiente referencia RV. No se envía nada a la web hasta que lo publiques.')}
        </p>
        <Field label={tx('Title (English)', 'Título (inglés)')}><input className="input" value={form.titleEn} onChange={(e) => setForm({ ...form, titleEn: e.target.value })} autoFocus /></Field>
        <Field label={tx('Title (Spanish)', 'Título (español)')}><input className="input" value={form.titleEs} onChange={(e) => setForm({ ...form, titleEs: e.target.value })} /></Field>
        <div className="grid2">
          <Field label={tx('Property type', 'Tipo de inmueble')}>
            <select className="input" value={form.propertyType} onChange={(e) => setForm({ ...form, propertyType: e.target.value })}>
              <option value="">—</option>
              {labels.list('property_types').filter((i) => i.isActive).map((i) => <option key={i.key} value={i.key}>{pick(i.labelEn, i.labelEs)}</option>)}
            </select>
          </Field>
          <Field label={tx('Municipality', 'Municipio')}>
            <select className="input" value={form.municipality} onChange={(e) => setForm({ ...form, municipality: e.target.value })}>
              <option value="">—</option>
              {labels.list('municipalities').filter((i) => i.isActive).map((i) => <option key={i.key} value={i.key}>{pick(i.labelEn, i.labelEs)}</option>)}
            </select>
          </Field>
        </div>
        <Field label={tx('Price (€)', 'Precio (€)')}><input className="input" type="number" min={0} step={1000} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
        <ErrorAlert error={m.error} />
      </form>
    </Modal>
  );
}

export function PropertiesPage() {
  const { tx, pick, locale } = useI18n();
  const { can } = useSession();
  const labels = useLabels();
  const directory = useDirectory();
  const imageSrc = useImageSrc();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState(params.get('q') ?? '');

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
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...filters, page: String(filters.page), pageSize: String(PAGE_SIZE) })) if (v) query.set(k, v);
  const list = useQuery({
    queryKey: ['properties', query.toString()],
    queryFn: () => api.get<{ items: PropertyRow[]; total: number; page: number; pageSize: number }>(`/properties?${query}`),
    placeholderData: keepPreviousData,
  });
  const agentName = (id: string) => {
    const u = directory.data?.find((d) => d.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : '';
  };
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{tx('Properties', 'Inmuebles')}</h1>
          <p>{list.data ? tx(`${list.data.total} properties`, `${list.data.total} inmuebles`) : ' '}</p>
        </div>
        {can('property', 'create') && <button className="btn primary" onClick={() => setCreating(true)}>{tx('New property', 'Nuevo inmueble')}</button>}
      </div>

      <div className="card card-pad filters">
        <form className="row" onSubmit={(e) => (e.preventDefault(), set('q', search.trim()))} style={{ flex: '1 1 260px' }}>
          <input className="input" type="search" placeholder={tx('Reference, title, complex or address', 'Referencia, título, urbanización o dirección')} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => set('q', search.trim())} style={{ flex: 1 }} />
        </form>
        <select className="input" value={filters.status} onChange={(e) => set('status', e.target.value)} aria-label={tx('Status', 'Estado')}>
          <option value="">{tx('Every status', 'Todos los estados')}</option>
          {labels.stages.filter((s) => s.isActive).map((s) => <option key={s.key} value={s.key}>{pick(s.labelEn, s.labelEs)}</option>)}
        </select>
        <select className="input" value={filters.municipality} onChange={(e) => set('municipality', e.target.value)} aria-label={tx('Municipality', 'Municipio')}>
          <option value="">{tx('Every municipality', 'Todos los municipios')}</option>
          {labels.list('municipalities').map((i) => <option key={i.key} value={i.key}>{pick(i.labelEn, i.labelEs)}</option>)}
        </select>
        <select className="input" value={filters.propertyType} onChange={(e) => set('propertyType', e.target.value)} aria-label={tx('Property type', 'Tipo de inmueble')}>
          <option value="">{tx('Every type', 'Todos los tipos')}</option>
          {labels.list('property_types').map((i) => <option key={i.key} value={i.key}>{pick(i.labelEn, i.labelEs)}</option>)}
        </select>
        <select className="input" value={filters.responsibleUserId} onChange={(e) => set('agent', e.target.value)} aria-label={tx('Agent', 'Agente')}>
          <option value="">{tx('Every agent', 'Todos los agentes')}</option>
          {directory.data?.map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
        </select>
        <select className="input" value={filters.website} onChange={(e) => set('website', e.target.value)} aria-label={tx('Website', 'Web')}>
          <option value="">{tx('On the website or not', 'En la web o no')}</option>
          <option value="published">{tx('On the website', 'En la web')}</option>
          <option value="not_published">{tx('Not on the website', 'No está en la web')}</option>
          <option value="error">{tx('Sync problem', 'Error de sincronización')}</option>
        </select>
        <select className="input" value={filters.sort} onChange={(e) => set('sort', e.target.value)} aria-label={tx('Sort', 'Ordenar')}>
          <option value="updated">{tx('Recently changed', 'Cambios recientes')}</option>
          <option value="reference">{tx('Reference', 'Referencia')}</option>
          <option value="price_asc">{tx('Price, low to high', 'Precio, de menor a mayor')}</option>
          <option value="price_desc">{tx('Price, high to low', 'Precio, de mayor a menor')}</option>
        </select>
      </div>

      <ErrorAlert error={list.error} />
      {list.isLoading || !labels.ready ? (
        <Loading />
      ) : list.data && list.data.items.length === 0 ? (
        <div className="card empty">
          {params.toString()
            ? tx('No property matches these filters.', 'Ningún inmueble coincide con estos filtros.')
            : tx('No properties yet. Import them from the website in Settings, or create one.', 'Aún no hay inmuebles. Impórtalos desde la web en Ajustes, o crea uno.')}
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table property-table">
              <thead>
                <tr>
                  <th />
                  <th>{tx('Property', 'Inmueble')}</th>
                  <th>{tx('Price', 'Precio')}</th>
                  <th className="hide-mobile">{tx('Details', 'Detalles')}</th>
                  <th>{tx('Status', 'Estado')}</th>
                  <th className="hide-mobile">{tx('Website', 'Web')}</th>
                  <th className="hide-mobile">{tx('Agent', 'Agente')}</th>
                </tr>
              </thead>
              <tbody>
                {list.data?.items.map((p) => {
                  const src = imageSrc(p.cover, 160);
                  const title = pick(p.titleEn, p.titleEs) || tx('Untitled', 'Sin título');
                  return (
                    <tr key={p.id}>
                      <td className="thumb-cell">{src ? <img className="thumb" src={src} alt="" loading="lazy" /> : <span className="thumb empty-thumb" />}</td>
                      <td>
                        <Link to={`/properties/${p.id}`} className="row-link">{title}</Link>
                        <div className="small muted">
                          {p.reference}
                          {p.municipality && ` · ${labels.item('municipalities', p.municipality)}`}
                          {p.complexName && ` · ${p.complexName}`}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatPrice(p.price, locale)}</td>
                      <td className="hide-mobile small muted" style={{ whiteSpace: 'nowrap' }}>
                        {[
                          p.propertyType && labels.item('property_types', p.propertyType),
                          p.bedrooms !== null && tx(`${p.bedrooms} bed`, `${p.bedrooms} dorm.`),
                          p.bathrooms !== null && tx(`${p.bathrooms} bath`, `${p.bathrooms} baños`),
                          p.builtArea !== null && `${p.builtArea} m²`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </td>
                      <td><StatusBadge status={p.status} /></td>
                      <td className="hide-mobile"><WebsiteBadge p={p} /></td>
                      <td className="hide-mobile small">{agentName(p.responsibleUserId)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="row between card-pad" style={{ paddingTop: 12, paddingBottom: 12 }}>
              <button className="btn small" disabled={filters.page <= 1} onClick={() => set('page', String(filters.page - 1))}>{tx('Previous', 'Anterior')}</button>
              <span className="small muted">{tx(`Page ${filters.page} of ${pages}`, `Página ${filters.page} de ${pages}`)}</span>
              <button className="btn small" disabled={filters.page >= pages} onClick={() => set('page', String(filters.page + 1))}>{tx('Next', 'Siguiente')}</button>
            </div>
          )}
        </div>
      )}
      {creating && <NewPropertyModal onClose={() => setCreating(false)} />}
    </div>
  );
}
