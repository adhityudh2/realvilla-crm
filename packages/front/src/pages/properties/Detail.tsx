import { AgentConflict } from '@/components/ownership';
import { PropertyOwners } from './Owners';
import { stageOptions } from '@/components/status-options';
import { ChevronRightIcon, ExternalLinkIcon, EyeIcon, KeyRoundIcon, TagIcon, TriangleAlertIcon, FileTextIcon, ImageIcon, PencilIcon, Trash2Icon, UsersIcon, XIcon } from 'lucide-react';
import { PageMenu } from '@/components/page-header';
import { MultiSelectField, Segmented, SelectField, TriToggle } from '@/components/select-field';
import { UserSelect } from '@/components/record-select';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { RecordCrumb } from '@/components/record-crumb';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emptyMedia, MAPPED_CHARACTERISTICS, PORTALS, type PropertyAttributeValue, type PropertyMedia } from '@realvilla/shared';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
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
import { SaveBar } from '@/components/save-bar';

const LocationPicker = lazy(() => import('./LocationPicker'));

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

function AttributesEditor({ value, onChange, disabled, plot }: {
  value: PropertyAttributeValue[];
  onChange: (v: PropertyAttributeValue[]) => void;
  disabled: boolean;
  plot?: { control: ReactNode; filled: boolean };
}) {
  const { tx, pick, locale } = useI18n();
  const defs = useWebsiteAttributes();
  if (defs.isLoading) return <Loading />;
  const list = (defs.data ?? []).filter((d) => !d.mappedTo);
  if (!list.length && !plot) {
    return <p className="muted small">{tx('The website’s attribute list has not been loaded yet. An admin can load it in Settings, Website.', 'Aún no se ha cargado la lista de atributos de la web. Un administrador puede cargarla en Ajustes, Web.')}</p>;
  }
  const get = (id: string) => value.find((v) => v.metaId === id);
  const set = (id: string, patch: Partial<PropertyAttributeValue> | null) => {
    const rest = value.filter((v) => v.metaId !== id);
    onChange(patch ? [...rest, { ...(get(id) ?? { metaId: id }), ...patch }] : rest);
  };
  const byCategory = new Map<string, WebsiteAttribute[]>();
  for (const d of list) {
    const c = pick(d.categoryEn, d.categoryEs) || 'CRM Custom';
    byCategory.set(c, [...(byCategory.get(c) ?? []), d]);
  }
  if (plot && !byCategory.has('CRM Custom')) byCategory.set('CRM Custom', []);
  const optionLabel = (o: { en: string; es: string }) => (locale === 'es' ? o.es || o.en : o.en || o.es);
  const isSet = (d: WebsiteAttribute) => !!get(d.sanityId);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {tx(
          'Attributes linked to the website appear on listings. Leave “—” when a feature does not apply.',
          'Los atributos vinculados a la web aparecen en los anuncios. Deja “—” si no corresponde.',
        )}
      </p>
      {[...byCategory].map(([cat, defsInCat]) => {
        const flags = defsInCat.filter((d) => d.valueType === 'boolean');
        const others = defsInCat.filter((d) => d.valueType !== 'boolean');
        const extra = cat === 'CRM Custom' ? plot : undefined;
        const count = defsInCat.filter(isSet).length + (extra?.filled ? 1 : 0);
        const total = defsInCat.length + (extra ? 1 : 0);
        return (
          <section key={cat} className="overflow-hidden rounded-lg border">
            <header className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
              <h3 className="text-sm font-semibold">{cat}</h3>
              <span className="text-xs text-muted-foreground tabular-nums">{tx(`${count} of ${total} filled`, `${count} de ${total} completos`)}</span>
            </header>
            {flags.length > 0 && (
              <div className="-mt-px grid sm:grid-cols-2">
                {flags.map((d) => {
                  const v = get(d.sanityId);
                  return (
                    <div key={d.sanityId} className="flex items-center justify-between gap-3 border-t px-4 py-2 sm:odd:border-r">
                      <span className={cn('min-w-0 truncate text-sm', !v && 'text-muted-foreground')}>{pick(d.labelEn, d.labelEs)}</span>
                      <TriToggle size="sm" disabled={disabled} aria-label={pick(d.labelEn, d.labelEs)} value={v?.boolean} onChange={(b) => set(d.sanityId, b === null ? null : { boolean: b })} />
                    </div>
                  );
                })}
              </div>
            )}
            {(others.length > 0 || extra) && (
              <div className={cn('grid gap-4 p-4 sm:grid-cols-2', flags.length > 0 && 'border-t')}>
                {extra?.control}
                {others.map((d) => {
                  const v = get(d.sanityId);
                  const label = pick(d.labelEn, d.labelEs);
                  if (d.valueType === 'number') {
                    return (
                      <Field key={d.sanityId} label={label}>
                        <div className="relative">
                          <Input type="number" step="any" disabled={disabled} value={v?.number ?? ''} className={d.unit ? 'pr-12' : undefined} onChange={(e) => set(d.sanityId, e.target.value === '' ? null : { number: Number(e.target.value) })} />
                          {d.unit && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">{d.unit}</span>}
                        </div>
                      </Field>
                    );
                  }
                  if (d.valueType === 'select' && d.isMultiSelect) {
                    return (
                      <Field key={d.sanityId} label={label}>
                        <MultiSelectField disabled={disabled} value={v?.selectArray ?? []} placeholder={tx('Not shown', 'No se muestra')} options={d.options.map((o) => ({ value: o.en, label: optionLabel(o) }))} onChange={(next) => set(d.sanityId, next.length ? { selectArray: next } : null)} />
                      </Field>
                    );
                  }
                  if (d.valueType === 'select') {
                    return (
                      <Field key={d.sanityId} label={label}>
                        <SelectField disabled={disabled} value={v?.select ?? ''} emptyLabel={tx('Not shown', 'No se muestra')} placeholder={tx('Not shown', 'No se muestra')} options={d.options.map((o) => ({ value: o.en, label: optionLabel(o) }))} onChange={(x) => set(d.sanityId, x ? { select: x } : null)} />
                      </Field>
                    );
                  }
                  return (
                    <Field key={d.sanityId} label={label} className="sm:col-span-2">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Input placeholder="English" disabled={disabled} value={v?.string ?? ''} onChange={(e) => set(d.sanityId, e.target.value || v?.stringEs ? { string: e.target.value || null } : null)} />
                        <Input placeholder="Español" disabled={disabled} value={v?.stringEs ?? ''} onChange={(e) => set(d.sanityId, e.target.value || v?.string ? { stringEs: e.target.value || null } : null)} />
                      </div>
                    </Field>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function SheetSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h4>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function TeamTab({ p, onSaved }: { p: PropertyDetail; onSaved: (p: PropertyDetail) => void }) {
  const { tx } = useI18n();
  const directory = useDirectory();
  const [shares, setShares] = useState(p.shares);
  const [agent, setAgent] = useState(p.responsibleUserId);
  useEffect(() => (setShares(p.shares), setAgent(p.responsibleUserId)), [p]);
  const saveShares = useMutation({ mutationFn: () => api.put<PropertyDetail>(`/properties/${p.id}/shares`, { shares }), onSuccess: onSaved });
  const reassign = useMutation({ mutationFn: (confirmDifferent: boolean) => api.post<PropertyDetail>(`/properties/${p.id}/reassign`, { userId: agent, confirmDifferent }), onSuccess: onSaved });
  const users = directory.data ?? [];
  const user = (id: string) => users.find((x) => x.id === id);
  const name = (id: string) => {
    const u = user(id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : tx('Former user', 'Usuario anterior');
  };
  const canAssign = p.permissions.assign;
  const agentChanged = agent !== p.responsibleUserId;
  const sharesChanged = JSON.stringify(shares) !== JSON.stringify(p.shares);
  return (
    <div className="flex min-h-full flex-col gap-6">
      <SheetSection
        title={tx('Responsible agent', 'Agente responsable')}
        description={tx('Owns the property and gets its tasks and enquiries.', 'Lleva el inmueble y recibe sus tareas y consultas.')}
      >
        <UserSelect className="w-full" value={agent} disabled={!canAssign} placeholder={name(agent)} onChange={(id) => { reassign.reset(); setAgent(id); }} />
        {canAssign && agentChanged && (
          <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <span className="min-w-0 text-muted-foreground">{tx(`Hand it over to ${name(agent)}?`, `¿Pasárselo a ${name(agent)}?`)}</span>
            <div className="flex shrink-0 gap-2">
              <Button variant="ghost" size="sm" onClick={() => setAgent(p.responsibleUserId)}>{tx('Cancel', 'Cancelar')}</Button>
              <Button size="sm" disabled={reassign.isPending} onClick={() => reassign.mutate(false)}>{tx('Reassign', 'Reasignar')}</Button>
            </div>
          </div>
        )}
        <AgentConflict error={reassign.error} decide={() => reassign.mutate(true)} />
      </SheetSection>

      <Separator />

      <SheetSection
        title={tx('Shared with', 'Compartido con')}
        description={tx('Colleagues who can see or work on this property besides the responsible agent.', 'Compañeros que pueden ver o trabajar este inmueble además del agente responsable.')}
      >
        {shares.length ? (
          <ul className="divide-y rounded-lg border">
            {shares.map((s, i) => {
              const u = user(s.userId);
              return (
                <li key={s.userId} className="flex items-center gap-3 px-3 py-2.5">
                  <Avatar name={name(s.userId)} size={32} color={u?.avatarColor} src={u?.avatarUrl} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{name(s.userId)}</span>
                  <Segmented
                    size="sm"
                    disabled={!canAssign}
                    value={s.access}
                    onChange={(v) => setShares(shares.map((x, j) => (j === i ? { ...x, access: v } : x)))}
                    options={[
                      { value: 'view', label: tx('Can view', 'Puede ver'), icon: <EyeIcon /> },
                      { value: 'edit', label: tx('Can edit', 'Puede editar'), icon: <PencilIcon /> },
                    ]}
                  />
                  {canAssign && (
                    <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={() => setShares(shares.filter((_, j) => j !== i))} aria-label={tx(`Remove ${name(s.userId)}`, `Quitar a ${name(s.userId)}`)} title={tx('Remove', 'Quitar')}>
                      <XIcon />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex items-center gap-3 rounded-lg border border-dashed px-4 py-5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-4"><UsersIcon /></span>
            <div className="min-w-0 text-sm">
              <p className="font-medium">{tx('Not shared yet', 'Aún no se comparte')}</p>
              <p className="text-muted-foreground">{tx('Only the responsible agent works on it.', 'Solo lo trabaja el agente responsable.')}</p>
            </div>
          </div>
        )}
        {canAssign && (
          <UserSelect
            className="w-full"
            value=""
            placeholder={tx('Add a colleague…', 'Añadir un compañero…')}
            only={(u) => u.id !== p.responsibleUserId && !shares.some((s) => s.userId === u.id)}
            onChange={(v) => v && setShares([...shares, { userId: v, access: 'view' }])}
          />
        )}
        <ErrorAlert error={saveShares.error} />
      </SheetSection>

      {canAssign && sharesChanged && (
        <div className="sticky bottom-0 -mx-4 mt-auto -mb-4 flex items-center justify-end gap-2 border-t bg-background px-4 py-3 sm:-mx-5 sm:-mb-5 sm:px-5">
          <span className="mr-auto text-sm text-muted-foreground">{tx('Sharing has changes.', 'Hay cambios en los permisos.')}</span>
          <Button variant="ghost" size="sm" onClick={() => setShares(p.shares)}>{tx('Discard', 'Descartar')}</Button>
          <Button size="sm" disabled={saveShares.isPending} onClick={() => saveShares.mutate()}>{tx('Save sharing', 'Guardar permisos')}</Button>
        </div>
      )}
    </div>
  );
}

const ACTIVITY_LABELS: Record<string, [string, string]> = {
  'property.created': ['Created', 'Creado'],
  'property.updated': ['Edited', 'Editado'],
  'property.restored': ['Earlier values put back', 'Valores anteriores restaurados'],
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

type VersionChange = { field: string; custom?: boolean; before: unknown; after: unknown };
type ActivityRow = { id: string; at: string; userId: string | null; action: string; summary: string; changes?: VersionChange[]; restorable?: boolean };

/** Edits by the same person, of the same kind and the same fields, within this many minutes show as one row. */
const GROUP_MINUTES = 5;

type VersionGroup = { key: string; rows: ActivityRow[] };

/** The activity comes newest first. Quick successive edits (same person, action and fields) collapse into one row. */
function groupVersions(rows: ActivityRow[]): VersionGroup[] {
  const fieldsOf = (r: ActivityRow) => (r.changes ?? []).map((c) => `${c.custom ? 'c.' : ''}${c.field}`).sort().join('|');
  const groups: VersionGroup[] = [];
  for (const r of rows) {
    const g = groups[groups.length - 1];
    const prev = g?.rows[g.rows.length - 1];
    if (
      prev &&
      prev.userId === r.userId &&
      prev.action === r.action &&
      (r.changes?.length ?? 0) > 0 &&
      fieldsOf(prev) === fieldsOf(r) &&
      Math.abs(new Date(prev.at).getTime() - new Date(r.at).getTime()) <= GROUP_MINUTES * 60_000
    ) {
      g.rows.push(r);
    } else {
      groups.push({ key: r.id, rows: [r] });
    }
  }
  return groups;
}

function HistoryTab({ p, fields, dirty, onSaved }: { p: PropertyDetail; fields: FieldMeta[]; dirty: boolean; onSaved: (data: PropertyDetail) => void }) {
  const { tx, pick, formatDate, locale } = useI18n();
  const toast = useToast();
  const directory = useDirectory();
  const { stage } = useLabels();
  const activity = useQuery({ queryKey: ['property', p.id, 'activity'], queryFn: () => api.get<ActivityRow[]>(`/properties/${p.id}/activity`) });
  const [open, setOpen] = useState<string | null>(null);
  const [restoreRow, setRestoreRow] = useState<ActivityRow | null>(null);
  const restore = useMutation({
    mutationFn: (row: ActivityRow) => api.post<PropertyDetail>(`/properties/${p.id}/restore/${row.id}`),
    onSuccess: (data) => {
      setRestoreRow(null);
      onSaved(data);
      toast(tx('Earlier values put back. This shows in the history as a new version.', 'Valores anteriores restaurados. Aparece en el historial como una versión nueva.'));
    },
  });
  const who = (id: string | null) => {
    if (!id) return tx('Website', 'Web');
    const u = directory.data?.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : '—';
  };
  const source = (s: string) => ({ crm: 'CRM', website: tx('Website editor', 'Editor de la web'), import: tx('Import', 'Importación') })[s] ?? s;
  const fieldLabel = (c: VersionChange) => {
    if (c.field === 'media') return tx('Photos', 'Fotos');
    if (c.field === 'attributes') return tx('Characteristics', 'Características');
    if (c.field === 'status') return tx('Status', 'Estado');
    const f = fields.find((x) => x.name === c.field && !!x.isCustom === !!c.custom);
    return f ? pick(f.labelEn, f.labelEs) : c.field;
  };
  const show = (c: VersionChange, v: unknown) => {
    if (v === null || v === undefined || v === '') return '—';
    if (c.field === 'status') {
      const s = stage(String(v));
      return s ? pick(s.labelEn, s.labelEs) : String(v);
    }
    if (c.field === 'media') return tx(`${(v as { photos: number }).photos} photos`, `${(v as { photos: number }).photos} fotos`);
    if (c.field === 'attributes') return tx(`${(v as { count: number }).count} set`, `${(v as { count: number }).count} marcadas`);
    if (c.field === 'price' || c.field === 'communityFeesMonthly' || c.field === 'ibiYearly') return formatPrice(Number(v), locale);
    if (typeof v === 'boolean') return v ? tx('Yes', 'Sí') : tx('No', 'No');
    if (Array.isArray(v)) return v.join(', ');
    if (typeof v === 'object') return JSON.stringify(v);
    const text = String(v);
    return text.length > 160 ? `${text.slice(0, 160)}…` : text;
  };
  const changeKey = (c: VersionChange) => `${c.custom ? 'c.' : ''}${c.field}`;
  /** Net change of a group: each field from its value before the oldest edit to its value after the newest. */
  const netChanges = (g: VersionGroup): VersionChange[] => {
    const newest = g.rows[0].changes ?? [];
    const oldest = g.rows[g.rows.length - 1].changes ?? [];
    return newest.map((c) => ({ ...c, before: oldest.find((o) => changeKey(o) === changeKey(c))?.before ?? c.before }));
  };
  /** One short line under the title: what changed, from → to, for the first two fields. */
  const summary = (changes: VersionChange[]) => {
    const short = (c: VersionChange, v: unknown) => {
      const t = show(c, v);
      return t.length > 40 ? `${t.slice(0, 40)}…` : t;
    };
    const parts = changes.slice(0, 2).map((c) => `${fieldLabel(c)}: ${short(c, c.before)} → ${short(c, c.after)}`);
    if (changes.length > 2) parts.push(tx(`${changes.length - 2} more`, `${changes.length - 2} más`));
    return parts.join(' · ');
  };
  const groups = groupVersions(activity.data ?? []);
  const priceHistory = p.priceHistory;

  return (
    <>
      <Card className="gap-3 py-4">
        <CardHeader className="px-4">
          <CardTitle>{tx('Price history', 'Historial de precios')}</CardTitle>
          <CardDescription>{tx('Every asking price this property has had, newest first.', 'Cada precio que ha tenido este inmueble, el más reciente primero.')}</CardDescription>
        </CardHeader>
        <CardContent className="px-4">
          {priceHistory.length ? (
            <ul className="divide-y rounded-lg border">
              {priceHistory.map((h) => (
                <li key={h.id} className="grid grid-cols-1 gap-x-4 gap-y-0.5 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-center">
                  <span className="text-xs text-muted-foreground tabular-nums sm:text-sm">{formatDate(h.changedAt, true)}</span>
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
                    {h.oldPrice !== null && (
                      <>
                        <span className="text-muted-foreground tabular-nums line-through decoration-muted-foreground/40">{formatPrice(h.oldPrice, locale)}</span>
                        <span className="text-muted-foreground" aria-hidden>→</span>
                      </>
                    )}
                    <span className="font-semibold tabular-nums">{formatPrice(h.newPrice, locale)}</span>
                    {h.oldPrice === null && <span className="text-xs text-muted-foreground">{tx('First price', 'Primer precio')}</span>}
                  </span>
                  <span className="truncate text-xs text-muted-foreground sm:text-right sm:text-sm">{source(h.source)} · {who(h.changedById)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">{tx('No price yet.', 'Aún no hay precio.')}</p>
          )}
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4">
          <CardTitle>{tx('Version history', 'Historial de versiones')}</CardTitle>
          <CardDescription>{tx('Every saved change. Open one to see the values before and after, or put the earlier values back.', 'Cada cambio guardado. Abre uno para ver los valores de antes y después, o restaurar los anteriores.')}</CardDescription>
        </CardHeader>
        <CardContent className="px-4">
          {activity.isLoading ? <Loading /> : !groups.length ? (
            <p className="m-0 text-sm text-muted-foreground">{tx('No changes yet.', 'Aún no hay cambios.')}</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {groups.map((g) => {
                const first = g.rows[0];
                const l = ACTIVITY_LABELS[first.action];
                const changes = g.rows.length > 1 ? netChanges(g) : first.changes ?? [];
                const expandable = changes.length > 0;
                const expanded = open === g.key;
                const oldest = g.rows[g.rows.length - 1];
                const at = g.rows.length > 1 ? `${formatDate(oldest.at, true)} – ${new Date(first.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}` : formatDate(first.at, true);
                return (
                  <li key={g.key}>
                    <button
                      type="button"
                      className={cn('grid w-full grid-cols-[minmax(0,1fr)_1rem] items-center gap-x-4 px-4 py-3 text-left sm:grid-cols-[10rem_minmax(0,1fr)_auto_1rem]', expandable && 'hover:bg-muted/50')}
                      onClick={() => expandable && setOpen(expanded ? null : g.key)}
                      aria-expanded={expandable ? expanded : undefined}
                      disabled={!expandable}
                    >
                      <span className="hidden text-sm text-muted-foreground tabular-nums sm:block">{at}</span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex items-center gap-2 text-sm font-medium">
                          <span className="truncate">{l ? tx(l[0], l[1]) : first.action}</span>
                          {g.rows.length > 1 && <span className="rounded-full bg-muted px-1.5 text-xs font-normal text-muted-foreground tabular-nums">{tx(`${g.rows.length} edits`, `${g.rows.length} cambios`)}</span>}
                        </span>
                        {changes.length > 0 && <span className="truncate text-xs text-muted-foreground">{summary(changes)}</span>}
                        <span className="text-xs text-muted-foreground tabular-nums sm:hidden">{at} · {who(first.userId)}</span>
                      </span>
                      <span className="hidden truncate text-sm text-muted-foreground sm:block sm:text-right">{who(first.userId)}</span>
                      {expandable ? (
                        <ChevronRightIcon className={cn('size-4 text-muted-foreground transition-transform', expanded && 'rotate-90')} aria-hidden />
                      ) : (
                        <span aria-hidden />
                      )}
                    </button>
                    {expanded && (
                      <div className="flex flex-col gap-3 border-t bg-muted/30 px-4 py-3">
                        <div className="overflow-x-auto rounded-md border bg-card">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="border-b text-left text-xs text-muted-foreground">
                                <th className="w-1/4 px-3 py-2 font-medium">{tx('Field', 'Campo')}</th>
                                <th className="px-3 py-2 font-medium">{tx('Before', 'Antes')}</th>
                                <th className="px-3 py-2 font-medium">{tx('After', 'Después')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y">
                              {changes.map((c) => (
                                <tr key={changeKey(c)} className="align-top">
                                  <td className="px-3 py-2">{fieldLabel(c)}</td>
                                  <td className="px-3 py-2 break-words text-muted-foreground">{show(c, c.before)}</td>
                                  <td className="px-3 py-2 break-words">{show(c, c.after)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {g.rows.length > 1 && (
                          <ol className="m-0 flex flex-col gap-1 p-0 text-xs text-muted-foreground">
                            {[...g.rows].reverse().map((r) => (
                              <li key={r.id} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 list-none">
                                <span className="tabular-nums">{new Date(r.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                                <span className="truncate">{summary(r.changes ?? [])}</span>
                              </li>
                            ))}
                          </ol>
                        )}
                        {oldest.restorable && p.permissions.edit && (
                          <div>
                            <Button size="sm" variant="outline" disabled={dirty} title={dirty ? tx('Save or discard your current changes first.', 'Guarda o descarta tus cambios actuales primero.') : undefined} onClick={() => setRestoreRow(g.rows.length > 1 ? { ...oldest, changes } : oldest)}>
                              {tx('Put back the earlier values', 'Restaurar los valores anteriores')}
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {restoreRow && (
        <Modal
          title={tx('Put back the earlier values?', '¿Restaurar los valores anteriores?')}
          description={tx('The fields this change touched go back to what they were before it. This is saved as a new version, so you can undo it the same way.', 'Los campos que tocó este cambio vuelven a lo que eran antes. Se guarda como una versión nueva, así que puedes deshacerlo igual.')}
          onClose={() => setRestoreRow(null)}
          footer={
            <>
              <Button variant="outline" onClick={() => setRestoreRow(null)}>{tx('Cancel', 'Cancelar')}</Button>
              <Button disabled={restore.isPending} onClick={() => restore.mutate(restoreRow)}>{tx('Put back', 'Restaurar')}</Button>
            </>
          }
        >
          <ul className="small list-disc pl-5">
            {(restoreRow.changes ?? []).filter((c) => c.field !== 'status').map((c) => (
              <li key={changeKey(c)}>{fieldLabel(c)}: {show(c, c.after)} → <strong>{show(c, c.before)}</strong></li>
            ))}
          </ul>
          {p.websiteState === 'published' && <p className="small muted mt-2">{tx('The listing on the website follows this change, as it does for any edit.', 'El anuncio de la web sigue este cambio, como con cualquier edición.')}</p>}
          <ErrorAlert error={restore.error} />
        </Modal>
      )}
    </>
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
  const syncProblem = useSyncProblemText()(p.syncError);
  // A send that was held back by a setting that has since changed (for example writes were limited to [TEST] listings):
  // the listing is simply not sent yet, so it offers the normal send instead of the old reason.
  const w = status.data;
  const lifted =
    p.syncStatus === 'blocked' &&
    !!w &&
    ((p.syncError === 'TEST_ONLY' && w.writes === 'on' && w.canWrite) ||
      (p.syncError === 'WRITES_OFF' && w.writes !== 'off') ||
      (p.syncError === 'READ_ONLY' && w.canWrite));
  const problem = lifted
    ? tx(
        'The last change was saved while sending to the website was switched off, so the website does not have it yet. Send it now to update the website.',
        'El último cambio se guardó cuando el envío a la web estaba desactivado, así que la web aún no lo tiene. Envíalo ahora para actualizar la web.',
      )
    : syncProblem;
  const needsSend = p.syncStatus === 'error' || p.syncStatus === 'unsent' || lifted;
  const url = status.data?.websiteUrl && live ? `${status.data.websiteUrl}${websitePath(p.reference, locale)}` : null;
  const notConfigured = status.data && !status.data.canWrite;
  const canPublish = p.permissions.publish && p.permissions.edit && (!live || p.websitePendingReview || needsSend);
  const canReview = !p.permissions.publish && p.permissions.sendForReview && p.permissions.edit;
  const canRetry = p.permissions.edit && p.permissions.sendForReview && (p.syncStatus === 'error' || (live && !needsSend && !p.websitePendingReview)) && (p.syncStatus !== 'blocked' || lifted);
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
function PortalsChannel({ p, dirty, onSaved }: { p: PropertyDetail; dirty: boolean; onSaved: (p: PropertyDetail) => void }) {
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
  // Portals reject a listing that is neither for sale nor for rent, so the choice is offered right here.
  const setOperation = useMutation({
    mutationFn: (operation: string) => api.patch<PropertyDetail>(`/properties/${p.id}`, { operation }),
    onSuccess: (np) => {
      onSaved(np);
      toast(tx('Operation saved. You can switch on the portals now.', 'Operación guardada. Ya puedes activar los portales.'));
    },
  });
  const list = PORTALS.filter((x) => enabled.data?.includes(x.key));
  if (!list.length) return null;
  const chosen = p.portals ?? [];
  const forSale = p.status === 'available' || p.status === 'reserved';
  const noOperation = !p.operation;
  const noPrice = !p.price;
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{tx('Property portals', 'Portales inmobiliarios')}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{tx(`${chosen.length} of ${list.length}`, `${chosen.length} de ${list.length}`)}</span>
      </div>
      {noOperation && (
        <div className="flex flex-col gap-2 rounded-md border border-amber-300/60 bg-amber-50 p-3 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <div className="flex gap-2 text-xs">
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {tx(
                'The portals are locked because this listing does not say whether it is for sale or for rent, and portals reject a listing without it. Pick one to unlock them.',
                'Los portales están bloqueados porque el anuncio no indica si es venta o alquiler, y los portales rechazan un anuncio sin ese dato. Elige uno para desbloquearlos.',
              )}
            </span>
          </div>
          {p.permissions.edit && (
            <Segmented
              size="sm"
              className="self-start"
              disabled={dirty || setOperation.isPending}
              value=""
              onChange={(v) => setOperation.mutate(v)}
              options={[
                { value: 'sale', label: tx('For sale', 'Venta'), icon: <TagIcon /> },
                { value: 'rental', label: tx('For rent', 'Alquiler'), icon: <KeyRoundIcon /> },
              ]}
            />
          )}
          {dirty && <span className="text-xs">{tx('Save your other changes first.', 'Guarda primero tus otros cambios.')}</span>}
          <ErrorAlert error={setOperation.error} />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        {list.map((x) => (
          <label key={x.key} className={cn('flex items-center justify-between gap-2 text-sm', noOperation && !chosen.includes(x.key) && 'text-muted-foreground')}>
            <span>{x.name}</span>
            <Switch
              checked={chosen.includes(x.key)}
              disabled={!p.permissions.edit || save.isPending || (noOperation && !chosen.includes(x.key))}
              onCheckedChange={(on) => save.mutate(on ? [...chosen, x.key] : chosen.filter((c) => c !== x.key))}
            />
          </label>
        ))}
      </div>
      {!p.permissions.edit ? (
        <p className="m-0 text-xs text-muted-foreground">{tx('Only someone who can edit this property can choose its portals.', 'Solo quien puede editar este inmueble puede elegir sus portales.')}</p>
      ) : !noOperation && (
        <p className="m-0 text-xs text-muted-foreground">
          {!forSale || noPrice
            ? tx('You can switch portals on now, but they only receive the listing while it is available or reserved and has a price.', 'Puedes activar los portales ya, pero solo reciben el anuncio mientras esté disponible o reservado y tenga precio.')
            : tx('Each portal picks up the listing the next time it reads its feed, usually within a day.', 'Cada portal recoge el anuncio la próxima vez que lee su feed, normalmente en un día.')}
        </p>
      )}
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
        <PortalsChannel p={p} dirty={dirty} onSaved={onSaved} />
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
const blank = (v: unknown) => v === null || v === undefined || v === '';
const sameValue = (a: unknown, b: unknown) => (blank(a) && blank(b)) || JSON.stringify(a) === JSON.stringify(b);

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

  const location = fieldsByGroup.get('location');
  const lat = location?.find((field) => field.name === 'latitude');
  const lng = location?.find((field) => field.name === 'longitude');
  const webAttrs = useWebsiteAttributes();
  if (q.isLoading || !labels.ready) return <div className="page"><Loading /></div>;
  if (q.error || !p) return <div className="page"><ErrorAlert error={q.error} /><Link to="/properties">{tx('Back to properties', 'Volver a inmuebles')}</Link></div>;

  const dirty = Object.keys(draft).length > 0;
  const valueOf = (f: FieldMeta) => {
    const key = f.isCustom ? `custom.${f.name}` : f.name;
    if (key in draft) return draft[key];
    return f.isCustom ? p.custom?.[f.name] : p[f.name];
  };
  const setValue = (f: FieldMeta, v: unknown) =>
    setDraft((d) => {
      const key = f.isCustom ? `custom.${f.name}` : f.name;
      // Typing a value back to what is saved is no change, so the page stops asking to save.
      if (sameValue(v, f.isCustom ? p.custom?.[f.name] : p[f.name])) {
        const { [key]: _, ...rest } = d;
        return rest;
      }
      return { ...d, [key]: v };
    });
  const canEditGroup = (g: string) => p.permissions.edit && p.access[g] === 'edit';
  const canReadGroup = (g: string) => !!p.access[g] && p.access[g] !== 'none';

  // Standard fields with no matching website attribute stay in the CRM (audit B40); say so beside the field.
  const crmOnly = (name: string) =>
    !!webAttrs.data?.length && (MAPPED_CHARACTERISTICS as readonly string[]).includes(name) && !webAttrs.data.some((a) => a.mappedTo === name);
  const plot = !webAttrs.isLoading && !webAttrs.data?.some((a) => a.mappedTo === 'plotArea')
    ? fieldsByGroup.get('characteristics')?.find((f) => f.name === 'plotArea') : undefined;
  const fieldHint = (f: { name: string; descriptionEn: string; descriptionEs: string }) =>
    [pick(f.descriptionEn, f.descriptionEs), crmOnly(f.name) ? tx('Counts when matching buyers. Not on the website yet: it has no attribute for this.', 'Cuenta al emparejar compradores. Aún no sale en la web: no tiene este atributo.') : '']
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
  const renderGroup = (g: string) => (canReadGroup(g) ? <div key={g}>{renderFields((fieldsByGroup.get(g) ?? []).filter((f) => f !== plot), () => canEditGroup(g))}</div> : null);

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
      <RecordCrumb to="/properties" parent={tx('Properties', 'Inmuebles')} current={p.reference} currentClassName="font-sans tabular-nums" />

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
                  options={stageOptions(statusOptions, pick)}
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
            {can('owner', 'view') && <PropertyOwners key={p.id} propertyId={p.id} />}
            {(can('task', 'view')) && (
              <div className="card card-pad"><RecordTasks objectKey="property" recordId={p.id} recordName={p.reference} compact /></div>
            )}
            {p.priceHistory.length > 1 && (
              <p className="m-0 text-xs text-muted-foreground tabular-nums">
                {tx('Price changed', 'Precio cambiado')} {formatDate(p.priceHistory[0]!.changedAt)}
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
                    {s.key === 'location' && canReadGroup('location') && lat && lng && (
                      <Suspense fallback={<Loading />}>
                        <LocationPicker
                          latitude={valueOf(lat)}
                          longitude={valueOf(lng)}
                          editable={canEditGroup('location')}
                          onChange={(y, x) => { setValue(lat, y); setValue(lng, x); }}
                        />
                      </Suspense>
                    )}
                    {s.key === 'characteristics' && (
                      <div>
                        <h3 className="mb-2 text-sm font-medium">{tx('More attributes', 'Más atributos')}</h3>
                        <AttributesEditor
                          value={attributes}
                          disabled={!canEditGroup('characteristics')}
                          onChange={(v) => setDraft((d) => ({ ...d, attributes: v }))}
                          plot={plot && {
                            filled: valueOf(plot) != null,
                            control: (
                              <Field label={pick(plot.labelEn, plot.labelEs)} hint={tx('CRM only', 'Solo en el CRM')}>
                                <FieldInput field={plot} value={valueOf(plot)} onChange={(v) => setValue(plot, v)} disabled={!canEditGroup('characteristics')} />
                              </Field>
                            ),
                          }}
                        />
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
                {can('event', 'view') && <RecordEvents objectKey="property" recordId={p.id} defaults={{ property: { id: p.id, name: p.reference, responsibleUserId: p.responsibleUserId } }} />}
              </div>
            )}
            <HistoryTab p={p} fields={labels.meta?.fields ?? []} dirty={Object.keys(draft).length > 0} onSaved={setSaved} />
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

      <SaveBar
        show={dirty}
        onDiscard={() => setDraft({})}
        onSave={() => save.mutate()}
        pending={save.isPending}
        error={save.error ? <ErrorAlert error={save.error} /> : null}
        note={
          p.websiteState !== 'none'
            ? p.permissions.publish
              ? tx('Saving updates the website too.', 'Al guardar también se actualiza la web.')
              : tx('Saving sends the change to the website for review.', 'Al guardar el cambio se envía a la web para revisión.')
            : null
        }
      />

      <Sheet open={teamOpen} onOpenChange={setTeamOpen}>
        <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
          <SheetHeader className="border-b">
            <SheetTitle>{tx('Agent and sharing', 'Agente y permisos')}</SheetTitle>
            <SheetDescription className="tabular-nums">{p.reference}</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-4 sm:p-5"><TeamTab p={p} onSaved={setSaved} /></div>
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
