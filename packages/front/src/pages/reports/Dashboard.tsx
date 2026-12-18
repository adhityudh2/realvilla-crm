import { SortTh, useSort } from '@/components/sort';
import { useQuery } from '@tanstack/react-query';
import { FUNNEL_LABELS, PERIODS, PERIOD_LABELS, changePercent, type Compared, type Dashboard, type Period, type StageCount } from '@realvilla/shared';
import { ChevronRightIcon, PrinterIcon, SheetIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader, PageMenu } from '@/components/page-header';
import { SelectField } from '@/components/select-field';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { DateField } from '@/components/date-field';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { Avatar, ErrorAlert, Loading, STAGE_COLOR_HEX } from '../../ui';
import { wallYmd } from '../../lib/zone';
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
  const sources = useSort(d?.sources ?? [], {
    source: (s) => tx(s.label.en, s.label.es),
    leads: (s) => s.leads,
    converted: (s) => s.converted,
    rate: (s) => (s.leads ? s.converted / s.leads : 0),
  });
  const team = useSort(d?.team ?? [], {
    name: (r) => r.name,
    newLeads: (r) => r.newLeads,
    overdue: (r) => r.overdueTasks,
    viewings: (r) => r.viewings,
    offers: (r) => r.offers,
    deals: (r) => r.deals,
    commission: (r) => r.commission,
  });
  /** Lists open filtered to the agent being looked at, or to the person's own records. */
  const who = d?.agentId ?? (d?.scope === 'own' ? me?.user.id : '') ?? '';
  const agentParam = who ? `agent=${who}` : '';
  const listUrl = (path: string, extra = '') => {
    const qs = [extra, agentParam].filter(Boolean).join('&');
    return qs ? `${path}?${qs}` : path;
  };
  const agents = (directory.data ?? []).filter((u) => u.roleKey !== 'financial_advisor');
  const periodText = d ? `${formatDate(`${d.range.from}T12:00:00`)} – ${formatDate(`${d.range.to}T12:00:00`)}` : '';

  const attention = d
    ? [
        { to: `/tasks?view=overdue${d.scope === 'agency' && !d.agentId ? '&assignee=all' : ''}`, n: d.attention.overdueTasks, label: tx('Overdue tasks', 'Tareas vencidas') },
        { to: listUrl('/buyers', 'needsContact=true'), n: d.attention.uncontactedLeads, label: tx('Leads nobody has contacted yet', 'Leads que nadie ha contactado') },
        { to: listUrl('/properties', 'status=available'), n: d.attention.listingsWithoutViewings, label: tx('Listings with no viewings in 30 days', 'Inmuebles sin visitas en 30 días') },
        { to: '/documents?expiring=30', n: d.attention.expiringDocuments, label: tx('Documents that expire within 30 days', 'Documentos que caducan en 30 días') },
      ].sort((a, b) => Number(!a.n) - Number(!b.n))
    : [];
  const daysUntil = (ymd: string) => Math.round((Date.parse(`${ymd}T12:00:00`) - Date.parse(`${wallYmd(new Date())}T12:00:00`)) / 86_400_000);
  const inDays = (n: number) => (n < 0 ? tx(`${-n} days late`, `hace ${-n} días`) : n === 0 ? tx('Today', 'Hoy') : n === 1 ? tx('Tomorrow', 'Mañana') : tx(`In ${n} days`, `En ${n} días`));
  const [chartsOpen, setChartsOpen] = useState(() => localStorage.getItem('rv-dashboard-charts') !== 'closed');
  const toggleCharts = (v: boolean) => {
    localStorage.setItem('rv-dashboard-charts', v ? 'open' : 'closed');
    setChartsOpen(v);
  };

  return (
    <div className="page dashboard">
      <PageHeader
        title={tx('Dashboard', 'Panel')}
        description={
          <>
            {d?.scope === 'own' ? tx('Your own buyers, owners, listings and deals.', 'Tus compradores, propietarios, inmuebles y operaciones.') : tx('The whole agency.', 'Toda la agencia.')}
            {periodText && <span className="tabular-nums"> · {periodText}</span>}
          </>
        }
        actions={
          <span className="no-print">
            <PageMenu label={tx('More', 'Más')}>
              <DropdownMenuItem onSelect={() => window.print()}><PrinterIcon />{tx('Print or PDF', 'Imprimir o PDF')}</DropdownMenuItem>
              {d?.canExport && (
                <DropdownMenuItem asChild>
                  <a href={`/api/dashboard/export.xlsx?${query}&locale=${locale}`}><SheetIcon />{tx('Download Excel', 'Descargar Excel')}</a>
                </DropdownMenuItem>
              )}
            </PageMenu>
          </span>
        }
      />

      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" value={period} onValueChange={(v) => v && set({ period: v === 'month' ? '' : v })} className="bg-card">
          {PERIODS.map((p) => (
            <ToggleGroupItem key={p} value={p} className="px-3">{tx(PERIOD_LABELS[p].en, PERIOD_LABELS[p].es)}</ToggleGroupItem>
          ))}
        </ToggleGroup>
        {period === 'custom' && (
          <>
            <DateField className="w-44 bg-card" value={from} max={to || undefined} onChange={(v) => set({ from: v })} aria-label={tx('From', 'Desde')} placeholder={tx('From', 'Desde')} />
            <DateField className="w-44 bg-card" value={to} min={from || undefined} onChange={(v) => set({ to: v })} aria-label={tx('To', 'Hasta')} placeholder={tx('To', 'Hasta')} />
          </>
        )}
        {d?.scope === 'agency' && (
          <SelectField
            className="ml-auto w-auto min-w-48"
            value={agentId}
            onChange={(v) => set({ agent: v })}
            aria-label={tx('Agent', 'Agente')}
            emptyLabel={tx('Whole agency', 'Toda la agencia')}
            options={agents.map((u) => ({ value: u.id, label: `${u.firstName} ${u.lastName}`.trim() }))}
          />
        )}
      </div>

      {waitingForDates && <div className="empty">{tx('Pick the first and last day.', 'Elige el primer y el último día.')}</div>}
      {q.error && <ErrorAlert error={q.error} />}
      {!waitingForDates && !d && !q.error && <Loading />}
      {d && (
        <div className="flex flex-col gap-4">
          {/* What to act on comes first (audit, "Panel"). */}
          <div className={`grid gap-4 ${d.deals ? 'lg:grid-cols-2' : ''}`}>
            <Card className="gap-0 py-0">
              <CardHeader className="px-4 pt-4 pb-2"><CardTitle>{tx('Needs attention', 'Necesita atención')}</CardTitle></CardHeader>
              <CardContent className="px-0 pb-1">
                {attention.some((a) => a.n) ? (
                  <ul className="m-0 list-none p-0">
                    {attention.map((a) => <Attention key={a.label} {...a} />)}
                  </ul>
                ) : (
                  <p className="px-4 pb-3 text-sm text-muted-foreground">{tx('Nothing is late. All up to date.', 'Nada atrasado. Todo al día.')}</p>
                )}
              </CardContent>
            </Card>
            {d.deals && (
              <Card className="gap-0 py-0">
                <CardHeader className="px-4 pt-4 pb-2"><CardTitle>{tx('Next deal deadlines', 'Próximos plazos')}</CardTitle></CardHeader>
                <CardContent className="px-0 pb-1">
                  {d.deals.deadlines.length ? (
                    <ul className="m-0 list-none p-0">
                      {d.deals.deadlines.map((x) => (
                        <li key={`${x.dealId}-${x.date}`} className="border-t first:border-t-0">
                          <Link to={`/deals/${x.dealId}`} className="flex items-center gap-3 px-4 py-2.5 no-underline hover:bg-accent/50">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-foreground">{x.title}</span>
                              <span className="block text-xs text-muted-foreground">{tx(x.label.en, x.label.es)}</span>
                            </span>
                            <span className="shrink-0 text-right text-sm tabular-nums">
                              <span className="block text-foreground">{formatDate(`${x.date}T12:00:00`)}</span>
                              <span className={`block text-xs ${daysUntil(x.date) <= 3 ? 'text-destructive' : 'text-muted-foreground'}`}>{inDays(daysUntil(x.date))}</span>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-4 pb-3 text-sm text-muted-foreground">{tx('No dates coming up.', 'No hay fechas próximas.')}</p>
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Figures grouped by area, three each, with the change against the period before. */}
          <div className={`grid gap-4 ${d.deals ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
            <Group title={tx('Buyers', 'Compradores')}>
              <Figure to={listUrl('/buyers')} label={tx('Active', 'Activos')} value={d.buyers.active} />
              <Figure to={listUrl('/buyers', 'sort=created')} label={tx('New', 'Nuevos')} value={d.buyers.newInPeriod.value} compared={d.buyers.newInPeriod} />
              <Figure to={listUrl('/buyers', 'needsContact=true')} label={tx('Not contacted', 'Sin contactar')} value={d.attention.uncontactedLeads} tone="danger" />
            </Group>
            <Group title={tx('Properties', 'Inmuebles')}>
              <Figure
                to={listUrl('/properties', 'status=available')}
                label={tx('Available', 'Disponibles')}
                value={d.properties.available}
                hint={d.properties.reserved ? tx(`${d.properties.reserved} reserved`, `${d.properties.reserved} reservados`) : undefined}
              />
              <Figure to={listUrl('/properties')} label={tx('New listings', 'Captaciones')} value={d.properties.newListings.value} compared={d.properties.newListings} />
              <Figure to={listUrl('/properties', 'status=sold')} label={tx('Sold', 'Vendidos')} value={d.properties.sold.value} compared={d.properties.sold} />
            </Group>
            {d.deals && (
              <Group title={tx('Deals', 'Operaciones')}>
                <Figure to={listUrl('/deals', 'open=true')} label={tx('In progress', 'En curso')} value={d.deals.inProgress} />
                <Figure to={listUrl('/deals', 'stage=offer_made')} label={tx('Pending offers', 'Ofertas pendientes')} value={d.deals.pendingOffers} />
                <Figure to={listUrl('/deals', 'stage=completed')} label={tx('Closed', 'Cerradas')} value={d.deals.completed.value} compared={d.deals.completed} />
              </Group>
            )}
          </div>

          {d.commissions && (
            <Card className="gap-0 py-0">
              <CardHeader className="flex flex-row items-center justify-between px-4 pt-4 pb-2">
                <CardTitle>{d.commissions.mineOnly ? tx('Your commission', 'Tu comisión') : tx('Commissions', 'Comisiones')}</CardTitle>
                <Link className="no-print text-sm" to="/deals?view=commissions">{tx('See every deal', 'Ver cada operación')}</Link>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 pb-4 md:grid-cols-4">
                <Figure label={tx('Expected', 'Prevista')} value={money(d.commissions.expected)} />
                <Figure label={tx('Invoiced', 'Facturada')} value={money(d.commissions.invoiced)} />
                <Figure label={tx('Received in the period', 'Cobrada en el periodo')} value={money(d.commissions.received.value)} raw={d.commissions.received.value} compared={d.commissions.received} money={money} />
                <Figure label={tx('Received this year', 'Cobrada este año')} value={money(d.commissions.receivedYear)} raw={d.commissions.receivedYear} />
              </CardContent>
            </Card>
          )}

          {/* Analysis: useful, but not what to act on today, so it folds away. */}
          <Collapsible open={chartsOpen} onOpenChange={toggleCharts}>
            <CollapsibleTrigger asChild>
              <button type="button" className="flex w-full items-center gap-2 py-1 text-left text-sm font-medium text-muted-foreground hover:text-foreground">
                <ChevronRightIcon className={`size-4 transition-transform ${chartsOpen ? 'rotate-90' : ''}`} />
                {tx('Analysis: stages, conversion and lead sources', 'Análisis: etapas, conversión y orígenes')}
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-3 flex flex-col gap-4">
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
                <div className="card">
                  <div className="card-pad" style={{ paddingBottom: 8 }}><h3>{tx('Lead sources', 'Orígenes de los leads')}</h3></div>
                  {d.sources.length ? (
                    <div className="table-wrap">
                      <table className="table">
                        <thead>
                          <tr>
                            <SortTh label={tx('Source', 'Origen')} sortKey="source" {...sources} />
                            <SortTh className="num" label="Leads" sortKey="leads" {...sources} />
                            <SortTh className="num" label={tx('Converted', 'Convertidos')} sortKey="converted" {...sources} />
                            <SortTh className="num" label="%" sortKey="rate" {...sources} />
                          </tr>
                        </thead>
                        <tbody>
                          {sources.sorted.map((s) => (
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
                  ) : <p className="px-4 pb-4 text-sm text-muted-foreground">{tx('No new leads in this period.', 'No hay leads nuevos en este periodo.')}</p>}
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>

          {d.team && (
            <div className="card">
              <div className="card-pad" style={{ paddingBottom: 8 }}><h3>{tx('Team', 'Equipo')}</h3></div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <SortTh label={tx('Agent', 'Agente')} sortKey="name" {...team} />
                      <SortTh className="num" label={tx('New leads', 'Leads nuevos')} sortKey="newLeads" {...team} />
                      <SortTh className="num" label={tx('Overdue tasks', 'Tareas vencidas')} sortKey="overdue" {...team} />
                      <SortTh className="num" label={tx('Viewings', 'Visitas')} sortKey="viewings" {...team} />
                      <SortTh className="num" label={tx('Offers', 'Ofertas')} sortKey="offers" {...team} />
                      <SortTh className="num" label={tx('Deals closed', 'Operaciones cerradas')} sortKey="deals" {...team} />
                      {d.commissions && <SortTh className="num" label={tx('Commission', 'Comisión')} sortKey="commission" {...team} />}
                    </tr>
                  </thead>
                  <tbody>
                    {team.sorted.map((r) => (
                      <tr key={r.userId}>
                        <td>
                          <button className="link-button" onClick={() => set({ agent: r.userId })}>
                            <Avatar name={r.name} color={r.avatarColor} size={24} /> {r.name}
                          </button>
                        </td>
                        <td className={`num${r.newLeads ? '' : ' muted'}`}>{r.newLeads}</td>
                        <td className={`num${r.overdueTasks ? ' danger-text' : ' muted'}`}>{r.overdueTasks}</td>
                        <td className={`num${r.viewings ? '' : ' muted'}`}>{r.viewings}</td>
                        <td className={`num${r.offers ? '' : ' muted'}`}>{r.offers}</td>
                        <td className={`num${r.deals ? '' : ' muted'}`}>{r.deals}</td>
                        {d.commissions && <td className={`num${r.commission ? '' : ' muted'}`}>{money(r.commission)}</td>}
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

/** The change against the period before, as a plain count ("+2 vs. the period before"). */
function Change({ compared, money }: { compared: Compared; money?: (n: number) => string }) {
  const { tx } = useI18n();
  const diff = compared.value - compared.previous;
  const p = changePercent(compared);
  const amount = money ? money(Math.abs(diff)) : String(Math.abs(diff));
  const text = diff === 0 ? tx('Same as the period before', 'Igual que el periodo anterior') : `${diff > 0 ? '+' : '−'}${amount}${p !== null && !money ? ` (${p > 0 ? '+' : ''}${p}%)` : ''} ${tx('vs. period before', 'vs. periodo anterior')}`;
  return <span className={`text-xs tabular-nums ${diff === 0 ? 'text-muted-foreground' : diff > 0 ? 'text-[var(--success)]' : 'text-destructive'}`}>{text}</span>;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="px-4 pt-4 pb-1"><CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-3 gap-2 px-2 pb-3">{children}</CardContent>
    </Card>
  );
}

/**
 * One figure. Big only when it asks for something; a zero is small and grey, so the eye goes to what counts
 * (audit, rule 6). With `to` the figure opens the list behind it.
 */
function Figure({ to, label, value, raw, hint, compared, tone, money }: { to?: string; label: string; value: ReactNode; raw?: number; hint?: string; compared?: Compared; tone?: 'danger'; money?: (n: number) => string }) {
  const n = typeof value === 'number' ? value : raw;
  const zero = n === 0;
  const body = (
    <>
      <span className="text-xs text-muted-foreground">{label}</span>
      <strong className={`font-sans font-semibold tracking-tight tabular-nums lining-nums ${zero ? 'text-lg text-muted-foreground' : 'text-2xl'} ${tone === 'danger' && !zero ? 'text-destructive' : ''}`}>{value}</strong>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      {compared && <Change compared={compared} money={money} />}
    </>
  );
  return to ? (
    <Link to={to} className="flex min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5 text-foreground no-underline hover:bg-accent/60">{body}</Link>
  ) : (
    <div className="flex min-w-0 flex-col gap-0.5">{body}</div>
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
    <li className="border-t first:border-t-0">
      <Link to={to} className="flex items-center gap-3 px-4 py-2.5 no-underline hover:bg-accent/50">
        <span className={`w-9 shrink-0 text-right font-semibold tabular-nums ${n ? 'text-lg text-destructive' : 'text-sm text-muted-foreground'}`}>{n}</span>
        <span className={`text-sm ${n ? 'text-foreground' : 'text-muted-foreground'}`}>{label}</span>
      </Link>
    </li>
  );
}
