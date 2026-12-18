import { ChevronRightIcon, ExternalLinkIcon, FileTextIcon, ImageIcon, PencilIcon, Trash2Icon, UsersIcon } from 'lucide-react';
import { PageMenu } from '@/components/page-header';
import { SelectField } from '@/components/select-field';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emptyMedia, MAPPED_CHARACTERISTICS, PORTALS, type PropertyAttributeValue, type PropertyMedia } from '@realvilla/shared';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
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
import { FieldInput, FieldValue } from '../../FieldInput';
import { MediaEditor } from './MediaEditor';
import {
  formatPrice,
  ListingBadge,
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
import { RecordComments } from '@/components/record-comments';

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
              <Avatar name={name(s.userId)} size={26} color={users.find((u) => u.id === s.userId)?.avatarColor} src={users.find((u) => u.id === s.userId)?.avatarUrl} />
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


/** The website channel inside the one publication panel (audit, "Detalle inmueble"). */
function WebsiteChannel({ p, dirty, onSaved }: { p: PropertyDetail; dirty: boolean; onSaved: (p: PropertyDetail) => void }) {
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
  const canPublish = p.permissions.publish && p.permissions.edit && (!live || p.websitePendingReview || needsSend);
  const canReview = !p.permissions.publish && p.permissions.sendForReview && p.permissions.edit;
  const canRetry = p.permissions.edit && p.permissions.sendForReview && (p.syncStatus === 'error' || (live && !needsSend && !p.websitePendingReview)) && p.syncStatus !== 'blocked';
  const canUnpublish = p.permissions.publish && p.permissions.edit && live;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{tx('Website', 'Web')}</span>
        <WebsiteBadge p={p} />
      </div>
      {problem && p.syncStatus === 'error' && <div className="alert error small">{problem}</div>}
      {problem && (p.syncStatus === 'unsent' || p.syncStatus === 'blocked') && <div className="alert small">{problem}</div>}
      {notConfigured && <div className="alert warn small">{tx('The CRM cannot write to the website yet, so nothing is sent.', 'El CRM aún no puede escribir en la web, así que no se envía nada.')}</div>}
      {(p.lastSyncedAt || url) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {p.lastSyncedAt && <span className="tabular-nums">{tx('Last sent', 'Último envío')}: {formatDate(p.lastSyncedAt, true)}</span>}
          {url && (
            <a className="inline-flex items-center gap-1" href={url} target="_blank" rel="noreferrer">
              <ExternalLinkIcon className="size-3" />
              {tx('View on the website', 'Ver en la web')}
            </a>
          )}
        </div>
      )}
      {dirty && <span className="text-xs text-muted-foreground">{tx('Save your changes first.', 'Guarda primero tus cambios.')}</span>}
      {(canPublish || canReview || canRetry || canUnpublish) && (
        <div className="flex flex-wrap items-center gap-2">
          {canPublish && (
            <Button size="sm" disabled={dirty || act.isPending} onClick={() => act.mutate('publish')}>
              {live ? tx('Publish changes', 'Publicar cambios') : tx('Publish', 'Publicar')}
            </Button>
          )}
          {canReview && (
            <Button size="sm" disabled={dirty || act.isPending} onClick={() => act.mutate('review')}>{tx('Send for review', 'Enviar a revisión')}</Button>
          )}
          {canRetry && (
            <Button size="sm" variant="outline" disabled={dirty || act.isPending} onClick={() => act.mutate('retry')}>
              {p.syncStatus === 'error' ? tx('Try again', 'Reintentar') : tx('Send again', 'Reenviar')}
            </Button>
          )}
          {/* Taking it off is never beside the main button's place, and always asks first (audit, rule 3). */}
          {canUnpublish && (
            <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground" disabled={dirty || act.isPending} onClick={() => setConfirm('unpublish')}>
              {tx('Take off', 'Retirar')}
            </Button>
          )}
        </div>
      )}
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
function PortalsChannel({ p, onSaved }: { p: PropertyDetail; onSaved: (p: PropertyDetail) => void }) {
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
    <div className="flex min-w-0 flex-col gap-2 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{tx('Property portals', 'Portales inmobiliarios')}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{tx(`${chosen.length} of ${list.length}`, `${chosen.length} de ${list.length}`)}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {list.map((x) => (
          <label key={x.key} className="flex items-center justify-between gap-2 text-sm">
            <span>{x.name}</span>
            <Switch
              checked={chosen.includes(x.key)}
              disabled={!p.permissions.edit || save.isPending || (noOperation && !chosen.includes(x.key))}
              onCheckedChange={(on) => save.mutate(on ? [...chosen, x.key] : chosen.filter((c) => c !== x.key))}
            />
          </label>
        ))}
      </div>
      <p className="m-0 text-xs text-muted-foreground">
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

/** Website and portals in one panel, each with its own state (audit, "Detalle inmueble"). */
function PublicationPanel({ p, dirty, onSaved }: { p: PropertyDetail; dirty: boolean; onSaved: (p: PropertyDetail) => void }) {
  const { tx } = useI18n();
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle>{tx('Publication', 'Publicación')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-4">
        <WebsiteChannel p={p} dirty={dirty} onSaved={onSaved} />
        <PortalsChannel p={p} onSaved={onSaved} />
      </CardContent>
    </Card>
  );
}

/** At most five tabs, grouped by what the person comes to do (audit, rule 5). */
const PAGE_TABS = [
  { key: 'summary', en: 'Summary', es: 'Resumen' },
  { key: 'listing', en: 'Listing', es: 'Anuncio' },
  { key: 'interest', en: 'Buyers and deals', es: 'Interesados' },
  { key: 'activity', en: 'Activity', es: 'Actividad' },
  { key: 'docs', en: 'Documents and legal', es: 'Documentos y legal' },
] as const;
/** Older links used the old tab names. */
const OLD_TABS: Record<string, string> = {
  content: 'listing',
  characteristics: 'listing',
  location: 'listing',
  media: 'listing',
  other: 'listing',
  matches: 'interest',
  deals: 'interest',
  work: 'activity',
  history: 'activity',
  team: 'activity',
  legal: 'docs',
  documents: 'docs',
  marketing: 'docs',
};
/** The listing tab's sections, in order. */
const LISTING_SECTIONS = TABS.filter((t) => ['listing', 'content', 'characteristics', 'location', 'media', 'other'].includes(t.key));
/** The facts the summary shows, when they have a value. */
const KEY_FACTS = ['operation', 'propertyType', 'bedrooms', 'bathrooms', 'builtArea', 'plotArea', 'usefulArea', 'terraceArea', 'municipality', 'complexName', 'orientation', 'yearBuilt', 'energyRating'];

const hasValue = (v: unknown) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length);

export function PropertyDetailPage() {
  const { id = '' } = useParams();
  const { tx, pick, locale, formatDate, errorText, count } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const labels = useLabels();
  const directory = useDirectory();
  const q = useQuery({ queryKey: ['property', id], queryFn: () => api.get<PropertyDetail>(`/properties/${id}`) });
  const [draft, setDraft] = useState<Draft>({});
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') ?? 'summary';
  const tab = OLD_TABS[rawTab] ?? rawTab;
  const setTab = (t: string) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (t === 'summary') next.delete('tab');
    else next.set('tab', t);
    return next;
  }, { replace: true });
  const [studio, setStudio] = useState<'social' | 'brochure' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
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
  const canReadGroup = (g: string) => !!p.access[g] && p.access[g] !== 'none';

  // Standard fields with no matching website attribute stay in the CRM (audit B40); say so beside the field.
  const crmOnly = (name: string) =>
    !!webAttrs.data?.length && (MAPPED_CHARACTERISTICS as readonly string[]).includes(name) && !webAttrs.data.some((a) => a.mappedTo === name);
  const fieldHint = (f: { name: string; descriptionEn: string; descriptionEs: string }) =>
    [pick(f.descriptionEn, f.descriptionEs), crmOnly(f.name) ? tx('Only in the CRM: the website has no field for this yet.', 'Solo en el CRM: la web aún no tiene este dato.') : '']
      .filter(Boolean)
      .join(' ') || undefined;

  const renderFields = (fields: FieldMeta[], editable: (f: FieldMeta) => boolean) => (
    <div className="grid2">
      {fields.map((f) => (
        <div key={f.name} style={f.type === 'RICH_TEXT' ? { gridColumn: '1 / -1' } : undefined}>
          <Field label={pick(f.labelEn, f.labelEs)} hint={fieldHint(f)}>
            <FieldInput field={f} value={valueOf(f)} onChange={(v) => setValue(f, v)} disabled={!editable(f)} />
          </Field>
        </div>
      ))}
    </div>
  );
  const renderGroup = (g: string) => (canReadGroup(g) ? <div key={g}>{renderFields(fieldsByGroup.get(g) ?? [], () => canEditGroup(g))}</div> : null);

  const attributes = (('attributes' in draft ? draft.attributes : p.attributes) as PropertyAttributeValue[] | undefined) ?? [];
  const media = (('media' in draft ? draft.media : p.media) as PropertyMedia | undefined) ?? emptyMedia();
  const title = pick(p.titleEn as string, p.titleEs as string) || tx('Untitled', 'Sin título');
  const agent = directory.data?.find((u) => u.id === p.responsibleUserId);
  const agentLabel = agent ? `${agent.firstName} ${agent.lastName}`.trim() : tx('Unassigned', 'Sin asignar');
  const statusOptions = labels.stages.filter((s) => s.isActive || s.key === p.status);
  const groupLabel = (key: string, fallback: { en: string; es: string }) => {
    const g = labels.meta?.fieldGroups.find((x) => x.objectKey === 'property' && x.key === key);
    return g ? pick(g.labelEn, g.labelEs) : tx(fallback.en, fallback.es);
  };

  const sections = LISTING_SECTIONS.filter((s) => (s.key === 'other' ? (fieldsByGroup.get('__other') ?? []).some((f) => canReadGroup(f.fieldGroupKey)) : s.groups.some(canReadGroup)));
  const visibleTabs = PAGE_TABS.filter((t) => {
    if (t.key === 'listing') return sections.length > 0;
    if (t.key === 'interest') return can('buyer', 'view') || can('deal', 'view');
    if (t.key === 'docs') return canReadGroup('legal') || can('document', 'view') || can('template', 'view');
    return true;
  });
  const current = visibleTabs.find((t) => t.key === tab) ?? visibleTabs[0]!;

  const num = (v: unknown) => (typeof v === 'number' ? v : null);
  const meta = [
    p.propertyType ? labels.item('property_types', p.propertyType as string) : null,
    num(p.bedrooms) !== null ? count(num(p.bedrooms)!, ['bedroom', 'bedrooms'], ['dormitorio', 'dormitorios']) : null,
    num(p.bathrooms) !== null ? count(num(p.bathrooms)!, ['bathroom', 'bathrooms'], ['baño', 'baños']) : null,
    num(p.builtArea) !== null ? `${num(p.builtArea)} m²` : null,
    typeof p.municipality === 'string' && p.municipality ? labels.item('municipalities', p.municipality) : null,
  ].filter(Boolean) as string[];

  const allFields = [...fieldsByGroup.values()].flat();
  const facts = KEY_FACTS.map((n) => allFields.find((f) => f.name === n && !f.isCustom))
    .filter((f): f is FieldMeta => !!f && canReadGroup(f.fieldGroupKey) && hasValue(p[f.name]));

  const goToSection = (key: string) => document.getElementById(`property-section-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="page">
      <UnsavedChangesGuard dirty={dirty} />
      <Breadcrumb className="mb-2">
        <BreadcrumbList>
          <BreadcrumbItem><BreadcrumbLink asChild><Link to="/properties">{tx('Properties', 'Inmuebles')}</Link></BreadcrumbLink></BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem><BreadcrumbPage className="font-sans tabular-nums">{p.reference}</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="grid gap-x-6 gap-y-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Hero: the photo, what it is and what it costs; the rest sits in "…" (audit, rules 1 and 8). */}
        <section className="flex min-w-0 flex-col gap-4">
          <div className="relative overflow-hidden rounded-xl border bg-muted">
            <PropertyImage img={p.media?.cover} width={1200} className="block aspect-[16/9] max-h-[360px] w-full object-cover" alt={title} />
            {!p.media?.cover && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                <ImageIcon className="mr-2 size-4" />
                {tx('No photo yet', 'Aún sin foto')}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="font-sans text-xs font-medium tracking-wide text-muted-foreground tabular-nums">{p.reference}</span>
                <ListingBadge p={{ status: p.status, websiteState: p.websiteState, websitePendingReview: p.websitePendingReview, syncStatus: p.syncStatus }} />
              </div>
              <h1 className="m-0 break-words">{title}</h1>
              {meta.length > 0 && (
                <p className="mt-1 mb-0 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground tabular-nums">
                  {meta.map((m) => <span key={m}>{m}</span>)}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className="font-sans text-3xl font-semibold tabular-nums lining-nums">
                {typeof p.price === 'number' ? formatPrice(p.price, locale) : <span className="text-base font-normal text-muted-foreground">{tx('No price', 'Sin precio')}</span>}
              </span>
              <PageMenu label={tx('More', 'Más')}>
                {p.permissions.edit && <DropdownMenuItem onSelect={() => setTab('listing')}><PencilIcon />{tx('Edit listing', 'Editar anuncio')}</DropdownMenuItem>}
                {can('template', 'view') && <DropdownMenuItem onSelect={() => setStudio('brochure')}><FileTextIcon />{tx('Create brochure', 'Crear folleto')}</DropdownMenuItem>}
                {can('template', 'view') && <DropdownMenuItem onSelect={() => setStudio('social')}><ImageIcon />{tx('Create social post', 'Crear publicación social')}</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => setTeamOpen(true)}><UsersIcon />{tx('Agent and sharing', 'Agente y permisos')}</DropdownMenuItem>
                {p.permissions.delete && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}><Trash2Icon />{tx('Delete property', 'Eliminar inmueble')}</DropdownMenuItem>
                  </>
                )}
              </PageMenu>
            </div>
          </div>
        </section>

        {/* Side column: publication and status on every tab, so the main job is always one click away. */}
        <aside className="flex min-w-0 flex-col gap-4 max-lg:order-last lg:sticky lg:top-4 lg:row-span-2 lg:self-start">
          <PublicationPanel p={p} dirty={dirty} onSaved={setSaved} />
          <Card className="gap-3 py-4">
            <CardHeader className="px-4"><CardTitle>{tx('Status', 'Estado')}</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-3 px-4">
              {p.permissions.edit ? (
                <SelectField
                  value={p.status}
                  onChange={(v) => v !== p.status && changeStatus.mutate(v)}
                  disabled={changeStatus.isPending || dirty}
                  aria-label={tx('Change status', 'Cambiar estado')}
                  options={statusOptions.map((s) => ({ value: s.key!, label: pick(s.labelEn, s.labelEs) }))}
                />
              ) : (
                <StatusBadge status={p.status} />
              )}
              <span className="text-xs text-muted-foreground tabular-nums">{tx('Since', 'Desde')} {formatDate(p.statusChangedAt)}</span>
              <ErrorAlert error={changeStatus.error} />
              <div className="flex items-center gap-2 border-t pt-3">
                <Avatar name={agentLabel} size={28} color={agent?.avatarColor} src={agent?.avatarUrl} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{agentLabel}</div>
                  <div className="text-xs text-muted-foreground">
                    {p.shares.length ? count(p.shares.length, ['colleague with access', 'colleagues with access'], ['compañero con acceso', 'compañeros con acceso']) : tx('Responsible agent', 'Agente responsable')}
                  </div>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setTeamOpen(true)}>{p.permissions.assign ? tx('Change', 'Cambiar') : tx('View', 'Ver')}</Button>
              </div>
            </CardContent>
          </Card>
        </aside>

        <Tabs value={current.key} onValueChange={setTab} className="min-w-0 gap-4">
          <TabsList className="max-w-full justify-start overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {visibleTabs.map((t) => <TabsTrigger key={t.key} value={t.key} className="flex-none">{tx(t.en, t.es)}</TabsTrigger>)}
          </TabsList>

          <TabsContent value="summary" className="flex flex-col gap-4">
            <Card className="gap-3 py-4">
              <CardHeader className="px-4">
                <CardTitle>{tx('Key facts', 'Datos clave')}</CardTitle>
                {sections.length > 0 && (
                  <CardAction><Button size="sm" variant="ghost" onClick={() => setTab('listing')}>{p.permissions.edit ? tx('Edit', 'Editar') : tx('See all', 'Ver todo')}<ChevronRightIcon /></Button></CardAction>
                )}
              </CardHeader>
              <CardContent className="px-4">
                {facts.length ? (
                  <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
                    {facts.map((f) => (
                      <div key={f.name} className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{pick(f.labelEn, f.labelEs)}</dt>
                        <dd className="m-0 truncate text-sm font-medium tabular-nums"><FieldValue field={f} value={p[f.name]} /></dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="m-0 text-sm text-muted-foreground">{tx('No details yet.', 'Aún no hay datos.')}</p>
                )}
              </CardContent>
            </Card>
            {(can('task', 'view')) && (
              <div className="card card-pad"><RecordTasks objectKey="property" recordId={p.id} recordName={p.reference} compact /></div>
            )}
            {p.priceHistory.length > 1 && (
              <p className="m-0 text-xs text-muted-foreground tabular-nums">
                {tx('Price changed', 'Precio cambiado')} {formatDate(p.priceHistory[0]!.at)}
                {p.priceHistory[0]!.oldPrice !== null && ` · ${formatPrice(p.priceHistory[0]!.oldPrice, locale)} → ${p.priceHistory[0]!.newPrice === null ? '—' : formatPrice(p.priceHistory[0]!.newPrice, locale)}`}
              </p>
            )}
            <p className="m-0 text-xs text-muted-foreground tabular-nums">
              {tx('Created', 'Creado')} {formatDate(p.createdAt, true)} · {tx('Changed', 'Modificado')} {formatDate(p.updatedAt, true)}
            </p>
          </TabsContent>

          {visibleTabs.some((t) => t.key === 'listing') && (
            <TabsContent value="listing" className="flex flex-col gap-4">
              {/* One long form, with a section nav that stays in view (audit, rules 5 and 9). */}
              {sections.length > 1 && (
                <nav className="sticky top-0 z-[4] -mx-1 flex gap-1 overflow-x-auto bg-background/95 px-1 py-2 backdrop-blur [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {sections.map((s) => (
                    <Button key={s.key} size="sm" variant="ghost" className="flex-none" onClick={() => goToSection(s.key)}>
                      {s.key === 'listing' ? tx('General', 'General') : groupLabel(s.groups[0] ?? s.key, s)}
                    </Button>
                  ))}
                </nav>
              )}
              {sections.map((s) => (
                <Card key={s.key} id={`property-section-${s.key}`} className="scroll-mt-14 gap-3 py-4">
                  <CardHeader className="px-4">
                    <CardTitle>{s.key === 'listing' ? tx('General', 'General') : groupLabel(s.groups[0] ?? s.key, s)}</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4 px-4">
                    {s.key === 'content' && (
                      <p className="m-0 text-xs text-muted-foreground">
                        {tx(
                          'Descriptions support ## headings, **bold**, *italic*, lists with - or 1. and links as [text](https://…). If one language is empty, the website shows the other.',
                          'Las descripciones admiten títulos con ##, **negrita**, *cursiva*, listas con - o 1. y enlaces como [texto](https://…). Si un idioma está vacío, la web muestra el otro.',
                        )}
                      </p>
                    )}
                    {s.key === 'media' ? (
                      canReadGroup('media') && <MediaEditor value={media} disabled={!canEditGroup('media')} onChange={(m) => setDraft((d) => ({ ...d, media: m }))} />
                    ) : s.key === 'other' ? (
                      renderFields((fieldsByGroup.get('__other') ?? []).filter((f) => canReadGroup(f.fieldGroupKey)), (f) => canEditGroup(f.fieldGroupKey))
                    ) : (
                      s.groups.map((g) => renderGroup(g))
                    )}
                    {s.key === 'characteristics' && (
                      <div>
                        <h3 className="mb-2 text-sm font-medium">{tx('Website attributes', 'Atributos de la web')}</h3>
                        <AttributesEditor value={attributes} disabled={!canEditGroup('characteristics')} onChange={(v) => setDraft((d) => ({ ...d, attributes: v }))} />
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </TabsContent>
          )}

          {visibleTabs.some((t) => t.key === 'interest') && (
            <TabsContent value="interest" className="flex flex-col gap-4">
              {can('buyer', 'view') && <div className="card card-pad"><PropertyMatches propertyId={p.id} /></div>}
              {can('deal', 'view') && (
                <div className="card card-pad">
                  <RecordDeals filter={{ propertyId: p.id }} defaults={{ property: { id: p.id, name: [p.reference, p.titleEs || p.titleEn].filter(Boolean).join(' · ') } }} />
                </div>
              )}
            </TabsContent>
          )}

          <TabsContent value="activity" className="flex flex-col gap-4">
            <RecordComments object="property" recordId={p.id} />
            {(can('task', 'view') || can('event', 'view')) && (
              <div className="card card-pad stack">
                {can('task', 'view') && <RecordTasks objectKey="property" recordId={p.id} recordName={p.reference} />}
                {can('event', 'view') && <RecordEvents objectKey="property" recordId={p.id} defaults={{ property: { id: p.id, name: p.reference } }} />}
              </div>
            )}
            <div className="card card-pad"><HistoryTab p={p} /></div>
          </TabsContent>

          {visibleTabs.some((t) => t.key === 'docs') && (
            <TabsContent value="docs" className="flex flex-col gap-4">
              {canReadGroup('legal') && (
                <Card className="gap-3 py-4">
                  <CardHeader className="px-4"><CardTitle>{groupLabel('legal', { en: 'Legal and costs', es: 'Legal y gastos' })}</CardTitle></CardHeader>
                  <CardContent className="px-4">{renderGroup('legal')}</CardContent>
                </Card>
              )}
              {can('document', 'view') && <div className="card card-pad"><RecordDocuments objectKey="property" recordId={p.id} canAdd={p.permissions.edit} /></div>}
              {can('template', 'view') && <div className="card card-pad"><AssetLibrary propertyId={p.id} onCreate={() => setStudio('social')} /></div>}
            </TabsContent>
          )}
        </Tabs>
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

      <Sheet open={teamOpen} onOpenChange={setTeamOpen}>
        <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
          <SheetHeader className="border-b">
            <SheetTitle>{tx('Agent and sharing', 'Agente y permisos')}</SheetTitle>
            <SheetDescription className="tabular-nums">{p.reference}</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-4"><TeamTab p={p} onSaved={setSaved} /></div>
        </SheetContent>
      </Sheet>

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
