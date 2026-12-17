import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { DOCUMENT_STATUSES } from '@realvilla/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading } from '../../ui';
import { useOptionLabel } from '../deals/shared';
import { useLabels } from '../properties/shared';
import { DocumentTable, type DocumentRow } from './shared';

/** Every document the user may see, across buyers, owners, properties and deals. */
export function DocumentsPage() {
  const { tx, pick } = useI18n();
  const labels = useLabels();
  const option = useOptionLabel();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const filters = { q: params.get('q') ?? '', category: params.get('category') ?? '', status: params.get('status') ?? '', expiringDays: params.get('expiring') ?? '' };
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) query.set(k, v);
  const list = useQuery({ queryKey: ['documents', 'all', query.toString()], queryFn: () => api.get<DocumentRow[]>(`/documents?${query}`), placeholderData: keepPreviousData });
  const filtered = Object.values(filters).some(Boolean);
  return (
    <div className="page wide">
      <div className="page-head">
        <div>
          <h1>{tx('Documents', 'Documentos')}</h1>
          <p>{tx('Add documents from the buyer, owner, property or deal they belong to.', 'Los documentos se añaden desde el comprador, propietario, inmueble u operación al que pertenecen.')}</p>
        </div>
      </div>
      <div className="card card-pad filters">
        <form className="row" onSubmit={(e) => (e.preventDefault(), set('q', search.trim()))} style={{ flex: '1 1 240px' }}>
          <input className="input" type="search" placeholder={tx('Title', 'Título')} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => set('q', search.trim())} style={{ flex: 1 }} />
        </form>
        <select className="input" value={filters.category} onChange={(e) => set('category', e.target.value)} aria-label={tx('Type', 'Tipo')}>
          <option value="">{tx('Every type', 'Todos los tipos')}</option>
          {labels.list('document_categories').map((c) => <option key={c.key} value={c.key}>{pick(c.labelEn, c.labelEs)}</option>)}
        </select>
        <select className="input" value={filters.status} onChange={(e) => set('status', e.target.value)} aria-label={tx('Status', 'Estado')}>
          <option value="">{tx('Every status', 'Todos los estados')}</option>
          {DOCUMENT_STATUSES.map((s) => <option key={s} value={s}>{option(s)}</option>)}
        </select>
        <select className="input" value={filters.expiringDays} onChange={(e) => set('expiring', e.target.value)} aria-label={tx('Expiry', 'Caducidad')}>
          <option value="">{tx('Any expiry', 'Cualquier caducidad')}</option>
          <option value="30">{tx('Expiring within 30 days', 'Caducan en 30 días')}</option>
          <option value="90">{tx('Expiring within 90 days', 'Caducan en 90 días')}</option>
        </select>
      </div>
      <ErrorAlert error={list.error} />
      {list.isLoading ? (
        <Loading />
      ) : list.data?.length ? (
        <div className="card"><DocumentTable items={list.data} showRecord onChanged={() => qc.invalidateQueries({ queryKey: ['documents'] })} /></div>
      ) : (
        <div className="card empty">{filtered ? tx('No document matches these filters.', 'Ningún documento coincide con estos filtros.') : tx('No documents yet.', 'Aún no hay documentos.')}</div>
      )}
    </div>
  );
}
