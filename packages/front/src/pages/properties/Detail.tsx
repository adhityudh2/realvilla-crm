import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emptyMedia, MAPPED_CHARACTERISTICS, PORTALS, type PropertyAttributeValue, type PropertyMedia } from '@realvilla/shared';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { PropertyMatches } from '../work/Matches';
import { RecordEvents, RecordTasks } from '../work/shared';
import { RecordDeals } from '../deals/shared';
import { RecordDocuments } from '../documents/shared';
import { AssetLibrary } from '../marketing/Library';
import type { FieldMeta } from '../../types';
import { Avatar, ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { FieldInput } from '../../FieldInput';
import { MediaEditor } from './MediaEditor';
import {
  formatPrice,
  StatusBadge,
  useDirectory,
  PropertyImage,
  useLabels,
  useWebsiteAttributes,
  useWebsiteStatus,
  useSyncProblemText,
  WebsiteBadge,
  websitePath,
  type PropertyDetail,
  type WebsiteAttribute,
} from './shared';

type Draft = Record<string, unknown>;
const NOT_IN_FORM = new Set(['reference', 'status', 'responsibleUserId', 'attributes', 'media']);

/** The studio pulls in the picture and PDF libraries, so it loads only when opened. */
const Studio = lazy(() => import('../marketing/Studio').then((m) => ({ default: m.Studio })));

const TABS = [
  { key: 'listing', groups: ['general', 'listing'], en: 'Listing', es: 'Anuncio' },
  { key: 'content', groups: ['content'], en: 'Text', es: 'Textos' },
  { key: 'characteristics', groups: ['characteristics'], en: 'Characteristics', es: 'Características' },
  { key: 'location', groups: ['location'], en: 'Location', es: 'Ubicación' },
  { key: 'media', groups: ['media'], en: 'Photos', es: 'Fotos' },
  { key: 'legal', groups: ['legal'], en: 'Legal and costs', es: 'Legal y gastos' },
  { key: 'other', groups: [] as string[], en: 'Other fields', es: 'Otros campos' },
  { key: 'matches', groups: [] as string[], en: 'Buyers', es: 'Compradores' },
  { key: 'work', groups: [] as string[], en: 'Tasks and appointments', es: 'Tareas y citas' },
  { key: 'deals', groups: [] as string[], en: 'Deals', es: 'Operaciones' },
  { key: 'documents', groups: [] as string[], en: 'Documents', es: 'Documentos' },
  { key: 'marketing', groups: [] as string[], en: 'Marketing', es: 'Marketing' },
  { key: 'team', groups: [] as string[], en: 'Team', es: 'Equipo' },
  { key: 'history', groups: [] as string[], en: 'History', es: 'Historial' },
] as const;

function AttributesEditor({ value, onChange, disabled }: { value: PropertyAttributeValue[]; onChange: (v: PropertyAttributeValue[]) => void; disabled: boolean }) {
  const { tx, pick, locale } = useI18n();
  const defs = useWebsiteAttributes();
  if (defs.isLoading) return <Loading />;
  const list = (defs.data ?? []).filter((d) => !d.mappedTo);
  if (!list.length) {
    return <p className="muted small">{tx('The website’s attribute list has not been loaded yet. An admin can load it in Settings, Website.', 'Aún no se ha cargado la lista de atributos de la web. Un administrador puede cargarla en Ajustes, Web.')}</p>;
  }
  const get = (id: string) => value.find((v) => v.metaId === id);
  const set = (id: string, patch: Partial<PropertyAttributeValue> | null) => {
    const rest = value.filter((v) => v.metaId !== id);
    onChange(patch ? [...rest, { ...(get(id) ?? { metaId: id }), ...patch }] : rest);
  };
  const byCategory = new Map<string, WebsiteAttribute[]>();
  for (const d of list) {
    const c = pick(d.categoryEn, d.categoryEs) || tx('Other', 'Otros');
    byCategory.set(c, [...(byCategory.get(c) ?? []), d]);
  }
  const optionLabel = (o: { en: string; es: string }) => (locale === 'es' ? o.es || o.en : o.en || o.es);
  return (
    <div className="stack">
      {[...byCategory].map(([cat, defsInCat]) => (
        <div key={cat}>
          <h3 className="small muted" style={{ textTransform: 'uppercase', letterSpacing: '.04em' }}>{cat}</h3>
          <div className="grid2">
            {defsInCat.map((d) => {
              const v = get(d.sanityId);
              const label = `${pick(d.labelEn, d.labelEs)}${d.unit ? ` (${d.unit})` : ''}`;
              if (d.valueType === 'boolean') {
                return (
                  <Field key={d.sanityId} label={label}>
                    <select className="input" disabled={disabled} value={v?.boolean === true ? 'yes' : v?.boolean === false ? 'no' : ''} onChange={(e) => set(d.sanityId, e.target.value === '' ? null : { boolean: e.target.value === 'yes' })}>
                      <option value="">{tx('Not shown', 'No se muestra')}</option>
                      <option value="yes">{tx('Yes', 'Sí')}</option>
                      <option value="no">{tx('No', 'No')}</option>
                    </select>
                  </Field>
                );
              }
              if (d.valueType === 'number') {
                return (
                  <Field key={d.sanityId} label={label}>
                    <input className="input" type="number" step="any" disabled={disabled} value={v?.number ?? ''} onChange={(e) => set(d.sanityId, e.target.value === '' ? null : { number: Number(e.target.value) })} />
                  </Field>
                );
              }
              if (d.valueType === 'select' && d.isMultiSelect) {
                const sel = v?.selectArray ?? [];
                return (
                  <Field key={d.sanityId} label={label}>
                    <div className="row" style={{ gap: 6 }}>
                      {d.options.map((o) => (
                        <label key={o.en} className="check small">
                          <input type="checkbox" disabled={disabled} checked={sel.includes(o.en)} onChange={(e) => {
                            const next = e.target.checked ? [...sel, o.en] : sel.filter((x) => x !== o.en);
                            set(d.sanityId, next.length ? { selectArray: next } : null);
                          }} />
                          {optionLabel(o)}
                        </label>
                      ))}
                    </div>
                  </Field>
                );
              }
              if (d.valueType === 'select') {
                return (
                  <Field key={d.sanityId} label={label}>
                    <select className="input" disabled={disabled} value={v?.select ?? ''} onChange={(e) => set(d.sanityId, e.target.value ? { select: e.target.value } : null)}>
                      <option value="">{tx('Not shown', 'No se muestra')}</option>
                      {d.options.map((o) => <option key={o.en} value={o.en}>{optionLabel(o)}</option>)}
                    </select>
                  </Field>
                );
              }
              return (
                <Field key={d.sanityId} label={label}>
                  <div className="row" style={{ gap: 6 }}>
                    <input className="input" placeholder="EN" disabled={disabled} value={v?.string ?? ''} onChange={(e) => set(d.sanityId, e.target.value || v?.stringEs ? { string: e.target.value || null } : null)} style={{ flex: 1 }} />
                    <input className="input" placeholder="ES" disabled={disabled} value={v?.stringEs ?? ''} onChange={(e) => set(d.sanityId, { stringEs: e.target.value || null })} style={{ flex: 1 }} />
                  </div>
                </Field>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function TeamTab({ p, onSaved }: { p: PropertyDetail; onSaved: (p: PropertyDetail) => void }) {
  const { tx } = useI18n();
  const directory = useDirectory();
  const [shares, setShares] = useState(p.shares);
  const [agent, setAgent] = useState(p.responsibleUserId);
  useEffect(() => (setShares(p.shares), setAgent(p.responsibleUserId)), [p]);
  const saveShares = useMutation({ mutationFn: () => api.put<PropertyDetail>(`/properties/${p.id}/shares`, { shares }), onSuccess: onSaved });
  const reassign = useMutation({ mutationFn: () => api.post<PropertyDetail>(`/properties/${p.id}/reassign`, { userId: agent }), onSuccess: onSaved });
  const users = directory.data ?? [];
  const name = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : tx('Former user', 'Usuario anterior');
  };
  return (
    <div className="stack">
      <div>
        <h3>{tx('Responsible agent', 'Agente responsable')}</h3>
        <div className="row">
          <select className="input" style={{ width: 'auto' }} value={agent} disabled={!p.permissions.assign} onChange={(e) => setAgent(e.target.value)}>
            {!users.some((u) => u.id === agent) && <option value={agent}>{name(agent)}</option>}
            {users.map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
          </select>
          {p.permissions.assign && agent !== p.responsibleUserId && (
            <button className="btn primary small" disabled={reassign.isPending} onClick={() => reassign.mutate()}>{tx('Reassign', 'Reasignar')}</button>
          )}
        </div>
        <ErrorAlert error={reassign.error} />
      </div>
      <div>
        <h3>{tx('Shared with', 'Compartido con')}</h3>
        <p className="muted small">{tx('Colleagues who can see or work on this property besides the responsible agent.', 'Compañeros que pueden ver o trabajar este inmueble además del agente responsable.')}</p>
        <div className="stack tight">
          {shares.map((s, i) => (
            <div className="row" key={s.userId}>
              <Avatar name={name(s.userId)} size={26} color={users.find((u) => u.id === s.userId)?.avatarColor} />
              <span style={{ flex: 1 }}>{name(s.userId)}</span>
              <select className="input" style={{ width: 'auto' }} value={s.access} disabled={!p.permissions.assign} onChange={(e) => setShares(shares.map((x, j) => (j === i ? { ...x, access: e.target.value as 'view' | 'edit' } : x)))}>
                <option value="view">{tx('Can view', 'Puede ver')}</option>
                <option value="edit">{tx('Can edit', 'Puede editar')}</option>
              </select>
              {p.permissions.assign && <button className="btn small ghost" onClick={() => setShares(shares.filter((_, j) => j !== i))} aria-label={tx('Remove', 'Quitar')}>✕</button>}
            </div>
          ))}
          {!shares.length && <span className="muted small">{tx('Not shared with anyone.', 'No se comparte con nadie.')}</span>}
        </div>
        {p.permissions.assign && (
          <div className="row" style={{ marginTop: 10 }}>
            <select className="input" style={{ width: 'auto' }} value="" onChange={(e) => e.target.value && setShares([...shares, { userId: e.target.value, access: 'view' }])}>
              <option value="">{tx('Add a colleague…', 'Añadir un compañero…')}</option>
              {users.filter((u) => u.id !== p.responsibleUserId && !shares.some((s) => s.userId === u.id)).map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
            </select>
            {JSON.stringify(shares) !== JSON.stringify(p.shares) && (
              <button className="btn primary small" disabled={saveShares.isPending} onClick={() => saveShares.mutate()}>{tx('Save sharing', 'Guardar')}</button>
            )}
          </div>
        )}
        <ErrorAlert error={saveShares.error} />
      </div>
    </div>
  );
}

const ACTIVITY_LABELS: Record<string, [string, string]> = {
  'property.created': ['Created', 'Creado'],
  'property.updated': ['Edited', 'Editado'],
  'property.status_changed': ['Status changed', 'Cambio de estado'],
  'property.reassigned': ['Reassigned', 'Reasignado'],
  'property.team_changed': ['Sharing changed', 'Cambio de permisos'],
  'property.created_in_studio': ['Created in the website editor', 'Creado en el editor de la web'],
  'property.imported': ['Imported from the website', 'Importado de la web'],
  'property.import_updated': ['Updated from the website import', 'Actualizado por la importación'],
  'property.website_changed': ['Changed in the website editor', 'Cambiado en el editor de la web'],
  'property.website_published': ['Published on the website', 'Publicado en la web'],
  'property.website_draft_saved': ['Saved to the website for review', 'Guardado en la web para revisión'],
  'property.website_unpublished': ['Taken off the website', 'Retirado de la web'],
  'property.website_deleted': ['Deleted in the website editor', 'Eliminado en el editor de la web'],
  'property.website_error': ['Website sync failed', 'Falló la sincronización'],
};

function HistoryTab({ p }: { p: PropertyDetail }) {
  const { tx, formatDate, locale } = useI18n();
  const directory = useDirectory();
  const activity = useQuery({ queryKey: ['property', p.id, 'activity'], queryFn: () => api.get<{ id: string; at: string; userId: string | null; action: string; summary: string }[]>(`/properties/${p.id}/activity`) });
  const who = (id: string | null) => {
    if (!id) return tx('Website', 'Web');
    const u = directory.data?.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : '—';
  };
  const source = (s: string) => ({ crm: 'CRM', website: tx('Website editor', 'Editor de la web'), import: tx('Import', 'Importación') })[s] ?? s;
  return (
    <div className="stack">
      <div>
        <h3>{tx('Price history', 'Historial de precios')}</h3>
        {p.priceHistory.length ? (
          <table className="table">
            <tbody>
              {p.priceHistory.map((h) => (
                <tr key={h.id}>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{formatDate(h.at, true)}</td>
                  <td>{h.oldPrice === null ? '' : `${formatPrice(h.oldPrice, locale)} → `}<strong>{formatPrice(h.newPrice, locale)}</strong></td>
                  <td className="small muted">{source(h.source)} · {who(h.changedById)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted small">{tx('No price yet.', 'Aún no hay precio.')}</p>
        )}
      </div>
      <div>
        <h3>{tx('Activity', 'Actividad')}</h3>
        {activity.isLoading ? <Loading /> : (
          <table className="table">
            <tbody>
              {activity.data?.map((a) => {
                const l = ACTIVITY_LABELS[a.action];
                return (
                  <tr key={a.id}>
                    <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{formatDate(a.at, true)}</td>
                    <td>{l ? tx(l[0], l[1]) : a.action}</td>
                    <td className="small muted">{who(a.userId)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function WebsitePanel({ p, dirty, onSaved }: { p: PropertyDetail; dirty: boolean; onSaved: (p: PropertyDetail) => void }) {
  const { tx, locale, formatDate } = useI18n();
  const status = useWebsiteStatus();
  const toast = useToast();
  const [confirm, setConfirm] = useState<null | 'unpublish'>(null);
  const act = useMutation({
    mutationFn: (action: 'publish' | 'review' | 'unpublish' | 'retry') => api.post<PropertyDetail>(`/properties/${p.id}/website/${action}`),
    onSuccess: (data, action) => {
      onSaved(data);
      setConfirm(null);
      // Not sent (problem, or sending is off here): the card says why, so no success message.
      if (data.syncStatus !== 'synced') return;
      toast(
        {
          publish: tx('Published on the website.', 'Publicado en la web.'),
          review: tx('Sent to the website for review.', 'Enviado a la web para revisión.'),
          unpublish: tx('Taken off the website. Its content is kept as a draft.', 'Retirado de la web. Su contenido se guarda como borrador.'),
          retry: tx('Sent again.', 'Enviado de nuevo.'),
        }[action],
      );
    },
  });
  const live = p.websiteState === 'published';
  const problem = useSyncProblemText()(p.syncError);
  const needsSend = p.syncStatus === 'error' || p.syncStatus === 'unsent';
  const url = status.data?.websiteUrl && live ? `${status.data.websiteUrl}${websitePath(p.reference, locale)}` : null;
  const notConfigured = status.data && !status.data.canWrite;
  return (
    <div className="card card-pad stack tight website-panel">
      <div className="row between">
        <strong>{tx('Website', 'Web')}</strong>
        <WebsiteBadge p={p} />
      </div>
      {problem && p.syncStatus === 'error' && <div className="alert error small">{problem}</div>}
      {problem && (p.syncStatus === 'unsent' || p.syncStatus === 'blocked') && <div className="alert small">{problem}</div>}
      {notConfigured && <div className="alert warn small">{tx('The CRM cannot write to the website yet, so nothing is sent.', 'El CRM aún no puede escribir en la web, así que no se envía nada.')}</div>}
      {p.lastSyncedAt && <span className="small muted">{tx('Last sent', 'Último envío')}: {formatDate(p.lastSyncedAt, true)}</span>}
      {url && <a className="small" href={url} target="_blank" rel="noreferrer">{tx('Open the page on the website', 'Abrir la página en la web')}</a>}
      {dirty && <span className="small muted">{tx('Save your changes first.', 'Guarda primero tus cambios.')}</span>}
      <div className="row">
        {p.permissions.publish && p.permissions.edit && (!live || p.websitePendingReview || needsSend) && (
          <button className="btn primary small" disabled={dirty || act.isPending} onClick={() => act.mutate('publish')}>{live ? tx('Publish changes', 'Publicar cambios') : tx('Publish', 'Publicar')}</button>
        )}
        {!p.permissions.publish && p.permissions.sendForReview && p.permissions.edit && (
          <button className="btn primary small" disabled={dirty || act.isPending} onClick={() => act.mutate('review')}>{tx('Send for review', 'Enviar a revisión')}</button>
        )}
        {p.permissions.publish && p.permissions.edit && live && (
          <button className="btn small" disabled={dirty || act.isPending} onClick={() => setConfirm('unpublish')}>{tx('Take off the website', 'Retirar de la web')}</button>
        )}
        {p.permissions.edit && p.permissions.sendForReview && (p.syncStatus === 'error' || (live && !needsSend && !p.websitePendingReview)) && p.syncStatus !== 'blocked' && (
          <button className="btn small ghost" disabled={dirty || act.isPending} onClick={() => act.mutate('retry')}>
            {p.syncStatus === 'error' ? tx('Try again', 'Reintentar') : tx('Send again', 'Reenviar')}
          </button>
        )}
      </div>
      <ErrorAlert error={act.error} />
      {confirm && (
        <Modal
          title={tx('Take this listing off the website?', '¿Retirar este anuncio de la web?')}
          onClose={() => setConfirm(null)}
          footer={<button className="btn danger solid" disabled={act.isPending} onClick={() => act.mutate('unpublish')}>{tx('Take it off', 'Retirar')}</button>}
        >
          <p>{tx('The status becomes Withdrawn and the page stops showing. The content stays in the website editor as a draft, so you can publish it again later.', 'El estado pasa a Retirado y la página deja de mostrarse. El contenido se queda como borrador en el editor de la web, para publicarlo de nuevo más adelante.')}</p>
        </Modal>
      )}
    </div>
  );
}

/** The portals this listing goes to through the feeds. Shown once an admin has switched portal feeds on. */
function PortalsPanel({ p, onSaved }: { p: PropertyDetail; onSaved: (p: PropertyDetail) => void }) {
  const { tx } = useI18n();
  const toast = useToast();
  const enabled = useQuery({ queryKey: ['portals'], queryFn: () => api.get<string[]>('/integrations/portals') });
  const save = useMutation({
    mutationFn: (portals: string[]) => api.put<PropertyDetail>(`/properties/${p.id}/portals`, { portals }),
    onSuccess: (np) => {
      onSaved(np);
      toast(tx('Portals saved', 'Portales guardados'));
    },
  });
  const list = PORTALS.filter((x) => enabled.data?.includes(x.key));
  if (!list.length) return null;
  const chosen = p.portals ?? [];
  const forSale = p.status === 'available' || p.status === 'reserved';
  const noOperation = !p.operation;
  return (
    <div className="card card-pad stack tight">
      <strong>{tx('Property portals', 'Portales inmobiliarios')}</strong>
      <div className="row wrap" style={{ gap: 12 }}>
        {list.map((x) => (
          <label key={x.key} className="row small" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={chosen.includes(x.key)}
              disabled={!p.permissions.edit || save.isPending || (noOperation && !chosen.includes(x.key))}
              onChange={(e) => save.mutate(e.target.checked ? [...chosen, x.key] : chosen.filter((c) => c !== x.key))}
            />
            {x.name}
          </label>
        ))}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {noOperation
          ? tx('Choose the operation (sale or rent) in the listing to send it to portals.', 'Elige la operación (venta o alquiler) en el anuncio para enviarlo a los portales.')
          : forSale
          ? tx('Each portal picks up the listing the next time it reads its feed, usually within a day.', 'Cada portal recoge el anuncio la próxima vez que lee su feed, normalmente en un día.')
          : tx('Portals only receive available or reserved properties with a price.', 'Los portales solo reciben inmuebles disponibles o reservados con precio.')}
      </p>
      <ErrorAlert error={save.error} />
    </div>
  );
}

export function PropertyDetailPage() {
  const { id = '' } = useParams();
  const { tx, pick, locale, formatDate, errorText } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const labels = useLabels();
  const directory = useDirectory();
  const q = useQuery({ queryKey: ['property', id], queryFn: () => api.get<PropertyDetail>(`/properties/${id}`) });
  const [draft, setDraft] = useState<Draft>({});
  const { can } = useSession();
  const [tab, setTab] = useState<string>('listing');
  const [studio, setStudio] = useState<'social' | 'brochure' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const p = q.data;

  const setSaved = (data: PropertyDetail) => {
    qc.setQueryData(['property', id], data);
    qc.invalidateQueries({ queryKey: ['properties'] });
    qc.invalidateQueries({ queryKey: ['property', id, 'activity'] });
  };
  // Poll while a send to the website is still running.
  useEffect(() => {
    if (p?.syncStatus !== 'pending') return;
    const t = window.setTimeout(() => (qc.invalidateQueries({ queryKey: ['property', id] }), qc.invalidateQueries({ queryKey: ['properties'] })), 1500);
    return () => window.clearTimeout(t);
  }, [p, id, qc]);

  const save = useMutation({
    mutationFn: () => {
      const body: Draft = {};
      const custom: Draft = {};
      for (const [k, v] of Object.entries(draft)) {
        if (k.startsWith('custom.')) custom[k.slice(7)] = v;
        else body[k] = v;
      }
      if (Object.keys(custom).length) body.custom = custom;
      return api.patch<PropertyDetail>(`/properties/${id}`, body);
    },
    onSuccess: (data) => {
      setDraft({});
      setSaved(data);
      toast(tx('Saved', 'Guardado'));
    },
  });
  const changeStatus = useMutation({
    mutationFn: (status: string) => api.patch<PropertyDetail>(`/properties/${id}`, { status }),
    onSuccess: (data, status) => {
      setSaved(data);
      if (data.status !== status) toast(tx('Sent to a manager for approval.', 'Enviado a un responsable para su aprobación.'));
      // A sold listing usually comes off the website, but some agencies keep it as a reference, so offer it instead of doing it.
      else if (labels.stage(status)?.kind === 'won' && data.websiteState === 'published' && data.permissions.edit) {
        toast(tx('Marked as sold. It is still on the website.', 'Marcado como vendido. Sigue en la web.'), false, {
          label: tx('Take off the website', 'Retirar de la web'),
          onClick: () => unpublish.mutate(),
        });
      }
    },
  });
  const unpublish = useMutation({
    mutationFn: () => api.post<PropertyDetail>(`/properties/${id}/website/unpublish`),
    onSuccess: (data) => {
      setSaved(data);
      toast(tx('Taken off the website. Its content is kept as a draft.', 'Retirado de la web. Su contenido se guarda como borrador.'));
    },
    onError: (e) => toast(errorText(e), true),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/properties/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['properties'] });
      navigate('/properties', { replace: true });
    },
  });

  const fieldsByGroup = useMemo(() => {
    const map = new Map<string, FieldMeta[]>();
    for (const f of labels.meta?.fields ?? []) {
      if (f.objectKey !== 'property' || !f.isActive || NOT_IN_FORM.has(f.name)) continue;
      const key = f.isCustom && !TABS.some((t) => (t.groups as readonly string[]).includes(f.fieldGroupKey)) ? '__other' : f.fieldGroupKey;
      map.set(key, [...(map.get(key) ?? []), f]);
    }
    for (const list of map.values()) list.sort((a, b) => a.position - b.position);
    return map;
  }, [labels.meta]);

  const webAttrs = useWebsiteAttributes();
  if (q.isLoading || !labels.ready) return <div className="page"><Loading /></div>;
  if (q.error || !p) return <div className="page"><ErrorAlert error={q.error} /><Link to="/properties">{tx('Back to properties', 'Volver a inmuebles')}</Link></div>;

  const dirty = Object.keys(draft).length > 0;
  const valueOf = (f: FieldMeta) => {
    const key = f.isCustom ? `custom.${f.name}` : f.name;
    if (key in draft) return draft[key];
    return f.isCustom ? p.custom?.[f.name] : p[f.name];
  };
  const setValue = (f: FieldMeta, v: unknown) => setDraft((d) => ({ ...d, [f.isCustom ? `custom.${f.name}` : f.name]: v }));
  const canEditGroup = (g: string) => p.permissions.edit && p.access[g] === 'edit';
  const canReadGroup = (g: string) => p.access[g] && p.access[g] !== 'none';

  const visibleTabs = TABS.filter((t) => {
    if (t.key === 'other') return (fieldsByGroup.get('__other')?.length ?? 0) > 0;
    if (t.key === 'team' || t.key === 'history') return true;
    if (t.key === 'matches') return can('buyer', 'view');
    if (t.key === 'work') return can('task', 'view') || can('event', 'view');
    if (t.key === 'deals') return can('deal', 'view');
    if (t.key === 'documents') return can('document', 'view');
    if (t.key === 'marketing') return can('template', 'view');
    return t.groups.some(canReadGroup);
  });
  const currentTab = visibleTabs.find((t) => t.key === tab) ?? visibleTabs[0]!;

  // Standard fields with no matching website attribute stay in the CRM (audit B40); say so beside the field.
  const crmOnly = (name: string) =>
    !!webAttrs.data?.length && (MAPPED_CHARACTERISTICS as readonly string[]).includes(name) && !webAttrs.data.some((a) => a.mappedTo === name);
  const fieldHint = (f: { name: string; descriptionEn: string; descriptionEs: string }) =>
    [pick(f.descriptionEn, f.descriptionEs), crmOnly(f.name) ? tx('Only in the CRM: the website has no field for this yet.', 'Solo en el CRM: la web aún no tiene este dato.') : '']
      .filter(Boolean)
      .join(' ') || undefined;

  const renderGroup = (g: string, extra?: ReactNode) => {
    if (!canReadGroup(g)) return null;
    const fields = fieldsByGroup.get(g) ?? [];
    const editable = canEditGroup(g);
    return (
      <div className="stack" key={g}>
        <div className="grid2">
          {fields.map((f) => (
            <div key={f.name} style={f.type === 'RICH_TEXT' ? { gridColumn: '1 / -1' } : undefined}>
              <Field label={pick(f.labelEn, f.labelEs)} hint={fieldHint(f)}>
                <FieldInput field={f} value={valueOf(f)} onChange={(v) => setValue(f, v)} disabled={!editable} />
              </Field>
            </div>
          ))}
        </div>
        {extra}
      </div>
    );
  };

  const attributes = (('attributes' in draft ? draft.attributes : p.attributes) as PropertyAttributeValue[] | undefined) ?? [];
  const media = (('media' in draft ? draft.media : p.media) as PropertyMedia | undefined) ?? emptyMedia();
  const title = pick(p.titleEn as string, p.titleEs as string) || tx('Untitled', 'Sin título');
  const agent = directory.data?.find((u) => u.id === p.responsibleUserId);
  const statusOptions = labels.stages.filter((s) => s.isActive || s.key === p.status);

  return (
    <div className="page property-page">
      <UnsavedChangesGuard dirty={dirty} />
      <div className="crumbs small"><Link to="/properties">{tx('Properties', 'Inmuebles')}</Link> / {p.reference}</div>
      <div className="property-head">
        <PropertyImage img={p.media?.cover} width={640} className="property-cover" />
        <div className="property-title">
          <h1>{title}</h1>
          <div className="row small muted">
            <strong style={{ color: 'var(--ink)' }}>{p.reference}</strong>
            {p.price !== null && p.price !== undefined && <span>{formatPrice(p.price as number, locale)}</span>}
            {typeof p.municipality === 'string' && <span>{labels.item('municipalities', p.municipality)}</span>}
            {agent && <span>{`${agent.firstName} ${agent.lastName}`.trim()}</span>}
          </div>
          <div className="row wrap" style={{ marginTop: 10 }}>
            <StatusBadge status={p.status} />
            {p.permissions.edit && (
              <select className="input" style={{ width: 'auto' }} value={p.status} disabled={changeStatus.isPending || dirty} onChange={(e) => changeStatus.mutate(e.target.value)} aria-label={tx('Change status', 'Cambiar estado')}>
                {statusOptions.map((s) => <option key={s.key} value={s.key}>{pick(s.labelEn, s.labelEs)}</option>)}
              </select>
            )}
            <span className="small muted">{tx('Since', 'Desde')} {formatDate(p.statusChangedAt)}</span>
            {can('template', 'view') && (
              <button className="btn small" onClick={() => setStudio('brochure')}>{tx('Create brochure', 'Crear folleto')}</button>
            )}
          </div>
          <ErrorAlert error={changeStatus.error} />
        </div>
        <div className="property-panels">
          <WebsitePanel p={p} dirty={dirty} onSaved={setSaved} />
          <PortalsPanel p={p} onSaved={setSaved} />
        </div>
      </div>

      <div className="tabs">
        {visibleTabs.map((t) => (
          <button key={t.key} className={t.key === currentTab.key ? 'active' : ''} onClick={() => setTab(t.key)}>{tx(t.en, t.es)}</button>
        ))}
      </div>

      <div className="card card-pad">
        {currentTab.key === 'content' && (
          <p className="muted small" style={{ marginTop: 0 }}>
            {tx(
              'Descriptions support ## headings, **bold**, *italic*, lists with - or 1. and links as [text](https://…). If one language is empty, the website shows the other.',
              'Las descripciones admiten títulos con ##, **negrita**, *cursiva*, listas con - o 1. y enlaces como [texto](https://…). Si un idioma está vacío, la web muestra el otro.',
            )}
          </p>
        )}
        {currentTab.key === 'characteristics' &&
          renderGroup(
            'characteristics',
            <div>
              <h3>{tx('Website attributes', 'Atributos de la web')}</h3>
              <AttributesEditor value={attributes} disabled={!canEditGroup('characteristics')} onChange={(v) => setDraft((d) => ({ ...d, attributes: v }))} />
            </div>,
          )}
        {currentTab.key === 'media' && canReadGroup('media') && (
          <MediaEditor value={media} disabled={!canEditGroup('media')} onChange={(m) => setDraft((d) => ({ ...d, media: m }))} />
        )}
        {currentTab.key === 'other' && (
          <div className="grid2">
            {(fieldsByGroup.get('__other') ?? []).filter((f) => canReadGroup(f.fieldGroupKey)).map((f) => (
              <Field key={f.name} label={pick(f.labelEn, f.labelEs)}>
                <FieldInput field={f} value={valueOf(f)} onChange={(v) => setValue(f, v)} disabled={!canEditGroup(f.fieldGroupKey)} />
              </Field>
            ))}
          </div>
        )}
        {currentTab.key === 'matches' && <PropertyMatches propertyId={p.id} />}
        {currentTab.key === 'work' && (
          <div className="stack">
            <RecordEvents objectKey="property" recordId={p.id} defaults={{ property: { id: p.id, name: p.reference } }} />
            <RecordTasks objectKey="property" recordId={p.id} recordName={p.reference} />
          </div>
        )}
        {currentTab.key === 'deals' && <RecordDeals filter={{ propertyId: p.id }} defaults={{ property: { id: p.id, name: [p.reference, p.titleEs || p.titleEn].filter(Boolean).join(' · ') } }} />}
        {currentTab.key === 'documents' && <RecordDocuments objectKey="property" recordId={p.id} canAdd={p.permissions.edit} />}
        {currentTab.key === 'marketing' && <AssetLibrary propertyId={p.id} onCreate={() => setStudio('social')} />}
        {currentTab.key === 'team' && <TeamTab p={p} onSaved={setSaved} />}
        {currentTab.key === 'history' && <HistoryTab p={p} />}
        {!['characteristics', 'media', 'other', 'team', 'history'].includes(currentTab.key) && currentTab.groups.map((g) => renderGroup(g))}
      </div>

      {dirty && (
        <div className="save-bar">
          <span>{tx('You have unsaved changes.', 'Tienes cambios sin guardar.')}</span>
          {p.websiteState !== 'none' && (
            <span className="small">
              {p.permissions.publish
                ? tx('Saving updates the website too.', 'Al guardar también se actualiza la web.')
                : tx('Saving sends the change to the website for review.', 'Al guardar el cambio se envía a la web para revisión.')}
            </span>
          )}
          <span className="spacer" />
          <ErrorAlert error={save.error} />
          <button className="btn ghost" onClick={() => setDraft({})}>{tx('Discard', 'Descartar')}</button>
          <button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</button>
        </div>
      )}

      <div className="row small muted" style={{ marginTop: 20 }}>
        <span>{tx('Created', 'Creado')} {formatDate(p.createdAt, true)} · {tx('Changed', 'Modificado')} {formatDate(p.updatedAt, true)}</span>
        <span className="spacer" />
        {p.permissions.delete && <button className="btn small ghost danger" onClick={() => setConfirmDelete(true)}>{tx('Delete property', 'Eliminar inmueble')}</button>}
      </div>
      {confirmDelete && (
        <Modal
          title={tx('Delete this property?', '¿Eliminar este inmueble?')}
          onClose={() => setConfirmDelete(false)}
          footer={<button className="btn danger solid" disabled={remove.isPending} onClick={() => remove.mutate()}>{tx('Delete', 'Eliminar')}</button>}
        >
          <p>{tx(`${p.reference} will be deleted. Its reference number is not reused.`, `${p.reference} se eliminará. Su número de referencia no se reutiliza.`)}</p>
          <ErrorAlert error={remove.error} />
        </Modal>
      )}
      {studio && (
        <Suspense fallback={<div className="studio"><Loading /></div>}>
          <Studio propertyId={p.id} kind={studio} onClose={() => setStudio(null)} />
        </Suspense>
      )}
    </div>
  );
}

