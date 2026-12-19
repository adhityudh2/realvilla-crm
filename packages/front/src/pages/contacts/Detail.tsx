import { BathIcon, BedDoubleIcon, BuildingIcon, EuroIcon, FileTextIcon, HomeIcon, ListChecksIcon, MapPinIcon, MergeIcon, PencilIcon, RulerIcon, SparklesIcon, Trash2Icon } from 'lucide-react';
import { PageMenu } from '@/components/page-header';
import { RecordCrumb } from '@/components/record-crumb';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emptySearchCriteria, migrateFeatures, stageRequiredFields, type AttributeCriterion, type BuyerSearchCriteria, type ContactObject, type Importance, type SearchFeature } from '@realvilla/shared';
import { useDirectory, useWebsiteAttributes, type WebsiteAttribute } from '../properties/shared';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useSession } from '../../auth';
import { FieldInput } from '../../FieldInput';
import { useI18n } from '../../i18n';
import type { FieldMeta } from '../../types';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { ConsentRecords, HistoryTab, MergeModal, OwnerPropertiesTab, PortalLinksTab, TeamTab, TimelineTab } from './Tabs';
import { BuyerMatches } from '../work/Matches';
import { RecordEvents, RecordTasks } from '../work/shared';
import { NewDealModal, RecordDeals } from '../deals/shared';
import { RecordDocuments } from '../documents/shared';
import { OwnerReportModal } from './OwnerReport';
import { ContactActions, FactsCard, NextStepCard, RecentActivity, SearchSummary, StageStepper } from './Overview';
import { OBJECTS, useAgentName, useStages, type ContactDetail, type DuplicateMatch } from './shared';
import { RecordComments } from '@/components/record-comments';
import { SaveBar } from '@/components/save-bar';
import { cn } from '@/lib/utils';
import { DateField } from '../../components/date-field';
import { listIcon, useOptions } from '../../components/list-options';
import { formerUserOption, userOption } from '../../components/record-select';
import { MultiSelectField, OptionRow, Segmented, SelectField } from '../../components/select-field';

type Draft = Record<string, unknown>;

/** Fields the page shows elsewhere (header, team tab, search editor). */
const NOT_IN_FORM = new Set(['stage', 'responsibleUserId', 'searchCriteria', 'stageReason', 'stageNote']);

/** At most five tabs, grouped by what the person comes to do (audit, rule 5). */
const TABS: Record<ContactObject, { key: string; en: string; es: string }[]> = {
  buyer: [
    { key: 'summary', en: 'Summary', es: 'Resumen' },
    { key: 'activity', en: 'Activity', es: 'Actividad' },
    { key: 'search', en: 'Search', es: 'Búsqueda' },
    { key: 'deals', en: 'Deals and documents', es: 'Operaciones y documentos' },
    { key: 'team', en: 'Team and history', es: 'Equipo e historial' },
  ],
  owner: [
    { key: 'summary', en: 'Summary', es: 'Resumen' },
    { key: 'activity', en: 'Activity', es: 'Actividad' },
    { key: 'properties', en: 'Properties', es: 'Inmuebles' },
    { key: 'deals', en: 'Deals and documents', es: 'Operaciones y documentos' },
    { key: 'team', en: 'Team and history', es: 'Equipo e historial' },
  ],
};
/** Older links (notifications, bookmarks) used the old tab names. */
const OLD_TABS: Record<string, string> = {
  details: 'summary',
  timeline: 'activity',
  work: 'activity',
  matches: 'search',
  portal: 'search',
  documents: 'deals',
  history: 'team',
};
/** The facts the summary shows, by group, for each kind of contact. */
const FACT_GROUPS: Record<ContactObject, string[]> = { buyer: ['lead', 'finances', 'general'], owner: ['general', 'valuation', 'agreement'] };
const NOT_FACTS = new Set(['firstName', 'lastName', 'phone', 'email', 'notes', 'financialNotes']);

export function ContactDetailPage({ object }: { object: ContactObject }) {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { tx, pick, formatDate } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const labels = useStages(object);
  const agentName = useAgentName();
  const conf = OBJECTS[object];
  const key = ['contact', object, id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<ContactDetail>(`${conf.api}/${id}`) });
  const [draft, setDraft] = useState<Draft>({});
  const { can } = useSession();
  const [tab, setTab] = useState(() => {
    const t = params.get('tab') ?? 'summary';
    return OLD_TABS[t] ?? t;
  });
  const [editing, setEditing] = useState(false);
  const [stageTarget, setStageTarget] = useState<string | null>(null);
  // A stage that follows the deal (Negotiating, Reserved, Purchased…) opens the new deal form instead of an error.
  const [dealForStage, setDealForStage] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [merging, setMerging] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reporting, setReporting] = useState(false);
  const c = q.data;

  const setSaved = (data: ContactDetail | { id: string; visibility: 'none' }) => {
    qc.invalidateQueries({ queryKey: ['contacts', object] });
    if (data.visibility === 'none') {
      // The user handed the record on and can no longer see it.
      toast(tx('Done. You no longer have access to this record.', 'Hecho. Ya no tienes acceso a esta ficha.'));
      navigate(conf.path, { replace: true });
      return;
    }
    qc.setQueryData(key, data);
    qc.invalidateQueries({ queryKey: [...key, 'timeline'] });
    qc.invalidateQueries({ queryKey: [...key, 'history'] });
  };

  // A drag on the board that needs a reason or a date lands here with ?stage=.
  useEffect(() => {
    const s = params.get('stage');
    if (s && c) {
      setStageTarget(s);
      params.delete('stage');
      setParams(params, { replace: true });
    }
  }, [params, c, setParams]);

  const save = useMutation({
    mutationFn: () => {
      const body: Draft = {};
      const custom: Draft = {};
      for (const [k, v] of Object.entries(draft)) {
        if (k.startsWith('custom.')) custom[k.slice(7)] = v;
        else body[k] = v;
      }
      if (Object.keys(custom).length) body.custom = custom;
      return api.patch<{ record: ContactDetail; duplicates: DuplicateMatch[] }>(`${conf.api}/${id}`, body);
    },
    onSuccess: (res) => {
      setDraft({});
      setSaved(res.record);
      setDuplicates(res.duplicates ?? []);
      // An older stage error no longer applies once a save goes through (B30).
      changeStage.reset();
      toast(tx('Saved', 'Guardado'));
    },
  });
  const changeStage = useMutation({
    mutationFn: (stage: string) => api.patch<{ record: ContactDetail }>(`${conf.api}/${id}`, { stage }),
    onSuccess: (res) => setSaved(res.record),
    onError: (e, stage) => {
      if (e instanceof ApiError && (e.code === 'REASON_REQUIRED' || e.code === 'REQUIRED_FIELDS')) setStageTarget(stage);
      if (e instanceof ApiError && e.code === 'STAGE_FOLLOWS_DEAL' && can('deal', 'create')) setDealForStage(true);
    },
  });
  const contacted = useMutation({ mutationFn: () => api.post<ContactDetail>(`${conf.api}/${id}/contacted`), onSuccess: setSaved });
  const join = useMutation({
    mutationFn: () => api.post<{ status: 'member' | 'pending'; record: ContactDetail }>(`${conf.api}/${id}/join`, {}),
    onSuccess: (res) => {
      if (res.record && (res.record as { visibility?: string }).visibility !== 'none') setSaved(res.record);
      toast(
        res.status === 'pending'
          ? tx('Request sent. The client’s agent will answer.', 'Petición enviada. El agente del cliente te responderá.')
          : tx('You now work on this client too.', 'Ahora también trabajas este cliente.'),
      );
    },
  });
  // Delete with a few seconds to undo (audit B23): the row leaves the list at once, and the record is only
  // deleted when the Undo message closes. Leaving the app before then keeps the record, which is the safe side.
  const { errorText } = useI18n();
  const remove = {
    isPending: false,
    error: null as unknown,
    mutate: () => {
      const listKey = ['contacts', object];
      qc.setQueriesData<{ items: { id: string }[]; total: number }>({ queryKey: listKey }, (d) =>
        d && d.items ? { ...d, items: d.items.filter((x) => x.id !== id), total: Math.max(0, d.total - 1) } : d,
      );
      setConfirmDelete(false);
      navigate(conf.path, { replace: true });
      let undone = false;
      const timer = window.setTimeout(() => {
        if (undone) return;
        api
          .del(`${conf.api}/${id}`)
          .catch((e) => toast(errorText(e), true))
          .finally(() => qc.invalidateQueries({ queryKey: listKey }));
      }, 8000);
      toast(tx(`Deleted: ${name}`, `Ficha eliminada: ${name}`), false, {
        label: tx('Undo', 'Deshacer'),
        onClick: () => {
          undone = true;
          window.clearTimeout(timer);
          qc.invalidateQueries({ queryKey: listKey });
          toast(tx('Restored', 'Recuperado'));
        },
      });
    },
  };

  const tabs = TABS[object];
  const fieldsByGroup = useMemo(() => {
    const map = new Map<string, FieldMeta[]>();
    for (const f of labels.meta?.fields ?? []) {
      if (f.objectKey !== object || !f.isActive || NOT_IN_FORM.has(f.name)) continue;
      map.set(f.fieldGroupKey, [...(map.get(f.fieldGroupKey) ?? []), f]);
    }
    for (const list of map.values()) list.sort((a, b) => a.position - b.position);
    return map;
  }, [labels.meta, object]);
  const groups = useMemo(
    () => (labels.meta?.fieldGroups ?? []).filter((g) => g.objectKey === object && g.key !== 'search').sort((a, b) => a.position - b.position),
    [labels.meta, object],
  );

  if (q.isLoading || !labels.ready) return <div className="page"><Loading /></div>;
  if (q.error || !c) {
    return (
      <div className="page stack">
        <ErrorAlert error={q.error} />
        {can(object, 'view') ? (
          <Link to={conf.path}>{tx(`Back to ${conf.many[0].toLowerCase()}`, `Volver a ${conf.many[1].toLowerCase()}`)}</Link>
        ) : (
          <Link to="/">{tx('Back to home', 'Volver al inicio')}</Link>
        )}
      </div>
    );
  }

  const dirty = Object.keys(draft).length > 0;
  const canRead = (g: string) => !!c.access[g] && c.access[g] !== 'none';
  const canEdit = (g: string) => c.permissions.edit && c.access[g] === 'edit';
  const valueOf = (f: FieldMeta) => {
    const k = f.isCustom ? `custom.${f.name}` : f.name;
    if (k in draft) return draft[k];
    return f.isCustom ? c.custom?.[f.name] : c[f.name];
  };
  const setValue = (f: FieldMeta, v: unknown) => setDraft((d) => ({ ...d, [f.isCustom ? `custom.${f.name}` : f.name]: v }));
  const visibleTabs = tabs.filter((t) => {
    if (t.key === 'search') return canRead('search') || (c.visibility !== 'limited' && can('property', 'view'));
    if (t.key === 'properties') return c.visibility !== 'limited';
    if (t.key === 'deals') return c.visibility !== 'limited' && (can('deal', 'view') || can('document', 'view'));
    return true;
  });
  const current = visibleTabs.find((t) => t.key === tab) ?? visibleTabs[0]!;
  const editGroups = groups.filter((g) => canRead(g.key) && (fieldsByGroup.get(g.key)?.length || g.key === 'consent'));
  const canEditAny = editGroups.some((g) => canEdit(g.key));
  const facts = FACT_GROUPS[object]
    .filter(canRead)
    .flatMap((g) => fieldsByGroup.get(g) ?? [])
    .filter((f) => !NOT_FACTS.has(f.name) && f.type !== 'RICH_TEXT')
    .map((f) => ({ field: f, value: f.isCustom ? c.custom?.[f.name] : c[f.name] }))
    .slice(0, 12);

  const renderGroup = (g: string, extra?: ReactNode) => {
    if (!canRead(g)) return null;
    const fields = fieldsByGroup.get(g) ?? [];
    const editable = canEdit(g);
    return (
      <div className="stack" key={g}>
        {fields.length > 0 && (
          <div className="grid2">
            {fields.map((f) => (
              <div key={f.name} style={f.type === 'RICH_TEXT' || f.type === 'MULTI_SELECT' ? { gridColumn: '1 / -1' } : undefined}>
                <Field label={pick(f.labelEn, f.labelEs)} hint={pick(f.descriptionEn, f.descriptionEs) || undefined}>
                  <FieldInput field={f} value={valueOf(f)} onChange={(v) => setValue(f, v)} disabled={!editable} />
                </Field>
              </div>
            ))}
          </div>
        )}
        {extra}
      </div>
    );
  };

  const name = `${c.firstName} ${c.lastName}`.trim() || c.name;
  const stage = labels.stage(c.stage);
  const firstStage = labels.stages[0]?.key;
  const needsContact = !c.contactedAt && c.stage === firstStage;
  const criteria = { ...emptySearchCriteria(), ...((('searchCriteria' in draft ? draft.searchCriteria : c.searchCriteria) as BuyerSearchCriteria | undefined) ?? {}) };

  const pickStage = (key: string) => {
    const s = labels.stage(key);
    if (!s || key === c.stage) return;
    // A stage that follows the deal opens the new deal form instead of an error.
    if (labels.dealDriven.has(key) && can('deal', 'create')) return setDealForStage(true);
    if (s.requiresReason || (s.kind === 'paused' && object === 'buyer') || missingForStage(labels.stages, key, c).length) setStageTarget(key);
    else changeStage.mutate(key);
  };

  const alerts = (
    <>
      {needsContact && (
        <div className={`alert ${c.escalatedAt ? 'error' : 'warn'} row`}>
          <span style={{ flex: 1 }}>
            {c.escalatedAt
              ? tx('This lead was not contacted in time and a manager was told. Call or message them now, then log it.', 'Este lead no se contactó a tiempo y se avisó a un responsable. Llama o escribe ahora y regístralo.')
              : tx('New lead waiting for a first contact. Logging a call, WhatsApp, email or meeting marks it as contacted.', 'Lead nuevo pendiente de primer contacto. Registrar una llamada, WhatsApp, email o reunión lo marca como contactado.')}
          </span>
          {c.permissions.edit && (
            <Button size="sm" variant="outline" className="bg-card" disabled={contacted.isPending} onClick={() => contacted.mutate()}>{tx('Mark as contacted', 'Marcar como contactado')}</Button>
          )}
        </div>
      )}
      {c.ownershipReview && (
        <div className="alert warn row">
          <span style={{ flex: 1 }}>{tx('Two agents registered this person. A manager decides who keeps the lead.', 'Dos agentes registraron a esta persona. Un responsable decide quién se queda el lead.')}</span>
          {c.permissions.resolveReview && <Button size="sm" variant="outline" className="bg-card" onClick={() => setReviewing(true)}>{tx('Decide', 'Decidir')}</Button>}
        </div>
      )}
      {(c.collaborationRequests?.length ?? 0) > 0 && current.key !== 'team' && (
        <div className="alert warn row">
          <span style={{ flex: 1 }}>
            {tx(`${c.collaborationRequests!.length} colleague(s) asked to collaborate on this client.`, `${c.collaborationRequests!.length} compañero(s) piden colaborar en este cliente.`)}
          </span>
          <Button size="sm" variant="outline" className="bg-card" onClick={() => setTab('team')}>{tx('Answer', 'Responder')}</Button>
        </div>
      )}
      {c.visibility === 'limited' && (
        <div className="alert info row">
          <span style={{ flex: 1 }}>{tx('This lead belongs to a colleague. You see the name, stage and agent only.', 'Este lead es de un compañero. Solo ves el nombre, la etapa y el agente.')}</span>
          {c.myCollaborationRequest ? (
            <span className="badge">{tx('Request sent, waiting for an answer', 'Petición enviada, esperando respuesta')}</span>
          ) : c.permissions.requestCollaboration !== false ? (
            <Button size="sm" variant="outline" className="bg-card" disabled={join.isPending} onClick={() => join.mutate()}>{tx('Ask to collaborate', 'Pedir colaborar')}</Button>
          ) : null}
        </div>
      )}
      <ErrorAlert error={join.error || contacted.error} />
      {duplicates.length > 0 && (
        <div className="alert warn">
          {tx('The new phone or email is also on: ', 'El nuevo teléfono o email también está en: ')}
          {duplicates.map((d, i) => (
            <span key={d.id}>
              {i > 0 && ', '}
              {d.canOpen ? <Link to={`${OBJECTS[d.objectKey].path}/${d.id}`}>{d.name ?? tx('a record', 'una ficha')}</Link> : tx('a colleague’s record', 'una ficha de un compañero')}
            </span>
          ))}
          {c.permissions.merge && <> · <button className="btn ghost small" onClick={() => setMerging(true)}>{tx('Merge', 'Fusionar')}</button></>}
        </div>
      )}
    </>
  );

  return (
    <div className="page">
      <UnsavedChangesGuard dirty={dirty} />
      <RecordCrumb to={conf.path} parent={tx(conf.many[0], conf.many[1])} current={name} />

      {/* Header: who, where they are, one way to reach them; everything else in "…" (audit, rule 1). */}
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h1 className="m-0 break-words">{name}</h1>
          <p className="mt-1 mb-0 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>{c.responsibleUserId ? agentName(c.responsibleUserId) : tx('Unassigned', 'Sin asignar')}</span>
            {c.leadSource && <span>{labels.item('lead_sources', c.leadSource)}</span>}
            {c.createdAt && <span className="tabular-nums">{tx('Added', 'Alta')} {formatDate(c.createdAt)}</span>}
            {stage?.kind === 'lost' && typeof c.stageReason === 'string' && <span>{labels.item('loss_reasons', c.stageReason)}</span>}
            {stage?.kind === 'paused' && typeof c.onHoldUntil === 'string' && <span className="tabular-nums">{tx('On hold until', 'En pausa hasta')} {formatDate(c.onHoldUntil)}</span>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {c.visibility !== 'limited' && <ContactActions c={c} />}
          {(canEditAny || c.permissions.merge || c.permissions.delete || (object === 'owner' && c.visibility === 'full')) && (
            <PageMenu label={tx('More', 'Más')}>
              {canEditAny && <DropdownMenuItem onSelect={() => setEditing(true)}><PencilIcon />{tx('Edit details', 'Editar datos')}</DropdownMenuItem>}
              {object === 'owner' && c.visibility === 'full' && <DropdownMenuItem onSelect={() => setReporting(true)}><FileTextIcon />{tx('Owner report', 'Informe al propietario')}</DropdownMenuItem>}
              {c.permissions.merge && <DropdownMenuItem onSelect={() => setMerging(true)}><MergeIcon />{tx('Merge a duplicate', 'Fusionar un duplicado')}</DropdownMenuItem>}
              {c.permissions.delete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}><Trash2Icon />{tx('Delete', 'Eliminar')}</DropdownMenuItem>
                </>
              )}
            </PageMenu>
          )}
        </div>
      </div>

      <div className="mb-4">
        <StageStepper object={object} current={c.stage} onPick={canEdit('general') ? pickStage : undefined} disabled={changeStage.isPending || dirty} />
        <ErrorAlert error={changeStage.error instanceof ApiError && ['REASON_REQUIRED', 'REQUIRED_FIELDS', ...(can('deal', 'create') ? ['STAGE_FOLLOWS_DEAL'] : [])].includes(changeStage.error.code) ? null : changeStage.error} />
      </div>

      <div className="mb-4 flex flex-col gap-2 empty:hidden">{alerts}</div>

      <Tabs value={current.key} onValueChange={setTab} className="gap-4">
        <TabsList className="max-w-full justify-start overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {visibleTabs.map((t) => <TabsTrigger key={t.key} value={t.key} className="flex-none">{tx(t.en, t.es)}</TabsTrigger>)}
        </TabsList>

        <TabsContent value="summary">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-4">
              {c.visibility !== 'limited' && <NextStepCard object={object} recordId={c.id} recordName={name} />}
              {object === 'buyer' && canRead('search') && <SearchSummary criteria={criteria} maxBudget={(c as { maxBudget?: number | null }).maxBudget ?? null} onEdit={() => setTab('search')} />}
              {object === 'buyer' && c.visibility !== 'limited' && can('property', 'view') && (
                <div className="card card-pad">
                  <BuyerMatches buyerId={c.id} buyerName={c.firstName || name} />
                </div>
              )}
              <RecentActivity object={object} c={c} onMore={() => setTab('activity')} />
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              <FactsCard c={c} facts={facts} onEdit={canEditAny ? () => setEditing(true) : undefined} />
              <p className="m-0 px-1 text-xs text-muted-foreground tabular-nums">{tx('Changed', 'Modificado')} {formatDate(c.updatedAt, true)}</p>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="activity">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="card card-pad min-w-0"><TimelineTab object={object} c={c} /></div>
            <div className="flex min-w-0 flex-col gap-4">
              <RecordComments object={object} recordId={c.id} />
              {(can('task', 'view') || can('event', 'view')) && (
                <div className="card card-pad stack">
                  <RecordTasks objectKey={object} recordId={c.id} recordName={name} compact />
                  <RecordEvents objectKey={object} recordId={c.id} defaults={object === 'buyer' ? { buyers: [{ id: c.id, name, responsibleUserId: c.responsibleUserId }] } : { owner: { id: c.id, name, responsibleUserId: c.responsibleUserId }, type: 'valuation' }} />
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {object === 'buyer' && (
          <TabsContent value="search" className="flex flex-col gap-4">
            {canRead('search') && (
              <div className="card card-pad">
                <h3 className="mb-3">{tx('What they want', 'Qué busca')}</h3>
                {renderGroup('search', <SearchEditor value={criteria} disabled={!canEdit('search')} onChange={(v) => setDraft((d) => ({ ...d, searchCriteria: v }))} />)}
              </div>
            )}
            {c.visibility === 'full' && <div className="card card-pad"><PortalLinksTab c={c} /></div>}
          </TabsContent>
        )}

        {object === 'owner' && (
          <TabsContent value="properties"><div className="card card-pad"><OwnerPropertiesTab c={c} /></div></TabsContent>
        )}

        <TabsContent value="deals" className="flex flex-col gap-4">
          {can('deal', 'view') && (
            <div className="card card-pad">
              <RecordDeals filter={object === 'buyer' ? { buyerId: c.id } : { ownerId: c.id }} defaults={object === 'buyer' ? { buyer: { id: c.id, name } } : undefined} />
            </div>
          )}
          {can('document', 'view') && <div className="card card-pad"><RecordDocuments objectKey={object} recordId={c.id} canAdd={c.permissions.edit} /></div>}
        </TabsContent>

        <TabsContent value="team" className="flex flex-col gap-4">
          <div className="card card-pad"><TeamTab object={object} c={c} onSaved={setSaved} /></div>
          <div className="card card-pad"><HistoryTab object={object} c={c} /></div>
        </TabsContent>
      </Tabs>

      {/* Editing lives in a drawer, so the summary stays a summary (audit, rule 4). */}
      <Sheet open={editing} onOpenChange={setEditing}>
        <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
          <SheetHeader className="border-b">
            <SheetTitle>{tx('Edit details', 'Editar datos')}</SheetTitle>
            <SheetDescription>{name}</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <div className="flex flex-col gap-6">
              {editGroups.map((g) => (
                <section key={g.key} className="flex flex-col gap-3">
                  <h3 className="text-sm">{pick(g.labelEn, g.labelEs)}</h3>
                  {g.key === 'consent' ? renderGroup('consent', <ConsentRecords object={object} c={c} />) : renderGroup(g.key)}
                </section>
              ))}
            </div>
          </div>
          <SheetFooter className="flex-row items-center justify-end gap-2 border-t bg-background">
            <ErrorAlert error={save.error} />
            <Button variant="ghost" onClick={() => (setDraft({}), setEditing(false))}>{dirty ? tx('Discard', 'Descartar') : tx('Close', 'Cerrar')}</Button>
            <Button disabled={!dirty || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => setEditing(false) })}>{tx('Save', 'Guardar')}</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <SaveBar show={dirty && !editing} onDiscard={() => setDraft({})} onSave={() => save.mutate()} pending={save.isPending} error={save.error ? <ErrorAlert error={save.error} /> : null} />

      {dealForStage && (
        <NewDealModal
          defaults={object === 'buyer' ? { buyer: { id: c.id, name: `${c.firstName} ${c.lastName}`.trim() || c.name } } : undefined}
          onClose={() => setDealForStage(false)}
        />
      )}
      {stageTarget && <StageModal object={object} c={c} target={stageTarget} onClose={() => setStageTarget(null)} onSaved={setSaved} />}
      {reporting && <OwnerReportModal ownerId={c.id} defaultLocale={c.preferredLanguage === 'en' ? 'en' : 'es'} canSend={c.permissions.edit} onClose={() => setReporting(false)} />}
      {merging && <MergeModal object={object} c={c} onClose={() => setMerging(false)} onSaved={setSaved} />}
      {reviewing && <ReviewModal object={object} c={c} onClose={() => setReviewing(false)} onSaved={setSaved} />}
      {confirmDelete && (
        <Modal
          title={tx('Delete this record?', '¿Eliminar esta ficha?')}
          onClose={() => setConfirmDelete(false)}
          footer={<button className="btn danger solid" disabled={remove.isPending} onClick={() => remove.mutate()}>{tx('Delete', 'Eliminar')}</button>}
        >
          <p>{tx(`${name} and their history will be deleted. You have a few seconds to undo it.`, `Se eliminará ${name} con su historial. Tendrás unos segundos para deshacerlo.`)}</p>
        </Modal>
      )}
    </div>
  );
}

/** The required details for moving to a stage (with those of the stages before it) that the record still lacks. */
function missingForStage(stages: { key?: string; kind?: string; isActive: boolean; requiredFields: string[] }[], target: string, c: ContactDetail): string[] {
  const list = stages.map((x) => ({ key: x.key ?? '', kind: x.kind ?? 'open', isActive: x.isActive, requiredFields: x.requiredFields ?? [] }));
  return stageRequiredFields(list, target).filter((f) => {
    const v = (c as Record<string, unknown>)[f] ?? c.custom?.[f];
    return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
  });
}

/** Moving to a stage that needs a reason, a follow-up date or required fields. */
function StageModal({ object, c, target, onClose, onSaved }: { object: ContactObject; c: ContactDetail; target: string; onClose: () => void; onSaved: (d: ContactDetail) => void }) {
  const { tx, pick } = useI18n();
  const labels = useStages(object);
  const s = labels.stage(target);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [until, setUntil] = useState((c.onHoldUntil as string | null)?.slice(0, 10) ?? '');
  const [values, setValues] = useState<Draft>({});
  // Everything the stages up to this one ask for, so skipping ahead still collects the details (B: stage requirements).
  const needed = missingForStage(labels.stages, target, c);
  const missing = (labels.meta?.fields ?? []).filter((f) => f.objectKey === object && needed.includes(f.name)).sort((x, y) => needed.indexOf(x.name) - needed.indexOf(y.name));
  const save = useMutation({
    mutationFn: () => {
      const body: Draft = { stage: target, ...values };
      if (s?.requiresReason) body.stageReason = reason;
      if (note) body.stageNote = note;
      if (s?.kind === 'paused' && object === 'buyer') body.onHoldUntil = until || null;
      return api.patch<{ record: ContactDetail }>(`${OBJECTS[object].api}/${c.id}`, body);
    },
    onSuccess: (r) => (onSaved(r.record), onClose()),
  });
  if (!s) return null;
  const reasons = labels.list('loss_reasons').filter((i) => i.isActive);
  const ready = (!s.requiresReason || reason) && (!(s.kind === 'paused' && object === 'buyer') || until) && missing.every((f) => values[f.name] !== undefined && values[f.name] !== null && values[f.name] !== '');
  return (
    <Modal
      title={tx(`Move to ${pick(s.labelEn, s.labelEs)}`, `Pasar a ${pick(s.labelEn, s.labelEs)}`)}
      onClose={onClose}
      footer={<button className="btn primary" disabled={!ready || save.isPending} onClick={() => save.mutate()}>{tx('Move', 'Mover')}</button>}
    >
      <div className="stack">
        {s.requiresReason && (
          <Field label={tx('Reason', 'Motivo')}>
            <SelectField value={reason} onChange={setReason} placeholder={tx('Why?', '¿Por qué?')} options={reasons.map((r) => ({ value: r.key!, label: pick(r.labelEn, r.labelEs), icon: listIcon('loss_reasons', r.key!) }))} />
          </Field>
        )}
        {s.kind === 'paused' && object === 'buyer' && (
          <Field label={tx('Follow up on', 'Retomar el')} hint={tx('You get a reminder on this date.', 'Recibirás un aviso en esta fecha.')}>
            <DateField value={until} min={new Date().toISOString().slice(0, 10)} onChange={setUntil} />
          </Field>
        )}
        {missing.length > 0 && (
          <p className="small muted">
            {tx(
              `${pick(s.labelEn, s.labelEs)} needs these details, including those asked for by the stages before it.`,
              `${pick(s.labelEn, s.labelEs)} necesita estos datos, también los que piden las etapas anteriores.`,
            )}
          </p>
        )}
        {missing.map((f) => (
          <Field key={f.name} label={pick(f.labelEn, f.labelEs)}>
            <FieldInput field={f} value={values[f.name]} onChange={(v) => setValues((d) => ({ ...d, [f.name]: v }))} disabled={false} />
          </Field>
        ))}
        {(s.requiresReason || s.kind === 'paused') && (
          <Field label={tx('Note (optional)', 'Nota (opcional)')}>
            <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        )}
        {!s.requiresReason && s.kind !== 'paused' && !missing.length && <p>{tx('Confirm the move.', 'Confirma el cambio.')}</p>}
        <ErrorAlert error={save.error} />
      </div>
    </Modal>
  );
}

function ReviewModal({ object, c, onClose, onSaved }: { object: ContactObject; c: ContactDetail; onClose: () => void; onSaved: (d: ContactDetail) => void }) {
  const { tx } = useI18n();
  const directory = useDirectory();
  const candidates = [c.responsibleUserId, ...c.shares.map((s) => s.userId)].filter((x): x is string => !!x);
  const [keep, setKeep] = useState<string>(c.responsibleUserId ?? '');
  const save = useMutation({
    mutationFn: () => api.post<ContactDetail>(`${OBJECTS[object].api}/${c.id}/review`, { keepUserId: keep || null }),
    onSuccess: (r) => (onSaved(r), onClose()),
  });
  return (
    <Modal title={tx('Who keeps this lead?', '¿Quién se queda este lead?')} onClose={onClose} footer={<button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{tx('Confirm', 'Confirmar')}</button>}>
      <div className="stack tight">
        {candidates.map((id) => {
          const user = directory.data?.find((u) => u.id === id);
          const member = user ? userOption(user) : formerUserOption(id, directory.isSuccess ? tx('Former user', 'Usuario anterior') : '…');
          return (
            <label key={id} className="check">
              <input type="radio" name="keepUserId" checked={keep === id} onChange={() => setKeep(id)} />
              <OptionRow o={member} />
            </label>
          );
        })}
        <p className="small muted">{tx('The other agent keeps view access as a collaborator.', 'El otro agente conserva acceso de lectura como colaborador.')}</p>
        <ErrorAlert error={save.error} />
      </div>
    </Modal>
  );
}

const FEATURE_LABELS: Record<string, [string, string]> = {
  garage: ['Garage', 'Garaje'],
  terrace: ['Terrace', 'Terraza'],
  pool: ['Pool', 'Piscina'],
  lift: ['Lift', 'Ascensor'],
  garden: ['Garden', 'Jardín'],
  seaView: ['Sea view', 'Vistas al mar'],
};

/** One part of the search: a title with how much it matters, and its controls under it. */
function Criterion({ title, icon, importance, children, className }: { title: string; icon: ReactNode; importance?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2.5 rounded-lg border bg-card p-3.5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold [&_svg]:size-4 [&_svg]:text-muted-foreground">
          {icon}
          {title}
        </span>
        {importance}
      </div>
      {children}
    </div>
  );
}

/** A number box with its unit at the front, such as € or m². */
function UnitInput({ unit, value, onChange, disabled, placeholder, label }: { unit: string; value: number | null; onChange: (v: number | null) => void; disabled: boolean; placeholder: string; label: string }) {
  return (
    <div className="relative min-w-0 flex-1">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs text-muted-foreground">{unit}</span>
      <input
        className="input"
        style={{ paddingLeft: unit.length > 1 ? 34 : 26 }}
        type="number"
        min={0}
        inputMode="numeric"
        aria-label={label}
        placeholder={placeholder}
        disabled={disabled}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </div>
  );
}

/**
 * Every website attribute can be part of the search: yes/no ones are wanted or not, numbers have a minimum and
 * choices one of their options. The list comes from the website, so a new attribute in Studio shows up here.
 * Bedrooms, bathrooms and built area have their own boxes above, so they are left out.
 */
function AttributeCriteria({ value, onChange, disabled }: { value: BuyerSearchCriteria; onChange: (v: BuyerSearchCriteria) => void; disabled: boolean }) {
  const { tx, locale } = useI18n();
  const attrs = useWebsiteAttributes();
  const list = useMemo(() => (attrs.data ?? []).filter((a) => a.isActive && !a.mappedTo && a.valueType !== 'string'), [attrs.data]);
  // Searches saved with the old fixed features move to the attribute each one stands for.
  const base = useMemo(() => (attrs.data?.length ? migrateFeatures(value, attrs.data) : value), [value, attrs.data]);
  const wants = base.attributes ?? {};
  const leftover = (Object.keys(base.features ?? {}) as SearchFeature[]).filter((f) => base.features[f]);
  const groups = useMemo(() => {
    const byCat = new Map<string, WebsiteAttribute[]>();
    for (const a of list) {
      const cat = (locale === 'es' ? a.categoryEs : a.categoryEn) || 'CRM Custom';
      byCat.set(cat, [...(byCat.get(cat) ?? []), a]);
    }
    return [...byCat.entries()];
  }, [list, locale]);
  const put = (id: string, want: AttributeCriterion | null) => {
    const attributes = { ...wants };
    if (want) attributes[id] = want;
    else delete attributes[id];
    onChange({ ...base, attributes });
  };
  const must = tx('Must have', 'Imprescindible');
  const nice = tx('Nice to have', 'Deseable');
  const name = (a: WebsiteAttribute) => (locale === 'es' ? a.labelEs || a.labelEn : a.labelEn || a.labelEs) || a.sanityId;
  return (
    <Criterion title={tx('Features', 'Características')} icon={<ListChecksIcon />}>
      {attrs.isLoading ? (
        <Loading />
      ) : !list.length ? (
        <span className="text-xs text-muted-foreground">{tx('The website has no attributes yet. They appear here as soon as they are added in Studio.', 'La web aún no tiene atributos. Aparecen aquí en cuanto se añaden en Studio.')}</span>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map(([cat, items]) => (
            <div key={cat} className="flex flex-col gap-1">
              {groups.length > 1 && <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{cat}</span>}
              <div className="grid gap-x-6 md:grid-cols-2">
                {items.map((a) => {
                  const want = wants[a.sanityId];
                  return (
                    <div key={a.sanityId} className="flex flex-col gap-1.5 border-b border-dashed py-2">
                      <div className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-sm">{name(a)}</span>
                        <Segmented
                          size="sm"
                          disabled={disabled}
                          aria-label={name(a)}
                          value={want?.importance ?? 'any'}
                          onChange={(v) => put(a.sanityId, v === 'any' ? null : { ...(want ?? {}), importance: v as Importance })}
                          options={[
                            { value: 'any', label: tx('Doesn’t matter', 'Indiferente') },
                            { value: 'preferred', label: nice },
                            { value: 'required', label: must, tone: 'positive' },
                          ]}
                        />
                      </div>
                      {want && a.valueType === 'number' && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span>{tx('At least', 'Al menos')}</span>
                          <div className="w-32">
                            <UnitInput unit={a.unit || '#'} label={tx(`Least ${name(a)}`, `Mínimo de ${name(a)}`)} placeholder={tx('Any', 'Cualquiera')} disabled={disabled} value={want.min ?? null} onChange={(v) => put(a.sanityId, { ...want, min: v })} />
                          </div>
                        </div>
                      )}
                      {want && a.valueType === 'select' && a.options.length > 0 && (
                        <MultiSelectField
                          disabled={disabled}
                          aria-label={name(a)}
                          placeholder={tx('Any option', 'Cualquier opción')}
                          value={want.values ?? []}
                          onChange={(v) => put(a.sanityId, { ...want, values: v })}
                          options={a.options.map((o) => ({ value: o.en, label: locale === 'es' ? o.es || o.en : o.en }))}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {leftover.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {tx('Also asked for, with no attribute in the list any more: ', 'También pedido, ya sin atributo en la lista: ')}
              {leftover.map((f) => tx(FEATURE_LABELS[f]![0], FEATURE_LABELS[f]![1])).join(', ')}
            </span>
          )}
        </div>
      )}
    </Criterion>
  );
}

function SearchEditor({ value, onChange, disabled }: { value: BuyerSearchCriteria; onChange: (v: BuyerSearchCriteria) => void; disabled: boolean }) {
  const { tx } = useI18n();
  const opts = useOptions();
  const set = (patch: Partial<BuyerSearchCriteria>) => onChange({ ...value, ...patch });
  const must = tx('Must have', 'Imprescindible');
  const nice = tx('Nice to have', 'Deseable');
  const imp = (k: keyof BuyerSearchCriteria) => (
    <Segmented
      size="sm"
      aria-label={tx('How much it matters', 'Cuánto importa')}
      disabled={disabled}
      value={value[k] as Importance}
      onChange={(v) => set({ [k]: v } as Partial<BuyerSearchCriteria>)}
      options={[
        { value: 'required', label: must },
        { value: 'preferred', label: nice },
      ]}
    />
  );
  const atLeast = (k: 'minBedrooms' | 'minBathrooms', top: number) => (
    <Segmented
      className="w-full [&>button]:flex-1"
      disabled={disabled}
      value={value[k] == null ? 'any' : String(Math.min(value[k]!, top))}
      onChange={(v) => set({ [k]: v === 'any' ? null : Number(v) } as Partial<BuyerSearchCriteria>)}
      options={[{ value: 'any', label: tx('Any', 'Indif.') }, ...Array.from({ length: top }, (_, i) => ({ value: String(i + 1), label: `${i + 1}+` }))]}
    />
  );
  const types = opts.list('property_types', value.propertyTypes);
  return (
    <div className="stack">
      <p className="small muted">{tx('Used to match this buyer with properties. “Must have” filters them out; “Nice to have” only ranks them.', 'Se usa para cruzar al comprador con inmuebles. “Imprescindible” filtra; “Deseable” solo ordena.')}</p>
      <div className="grid gap-3 lg:grid-cols-2">
        <Criterion title={tx('Areas', 'Zonas')} icon={<MapPinIcon />} importance={imp('locationsImportance')}>
          <MultiSelectField
            disabled={disabled}
            max={6}
            aria-label={tx('Areas', 'Zonas')}
            placeholder={tx('Anywhere', 'Cualquier zona')}
            value={value.locations}
            onChange={(v) => set({ locations: v })}
            options={opts.list('municipalities', value.locations)}
          />
        </Criterion>
        <Criterion title={tx('Price', 'Precio')} icon={<EuroIcon />} importance={imp('priceImportance')}>
          <div className="flex items-center gap-2">
            <UnitInput unit="€" label={tx('Lowest price', 'Precio mínimo')} placeholder={tx('Min', 'Mín.')} disabled={disabled} value={value.minPrice} onChange={(v) => set({ minPrice: v })} />
            <span className="text-muted-foreground">–</span>
            <UnitInput unit="€" label={tx('Highest price', 'Precio máximo')} placeholder={tx('Max', 'Máx.')} disabled={disabled} value={value.maxPrice} onChange={(v) => set({ maxPrice: v })} />
          </div>
        </Criterion>
      </div>
      <Criterion title={tx('Property types', 'Tipos de inmueble')} icon={<HomeIcon />} importance={imp('propertyTypesImportance')}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {types.map((t) => {
            const on = value.propertyTypes.includes(t.value);
            return (
              <button
                key={t.value}
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => set({ propertyTypes: on ? value.propertyTypes.filter((x) => x !== t.value) : [...value.propertyTypes, t.value] })}
                className={cn(
                  'flex items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed [&_svg]:size-4',
                  on ? 'border-primary bg-primary/10 font-medium text-foreground [&_svg]:text-primary' : 'bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground',
                )}
              >
                {t.icon}
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
        {!value.propertyTypes.length && <span className="text-xs text-muted-foreground">{tx('None chosen: any type matches.', 'Ninguno elegido: vale cualquier tipo.')}</span>}
      </Criterion>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Criterion title={tx('Built area', 'Superficie')} icon={<RulerIcon />} importance={imp('areaImportance')}>
          <div className="flex items-center gap-2">
            <UnitInput unit="m²" label={tx('Smallest area', 'Superficie mínima')} placeholder={tx('Min', 'Mín.')} disabled={disabled} value={value.minArea} onChange={(v) => set({ minArea: v })} />
            <span className="text-muted-foreground">–</span>
            <UnitInput unit="m²" label={tx('Largest area', 'Superficie máxima')} placeholder={tx('Max', 'Máx.')} disabled={disabled} value={value.maxArea} onChange={(v) => set({ maxArea: v })} />
          </div>
        </Criterion>
        <Criterion title={tx('Bedrooms', 'Dormitorios')} icon={<BedDoubleIcon />} importance={imp('minBedroomsImportance')}>
          {atLeast('minBedrooms', 5)}
        </Criterion>
        <Criterion title={tx('Bathrooms', 'Baños')} icon={<BathIcon />} importance={imp('minBathroomsImportance')}>
          {atLeast('minBathrooms', 4)}
        </Criterion>
        <Criterion title={tx('New or resale', 'Obra nueva o segunda mano')} icon={<SparklesIcon />}>
          <Segmented
            className="w-full [&>button]:flex-1"
            disabled={disabled}
            value={value.newBuild ?? 'either'}
            onChange={(v) => set({ newBuild: v === 'either' ? null : (v as BuyerSearchCriteria['newBuild']) })}
            options={[
              { value: 'either', label: tx('Either', 'Indiferente') },
              { value: 'new', label: tx('New build', 'Obra nueva') },
              { value: 'resale', label: tx('Resale', 'Segunda mano') },
            ]}
          />
        </Criterion>
        <Criterion title={tx('Floor', 'Planta')} icon={<BuildingIcon />} className="xl:col-span-2">
          <Segmented
            className="w-full [&>button]:flex-1"
            disabled={disabled}
            value={value.floorLevel ?? 'any'}
            onChange={(v) => set({ floorLevel: v === 'any' ? null : (v as BuyerSearchCriteria['floorLevel']) })}
            options={[
              { value: 'any', label: tx('Any', 'Cualquiera') },
              { value: 'ground', label: tx('Ground', 'Baja') },
              { value: 'middle', label: tx('Middle', 'Intermedia') },
              { value: 'top', label: tx('Top', 'Última') },
            ]}
          />
        </Criterion>
      </div>
      <AttributeCriteria value={value} onChange={onChange} disabled={disabled} />
    </div>
  );
}
