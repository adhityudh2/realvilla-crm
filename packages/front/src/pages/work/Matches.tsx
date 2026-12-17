import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MatchState } from '@realvilla/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, Modal, useToast } from '../../ui';
import { useAgentName, waNumber } from '../contacts/shared';
import { formatPrice, useLabels } from '../properties/shared';

interface MatchBase {
  score: number;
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

const STATE_LABELS: Record<MatchState, [string, string]> = {
  sent: ['Sent', 'Enviado'],
  viewed: ['Viewed', 'Visto'],
  interested: ['Interested', 'Le interesa'],
  rejected: ['Not for them', 'Descartado'],
};

function Fit({ m }: { m: MatchBase }) {
  const { tx } = useI18n();
  const label = (k: string) => (CRITERIA[k] ? tx(...CRITERIA[k]) : k);
  return (
    <div className="small">
      <span className={`badge${m.stretch ? ' warn' : m.score >= 80 ? ' ok' : ''}`}>{m.score}%</span>
      {m.stretch && <span className="badge warn" style={{ marginLeft: 4 }}>{tx('Over budget', 'Sobre presupuesto')}</span>}
      {m.extras.total > 0 && <span className="muted" style={{ marginLeft: 6 }}>{tx(`${m.extras.matched.length} of ${m.extras.total} extras`, `${m.extras.matched.length} de ${m.extras.total} extras`)}</span>}
      {m.missed.length > 0 && <div className="muted">{tx('Missing', 'Falta')}: {m.missed.map(label).join(', ')}</div>}
    </div>
  );
}

/** Properties that fit a buyer's search, to send to them. */
export function BuyerMatches({ buyerId, buyerName }: { buyerId: string; buyerName: string }) {
  const { tx, locale, errorText } = useI18n();
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const agentName = useAgentName();
  const labels = useLabels();
  const [showRejected, setShowRejected] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const q = useQuery({
    queryKey: ['matches', 'buyer', buyerId, showRejected],
    queryFn: () => api.get<{ hasSearch: boolean; items: BuyerMatch[] }>(`/matching/buyers/${buyerId}?includeRejected=${showRejected}`),
  });
  const mark = useMutation({
    mutationFn: (v: { propertyId: string; state: MatchState | null }) => api.put(`/matching/buyers/${buyerId}`, v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['matches'] }),
    onError: (e) => toast(errorText(e), true),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const d = q.data!;
  if (!d.hasSearch) {
    return <div className="empty">{tx('Fill in what this buyer wants (budget, zones, type) to see matching properties.', 'Rellena lo que busca este comprador (presupuesto, zonas, tipo) para ver inmuebles que encajan.')}</div>;
  }
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(0, 20));
  const canSend = can('buyer', 'edit');
  return (
    <div className="stack tight">
      <div className="row between">
        <h3>{tx(`${d.items.length} matching properties`, `${d.items.length} inmuebles que encajan`)}</h3>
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
            <tbody>
              {d.items.map((m) => (
                <tr key={m.property.id}>
                  {canSend && (
                    <td style={{ width: 36 }}>
                      <input type="checkbox" checked={picked.includes(m.property.id)} onChange={() => toggle(m.property.id)} aria-label={tx('Pick', 'Elegir')} />
                    </td>
                  )}
                  <td>
                    <Link className="row-link" to={`/properties/${m.property.id}`}>{m.property.reference} · {m.property.title}</Link>
                    <div className="small muted">
                      {[formatPrice(m.property.price, locale), labels.item('municipalities', m.property.municipality), m.property.bedrooms != null ? tx(`${m.property.bedrooms} bed`, `${m.property.bedrooms} dorm.`) : '', m.property.builtArea ? `${m.property.builtArea} m²` : '', agentName(m.property.responsibleUserId)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </td>
                  <td><Fit m={m} /></td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {canSend ? (
                      <select className="input" style={{ width: 'auto', height: 30 }} value={m.state ?? ''} disabled={mark.isPending} onChange={(e) => mark.mutate({ propertyId: m.property.id, state: (e.target.value || null) as MatchState | null })} aria-label={tx('State', 'Estado')}>
                        <option value="">{tx('Not sent', 'Sin enviar')}</option>
                        {(Object.keys(STATE_LABELS) as MatchState[]).map((s) => <option key={s} value={s}>{tx(...STATE_LABELS[s])}</option>)}
                      </select>
                    ) : m.state ? (
                      <span className="badge">{tx(...STATE_LABELS[m.state])}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">{tx('No available property fits this search right now.', 'Ahora mismo ningún inmueble disponible encaja con esta búsqueda.')}</div>
      )}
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
          <textarea className="input" rows={14} value={body} onChange={(e) => setText(e.target.value)} />
          <div className="small muted">{tx('Nothing is sent until you press a button below.', 'No se envía nada hasta que pulses un botón.')}</div>
        </div>
      )}
    </Modal>
  );
}

/** Buyers whose search fits a property. */
export function PropertyMatches({ propertyId }: { propertyId: string }) {
  const { tx, locale } = useI18n();
  const agentName = useAgentName();
  const q = useQuery({ queryKey: ['matches', 'property', propertyId], queryFn: () => api.get<{ items: PropertyMatch[] }>(`/matching/properties/${propertyId}`) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const items = q.data!.items;
  return (
    <div className="stack tight">
      <h3>{tx(`${items.length} buyers this property fits`, `${items.length} compradores para este inmueble`)}</h3>
      {items.length ? (
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {items.map((m) => (
                <tr key={m.buyer.id}>
                  <td>
                    <Link className="row-link" to={`/buyers/${m.buyer.id}`}>{m.buyer.name}</Link>
                    <div className="small muted">
                      {[m.buyer.maxBudget ? `${tx('Budget', 'Presupuesto')} ${formatPrice(m.buyer.maxBudget, locale)}` : '', agentName(m.buyer.responsibleUserId)].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td><Fit m={m} /></td>
                  <td style={{ textAlign: 'right' }}>{m.state && <span className="badge">{tx(...STATE_LABELS[m.state])}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">{tx('No buyer you can see is searching for something like this.', 'Ningún comprador que puedas ver busca algo así.')}</div>
      )}
    </div>
  );
}
