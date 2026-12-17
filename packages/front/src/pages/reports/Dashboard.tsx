import { useQuery } from '@tanstack/react-query';
import { FUNNEL_LABELS, PERIODS, PERIOD_LABELS, changePercent, type Compared, type Dashboard, type Period, type StageCount } from '@realvilla/shared';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { Avatar, ErrorAlert, Loading, STAGE_COLOR_HEX } from '../../ui';
import { formatPrice, useDirectory } from '../properties/shared';

/** The agency at a glance (brief: "Dashboard and reports"). Each figure opens the list behind it. */
export function DashboardPage() {
  const { tx, locale, formatDate } = useI18n();
  const { me } = useSession();
  const directory = useDirectory();
  const [params, setParams] = useSearchParams();
  const period = (PERIODS.find((p) => p === params.get('period')) ?? 'month') as Period;
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const agentId = params.get('agent') ?? '';
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const query = new URLSearchParams({ period });
  if (period === 'custom' && from && to) {
    query.set('from', from);
    query.set('to', to);
  }
  if (agentId) query.set('agentId', agentId);
  const waitingForDates = period === 'custom' && !(from && to);
  const q = useQuery({
    queryKey: ['dashboard', query.toString()],
    queryFn: () => api.get<Dashboard>(`/dashboard?${query}`),
    enabled: !waitingForDates,
  });
  const d = q.data;
  const money = (n: number) => formatPrice(n, locale);
  /** Lists open filtered to the agent being looked at, or to the person's own records. */
  const who = d?.agentId ?? (d?.scope === 'own' ? me?.user.id : '') ?? '';
  const agentParam = who ? `agent=${who}` : '';
  const listUrl = (path: string, extra = '') => {
    const qs = [extra, agentParam].filter(Boolean).join('&');
    return qs ? `${path}?${qs}` : path;
  };
  const agents = (directory.data ?? []).filter((u) => u.roleKey !== 'financial_advisor');
  const periodText = d ? `${formatDate(`${d.range.from}T12:00:00`)} – ${formatDate(`${d.range.to}T12:00:00`)}` : '';

  return (
    <div className="page dashboard">
      <div className="page-head">
        <div>
          <h1>{tx('Dashboard', 'Panel')}</h1>
          <p>
            {d?.scope === 'own' ? tx('Your own buyers, owners, listings and deals.', 'Tus compradores, propietarios, inmuebles y operaciones.') : tx('The whole agency.', 'Toda la agencia.')}
            {periodText && <span className="muted"> · {periodText}</span>}
          </p>
        </div>
        <div className="row no-print" style={{ gap: 8 }}>
          <button className="btn" onClick={() => window.print()}>{tx('Print or PDF', 'Imprimir o PDF')}</button>
          {d?.canExport && <a className="btn" href={`/api/dashboard/export.xlsx?${query}&locale=${locale}`}>Excel</a>}
        </div>
      </div>

      <div className="filters no-print">
        <div className="seg">
          {PERIODS.map((p) => (
            <button key={p} className={p === period ? 'active' : ''} onClick={() => set({ period: p === 'month' ? '' : p })}>
              {tx(PERIOD_LABELS[p].en, PERIOD_LABELS[p].es)}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <>
            <input className="input" type="date" value={from} onChange={(e) => set({ from: e.target.value })} aria-label={tx('From', 'Desde')} />
            <input className="input" type="date" value={to} onChange={(e) => set({ to: e.target.value })} aria-label={tx('To', 'Hasta')} />
          </>
        )}
        {d?.scope === 'agency' && (
          <select className="input" value={agentId} onChange={(e) => set({ agent: e.target.value })} style={{ maxWidth: 220 }}>
            <option value="">{tx('Whole agency', 'Toda la agencia')}</option>
            {agents.map((u) => (
              <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>
            ))}
          </select>
        )}
      </div>

      {waitingForDates && <div className="empty">{tx('Pick the first and last day.', 'Elige el primer y el último día.')}</div>}
      {q.error && <ErrorAlert error={q.error} />}
      {!waitingForDates && !d && !q.error && <Loading />}
      {d && (
        <div className="stack">
          <div className="kpis">
            <Kpi to={listUrl('/buyers')} label={tx('Active buyers', 'Compradores activos')} value={d.buyers.active} />
            <Kpi to={listUrl('/buyers', 'sort=created')} label={tx('New buyers', 'Compradores nuevos')} value={d.buyers.newInPeriod.value} compared={d.buyers.newInPeriod} />
            <Kpi to={listUrl('/properties', 'status=available')} label={tx('Available properties', 'Inmuebles disponibles')} value={d.properties.available} />
            <Kpi to={listUrl('/properties', 'status=reserved')} label={tx('Reserved', 'Reservados')} value={d.properties.reserved} />
            <Kpi to={listUrl('/properties', 'status=sold')} label={tx('Sold in the period', 'Vendidos en el periodo')} value={d.properties.sold.value} compared={d.properties.sold} />
            <Kpi to={listUrl('/properties')} label={tx('New listings', 'Captaciones nuevas')} value={d.properties.newListings.value} compared={d.properties.newListings} />
            {d.deals && <Kpi to={listUrl('/deals', 'open=true')} label={tx('Deals in progress', 'Operaciones en curso')} value={d.deals.inProgress} />}
            {d.deals && <Kpi to={listUrl('/deals', 'stage=offer_made')} label={tx('Pending offers', 'Ofertas pendientes')} value={d.deals.pendingOffers} />}
            {d.deals && <Kpi to={listUrl('/deals', 'stage=completed')} label={tx('Deals completed', 'Operaciones cerradas')} value={d.deals.completed.value} compared={d.deals.completed} />}
          </div>

          {d.commissions && (
            <div className="card card-pad">
              <div className="row between">
                <h3>{d.commissions.mineOnly ? tx('Your commission', 'Tu comisión') : tx('Commissions', 'Comisiones')}</h3>
                <Link className="small no-print" to="/deals?view=commissions">{tx('See every deal', 'Ver cada operación')}</Link>
              </div>
              <div className="kpis" style={{ marginTop: 12 }}>
                <Figure label={tx('Expected', 'Prevista')} value={money(d.commissions.expected)} />
                <Figure label={tx('Invoiced', 'Facturada')} value={money(d.commissions.invoiced)} />
                <Figure label={tx('Received in the period', 'Cobrada en el periodo')} value={money(d.commissions.received.value)} compared={d.commissions.received} />
                <Figure label={tx('Received this year', 'Cobrada este año')} value={money(d.commissions.receivedYear)} />
              </div>
            </div>
          )}

          <div className="grid-2">
            <Stages title={tx('Buyers by stage', 'Compradores por etapa')} stages={d.buyers.stages} link={(k) => listUrl('/buyers', `stage=${k}`)} />
            <Stages
              title={tx('Owners by stage', 'Propietarios por etapa')}
              stages={d.owners.stages}
              link={(k) => listUrl('/owners', `stage=${k}`)}
              note={d.owners.agreementsExpiring ? tx(`${d.owners.agreementsExpiring} agreements end in the next 30 days`, `${d.owners.agreementsExpiring} acuerdos vencen en los próximos 30 días`) : undefined}
            />
          </div>

          <div className="grid-2">
            <div className="card card-pad">
              <h3>{tx('Conversion', 'Conversión')}</h3>
              <p className="small muted">{tx('Buyers who arrived in the period, and how far they got.', 'Compradores que llegaron en el periodo y hasta dónde llegaron.')}</p>
              <Funnel funnel={d.funnel} />
            </div>
            <div className="card card-pad">
              <h3>{tx('Needs attention', 'Necesita atención')}</h3>
              <ul className="attention">
                <Attention to={`/tasks?view=overdue${d.scope === 'agency' && !d.agentId ? '&assignee=all' : ''}`} n={d.attention.overdueTasks} label={tx('Overdue tasks', 'Tareas vencidas')} />
                <Attention to={listUrl('/buyers', 'needsContact=true')} n={d.attention.uncontactedLeads} label={tx('Leads nobody has contacted yet', 'Leads que nadie ha contactado')} />
                <Attention to={listUrl('/properties', 'status=available')} n={d.attention.listingsWithoutViewings} label={tx('Listings with no viewings in 30 days', 'Inmuebles sin visitas en 30 días')} />
                <Attention to="/documents?expiring=30" n={d.attention.expiringDocuments} label={tx('Documents that expire within 30 days', 'Documentos que caducan en 30 días')} />
              </ul>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-pad" style={{ paddingBottom: 8 }}><h3>{tx('Lead sources', 'Orígenes de los leads')}</h3></div>
              {d.sources.length ? (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>{tx('Source', 'Origen')}</th><th className="num">Leads</th><th className="num">{tx('Converted', 'Convertidos')}</th><th className="num">%</th></tr>
                    </thead>
                    <tbody>
                      {d.sources.map((s) => (
                        <tr key={s.source}>
                          <td>{s.source === 'unknown' ? tx(s.label.en, s.label.es) : <Link to={listUrl('/buyers', `source=${s.source}`)}>{tx(s.label.en, s.label.es)}</Link>}</td>
                          <td className="num">{s.leads}</td>
                          <td className="num">{s.converted}</td>
                          <td className="num">{s.leads ? Math.round((s.converted / s.leads) * 100) : 0}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="empty">{tx('No new leads in this period.', 'No hay leads nuevos en este periodo.')}</div>}
            </div>
            {d.deals && (
              <div className="card">
                <div className="card-pad" style={{ paddingBottom: 8 }}><h3>{tx('Next deal deadlines', 'Próximos plazos de las operaciones')}</h3></div>
                {d.deals.deadlines.length ? (
                  <div className="table-wrap">
                    <table className="table">
                      <tbody>
                        {d.deals.deadlines.map((x) => (
                          <tr key={x.dealId}>
                            <td><Link to={`/deals/${x.dealId}`}>{x.title}</Link><div className="small muted">{tx(x.label.en, x.label.es)}</div></td>
                            <td className="num">{formatDate(`${x.date}T12:00:00`)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <div className="empty">{tx('No dates coming up.', 'No hay fechas próximas.')}</div>}
              </div>
            )}
          </div>

          {d.team && (
            <div className="card">
              <div className="card-pad" style={{ paddingBottom: 8 }}><h3>{tx('Team', 'Equipo')}</h3></div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{tx('Agent', 'Agente')}</th>
                      <th className="num">{tx('New leads', 'Leads nuevos')}</th>
                      <th className="num">{tx('Overdue tasks', 'Tareas vencidas')}</th>
                      <th className="num">{tx('Viewings', 'Visitas')}</th>
                      <th className="num">{tx('Offers', 'Ofertas')}</th>
                      <th className="num">{tx('Deals closed', 'Operaciones cerradas')}</th>
                      {d.commissions && <th className="num">{tx('Commission', 'Comisión')}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {d.team.map((r) => (
                      <tr key={r.userId}>
                        <td>
                          <button className="link-button" onClick={() => set({ agent: r.userId })}>
                            <Avatar name={r.name} color={r.avatarColor} size={24} /> {r.name}
                          </button>
                        </td>
                        <td className="num">{r.newLeads}</td>
                        <td className={`num${r.overdueTasks ? ' danger-text' : ''}`}>{r.overdueTasks}</td>
                        <td className="num">{r.viewings}</td>
                        <td className="num">{r.offers}</td>
                        <td className="num">{r.deals}</td>
                        {d.commissions && <td className="num">{money(r.commission)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Change({ compared }: { compared: Compared }) {
  const { tx } = useI18n();
  const p = changePercent(compared);
  const text = p === null ? tx(`${compared.previous} before`, `${compared.previous} antes`) : `${p > 0 ? '+' : ''}${p}% ${tx('on the period before', 'vs. periodo anterior')}`;
  return <span className={`small ${p === null || p === 0 ? 'muted' : p > 0 ? 'up' : 'down'}`}>{text}</span>;
}

function Kpi({ to, label, value, compared }: { to: string; label: string; value: ReactNode; compared?: Compared }) {
  return (
    <Link to={to} className="card kpi">
      <span className="small muted">{label}</span>
      <strong>{value}</strong>
      {compared && <Change compared={compared} />}
    </Link>
  );
}

function Figure({ label, value, compared }: { label: string; value: ReactNode; compared?: Compared }) {
  return (
    <div className="kpi" style={{ padding: 0 }}>
      <span className="small muted">{label}</span>
      <strong>{value}</strong>
      {compared && <Change compared={compared} />}
    </div>
  );
}

function Stages({ title, stages, link, note }: { title: string; stages: StageCount[]; link: (key: string) => string; note?: string }) {
  const { tx } = useI18n();
  const max = Math.max(1, ...stages.map((s) => s.count));
  return (
    <div className="card card-pad">
      <h3>{title}</h3>
      {note && <p className="small" style={{ color: 'var(--warn)' }}>{note}</p>}
      <div className="bars">
        {stages.map((s) => (
          <Link key={s.key} to={link(s.key)} className="bar-row">
            <span className="bar-label">{tx(s.label.en, s.label.es)}</span>
            <span className="bar-track"><span className="bar-fill" style={{ width: `${(s.count / max) * 100}%`, background: STAGE_COLOR_HEX[s.color] ?? '#999' }} /></span>
            <span className="bar-num">{s.count}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function Funnel({ funnel }: { funnel: Dashboard['funnel'] }) {
  const { tx } = useI18n();
  const top = Math.max(1, funnel[0]?.count ?? 0);
  return (
    <div className="bars">
      {funnel.map((s, i) => {
        const before = i ? funnel[i - 1].count : 0;
        const drop = i && before ? Math.round(((before - s.count) / before) * 100) : null;
        return (
          <div key={s.step} className="bar-row">
            <span className="bar-label">{tx(FUNNEL_LABELS[s.step].en, FUNNEL_LABELS[s.step].es)}</span>
            <span className="bar-track"><span className="bar-fill" style={{ width: `${(s.count / top) * 100}%`, background: 'var(--gold)' }} /></span>
            <span className="bar-num">
              {s.count}
              {drop !== null && drop > 0 && <span className="small muted"> −{drop}%</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Attention({ to, n, label }: { to: string; n: number; label: string }) {
  return (
    <li>
      <Link to={to} className={n ? 'alarm' : ''}>
        <strong>{n}</strong>
        <span>{label}</span>
      </Link>
    </li>
  );
}
