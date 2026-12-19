import { TeamMembers } from '@/components/team-members';
import { statusOption, StatusIcon } from '@/components/status-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useWebsiteAttributes } from '../properties/shared';
import type { MatchState, WhatsappAlertResult } from '@realvilla/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, Modal, useToast } from '../../ui';
import { SelectField } from '@/components/select-field';
import { LinkNotice, type Unlinked } from '@/components/link-notice';
import { useAgentName, waNumber } from '../contacts/shared';
import { formatPrice, useLabels } from '../properties/shared';
import { useIntegrationsAvailable } from '../../integrations';
import { RowCheck } from '@/components/ui/checkbox';
import { SortButton, ariaSort, useSort } from '@/components/sort';
import { HandshakeIcon } from 'lucide-react';
import { NewDealModal } from '../deals/shared';

interface MatchBase {
  score: number | null;
  stretch: boolean;
  matched: string[];
  missed: string[];
  extras: { matched: string[]; total: number };
  state: MatchState | null;
  sentAt: string | null;
}
interface PropertyCard {
  id: string;
  reference: string;
  title: string;
  price: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  builtArea: number | null;
  municipality: string | null;
  responsibleUserId: string | null;
}
type BuyerMatch = MatchBase & { property: PropertyCard };
type PropertyMatch = MatchBase & { buyer: { id: string; name: string; stage: string; responsibleUserId: string | null; maxBudget: number | null } };

const CRITERIA: Record<string, [string, string]> = {
  location: ['Zone', 'Zona'],
  type: ['Type', 'Tipo'],
  bedrooms: ['Bedrooms', 'Dormitorios'],
  bathrooms: ['Bathrooms', 'Baños'],
  area: ['Size', 'Superficie'],
  price: ['Price', 'Precio'],
  garage: ['Garage', 'Garaje'],
  terrace: ['Terrace', 'Terraza'],
  pool: ['Pool', 'Piscina'],
  lift: ['Lift', 'Ascensor'],
  garden: ['Garden', 'Jardín'],
  seaView: ['Sea view', 'Vistas al mar'],
};

/** The order a match moves through, for sorting by state. */
const STATE_ORDER: MatchState[] = ['sent', 'viewed', 'interested', 'rejected'];

const STATE_LABELS: Record<MatchState, [string, string]> = {
  sent: ['Sent', 'Enviado'],
  viewed: ['Viewed', 'Visto'],
  interested: ['Interested', 'Le interesa'],
  rejected: ['Not for them', 'Descartado'],
};

function Fit({ m }: { m: MatchBase }) {
  const { tx, locale } = useI18n();
  const attrs = useWebsiteAttributes();
  const label = (k: string) => {
    if (CRITERIA[k]) return tx(...CRITERIA[k]);
    // A website attribute criterion: "attr:<Sanity id>".
    const a = k.startsWith('attr:') ? attrs.data?.find((x) => x.sanityId === k.slice(5)) : undefined;
    return a ? (locale === 'es' ? a.labelEs || a.labelEn : a.labelEn || a.labelEs) : tx('a feature', 'una característica');
  };
  return (
    <div className="small">
      {m.score == null ? (
        <span className="badge" title={tx('This buyer has no search criteria yet, so there is nothing to score.', 'Este comprador aún no tiene criterios de búsqueda, así que no hay nada que puntuar.')}>{tx('No criteria', 'Sin criterios')}</span>
      ) : (
        <span className={`badge${m.stretch ? ' warn' : m.score >= 80 ? ' ok' : ''}`}>{m.score}%</span>
      )}
      {m.stretch && <span className="badge warn" style={{ marginLeft: 4 }}>{tx('Over budget', 'Sobre presupuesto')}</span>}
      {m.extras.total > 0 && <span className="muted" style={{ marginLeft: 6 }}>{tx(`${m.extras.matched.length} of ${m.extras.total} extras`, `${m.extras.matched.length} de ${m.extras.total} extras`)}</span>}
      {m.missed.length > 0 && <div className="muted">{tx('Missing', 'Falta')}: {m.missed.map(label).join(', ')}</div>}
    </div>
  );
}

/** Properties that fit a buyer's search, to send to them. */
export function BuyerMatches({ buyerId, buyerName }: { buyerId: string; buyerName: string }) {
  const { tx, count, locale, errorText } = useI18n();
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const agentName = useAgentName();
  const labels = useLabels();
  const [showRejected, setShowRejected] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [dealFor, setDealFor] = useState<{ id: string; name: string } | null>(null);
  const q = useQuery({
    queryKey: ['matches', 'buyer', buyerId, showRejected],
    queryFn: () => api.get<{ hasSearch: boolean; items: BuyerMatch[] }>(`/matching/buyers/${buyerId}?includeRejected=${showRejected}`),
  });
  const mark = useMutation({
    mutationFn: (v: { propertyId: string; state: MatchState | null }) => api.put(`/matching/buyers/${buyerId}`, v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['matches'] }),
    onError: (e) => toast(errorText(e), true),
  });
  const { sorted, sort, onSort } = useSort(q.data?.items ?? [], {
    property: (m) => `${m.property.reference} ${m.property.title}`,
    price: (m) => m.property.price,
    fit: (m) => m.score,
    state: (m) => (m.state ? STATE_ORDER.indexOf(m.state) : null),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const d = q.data!;
  if (!d.hasSearch) {
    return <div className="empty">{tx('Fill in what this buyer wants (budget, zones, type) to see matching properties.', 'Rellena lo que busca este comprador (presupuesto, zonas, tipo) para ver inmuebles que encajan.')}</div>;
  }
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(0, 20));
  const canSend = can('buyer', 'edit');
  const canDeal = can('deal', 'create');
  const allPicked = d.items.length > 0 && d.items.every((m) => picked.includes(m.property.id));
  return (
    <div className="stack tight">
      <div className="row between">
        <h3>{count(d.items.length, ['matching property', 'matching properties'], ['inmueble que encaja', 'inmuebles que encajan'])}</h3>
        <div className="row">
          <button className="btn ghost small" onClick={() => setShowRejected(!showRejected)}>{showRejected ? tx('Hide rejected', 'Ocultar descartados') : tx('Show rejected', 'Ver descartados')}</button>
          {canSend && (
            <button className="btn primary small" disabled={!picked.length} onClick={() => setSending(true)}>
              {tx(`Send ${picked.length || ''} to ${buyerName}`, `Enviar ${picked.length || ''} a ${buyerName}`)}
            </button>
          )}
        </div>
      </div>
      {d.items.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {canSend && (
                  <th style={{ width: 52, padding: '0 4px' }}>
                    <RowCheck
                      checked={allPicked ? true : picked.length ? 'indeterminate' : false}
                      onChange={(on) => setPicked(on ? d.items.map((m) => m.property.id).slice(0, 20) : [])}
                      label={tx('Pick all', 'Elegir todos')}
                    />
                  </th>
                )}
                <th aria-sort={ariaSort(sort, 'property')}><SortButton label={tx('Property', 'Inmueble')} sortKey="property" sort={sort} onSort={onSort} /></th>
                <th aria-sort={ariaSort(sort, 'price')}><SortButton label={tx('Price', 'Precio')} sortKey="price" sort={sort} onSort={onSort} /></th>
                <th aria-sort={ariaSort(sort, 'fit')}><SortButton label={tx('Fit', 'Encaje')} sortKey="fit" sort={sort} onSort={onSort} /></th>
                <th aria-sort={ariaSort(sort, 'state')} style={{ textAlign: 'right' }}><SortButton label={tx('State', 'Estado')} sortKey="state" sort={sort} onSort={onSort} align="right" /></th>
                {canDeal && <th><span className="sr-only">{tx('Deal', 'Operación')}</span></th>}
              </tr>
            </thead>
            <tbody>
              {sorted.map((m) => (
                <tr
                  key={m.property.id}
                  className={picked.includes(m.property.id) ? 'selected' : undefined}
                  style={canSend ? { cursor: 'pointer' } : undefined}
                  onClick={(e) => {
                    // A click anywhere on the row ticks it, except on its links, buttons and menus.
                    if (!canSend || (e.target as HTMLElement).closest('a,button,input,label,[role=combobox],[role=option]')) return;
                    toggle(m.property.id);
                  }}
                >
                  {canSend && (
                    <td style={{ width: 52, padding: '0 4px' }}>
                      <RowCheck checked={picked.includes(m.property.id)} onChange={() => toggle(m.property.id)} label={`${tx('Pick', 'Elegir')} ${m.property.reference}`} />
                    </td>
                  )}
                  <td>
                    <Link className="row-link" to={`/properties/${m.property.id}`}>{m.property.reference} · {m.property.title}</Link>
                    <div className="small muted">
                      {[labels.item('municipalities', m.property.municipality), m.property.bedrooms != null ? tx(`${m.property.bedrooms} bed`, `${m.property.bedrooms} dorm.`) : '', m.property.builtArea ? `${m.property.builtArea} m²` : '', agentName(m.property.responsibleUserId)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }} className="tabular-nums">{formatPrice(m.property.price, locale)}</td>
                  <td><Fit m={m} /></td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {canSend ? (
                      <SelectField
                        size="sm"
                        className="ml-auto w-40"
                        value={m.state ?? ''}
                        disabled={mark.isPending}
                        aria-label={tx('State', 'Estado')}
                        onChange={(v) => mark.mutate({ propertyId: m.property.id, state: (v || null) as MatchState | null })}
                        emptyLabel={tx('Not sent', 'Sin enviar')}
                        placeholder={tx('Not sent', 'Sin enviar')}
                        options={(Object.keys(STATE_LABELS) as MatchState[]).map((s) => statusOption(s, tx(...STATE_LABELS[s])))}
                      />
                    ) : m.state ? (
                      <span className="badge"><StatusIcon value={m.state} />{tx(...STATE_LABELS[m.state])}</span>
                    ) : null}
                  </td>
                  {canDeal && (
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button className="btn small" title={tx('Start a deal with an offer for this property', 'Abrir una operación con una oferta por este inmueble')} onClick={() => setDealFor({ id: m.property.id, name: `${m.property.reference} · ${m.property.title}` })}>
                        <HandshakeIcon className="size-3.5" />
                        {tx('New deal', 'Nueva operación')}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">{tx('No available property fits this search right now.', 'Ahora mismo ningún inmueble disponible encaja con esta búsqueda.')}</div>
      )}
      {dealFor && <NewDealModal defaults={{ buyer: { id: buyerId, name: buyerName }, property: dealFor }} onClose={() => setDealFor(null)} />}
      {sending && (
        <SendModal
          buyerId={buyerId}
          propertyIds={picked}
          onClose={() => setSending(false)}
          onSent={() => (setSending(false), setPicked([]), qc.invalidateQueries({ queryKey: ['matches'] }), qc.invalidateQueries({ queryKey: ['contact'] }))}
        />
      )}
    </div>
  );
}

interface Preview {
  subject: string;
  text: string;
  locale: 'en' | 'es';
  phone: string | null;
  email: string | null;
  unlinked?: Unlinked[];
}

/** Shows the message before it goes, lets the agent edit it, then sends by email or opens WhatsApp. */
function SendModal({ buyerId, propertyIds, onClose, onSent }: { buyerId: string; propertyIds: string[]; onClose: () => void; onSent: () => void }) {
  const { tx, errorText } = useI18n();
  const toast = useToast();
  const [lang, setLang] = useState<'en' | 'es' | null>(null);
  const [text, setText] = useState<string | null>(null);
  const preview = useQuery({
    queryKey: ['matches', 'preview', buyerId, propertyIds.join(','), lang],
    queryFn: () => api.post<Preview>(`/matching/buyers/${buyerId}/preview`, { propertyIds, ...(lang ? { locale: lang } : {}) }),
  });
  const p = preview.data;
  const body = text ?? p?.text ?? '';
  const send = useMutation({
    mutationFn: (channel: 'email' | 'whatsapp') => api.post<Preview>(`/matching/buyers/${buyerId}/send`, { propertyIds, channel, locale: p?.locale, text: body }),
    onSuccess: (res, channel) => {
      if (channel === 'whatsapp') {
        const n = waNumber(res.phone);
        if (n) window.open(`https://wa.me/${n}?text=${encodeURIComponent(res.text)}`, '_blank', 'noopener');
        toast(tx('Opened WhatsApp and logged it on the timeline', 'WhatsApp abierto y anotado en la cronología'));
      } else toast(tx('Email sent', 'Email enviado'));
      onSent();
    },
    onError: (e) => toast(errorText(e), true),
  });
  return (
    <Modal
      title={tx('Send properties', 'Enviar inmuebles')}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" disabled={!p?.phone || send.isPending} onClick={() => send.mutate('whatsapp')}>{tx('Send by WhatsApp', 'Enviar por WhatsApp')}</button>
          <button className="btn primary" disabled={!p?.email || send.isPending} onClick={() => send.mutate('email')}>{tx('Send by email', 'Enviar por email')}</button>
        </>
      }
    >
      {preview.isLoading ? <Loading /> : preview.error ? <ErrorAlert error={preview.error} /> : (
        <div className="stack tight">
          <div className="row between">
            <span className="small muted">
              {[p?.email, p?.phone].filter(Boolean).join(' · ') || tx('This buyer has no email or phone.', 'Este comprador no tiene email ni teléfono.')}
            </span>
            <div className="seg">
              {(['es', 'en'] as const).map((l) => (
                <button key={l} className={p?.locale === l ? 'active' : ''} onClick={() => (setLang(l), setText(null))}>{l.toUpperCase()}</button>
              ))}
            </div>
          </div>
          {p?.email && <div className="small"><strong>{tx('Subject', 'Asunto')}:</strong> {p.subject}</div>}
          <LinkNotice unlinked={p?.unlinked} />
          <textarea className="input" rows={14} value={body} onChange={(e) => setText(e.target.value)} />
          <div className="small muted">{tx('Nothing is sent until you press a button below.', 'No se envía nada hasta que pulses un botón.')}</div>
        </div>
      )}
    </Modal>
  );
}

/** Buyers whose search fits a property. */
const ALERT_RESULTS: Record<WhatsappAlertResult['result'], [string, string]> = {
  sent: ['Sent', 'Enviado'],
  no_number: ['No phone number', 'Sin teléfono'],
  no_consent: ['No marketing consent', 'Sin consentimiento comercial'],
  opted_out: ['Asked not to get WhatsApp', 'Pidió no recibir WhatsApp'],
  already_sent: ['Already sent for this home', 'Ya enviado para este inmueble'],
  no_access: ['Not one of your buyers', 'No es uno de tus compradores'],
  failed: ['WhatsApp refused it', 'WhatsApp lo rechazó'],
};

/** Send the WhatsApp new-listing message to the chosen buyers, after a look at who gets it. */
function WhatsappAlertModal({ propertyId, buyers, onClose }: { propertyId: string; buyers: { id: string; name: string }[]; onClose: () => void }) {
  const { tx } = useI18n();
  const send = useMutation({ mutationFn: () => api.post<WhatsappAlertResult[]>(`/properties/${propertyId}/whatsapp-alert`, { buyerIds: buyers.map((b) => b.id) }) });
  const results = send.data;
  return (
    <Modal
      title={tx('Send a WhatsApp alert', 'Enviar aviso por WhatsApp')}
      onClose={onClose}
      footer={!results && <button className="btn primary" disabled={send.isPending} onClick={() => send.mutate()}>{tx(`Send to ${buyers.length}`, `Enviar a ${buyers.length}`)}</button>}
    >
      <div className="stack tight">
        {results ? (
          <table className="table">
            <tbody>
              {results.map((r) => (
                <tr key={r.buyerId}>
                  <td>{r.name}</td>
                  <td style={{ textAlign: 'right' }}><span className={`badge ${r.result === 'sent' ? 'ok' : r.result === 'failed' ? 'danger' : ''}`}><StatusIcon value={r.result} />{tx(...ALERT_RESULTS[r.result])}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <>
            <p style={{ margin: 0 }}>{tx('The approved new-listing message goes by WhatsApp to:', 'El mensaje aprobado de nuevo inmueble se envía por WhatsApp a:')}</p>
            <p className="small" style={{ margin: 0 }}>{buyers.map((b) => b.name).join(', ')}</p>
            <p className="small muted" style={{ margin: 0 }}>{tx('Only buyers who gave marketing consent and have a phone number get it. Each buyer gets it once per home.', 'Solo lo reciben los compradores con consentimiento comercial y teléfono. Cada comprador lo recibe una vez por inmueble.')}</p>
          </>
        )}
        <ErrorAlert error={send.error} />
      </div>
    </Modal>
  );
}

export function PropertyMatches({ propertyId }: { propertyId: string }) {
  const { tx, count, locale } = useI18n();
  const agentName = useAgentName();
  const available = useIntegrationsAvailable();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [alerting, setAlerting] = useState(false);
  const [requested, setRequested] = useState<string[]>([]);
  const request = useMutation({
    mutationFn: (agentId: string) => api.post(`/matching/properties/${propertyId}/request`, { agentId }),
    onSuccess: (_, agentId) => setRequested((ids) => [...ids, agentId]),
  });
  const q = useQuery({ queryKey: ['matches', 'property', propertyId], queryFn: () => api.get<{ items: PropertyMatch[]; otherAgents: { agentId: string; count: number }[]; canRequest: boolean }>(`/matching/properties/${propertyId}`) });
  const { sorted, sort, onSort } = useSort(q.data?.items ?? [], {
    buyer: (m) => m.buyer.name,
    fit: (m) => m.score,
    state: (m) => (m.state ? STATE_ORDER.indexOf(m.state) : null),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const items = q.data!.items;
  const total = items.length + (q.data?.otherAgents ?? []).reduce((sum, g) => sum + g.count, 0);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };
  const picked = items.filter((m) => chosen.has(m.buyer.id)).map((m) => ({ id: m.buyer.id, name: m.buyer.name }));
  return (
    <div className="stack tight">
      <div className="row">
        <h3 style={{ margin: 0 }}>{count(total, ['buyer this property fits', 'buyers this property fits'], ['comprador para este inmueble', 'compradores para este inmueble'])}</h3>
        <span className="spacer" />
        {available.whatsappAlerts && items.length > 0 && (
          <button className="btn small" disabled={!picked.length} onClick={() => setAlerting(true)}>
            {picked.length ? tx(`WhatsApp alert to ${picked.length}`, `Aviso WhatsApp a ${picked.length}`) : tx('Pick buyers for a WhatsApp alert', 'Elige compradores para un aviso WhatsApp')}
          </button>
        )}
      </div>
      {q.data?.otherAgents?.length ? (
        <section className="flex flex-col gap-3 rounded-lg border p-3">
          <strong className="text-sm">{tx('Matches with other agents', 'Coincidencias con otros agentes')}</strong>
          <p className="m-0 text-xs text-muted-foreground">{tx('Buyer details stay private until their agent approves access. Requests cover the matching buyers of the selected agent.', 'Los datos quedan privados hasta que su agente apruebe el acceso. Se solicita colaborar en las coincidencias del agente elegido.')}</p>
          {q.data.otherAgents.map((g) => (
            <div className="row" key={g.agentId}>
              <TeamMembers roles={[[g.agentId, count(g.count, ['matching buyer', 'matching buyers'], ['comprador compatible', 'compradores compatibles'])]]} />
              <span className="spacer" />
              {q.data?.canRequest && <button className="btn small" disabled={request.isPending || requested.includes(g.agentId)} onClick={() => request.mutate(g.agentId)}>
                {requested.includes(g.agentId) ? tx('Requested', 'Solicitado') : tx('Request collaboration', 'Solicitar colaboración')}
              </button>}
            </div>
          ))}
          <ErrorAlert error={request.error} />
        </section>
      ) : null}
      {items.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {available.whatsappAlerts && (
                  <th style={{ width: 52, padding: '0 4px' }}>
                    <RowCheck
                      checked={items.every((m) => chosen.has(m.buyer.id)) ? true : chosen.size ? 'indeterminate' : false}
                      onChange={(on) => setChosen(on ? new Set(items.map((m) => m.buyer.id)) : new Set())}
                      label={tx('Pick all', 'Elegir todos')}
                    />
                  </th>
                )}
                <th aria-sort={ariaSort(sort, 'buyer')}><SortButton label={tx('Buyer', 'Comprador')} sortKey="buyer" sort={sort} onSort={onSort} /></th>
                <th aria-sort={ariaSort(sort, 'fit')}><SortButton label={tx('Fit', 'Encaje')} sortKey="fit" sort={sort} onSort={onSort} /></th>
                <th aria-sort={ariaSort(sort, 'state')} style={{ textAlign: 'right' }}><SortButton label={tx('State', 'Estado')} sortKey="state" sort={sort} onSort={onSort} align="right" /></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((m) => (
                <tr
                  key={m.buyer.id}
                  className={chosen.has(m.buyer.id) ? 'selected' : undefined}
                  style={available.whatsappAlerts ? { cursor: 'pointer' } : undefined}
                  onClick={(e) => {
                    if (!available.whatsappAlerts || (e.target as HTMLElement).closest('a,button,input,label')) return;
                    toggle(m.buyer.id);
                  }}
                >
                  {available.whatsappAlerts && (
                    <td style={{ width: 52, padding: '0 4px' }}>
                      <RowCheck checked={chosen.has(m.buyer.id)} onChange={() => toggle(m.buyer.id)} label={m.buyer.name} />
                    </td>
                  )}
                  <td>
                    <Link className="row-link" to={`/buyers/${m.buyer.id}`}>{m.buyer.name}</Link>
                    <div className="small muted">
                      {[m.buyer.maxBudget ? `${tx('Budget', 'Presupuesto')} ${formatPrice(m.buyer.maxBudget, locale)}` : '', agentName(m.buyer.responsibleUserId)].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td><Fit m={m} /></td>
                  <td style={{ textAlign: 'right' }}>{m.state && <span className="badge"><StatusIcon value={m.state} />{tx(...STATE_LABELS[m.state])}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : total === 0 ? (
        <div className="empty">{tx('No matching buyers yet.', 'Aún no hay compradores compatibles.')}</div>
      ) : null}
      {alerting && <WhatsappAlertModal propertyId={propertyId} buyers={picked} onClose={() => (setAlerting(false), setChosen(new Set()))} />}
    </div>
  );
}
