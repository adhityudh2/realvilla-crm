import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CONSENT_CHANNELS, MANUAL_ACTIVITY_TYPES, OWNER_PROPERTY_ROLES, PORTAL_LINK_STATUSES, detectPortal, type ContactObject } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SelectField } from '../../components/select-field';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../components/ui/alert-dialog';
import { Button } from '../../components/ui/button';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { Avatar, ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { formatPrice, useDirectory, type PropertyRow } from '../properties/shared';
import { ACTIVITY_LABELS, CHANNEL_LABELS, CONSENT_LABELS, OBJECTS, StageBadge, useAgentName, type Activity, type ContactDetail, type ContactRow } from './shared';

type Saved = (c: ContactDetail) => void;

// ---------- timeline ----------

export function TimelineTab({ object, c }: { object: ContactObject; c: ContactDetail }) {
  const { tx, formatDate } = useI18n();
  const { me } = useSession();
  const qc = useQueryClient();
  const agentName = useAgentName();
  const base = `${OBJECTS[object].api}/${c.id}`;
  const key = ['contact', object, c.id, 'timeline'];
  const list = useQuery({ queryKey: key, queryFn: () => api.get<Activity[]>(`${base}/timeline`) });
  const [type, setType] = useState<string>('call');
  const [body, setBody] = useState('');
  const [when, setWhen] = useState('');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ['contact', object, c.id] });
  };
  const log = useMutation({
    mutationFn: () => api.post(`${base}/timeline`, { type, body, ...(when ? { occurredAt: new Date(when).toISOString() } : {}) }),
    onSuccess: () => {
      setBody('');
      setWhen('');
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: (activityId: string) => api.del(`${base}/timeline/${activityId}`), onSuccess: refresh });
  const label = (t: string) => {
    const l = ACTIVITY_LABELS[t];
    return l ? tx(l[0], l[1]) : t.replace(/_/g, ' ');
  };
  const manual = MANUAL_ACTIVITY_TYPES as readonly string[];
  return (
    <div className="stack">
      {c.permissions.edit && (
        <form className="stack tight" onSubmit={(e) => (e.preventDefault(), log.mutate())}>
          <div className="row">
            <select className="input" style={{ width: 'auto' }} value={type} onChange={(e) => setType(e.target.value)} aria-label={tx('Type', 'Tipo')}>
              {MANUAL_ACTIVITY_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}
            </select>
            <input className="input" style={{ width: 'auto' }} type="datetime-local" value={when} max={new Date().toISOString().slice(0, 16)} onChange={(e) => setWhen(e.target.value)} aria-label={tx('When', 'Cuándo')} />
            <span className="small muted">{tx('Leave empty for now.', 'Vacío para ahora.')}</span>
          </div>
          <textarea className="input" rows={3} placeholder={tx('What was said or agreed?', '¿Qué se habló o se acordó?')} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="row">
            <button className="btn primary small" disabled={log.isPending || (!body.trim() && type === 'note')}>{tx('Add to timeline', 'Añadir a la cronología')}</button>
            <ErrorAlert error={log.error} />
          </div>
        </form>
      )}
      {list.isLoading ? <Loading /> : (
        <ul className="timeline">
          {list.data?.map((a) => (
            <li key={a.id}>
              <span className="dot">{label(a.type).slice(0, 2).toUpperCase()}</span>
              <div>
                <div className="row small">
                  <strong>{label(a.type)}</strong>
                  <span className="muted">{formatDate(a.occurredAt, true)}{a.userId ? ` · ${agentName(a.userId) || tx('Former user', 'Usuario anterior')}` : ''}</span>
                  <span className="spacer" />
                  {manual.includes(a.type) && (a.userId === me?.user.id || me?.role.key === 'super_admin') && c.permissions.edit && (
                    <button className="btn ghost small" onClick={() => remove.mutate(a.id)} aria-label={tx('Remove entry', 'Quitar entrada')}>✕</button>
                  )}
                </div>
                {a.body && <div className="body">{a.body}</div>}
              </div>
            </li>
          ))}
          {list.data?.length === 0 && <li className="muted">{tx('Nothing logged yet.', 'Aún no hay nada registrado.')}</li>}
        </ul>
      )}
      <ErrorAlert error={remove.error} />
    </div>
  );
}

// ---------- consent ----------

interface ConsentRecord {
  id: string;
  kind: string;
  granted: boolean;
  channel: string;
  wording: string;
  at: string;
  recordedById: string | null;
  submissionId: string | null;
}

export function ConsentRecords({ object, c }: { object: ContactObject; c: ContactDetail }) {
  const { tx, formatDate } = useI18n();
  const qc = useQueryClient();
  const agentName = useAgentName();
  const base = `${OBJECTS[object].api}/${c.id}`;
  const key = ['contact', object, c.id, 'consents'];
  const list = useQuery({ queryKey: key, queryFn: () => api.get<ConsentRecord[]>(`${base}/consents`) });
  const kinds = ['privacy', 'contact', 'marketing', object === 'buyer' ? 'advisor' : 'publish'];
  const [form, setForm] = useState({ kind: 'privacy', granted: true, channel: 'in_person', wording: '' });
  const [open, setOpen] = useState(false);
  const add = useMutation({
    mutationFn: () => api.post(`${base}/consents`, form),
    onSuccess: () => {
      setOpen(false);
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ['contact', object, c.id] });
    },
  });
  const canEdit = c.permissions.edit && c.access.consent === 'edit';
  const pair = (m: Record<string, [string, string]>, k: string) => (m[k] ? tx(m[k][0], m[k][1]) : k);
  return (
    <div className="stack tight">
      <div className="row between">
        <h3>{tx('Consent records', 'Registro de consentimientos')}</h3>
        {canEdit && <button className="btn small" onClick={() => setOpen(true)}>{tx('Record consent', 'Registrar consentimiento')}</button>}
      </div>
      <p className="small muted">{tx('Each consent given or withdrawn, with how and when. Website forms add theirs with the exact wording shown.', 'Cada consentimiento dado o retirado, con cómo y cuándo. Los formularios web añaden el suyo con el texto exacto mostrado.')}</p>
      {list.isLoading ? <Loading /> : list.data?.length ? (
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {list.data.map((r) => (
                <tr key={r.id}>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{formatDate(r.at, true)}</td>
                  <td>
                    <strong>{pair(CONSENT_LABELS, r.kind)}</strong>{' '}
                    <span className={`badge ${r.granted ? 'ok' : 'danger'}`}>{r.granted ? tx('Given', 'Dado') : tx('Withdrawn', 'Retirado')}</span>
                    {r.wording && <div className="small muted">“{r.wording}”</div>}
                  </td>
                  <td className="small muted">{pair(CHANNEL_LABELS, r.channel)}{r.recordedById ? ` · ${agentName(r.recordedById)}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="small muted">{tx('No consent recorded yet.', 'Aún no hay consentimientos registrados.')}</p>
      )}
      {open && (
        <Modal
          title={tx('Record consent', 'Registrar consentimiento')}
          onClose={() => setOpen(false)}
          footer={<button className="btn primary" disabled={add.isPending} onClick={() => add.mutate()}>{tx('Save', 'Guardar')}</button>}
        >
          <div className="stack">
            <Field label={tx('Consent', 'Consentimiento')}>
              <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                {kinds.map((k) => <option key={k} value={k}>{pair(CONSENT_LABELS, k)}</option>)}
              </select>
            </Field>
            <div className="row">
              <label className="check"><input type="radio" checked={form.granted} onChange={() => setForm({ ...form, granted: true })} />{tx('Given', 'Dado')}</label>
              <label className="check"><input type="radio" checked={!form.granted} onChange={() => setForm({ ...form, granted: false })} />{tx('Withdrawn', 'Retirado')}</label>
            </div>
            <Field label={tx('How', 'Cómo')}>
              <select className="input" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>
                {CONSENT_CHANNELS.map((k) => <option key={k} value={k}>{pair(CHANNEL_LABELS, k)}</option>)}
              </select>
            </Field>
            <Field label={tx('Wording or note (optional)', 'Texto o nota (opcional)')}>
              <textarea className="input" rows={3} value={form.wording} onChange={(e) => setForm({ ...form, wording: e.target.value })} />
            </Field>
            <ErrorAlert error={add.error} />
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- portal links (buyers) ----------

interface PortalLink {
  id: string;
  url: string;
  portal: string;
  title: string;
  price: number | null;
  location: string;
  bedrooms: number | null;
  area: number | null;
  notes: string;
  status: string;
  sentAt: string | null;
  unavailable: boolean;
  collectionId: string | null;
}
interface Collection {
  id: string;
  name: string;
  sentAt: string | null;
}

const LINK_STATUS: Record<string, [string, string]> = {
  to_send: ['To send', 'Por enviar'],
  sent: ['Sent', 'Enviado'],
  interested: ['Interested', 'Interesado'],
  rejected: ['Not interested', 'No le interesa'],
  visited: ['Visited', 'Visitado'],
};

export function PortalLinksTab({ c }: { c: ContactDetail }) {
  const { tx, count, locale, formatDate } = useI18n();
  const qc = useQueryClient();
  const base = `/contacts/buyers/${c.id}`;
  const key = ['contact', 'buyer', c.id, 'portal'];
  const data = useQuery({ queryKey: key, queryFn: () => api.get<{ links: PortalLink[]; collections: Collection[] }>(`${base}/portal-links`) });
  const [form, setForm] = useState({ url: '', title: '', price: '', location: '' });
  const [selected, setSelected] = useState<string[]>([]);
  const [collectionName, setCollectionName] = useState('');
  const [sent, setSent] = useState<{ text: string; whatsappUrl: string | null; mailto: string | null } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const add = useMutation({
    mutationFn: () => api.post(`${base}/portal-links`, { url: form.url, title: form.title || undefined, location: form.location || undefined, price: form.price ? Number(form.price) : null }),
    onSuccess: () => (setForm({ url: '', title: '', price: '', location: '' }), refresh()),
  });
  const patch = useMutation({ mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.patch(`${base}/portal-links/${id}`, body), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.del(`${base}/portal-links/${id}`), onSuccess: refresh });
  const collect = useMutation({
    mutationFn: () => api.post(`${base}/collections`, { name: collectionName, linkIds: selected }),
    onSuccess: () => (setCollectionName(''), setSelected([]), refresh()),
  });
  const removeCollection = useMutation({ mutationFn: (id: string) => api.del(`${base}/collections/${id}`), onSuccess: refresh });
  const send = useMutation({
    mutationFn: (body: { collectionId?: string; linkIds?: string[]; channel: 'whatsapp' | 'email' }) =>
      api.post<{ text: string; whatsappUrl: string | null; mailto: string | null }>(`${base}/portal-links/send`, { ...body, locale }),
    onSuccess: (r) => (setSent(r), setSelected([]), refresh()),
  });
  if (data.isLoading) return <Loading />;
  const links = data.data?.links ?? [];
  const collections = data.data?.collections ?? [];
  const canEdit = c.permissions.edit;
  const portalName = form.url ? detectPortal(form.url).name : '';
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const statusLabel = (s: string) => (LINK_STATUS[s] ? tx(LINK_STATUS[s][0], LINK_STATUS[s][1]) : s);
  return (
    <div className="stack">
      <p className="small muted">
        {tx(
          'Listings from other portals (Idealista, Fotocasa and others) that you found for this buyer. Group them into a collection and send them together by WhatsApp or email.',
          'Anuncios de otros portales (Idealista, Fotocasa y otros) que encontraste para este comprador. Agrúpalos en una colección y envíalos juntos por WhatsApp o email.',
        )}
      </p>
      {canEdit && (
        <form className="card card-pad stack tight" style={{ boxShadow: 'none' }} onSubmit={(e) => (e.preventDefault(), add.mutate())}>
          <div className="grid2">
            <Field label={tx('Listing address', 'Dirección del anuncio')} hint={portalName ? tx(`Portal: ${portalName}`, `Portal: ${portalName}`) : undefined}>
              <input className="input" type="url" required placeholder="https://www.idealista.com/inmueble/…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
            </Field>
            <Field label={tx('Title (optional)', 'Título (opcional)')}>
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label={tx('Price (optional)', 'Precio (opcional)')}>
              <input className="input" type="number" min={0} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </Field>
            <Field label={tx('Location (optional)', 'Zona (opcional)')}>
              <input className="input" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            </Field>
          </div>
          <div className="row">
            <button className="btn primary small" disabled={add.isPending || !form.url}>{tx('Add listing', 'Añadir anuncio')}</button>
            <ErrorAlert error={add.error} />
          </div>
        </form>
      )}
      {links.length ? (
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {links.map((l) => (
                <tr key={l.id} style={l.unavailable ? { opacity: 0.55 } : undefined}>
                  {canEdit && <td style={{ width: 28 }}><input type="checkbox" className="check" checked={selected.includes(l.id)} disabled={l.unavailable} onChange={() => toggle(l.id)} aria-label={tx('Select', 'Seleccionar')} /></td>}
                  <td>
                    <a className="row-link" href={l.url} target="_blank" rel="noreferrer noopener">{l.title || l.portal}</a>
                    <div className="small muted">
                      {l.portal}
                      {l.location && ` · ${l.location}`}
                      {l.price !== null && ` · ${formatPrice(l.price, locale)}`}
                      {collections.find((x) => x.id === l.collectionId) && ` · ${collections.find((x) => x.id === l.collectionId)!.name}`}
                      {l.sentAt && ` · ${tx('sent', 'enviado')} ${formatDate(l.sentAt)}`}
                    </div>
                  </td>
                  <td>
                    <select className="input compact" value={l.status} disabled={!canEdit} onChange={(e) => patch.mutate({ id: l.id, body: { status: e.target.value } })}>
                      {PORTAL_LINK_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                    </select>
                  </td>
                  <td className="hide-mobile">
                    <label className="check small"><input type="checkbox" checked={l.unavailable} disabled={!canEdit} onChange={(e) => patch.mutate({ id: l.id, body: { unavailable: e.target.checked } })} />{tx('Gone', 'Ya no está')}</label>
                  </td>
                  <td style={{ textAlign: 'right' }}>{canEdit && <button className="btn ghost small" onClick={() => remove.mutate(l.id)} aria-label={tx('Remove', 'Quitar')}>✕</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted small">{tx('No listings saved yet.', 'Aún no hay anuncios guardados.')}</p>
      )}
      <ErrorAlert error={patch.error || remove.error} />
      {canEdit && selected.length > 0 && (
        <div className="save-bar">
          <span>{count(selected.length, ['selected', 'selected'], ['seleccionado', 'seleccionados'])}</span>
          <input className="input compact" style={{ width: 200, color: 'var(--ink)' }} placeholder={tx('Collection name', 'Nombre de la colección')} value={collectionName} onChange={(e) => setCollectionName(e.target.value)} />
          <button className="btn small" disabled={!collectionName.trim() || collect.isPending} onClick={() => collect.mutate()}>{tx('Save as collection', 'Guardar como colección')}</button>
          <span className="spacer" />
          <button className="btn small gold" disabled={send.isPending} onClick={() => send.mutate({ linkIds: selected, channel: 'whatsapp' })}>{tx('Send by WhatsApp', 'Enviar por WhatsApp')}</button>
          <button className="btn small" disabled={send.isPending} onClick={() => send.mutate({ linkIds: selected, channel: 'email' })}>{tx('Send by email', 'Enviar por email')}</button>
        </div>
      )}
      <ErrorAlert error={collect.error || send.error} />
      {collections.length > 0 && (
        <div>
          <h3>{tx('Collections', 'Colecciones')}</h3>
          <table className="table">
            <tbody>
              {collections.map((col) => (
                <tr key={col.id}>
                  <td><strong>{col.name}</strong> <span className="small muted">{count(links.filter((l) => l.collectionId === col.id).length, ['listing', 'listings'], ['anuncio', 'anuncios'])}{col.sentAt ? ` · ${tx('sent', 'enviada')} ${formatDate(col.sentAt)}` : ''}</span></td>
                  <td style={{ textAlign: 'right' }}>
                    {canEdit && (
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn small" disabled={send.isPending} onClick={() => send.mutate({ collectionId: col.id, channel: 'whatsapp' })}>WhatsApp</button>
                        <button className="btn small" disabled={send.isPending} onClick={() => send.mutate({ collectionId: col.id, channel: 'email' })}>Email</button>
                        <button className="btn ghost small" onClick={() => removeCollection.mutate(col.id)} aria-label={tx('Delete collection', 'Eliminar colección')}>✕</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sent && (
        <Modal title={tx('Message ready', 'Mensaje listo')} onClose={() => setSent(null)} footer={
          <>
            <button className="btn" onClick={() => navigator.clipboard?.writeText(sent.text)}>{tx('Copy text', 'Copiar texto')}</button>
            {sent.whatsappUrl && <a className="btn gold" href={sent.whatsappUrl} target="_blank" rel="noreferrer noopener">{tx('Open WhatsApp', 'Abrir WhatsApp')}</a>}
            {sent.mailto && <a className="btn primary" href={sent.mailto}>{tx('Open email', 'Abrir email')}</a>}
          </>
        }>
          <p className="small muted" style={{ marginBottom: 10 }}>{tx('The listings are marked as sent. Open WhatsApp or your email to send the message from your own account.', 'Los anuncios quedan marcados como enviados. Abre WhatsApp o tu email para enviar el mensaje desde tu cuenta.')}</p>
          <pre className="small" style={{ whiteSpace: 'pre-wrap', background: 'var(--gold-soft)', padding: 12, borderRadius: 8, margin: 0 }}>{sent.text}</pre>
        </Modal>
      )}
    </div>
  );
}

// ---------- owner properties ----------

interface OwnerPropertyLink {
  id: string;
  propertyId: string;
  role: string;
  sharePercent: number | null;
  reference: string;
  canOpen: boolean;
  title?: string;
  status?: string;
  price?: number | null;
}

export const ROLE_LABELS: Record<string, [string, string]> = {
  owner: ['Owner', 'Propietario'],
  co_owner: ['Co-owner', 'Copropietario'],
  heir: ['Heir', 'Heredero'],
  company: ['Company', 'Empresa'],
  legal_representative: ['Legal representative', 'Representante legal'],
};

export function OwnerPropertiesTab({ c }: { c: ContactDetail }) {
  const { tx, locale } = useI18n();
  const qc = useQueryClient();
  const base = `/contacts/owners/${c.id}/properties`;
  const key = ['contact', 'owner', c.id, 'properties'];
  const list = useQuery({ queryKey: key, queryFn: () => api.get<OwnerPropertyLink[]>(base) });
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<PropertyRow | null>(null);
  const [role, setRole] = useState('owner');
  const [share, setShare] = useState('');
  const search = useQuery({
    queryKey: ['properties', 'search', q],
    queryFn: () => api.get<{ items: PropertyRow[] }>(`/properties?q=${encodeURIComponent(q)}&pageSize=8`),
    enabled: q.trim().length >= 2,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const add = useMutation({
    mutationFn: () => api.post(base, { propertyId: pick!.id, role, sharePercent: share === '' ? null : Number(share) }),
    onSuccess: () => (setPick(null), setQ(''), setShare(''), refresh()),
  });
  const patch = useMutation({ mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.patch(`${base}/${id}`, body), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.del(`${base}/${id}`), onSuccess: refresh });
  const roleLabel = (r: string) => (ROLE_LABELS[r] ? tx(ROLE_LABELS[r][0], ROLE_LABELS[r][1]) : r);
  if (list.isLoading) return <Loading />;
  return (
    <div className="stack">
      {list.data?.length ? (
        <table className="table">
          <tbody>
            {list.data.map((l) => (
              <tr key={l.id}>
                <td>
                  {l.canOpen ? <Link className="row-link" to={`/properties/${l.propertyId}`}>{l.reference}</Link> : <strong>{l.reference}</strong>}
                  <div className="small muted">{l.canOpen ? [l.title, l.price != null ? formatPrice(l.price, locale) : ''].filter(Boolean).join(' · ') : tx('You cannot open this property.', 'No puedes abrir este inmueble.')}</div>
                </td>
                <td>
                  <select className="input compact" value={l.role} disabled={!c.permissions.edit} onChange={(e) => patch.mutate({ id: l.id, body: { role: e.target.value } })}>
                    {OWNER_PROPERTY_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
                  </select>
                </td>
                <td style={{ width: 110 }}>
                  <input className="input compact" type="number" min={0} max={100} defaultValue={l.sharePercent ?? ''} disabled={!c.permissions.edit} placeholder="%" aria-label={tx('Share %', 'Porcentaje')}
                    onBlur={(e) => {
                      const v = e.target.value === '' ? null : Number(e.target.value);
                      if (v !== l.sharePercent) patch.mutate({ id: l.id, body: { sharePercent: v } });
                    }} />
                </td>
                <td style={{ textAlign: 'right' }}>{c.permissions.edit && <button className="btn ghost small" onClick={() => remove.mutate(l.id)} aria-label={tx('Unlink', 'Desvincular')}>✕</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted small">{tx('No properties linked yet.', 'Aún no hay inmuebles vinculados.')}</p>
      )}
      <ErrorAlert error={patch.error || remove.error} />
      {c.permissions.edit && (
        <div className="card card-pad stack tight" style={{ boxShadow: 'none' }}>
          <h3>{tx('Link a property', 'Vincular un inmueble')}</h3>
          {pick ? (
            <div className="row">
              <strong>{pick.reference}</strong>
              <span className="muted small">{pick.titleEs || pick.titleEn}</span>
              <button className="btn ghost small" onClick={() => setPick(null)}>{tx('Change', 'Cambiar')}</button>
            </div>
          ) : (
            <>
              <input className="input" placeholder={tx('Search by reference or title', 'Busca por referencia o título')} value={q} onChange={(e) => setQ(e.target.value)} />
              {search.data?.items.map((p) => (
                <button key={p.id} type="button" className="btn ghost small" style={{ justifyContent: 'flex-start' }} onClick={() => setPick(p)}>
                  <strong>{p.reference}</strong>&nbsp;<span className="muted">{p.titleEs || p.titleEn}</span>
                </button>
              ))}
            </>
          )}
          <div className="row">
            <select className="input" style={{ width: 'auto' }} value={role} onChange={(e) => setRole(e.target.value)}>
              {OWNER_PROPERTY_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
            </select>
            <input className="input" style={{ width: 120 }} type="number" min={0} max={100} placeholder={tx('Share %', '% propiedad')} value={share} onChange={(e) => setShare(e.target.value)} />
            <button className="btn primary small" disabled={!pick || add.isPending} onClick={() => add.mutate()}>{tx('Link', 'Vincular')}</button>
          </div>
          <ErrorAlert error={add.error} />
        </div>
      )}
    </div>
  );
}

// ---------- team ----------

export function TeamTab({ object, c, onSaved }: { object: ContactObject; c: ContactDetail; onSaved: Saved }) {
  const { tx, formatDate } = useI18n();
  const { me } = useSession();
  const directory = useDirectory();
  const toast = useToast();
  const base = `${OBJECTS[object].api}/${c.id}`;
  const [agent, setAgent] = useState(c.responsibleUserId ?? '');
  const [shares, setShares] = useState(c.shares);
  const [advisor, setAdvisor] = useState(c.advisorUserId ?? '');
  const [confirmHandOver, setConfirmHandOver] = useState(false);
  useEffect(() => {
    setAgent(c.responsibleUserId ?? '');
    setShares(c.shares);
    setAdvisor(c.advisorUserId ?? '');
  }, [c]);
  const perms = c.permissions;
  const canShare = perms.share ?? perms.assign;
  const canHandOver = perms.handOver ?? perms.assign;
  const isMine = !!me && c.responsibleUserId === me.user.id;
  const reassign = useMutation({
    mutationFn: () => api.put<ContactDetail>(`${base}/responsible`, { userId: agent }),
    onSuccess: (res) => {
      setConfirmHandOver(false);
      toast(tx(`Handed over to ${name(agent)}`, `Pasado a ${name(agent)}`));
      onSaved(res);
    },
  });
  const saveShares = useMutation({
    mutationFn: () => api.put<ContactDetail>(`${base}/shares`, { shares }),
    onSuccess: (res) => {
      toast(tx('Sharing saved', 'Compartido guardado'));
      onSaved(res);
    },
  });
  const decide = useMutation({
    mutationFn: (v: { requestId: string; approve: boolean; access: 'view' | 'edit' }) =>
      api.post<ContactDetail>(`${base}/collaboration-requests/${v.requestId}/decide`, { approve: v.approve, access: v.access }),
    onSuccess: (res, v) => {
      toast(v.approve ? tx('Request accepted', 'Petición aceptada') : tx('Request declined', 'Petición rechazada'));
      onSaved(res);
    },
  });
  const saveAdvisor = useMutation({ mutationFn: () => api.put<ContactDetail>(`/contacts/buyers/${c.id}/advisor`, { userId: advisor || null }), onSuccess: onSaved });
  const users = directory.data ?? [];
  const userOf = (id: string) => users.find((x) => x.id === id);
  const name = (id: string) => {
    const u = userOf(id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : tx('Former user', 'Usuario anterior');
  };
  const advisors = users.filter((u) => u.roleKey === 'financial_advisor');
  const agents = users.filter((u) => u.roleKey !== 'financial_advisor');
  const full = c.visibility === 'full';
  const requests = c.collaborationRequests ?? [];
  const sharesChanged = JSON.stringify(shares) !== JSON.stringify(c.shares);
  const accessOptions = [
    { value: 'view', label: tx('Can view', 'Puede ver') },
    { value: 'edit', label: tx('Can edit', 'Puede editar') },
  ];
  return (
    <div className="flex flex-col gap-6">
      {requests.length > 0 && (
        <section className="rounded-lg border border-[var(--warning)]/40 bg-[var(--warning-soft)] p-4">
          <h3 className="mb-1 text-sm font-semibold">{tx('Colleagues asking to collaborate', 'Compañeros que piden colaborar')}</h3>
          <p className="text-muted-foreground mb-3 text-sm">
            {tx('Accept to share this client with them. You keep the client.', 'Acepta para compartir este cliente con ellos. El cliente sigue siendo tuyo.')}
          </p>
          <ul className="flex flex-col gap-3">
            {requests.map((r) => (
              <li key={r.id} className="bg-background flex flex-wrap items-center gap-3 rounded-md border p-3">
                <Avatar name={name(r.requesterId)} size={30} color={userOf(r.requesterId)?.avatarColor} src={userOf(r.requesterId)?.avatarUrl} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{name(r.requesterId)}</div>
                  <div className="text-muted-foreground text-xs">{formatDate(r.createdAt)}</div>
                  {r.message && <p className="mt-1 text-sm">“{r.message}”</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ requestId: r.id, approve: true, access: 'edit' })}>
                    {tx('Accept, can edit', 'Aceptar, puede editar')}
                  </Button>
                  <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ requestId: r.id, approve: true, access: 'view' })}>
                    {tx('Accept, view only', 'Aceptar, solo ver')}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={decide.isPending} onClick={() => decide.mutate({ requestId: r.id, approve: false, access: 'view' })}>
                    {tx('Decline', 'Rechazar')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <ErrorAlert error={decide.error} />
        </section>
      )}

      <section>
        <h3 className="mb-1 text-sm font-semibold">{tx('Responsible agent', 'Agente responsable')}</h3>
        <p className="text-muted-foreground mb-3 text-sm">
          {canHandOver
            ? isMine && !perms.assign
              ? tx('You look after this client. You can hand it to a colleague, for example when you go on holiday.', 'Tú llevas este cliente. Puedes pasárselo a un compañero, por ejemplo si te vas de vacaciones.')
              : tx('The agent who looks after this client and gets its reminders.', 'El agente que lleva este cliente y recibe sus avisos.')
            : tx('Only the client’s agent or a manager can change this.', 'Solo el agente del cliente o un responsable pueden cambiarlo.')}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <SelectField
            className="w-64"
            value={agent}
            disabled={!canHandOver}
            onChange={setAgent}
            placeholder={tx('Nobody yet', 'Nadie todavía')}
            aria-label={tx('Responsible agent', 'Agente responsable')}
            options={[
              ...(agent && !users.some((u) => u.id === agent) ? [{ value: agent, label: name(agent) }] : []),
              ...agents.map((u) => ({ value: u.id, label: `${u.firstName} ${u.lastName}`.trim() })),
            ]}
          />
          {canHandOver && agent && agent !== (c.responsibleUserId ?? '') && (
            <Button size="sm" disabled={reassign.isPending} onClick={() => (isMine && !perms.assign ? setConfirmHandOver(true) : reassign.mutate())}>
              {isMine ? tx('Hand over', 'Pasar al compañero') : tx('Reassign', 'Reasignar')}
            </Button>
          )}
        </div>
        <ErrorAlert error={reassign.error} />
      </section>

      {object === 'buyer' && (
        <section>
          <h3 className="mb-1 text-sm font-semibold">{tx('Financial advisor', 'Asesor financiero')}</h3>
          <p className="text-muted-foreground mb-3 text-sm">{tx('The advisor sees this buyer’s finances. The buyer’s consent to share with the advisor is recorded on the Consent tab.', 'El asesor ve las finanzas de este comprador. El consentimiento del comprador para compartir con el asesor se registra en la pestaña Consentimiento.')}</p>
          {(c as { advisorConsent?: boolean | null }).advisorConsent !== true && (
            <Alert className="mb-3">
              <AlertDescription>{tx('The buyer has not agreed to share their data with the advisor yet. Record that consent first.', 'El comprador aún no ha aceptado compartir sus datos con el asesor. Registra antes ese consentimiento.')}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <SelectField
              className="w-64"
              value={advisor}
              disabled={!perms.edit || ((c as { advisorConsent?: boolean | null }).advisorConsent !== true && !advisor)}
              onChange={setAdvisor}
              emptyLabel={tx('No advisor', 'Sin asesor')}
              aria-label={tx('Financial advisor', 'Asesor financiero')}
              options={[
                ...(advisor && !advisors.some((u) => u.id === advisor) ? [{ value: advisor, label: name(advisor) }] : []),
                ...advisors.map((u) => ({ value: u.id, label: `${u.firstName} ${u.lastName}`.trim() })),
              ]}
            />
            {perms.edit && advisor !== (c.advisorUserId ?? '') && (
              <Button size="sm" disabled={saveAdvisor.isPending} onClick={() => saveAdvisor.mutate()}>{tx('Save', 'Guardar')}</Button>
            )}
          </div>
          <ErrorAlert error={saveAdvisor.error} />
        </section>
      )}

      {full && (
        <section>
          <h3 className="mb-1 text-sm font-semibold">{tx('Shared with', 'Compartido con')}</h3>
          <p className="text-muted-foreground mb-3 text-sm">
            {tx('Colleagues who work on this client with you. They see the whole record.', 'Compañeros que trabajan este cliente contigo. Ven la ficha completa.')}
          </p>
          <ul className="flex flex-col divide-y rounded-lg border">
            {shares.map((s, i) => (
              <li className="flex flex-wrap items-center gap-3 p-3" key={s.userId}>
                <Avatar name={name(s.userId)} size={28} color={userOf(s.userId)?.avatarColor} src={userOf(s.userId)?.avatarUrl} />
                <span className="min-w-0 flex-1 truncate">{name(s.userId)}</span>
                <SelectField
                  size="sm"
                  className="w-36"
                  value={s.access}
                  disabled={!canShare}
                  onChange={(v) => setShares(shares.map((x, j) => (j === i ? { ...x, access: v as 'view' | 'edit' } : x)))}
                  options={accessOptions}
                  aria-label={tx('Access', 'Acceso')}
                />
                {canShare && (
                  <Button size="icon" variant="ghost" className="size-8" onClick={() => setShares(shares.filter((_, j) => j !== i))} aria-label={tx('Remove', 'Quitar')}>
                    <X className="size-4" />
                  </Button>
                )}
              </li>
            ))}
            {!shares.length && <li className="text-muted-foreground p-3 text-sm">{tx('Not shared with anyone.', 'No se comparte con nadie.')}</li>}
          </ul>
          {canShare && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <SelectField
                className="w-64"
                value=""
                placeholder={tx('Add a colleague…', 'Añadir un compañero…')}
                onChange={(v) => v && setShares([...shares, { userId: v, access: 'edit' }])}
                aria-label={tx('Add a colleague', 'Añadir un compañero')}
                options={agents
                  .filter((u) => u.id !== c.responsibleUserId && !shares.some((s) => s.userId === u.id))
                  .map((u) => ({ value: u.id, label: `${u.firstName} ${u.lastName}`.trim() }))}
              />
              {sharesChanged && (
                <>
                  <Button size="sm" disabled={saveShares.isPending} onClick={() => saveShares.mutate()}>{tx('Save sharing', 'Guardar')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setShares(c.shares)}>{tx('Cancel', 'Cancelar')}</Button>
                </>
              )}
            </div>
          )}
          <ErrorAlert error={saveShares.error} />
        </section>
      )}

      <AlertDialog open={confirmHandOver} onOpenChange={setConfirmHandOver}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx(`Hand this client to ${name(agent)}?`, `¿Pasar este cliente a ${name(agent)}?`)}</AlertDialogTitle>
            <AlertDialogDescription>
              {tx(
                `${name(agent)} becomes the responsible agent and gets its reminders. You keep access as a collaborator who can edit.`,
                `${name(agent)} pasa a ser el agente responsable y recibe sus avisos. Tú sigues como colaborador y puedes editar.`,
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx('Cancel', 'Cancelar')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => reassign.mutate()}>{tx('Hand over', 'Pasar')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------- history ----------

export function HistoryTab({ object, c }: { object: ContactObject; c: ContactDetail }) {
  const { tx, formatDate } = useI18n();
  const agentName = useAgentName();
  const rows = useQuery({
    queryKey: ['contact', object, c.id, 'history'],
    queryFn: () => api.get<{ id: string; at: string; userId: string | null; action: string; summary: string }[]>(`${OBJECTS[object].api}/${c.id}/history`),
  });
  if (rows.isLoading) return <Loading />;
  return (
    <div className="table-wrap">
      <table className="table">
        <tbody>
          {rows.data?.map((r) => (
            <tr key={r.id}>
              <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{formatDate(r.at, true)}</td>
              <td>{r.action.split('.').pop()!.replace(/_/g, ' ')}{r.summary && <span className="small muted"> · {r.summary}</span>}</td>
              <td className="small muted">{r.userId ? agentName(r.userId) || tx('Former user', 'Usuario anterior') : tx('System', 'Sistema')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.data?.length === 0 && <p className="muted small">{tx('No changes yet.', 'Aún no hay cambios.')}</p>}
    </div>
  );
}

// ---------- merge ----------

export function MergeModal({ object, c, onClose, onSaved }: { object: ContactObject; c: ContactDetail; onClose: () => void; onSaved: Saved }) {
  const { tx } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState(c.phone || c.email || c.lastName || '');
  const [other, setOther] = useState<ContactRow | null>(null);
  const found = useQuery({
    queryKey: ['contacts', object, 'merge-search', q],
    queryFn: () => api.get<{ items: ContactRow[] }>(`${OBJECTS[object].api}?q=${encodeURIComponent(q)}&pageSize=10`),
    enabled: q.trim().length >= 2,
  });
  const merge = useMutation({
    mutationFn: () => api.post<ContactDetail>(`${OBJECTS[object].api}/${c.id}/merge`, { sourceId: other!.id }),
    onSuccess: (r) => {
      toast(tx('Merged', 'Fusionados'));
      onSaved(r);
      onClose();
    },
  });
  return (
    <Modal
      title={tx('Merge a duplicate into this record', 'Fusionar un duplicado en esta ficha')}
      onClose={onClose}
      footer={other && <button className="btn danger solid" disabled={merge.isPending} onClick={() => merge.mutate()}>{tx(`Merge ${other.name}`, `Fusionar ${other.name}`)}</button>}
    >
      <div className="stack">
        <p className="small muted">{tx('The other record’s timeline, consents, links and empty fields move here, and the other record is removed. This cannot be undone.', 'La cronología, los consentimientos, los enlaces y los campos vacíos de la otra ficha pasan a esta, y la otra ficha se elimina. No se puede deshacer.')}</p>
        <input className="input" value={q} onChange={(e) => (setQ(e.target.value), setOther(null))} placeholder={tx('Name, phone or email', 'Nombre, teléfono o email')} />
        <div className="stack tight">
          {found.data?.items.filter((x) => x.id !== c.id).map((x) => (
            <label key={x.id} className="check">
              <input type="radio" name="merge" checked={other?.id === x.id} onChange={() => setOther(x)} disabled={x.visibility !== 'full'} />
              <span><strong>{x.name}</strong> <span className="small muted">{[x.phone, x.email].filter(Boolean).join(' · ')}</span></span>
              <StageBadge object={object} stage={x.stage} />
            </label>
          ))}
        </div>
        <ErrorAlert error={merge.error} />
      </div>
    </Modal>
  );
}
