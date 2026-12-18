import { listIcon } from '@/components/list-options';
import { statusOption } from '@/components/status-options';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { DOCUMENT_STATUSES } from '@realvilla/shared';
import { FileTextIcon } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { FilterBar } from '@/components/filter-bar';
import { PageHeader } from '@/components/page-header';
import { SelectField } from '@/components/select-field';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading } from '../../ui';
import { useOptionLabel } from '../deals/shared';
import { useLabels } from '../properties/shared';
import { DocumentTable, type DocumentRow } from './shared';

/** Every document the user may see, across buyers, owners, properties and deals. */
export function DocumentsPage() {
  const { tx, pick, count } = useI18n();
  const labels = useLabels();
  const option = useOptionLabel();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const filters = { q: params.get('q') ?? '', category: params.get('category') ?? '', status: params.get('status') ?? '', expiringDays: params.get('expiring') ?? '' };
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const clear = () => {
    const next = new URLSearchParams(params);
    for (const k of ['category', 'status', 'expiring', 'q']) next.delete(k);
    setParams(next, { replace: true });
  };
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) query.set(k, v);
  const list = useQuery({ queryKey: ['documents', 'all', query.toString()], queryFn: () => api.get<DocumentRow[]>(`/documents?${query}`), placeholderData: keepPreviousData });
  const active = [filters.category, filters.status, filters.expiringDays].filter(Boolean).length;
  const filtered = active > 0 || !!filters.q;
  return (
    <div className="page wide">
      <PageHeader
        title={tx('Documents', 'Documentos')}
        description={list.data ? count(list.data.length, ['document', 'documents'], ['documento', 'documentos']) : tx('Add documents from the buyer, owner, property or deal they belong to.', 'Los documentos se añaden desde el comprador, propietario, inmueble u operación al que pertenecen.')}
      />
      <FilterBar search={filters.q} onSearch={(q) => set('q', q)} placeholder={tx('Title', 'Título')} active={active} onClear={clear}>
        <SelectField
          value={filters.category}
          onChange={(v) => set('category', v)}
          aria-label={tx('Type', 'Tipo')}
          emptyLabel={tx('Every type', 'Todos los tipos')}
          options={labels.list('document_categories').map((c) => ({ value: c.key!, label: pick(c.labelEn, c.labelEs), icon: listIcon('document_categories', c.key!) }))}
        />
        <SelectField
          value={filters.status}
          onChange={(v) => set('status', v)}
          aria-label={tx('Status', 'Estado')}
          emptyLabel={tx('Every status', 'Todos los estados')}
          options={DOCUMENT_STATUSES.map((s) => statusOption(s, option(s)))}
        />
        <SelectField
          value={filters.expiringDays}
          onChange={(v) => set('expiring', v)}
          aria-label={tx('Expiry', 'Caducidad')}
          emptyLabel={tx('Any expiry', 'Cualquier caducidad')}
          options={[
            { value: '30', label: tx('Expiring within 30 days', 'Caducan en 30 días') },
            { value: '90', label: tx('Expiring within 90 days', 'Caducan en 90 días') },
          ]}
        />
      </FilterBar>
      <ErrorAlert error={list.error} />
      {list.isLoading ? (
        <Loading />
      ) : list.data?.length ? (
        <div className="overflow-hidden rounded-xl border bg-card"><DocumentTable items={list.data} showRecord onChanged={() => qc.invalidateQueries({ queryKey: ['documents'] })} /></div>
      ) : (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon"><FileTextIcon /></EmptyMedia>
            <EmptyTitle>{filtered ? tx('No document matches', 'Ningún documento coincide') : tx('No documents yet', 'Aún no hay documentos')}</EmptyTitle>
            <EmptyDescription>
              {filtered
                ? tx('Try other words or clear the filters.', 'Prueba con otras palabras o quita los filtros.')
                : tx('Add documents from the buyer, owner, property or deal they belong to.', 'Los documentos se añaden desde el comprador, propietario, inmueble u operación al que pertenecen.')}
            </EmptyDescription>
          </EmptyHeader>
          {filtered && <EmptyContent><Button variant="outline" onClick={clear}>{tx('Clear filters', 'Quitar filtros')}</Button></EmptyContent>}
        </Empty>
      )}
    </div>
  );
}
