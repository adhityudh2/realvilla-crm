import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, useToast } from '../../ui';
import { formatPrice, useDirectory } from '../properties/shared';
import { DealStageBadge, NewDealModal, dealPrice, useDealStages, useOptionLabel, type DealRow } from './shared';

function Board({ items }: { items: DealRow[] }) {
  const { tx, locale } = useI18n();
  const { stages } = useDealStages();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [dragging, setDragging] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) => api.patch(`/deals/${id}`, { stage }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['deals'] }),
    onError: (e, v) => {
      // Stages that need dates, amounts or a reason are finished on the deal.
      if (e instanceof ApiError && ['REASON_REQUIRED', 'REQUIRED_FIELDS'].includes(e.code)) navigate(`/deals/${v.id}?stage=${v.stage}`);
      else toast(e instanceof Error ? e.message : String(e), true);
    },
  });
  return (
    <div className="board">
      {stages.filter((s) => s.isActive).map((s) => {
        const cards = items.filter((i) => i.stage === s.key);
        const total = cards.reduce((t, c) => t + (dealPrice(c) ?? 0), 0);
        return (
          <div
            key={s.key}
            className={`board-col${dragging ? ' droppable' : ''}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData('text/plain');
              const card = items.find((i) => i.id === id);
              setDragging(null);
              if (card && card.stage !== s.key) move.mutate({ id, stage: s.key! });
            }}
          >
            <div className="board-head">
              <DealStageBadge stage={s.key!} />
              <span className="small muted">{cards.length}{total ? ` · ${formatPrice(total, locale)}` : ''}</span>
            </div>
            {cards.map((d) => (
              <Link
                key={d.id}
                to={`/deals/${d.id}`}
                className="board-card"
                draggable
                onDragStart={(e) => (e.dataTransfer.setData('text/plain', d.id), setDragging(d.id))}
                onDragEnd={() => setDragging(null)}
              >
                <strong>{d.property?.reference ?? d.title}</strong>
                <span className="small">{d.buyerName}</span>
                <span className="small muted">{[dealPrice(d) !== null ? formatPrice(dealPrice(d), locale) : '', d.responsibleName || tx('Unassigned', 'Sin asignar')].filter(Boolean).join(' · ')}</span>
              </Link>
            ))}
          </div>
        );
      })}
    </div>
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
  const byStatus = (s: string) => (q.data?.items ?? []).filter((d) => (d.commissionStatus ?? 'expected') === s).reduce((t, d) => t + (d.commission?.net ?? 0), 0);
  return (
    <div className="stack">
      <div className="card card-pad filters">
        <label className="row small">{tx('From', 'Desde')} <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="row small">{tx('To', 'Hasta')} <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <span className="small muted">{tx('By deed date, or last change for deals not yet completed.', 'Por fecha de escritura, o último cambio si aún no se ha escriturado.')}</span>
      </div>
      <ErrorAlert error={q.error} />
      {q.isLoading ? <Loading /> : (
        <>
          <div className="kpis">
            <div className="card kpi"><span>{tx('Fees before tax', 'Honorarios sin impuestos')}</span><strong>{money(q.data?.totals.net)}</strong></div>
            <div className="card kpi"><span>{tx('Your share', 'Tu parte')}</span><strong>{money(q.data?.totals.mine)}</strong></div>
            <div className="card kpi"><span>{tx('Received', 'Cobrado')}</span><strong>{money(byStatus('received'))}</strong></div>
            <div className="card kpi"><span>{tx('Still to collect', 'Pendiente de cobro')}</span><strong>{money(byStatus('expected') + byStatus('invoiced'))}</strong></div>
          </div>
          <div className="card">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{tx('Deal', 'Operación')}</th>
                    <th>{tx('Stage', 'Etapa')}</th>
                    <th>{tx('Price', 'Precio')}</th>
                    <th>{tx('Fees', 'Honorarios')}</th>
                    <th className="hide-mobile">{tx('Shares', 'Reparto')}</th>
                    <th>{tx('Status', 'Estado')}</th>
                  </tr>
                </thead>
                <tbody>
                  {q.data?.items.map((d) => (
                    <tr key={d.id}>
                      <td><Link className="row-link" to={`/deals/${d.id}`}>{d.title}</Link><div className="small muted">{d.deedDate ? formatDate(d.deedDate as string) : ''}</div></td>
                      <td><DealStageBadge stage={d.stage} /></td>
                      <td className="small">{money(d.commission?.price)}</td>
                      <td className="small">{money(d.commission?.net)}</td>
                      <td className="small hide-mobile">{d.commission?.lines.filter((l) => l.amount).map((l) => `${l.userId ? '' : tx('Agency', 'Agencia')} ${money(l.amount)}`.trim()).join(' · ')}</td>
                      <td className="small">{option((d.commissionStatus as string) ?? 'expected')}</td>
                    </tr>
                  ))}
                  {q.data?.items.length === 0 && <tr><td colSpan={6} className="muted">{tx('No commissions in this period.', 'No hay comisiones en este periodo.')}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function DealsPage() {
  const { tx, pick, locale, formatDate } = useI18n();
  const { can } = useSession();
  const labels = useDealStages();
  const directory = useDirectory();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState(params.get('q') ?? '');
  const view = (['board', 'commissions'] as const).find((v) => v === params.get('view')) ?? 'list';
  const filters = { q: params.get('q') ?? '', stage: params.get('stage') ?? '', responsibleUserId: params.get('agent') ?? '', open: params.get('open') ?? '' };
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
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

  return (
    <div className="page wide">
      <div className="page-head">
        <div>
          <h1>{tx('Deals', 'Operaciones')}</h1>
          <p>{view !== 'commissions' && list.data ? tx(`${items.length} deals`, `${items.length} operaciones`) : ' '}</p>
        </div>
        <div className="row">
          <div className="row" style={{ gap: 2 }}>
            <button className={`btn small ${view === 'list' ? '' : 'ghost'}`} onClick={() => set('view', '')} aria-pressed={view === 'list'}>{tx('List', 'Lista')}</button>
            <button className={`btn small ${view === 'board' ? '' : 'ghost'}`} onClick={() => set('view', 'board')} aria-pressed={view === 'board'}>{tx('Board', 'Tablero')}</button>
            <button className={`btn small ${view === 'commissions' ? '' : 'ghost'}`} onClick={() => set('view', 'commissions')} aria-pressed={view === 'commissions'}>{tx('Commissions', 'Comisiones')}</button>
          </div>
          {can('deal', 'create') && <button className="btn primary" onClick={() => setCreating(true)}>{tx('New deal', 'Nueva operación')}</button>}
        </div>
      </div>

      {view === 'commissions' ? (
        <Commissions />
      ) : (
        <>
          <div className="card card-pad filters">
            <form className="row" onSubmit={(e) => (e.preventDefault(), set('q', search.trim()))} style={{ flex: '1 1 260px' }}>
              <input className="input" type="search" placeholder={tx('Title, reference or buyer', 'Título, referencia o comprador')} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => set('q', search.trim())} style={{ flex: 1 }} />
            </form>
            {view === 'list' && (
              <select className="input" value={filters.stage} onChange={(e) => set('stage', e.target.value)} aria-label={tx('Stage', 'Etapa')}>
                <option value="">{tx('Every stage', 'Todas las etapas')}</option>
                {labels.stages.map((s) => <option key={s.key} value={s.key}>{pick(s.labelEn, s.labelEs)}</option>)}
              </select>
            )}
            <select className="input" value={filters.responsibleUserId} onChange={(e) => set('agent', e.target.value)} aria-label={tx('Agent', 'Agente')}>
              <option value="">{tx('Every agent', 'Todos los agentes')}</option>
              <option value="me">{tx('Mine', 'Mías')}</option>
              {directory.data?.map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
            </select>
            <label className="check small"><input type="checkbox" checked={!!filters.open} onChange={(e) => set('open', e.target.checked ? 'true' : '')} />{tx('In progress only', 'Solo en curso')}</label>
          </div>

          <ErrorAlert error={list.error} />
          {list.isLoading || !labels.ready ? (
            <Loading />
          ) : items.length === 0 && view === 'list' ? (
            <div className="card empty">
              {filters.q || filters.stage || filters.responsibleUserId || filters.open
                ? tx('No deal matches these filters.', 'Ninguna operación coincide con estos filtros.')
                : tx('No deals yet. Start one from a buyer, a property or with New deal. Offers from the website open one by themselves.', 'Aún no hay operaciones. Abre una desde un comprador, un inmueble o con Nueva operación. Las ofertas de la web abren una solas.')}
            </div>
          ) : view === 'board' ? (
            <Board items={items} />
          ) : (
            <div className="card">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{tx('Deal', 'Operación')}</th>
                      <th>{tx('Stage', 'Etapa')}</th>
                      <th>{tx('Price', 'Precio')}</th>
                      <th className="hide-mobile">{tx('Buyer', 'Comprador')}</th>
                      <th className="hide-mobile">{tx('Agent', 'Agente')}</th>
                      <th className="hide-mobile">{tx('Changed', 'Modificada')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <Link to={`/deals/${d.id}`} className="row-link">{d.title}</Link>
                          {d.source === 'website' && <span className="badge gold" style={{ marginLeft: 6 }}>{tx('Website', 'Web')}</span>}
                          <div className="small muted">{d.property ? `${d.property.reference} · ${d.property.title}` : ''}</div>
                        </td>
                        <td><DealStageBadge stage={d.stage} /></td>
                        <td className="small">{dealPrice(d) !== null ? formatPrice(dealPrice(d), locale) : ''}</td>
                        <td className="small hide-mobile">{d.buyerName}</td>
                        <td className="small hide-mobile">{d.responsibleName || <span className="muted">{tx('Unassigned', 'Sin asignar')}</span>}</td>
                        <td className="small muted hide-mobile">{formatDate(d.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
      {creating && <NewDealModal onClose={() => setCreating(false)} />}
    </div>
  );
}
