import { TeamMembers, type TeamRole } from '@/components/team-members';
import { useActivityActor } from '@/components/activity-actor';
import { SPLIT_ROLE_ICON, listIcon } from '@/components/list-options';
import { StatusIcon } from '@/components/status-options';
import { ArrowRightIcon, ChevronDownIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import { PageMenu } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { RecordCrumb } from '@/components/record-crumb';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SPLIT_ROLES, commissionBreakdown, splitProblem, type CommissionSplit, type SplitRole } from '@realvilla/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useSession } from '../../auth';
import { FieldInput } from '../../FieldInput';
import { useI18n } from '../../i18n';
import type { FieldMeta } from '../../types';
import { Avatar, ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { ACTIVITY_LABELS, type Activity } from '../contacts/shared';
import { RecordDocuments } from '../documents/shared';
import { formatPrice, useDirectory, useLabels } from '../properties/shared';
import { RecordTasks } from '../work/shared';
import { DealStageBadge, SPLIT_ROLE_LABELS, daysFromToday, dealPrice, useDealStages, useOptionLabel, type DealDetail, type DealOffer } from './shared';
import { RecordComments } from '@/components/record-comments';
import { DateTimeField } from '@/components/date-field';
import { colorFor, userOption, UserSelect } from '@/components/record-select';
import { MultiSelectField, SelectField } from '@/components/select-field';
import { SaveBar } from '@/components/save-bar';

type Draft = Record<string, unknown>;

/** Shown in the header, the stage bar or the commission card instead of the form. */
const NOT_IN_FORM = new Set(['stage', 'splits', 'title']);

/** At most five tabs (audit, rule 5). */
const TABS = [
  { key: 'summary', en: 'Summary', es: 'Resumen' },
  { key: 'details', en: 'Terms, bank and notary', es: 'Condiciones y datos' },
  { key: 'commission', en: 'Commission', es: 'Comisión' },
  { key: 'documents', en: 'Documents', es: 'Documentos' },
  { key: 'activity', en: 'Activity', es: 'Actividad' },
] as const;
/** Older links used the old tab names. */
const OLD_TABS: Record<string, string> = { general: 'details', offer: 'details', tasks: 'activity', timeline: 'activity' };

export function DealDetailPage() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { tx, pick, locale, formatDate } = useI18n();
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const labels = useDealStages();
  const option = useOptionLabel();
  const key = ['deal', id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<DealDetail>(`/deals/${id}`) });
  const [draft, setDraft] = useState<Draft>({});
  const rawTab = params.get('tab') ?? 'summary';
  const tab = OLD_TABS[rawTab] ?? rawTab;
  const setTab = (t: string) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (t === 'summary') next.delete('tab');
    else next.set('tab', t);
    return next;
  }, { replace: true });
  const [confirmLost, setConfirmLost] = useState<string | null>(null);
  const [stageTarget, setStageTarget] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const d = q.data;

  const setSaved = (data: DealDetail) => {
    qc.setQueryData(key, data);
    qc.invalidateQueries({ queryKey: ['deals'] });
    qc.invalidateQueries({ queryKey: [...key, 'activity'] });
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['contact'] });
  };

  // A drag on the board that needs more lands here with ?stage=.
  useEffect(() => {
    const s = params.get('stage');
    if (s && d) {
      setStageTarget(s);
      params.delete('stage');
      setParams(params, { replace: true });
    }
  }, [params, d, setParams]);

  const save = useMutation({
    mutationFn: () => {
      const body: Draft = {};
      const custom: Draft = {};
      for (const [k, v] of Object.entries(draft)) {
        if (k.startsWith('custom.')) custom[k.slice(7)] = v;
        else body[k] = v;
      }
      if (Object.keys(custom).length) body.custom = custom;
      return api.patch<DealDetail>(`/deals/${id}`, body);
    },
    onSuccess: (res) => {
      setDraft({});
      setSaved(res);
      toast(tx('Saved', 'Guardado'));
    },
  });
  const changeStage = useMutation({
    mutationFn: (stage: string) => api.patch<DealDetail>(`/deals/${id}`, { stage }),
    onSuccess: setSaved,
    onError: (e, stage) => {
      if (e instanceof ApiError && (e.code === 'REASON_REQUIRED' || e.code === 'REQUIRED_FIELDS')) setStageTarget(stage);
    },
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/deals/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deals'] });
      navigate('/deals', { replace: true });
    },
  });

  const fieldsByGroup = useMemo(() => {
    const map = new Map<string, FieldMeta[]>();
    for (const f of labels.meta?.fields ?? []) {
      if (f.objectKey !== 'deal' || !f.isActive || NOT_IN_FORM.has(f.name)) continue;
      map.set(f.fieldGroupKey, [...(map.get(f.fieldGroupKey) ?? []), f]);
    }
    for (const list of map.values()) list.sort((a, b) => a.position - b.position);
    return map;
  }, [labels.meta]);

  // Every hook runs before the early returns below; a hook after them crashed the page once the deal loaded.
  const history = useQuery({ queryKey: [...key, 'activity'], queryFn: () => api.get<Activity[]>(`/deals/${id}/activity`), enabled: !!d });

  if (q.isLoading || !labels.ready) return <div className="page"><Loading /></div>;
  if (q.error || !d) {
    return (
      <div className="page stack">
        <ErrorAlert error={q.error} />
        <Link to="/deals">{tx('Back to deals', 'Volver a operaciones')}</Link>
      </div>
    );
  }

  const dirty = Object.keys(draft).length > 0;
  const access = d.fieldAccess;
  const canRead = (g: string) => !!access[g] && access[g] !== 'none';
  const canEdit = (g: string) => d.can.edit && access[g] === 'edit';
  const valueOf = (f: FieldMeta) => {
    const k = f.isCustom ? `custom.${f.name}` : f.name;
    if (k in draft) return draft[k];
    return f.isCustom ? d.custom?.[f.name] : d[f.name];
  };
  const setValue = (f: FieldMeta, v: unknown) => setDraft((x) => ({ ...x, [f.isCustom ? `custom.${f.name}` : f.name]: v }));
  const current = labels.stage(d.stage);
  const activeStages = labels.stages.filter((s) => s.isActive || s.key === d.stage);
  // Stages the deal really went through, so one it jumped over (a counter-offer that never happened) is not shown as done (B17).
  const visited = history.data
    ? new Set(history.data.filter((a) => a.type === 'stage_changed' || a.type === 'created').flatMap((a) => [a.meta?.from, a.meta?.to, a.meta?.stage]).filter((k): k is string => typeof k === 'string'))
    : null;
  const closed = current?.kind === 'won' || current?.kind === 'lost';
  const price = dealPrice(d);

  const pickStage = (k: string) => {
    const s = labels.stage(k);
    if (!s || k === d.stage || dirty) return;
    const missing = s.requiredFields.filter((f) => d[f] === null || d[f] === undefined || d[f] === '');
    if (s.requiresReason || missing.length) setStageTarget(k);
    else changeStage.mutate(k);
  };

  const renderGroup = (g: string) => {
    if (!canRead(g)) return <p className="muted">{tx('Your role cannot see this part of the deal.', 'Tu rol no puede ver esta parte de la operación.')}</p>;
    const fields = fieldsByGroup.get(g) ?? [];
    const editable = canEdit(g);
    return (
      <div className="grid2">
        {fields.map((f) => (
          <div key={f.name} style={f.type === 'RICH_TEXT' ? { gridColumn: '1 / -1' } : undefined}>
            <Field label={pick(f.labelEn, f.labelEs)} hint={pick(f.descriptionEn, f.descriptionEs) || undefined}>
              <FieldInput field={f} value={valueOf(f)} onChange={(v) => setValue(f, v)} disabled={!editable || (f.name === 'responsibleUserId' && !d.can.assign)} />
            </Field>
          </div>
        ))}
      </div>
    );
  };

  // Documents still missing for this stage and the next one.
  const missingDocs = [...new Set(d.checklist.flatMap((c) => c.documents.filter((x) => !x.present).map((x) => x.category)))];
  const visibleTabs = TABS.filter((t) => {
    if (t.key === 'details') return canRead('general') || canRead('offer');
    if (t.key === 'commission') return canRead('commission');
    if (t.key === 'documents') return can('document', 'view');
    return true;
  });
  // The bar shows the road ahead; fallen-through stages live in the "…" menu (audit, "Detalle operación").
  const barStages = activeStages.filter((s) => s.kind !== 'lost' || s.key === d.stage);
  const barPosition = barStages.findIndex((s) => s.key === d.stage);
  const lostStages = labels.stages.filter((s) => s.isActive && s.kind === 'lost' && s.key !== d.stage);
  const nextStage = closed ? undefined : barStages.slice(barPosition + 1).find((s) => s.kind !== 'lost');
  const canStage = (d.can.stage ?? d.can.edit) && !changeStage.isPending && !dirty;
  const titleHasDigits = /\d/.test(d.title);
  const shown = visibleTabs.find((t) => t.key === tab) ?? visibleTabs[0]!;

  return (
    <div className="page">
      <UnsavedChangesGuard dirty={dirty} />
      <RecordCrumb to="/deals" parent={tx('Deals', 'Operaciones')} current={d.property?.reference ?? d.title} currentClassName="font-sans tabular-nums" />

      {/* Header: property, buyer, price and the one next step; the rest in "…" (audit, rules 1 and 3). */}
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          {d.property && (
            <div className="mb-1 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
              {can('property', 'view') ? (
                <Link to={`/properties/${d.property.id}`} className="font-sans font-medium tabular-nums">{d.property.reference}</Link>
              ) : (
                <span className="font-sans font-medium tabular-nums">{d.property.reference}</span>
              )}
              {d.property.title && <span className="truncate">{d.property.title}</span>}
            </div>
          )}
          {/* A title with a reference or number is set in sans, never in the display face (audit, rule 8). */}
          <h1 className={`m-0 break-words ${titleHasDigits ? 'font-sans text-2xl font-semibold normal-case tracking-normal tabular-nums lining-nums' : ''}`}>{d.title}</h1>
          <p className="mt-1 mb-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <DealStageBadge stage={d.stage} />
            {current?.kind === 'lost' && d.stageReason && <span>{labels.item('loss_reasons', d.stageReason)}</span>}
            {d.source === 'website' && <Badge variant="outline" className="border-brand/40 bg-accent text-accent-foreground">{tx('Offer from the website', 'Oferta desde la web')}</Badge>}
            <span className="tabular-nums">{tx('Opened', 'Abierta')} {formatDate(d.createdAt)}</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
          <div className="text-left md:text-right">
            <div className="font-sans text-3xl font-semibold tabular-nums lining-nums">
              {price !== null ? formatPrice(price, locale) : <span className="text-base font-normal text-muted-foreground">{tx('No price yet', 'Sin precio aún')}</span>}
            </div>
            {d.property?.price ? <div className="text-xs text-muted-foreground tabular-nums">{tx('Asking', 'Precio pedido')} {formatPrice(d.property.price, locale)}</div> : null}
          </div>
          <div className="flex items-center gap-1.5">
            {nextStage && (d.can.stage ?? d.can.edit) && (
              <Button disabled={!canStage} title={dirty ? tx('Save or discard your changes first.', 'Guarda o descarta tus cambios primero.') : undefined} onClick={() => nextStage.key && pickStage(nextStage.key)}>
                {tx('Next', 'Siguiente')}: {pick(nextStage.labelEn, nextStage.labelEs)}
                <ArrowRightIcon />
              </Button>
            )}
            {(canEdit('general') || d.can.delete || ((d.can.stage ?? d.can.edit) && lostStages.length > 0)) && (
              <PageMenu label={tx('More', 'Más')}>
                {canEdit('general') && <DropdownMenuItem onSelect={() => setRenaming(true)}><PencilIcon />{tx('Rename', 'Renombrar')}</DropdownMenuItem>}
                {(d.can.stage ?? d.can.edit) && !closed && lostStages.map((s) => (
                  <DropdownMenuItem key={s.key} disabled={!canStage} onSelect={() => setConfirmLost(s.key!)}><StatusIcon value={s.key!} stage={s} />{tx('Mark as', 'Marcar como')} {pick(s.labelEn, s.labelEs).toLowerCase()}</DropdownMenuItem>
                ))}
                {d.can.delete && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}><Trash2Icon />{tx('Delete', 'Eliminar')}</DropdownMenuItem>
                  </>
                )}
              </PageMenu>
            )}
          </div>
        </div>
      </div>

      {/* Compact progress: done, current and ahead; a click jumps when the role may move it. */}
      <div className="stagebar" role="group" aria-label={tx('Stage', 'Etapa')}>
        {barStages.map((s, i) => (
          <button
            key={s.key}
            className={`${s.key === d.stage ? 'current' : i < barPosition && current?.kind !== 'lost' ? (!visited || i === 0 || visited.has(s.key!) ? 'done' : 'skipped') : ''}${s.kind === 'lost' ? ' lost' : ''}`}
            aria-label={i < barPosition && visited && i > 0 && !visited.has(s.key!) ? `${pick(s.labelEn, s.labelEs)} (${tx('skipped', 'omitida')})` : undefined}
            disabled={!canStage}
            title={dirty ? tx('Save or discard your changes first.', 'Guarda o descarta tus cambios primero.') : undefined}
            onClick={() => s.key && pickStage(s.key)}
          >
            <span className="inline-flex items-center gap-1 align-middle"><StatusIcon value={s.key!} stage={s} inherit={s.key === d.stage} />{pick(s.labelEn, s.labelEs)}</span>
          </button>
        ))}
      </div>
      <ErrorAlert error={changeStage.error instanceof ApiError && ['REASON_REQUIRED', 'REQUIRED_FIELDS'].includes(changeStage.error.code) ? null : changeStage.error} />

      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Tabs value={shown.key} onValueChange={setTab} className="min-w-0 gap-4">
          <TabsList className="max-w-full justify-start overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {visibleTabs.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="flex-none">
                {tx(t.en, t.es)}
                {t.key === 'documents' && missingDocs.length > 0 && <Badge variant="outline" className="ml-1 border-amber-500/50 px-1.5 text-amber-700 tabular-nums dark:text-amber-400">{missingDocs.length}</Badge>}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="summary" className="flex flex-col gap-4">
            {canRead('offer') && d.depositReceivedAt === null && typeof d.reservationDeposit === 'number' && d.reservationDeposit > 0 && !closed && (
              <DepositAlert d={d} onSaved={setSaved} />
            )}
            {missingDocs.length > 0 && can('document', 'view') && (
              <div className="alert warn row">
                <span style={{ flex: 1 }}>
                  {tx('Documents still missing: ', 'Documentos pendientes: ')}
                  {missingDocs.map((c) => labels.item('document_categories', c)).join(', ')}
                </span>
                <Button size="sm" variant="outline" onClick={() => setTab('documents')}>{tx('Add them', 'Añadirlos')}</Button>
              </div>
            )}
            {canRead('offer') && <div className="card card-pad"><Offers d={d} closed={closed} onSaved={setSaved} /></div>}
            {can('task', 'view') && <div className="card card-pad"><RecordTasks objectKey="deal" recordId={d.id} recordName={d.title} compact /></div>}
          </TabsContent>

          {visibleTabs.some((t) => t.key === 'details') && (
            <TabsContent value="details" className="flex flex-col gap-4">
              {canRead('offer') && (
                <Card className="gap-3 py-4">
                  <CardHeader className="px-4"><CardTitle>{tx('Offer and terms', 'Oferta y condiciones')}</CardTitle></CardHeader>
                  <CardContent className="px-4">{renderGroup('offer')}</CardContent>
                </Card>
              )}
              {canRead('general') && (
                <Card className="gap-3 py-4">
                  <CardHeader className="px-4"><CardTitle>{tx('Agents, bank and notary', 'Agentes, banco y notaría')}</CardTitle></CardHeader>
                  <CardContent className="px-4">{renderGroup('general')}</CardContent>
                </Card>
              )}
            </TabsContent>
          )}
          {visibleTabs.some((t) => t.key === 'commission') && (
            <TabsContent value="commission">
              <div className="card card-pad stack">
                {renderGroup('commission')}
                <CommissionCard d={d} draft={draft} setDraft={setDraft} />
              </div>
            </TabsContent>
          )}
          {visibleTabs.some((t) => t.key === 'documents') && (
            <TabsContent value="documents"><div className="card card-pad"><RecordDocuments objectKey="deal" recordId={d.id} canAdd={d.can.edit} missing={missingDocs} /></div></TabsContent>
          )}
          <TabsContent value="activity" className="flex flex-col gap-4">
            <RecordComments object="deal" recordId={d.id} />
            {can('task', 'view') && <div className="card card-pad"><RecordTasks objectKey="deal" recordId={d.id} recordName={d.title} /></div>}
            <div className="card card-pad"><DealTimeline id={d.id} /></div>
          </TabsContent>
        </Tabs>

        {/* Right column: what is coming and who is involved, on every tab. */}
        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
          <KeyDates d={d} />
          <People key={d.id} d={d} />
          {d.commission && (
            <Card className="gap-2 py-4">
              <CardHeader className="px-4"><CardTitle>{tx('Commission', 'Comisión')}</CardTitle></CardHeader>
              <CardContent className="flex items-baseline justify-between gap-2 px-4">
                <span className="font-sans text-lg font-semibold tabular-nums lining-nums">{formatPrice(d.commission.net, locale)}</span>
                <span className="text-xs text-muted-foreground">{option((d.commissionStatus as string) ?? 'expected')}</span>
              </CardContent>
            </Card>
          )}
          <p className="m-0 text-xs text-muted-foreground tabular-nums">{tx('Changed', 'Modificada')} {formatDate(d.updatedAt, true)}</p>
        </aside>
      </div>

      <SaveBar show={dirty} onDiscard={() => setDraft({})} onSave={() => save.mutate()} pending={save.isPending} error={save.error ? <ErrorAlert error={save.error} /> : null} />

      {confirmLost && (
        <Modal
          title={tx('Mark this deal as fallen through?', '¿Marcar esta operación como caída?')}
          onClose={() => setConfirmLost(null)}
          footer={<button className="btn danger solid" disabled={changeStage.isPending} onClick={() => { const k = confirmLost; setConfirmLost(null); pickStage(k); }}>{tx('Mark it', 'Marcarla')}</button>}
        >
          <p>{tx('The buyer, owner and property go back to where they were before this deal, unless another deal holds them.', 'El comprador, el propietario y el inmueble vuelven a su estado anterior, salvo que otra operación los tenga.')}</p>
        </Modal>
      )}
      {stageTarget && <StageModal d={d} target={stageTarget} onClose={() => setStageTarget(null)} onSaved={setSaved} />}
      {renaming && <RenameModal d={d} onClose={() => setRenaming(false)} onSaved={setSaved} />}
      {confirmDelete && (
        <Modal
          title={tx('Delete this deal?', '¿Eliminar esta operación?')}
          onClose={() => setConfirmDelete(false)}
          footer={<button className="btn danger solid" disabled={remove.isPending} onClick={() => remove.mutate()}>{tx('Delete', 'Eliminar')}</button>}
        >
          <p>{tx('The deal, its offers and its open tasks are removed. To record that it did not go ahead, move it to Fallen through instead.', 'Se borran la operación, sus ofertas y sus tareas abiertas. Para registrar que no salió, pásala a Caída en su lugar.')}</p>
          <ErrorAlert error={remove.error} />
        </Modal>
      )}
    </div>
  );
}

function DepositAlert({ d, onSaved }: { d: DealDetail; onSaved: (d: DealDetail) => void }) {
  const { tx, locale } = useI18n();
  const confirm = useMutation({ mutationFn: () => api.post<DealDetail>(`/deals/${d.id}/deposit-received`), onSuccess: onSaved });
  return (
    <div className="alert info row">
      <span style={{ flex: 1 }}>
        {tx(`Deposit of ${formatPrice(d.reservationDeposit as number, locale)} not confirmed yet. Check the bank account before confirming.`, `Señal de ${formatPrice(d.reservationDeposit as number, locale)} sin confirmar. Comprueba la cuenta bancaria antes de confirmarla.`)}
      </span>
      {d.can.edit && d.fieldAccess.offer === 'edit' && <button className="btn small gold" disabled={confirm.isPending} onClick={() => confirm.mutate()}>{tx('Deposit received', 'Señal recibida')}</button>}
      <ErrorAlert error={confirm.error} />
    </div>
  );
}

function KeyDates({ d }: { d: DealDetail }) {
  const { tx, formatDate } = useI18n();
  const dates: [string, string, unknown, boolean][] = [
    // Once an offer is accepted its expiry no longer matters (B17).
    ['Offer expires', 'Caduca la oferta', d.offers.some((o) => o.status === 'accepted') || d.agreedPrice != null ? null : d.offerExpiresAt, true],
    ['Reservation', 'Reserva', d.reservationDate, false],
    ['Deposit received', 'Señal recibida', d.depositReceivedAt, true],
    ['Arras signed', 'Arras firmadas', d.arrasSignedAt, false],
    ['Bank appraisal', 'Tasación', d.appraisalDate, false],
    ['Financing deadline', 'Plazo de financiación', d.financingDeadline, false],
    ['Deadline to complete', 'Plazo para escriturar', d.completionDeadline, false],
    ['Notary', 'Notaría', d.notaryAt, true],
    ['Deed', 'Escritura', d.deedDate, false],
  ];
  const set = dates.filter(([, , v]) => typeof v === 'string' && v);
  const inDays = (n: number) => (n === 0 ? tx('Today', 'Hoy') : n === 1 ? tx('Tomorrow', 'Mañana') : tx(`In ${n} days`, `En ${n} días`));
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4"><CardTitle>{tx('Key dates', 'Fechas clave')}</CardTitle></CardHeader>
      <CardContent className="px-4">
        {set.length ? (
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {set.map(([en, es, v, time]) => {
              const days = daysFromToday(v as string);
              return (
                <li key={en} className="flex items-start justify-between gap-3 text-sm">
                  <span className={days < 0 ? 'text-muted-foreground' : ''}>{tx(en, es)}</span>
                  <span className="text-right tabular-nums">
                    <span className={days < 0 ? 'text-muted-foreground' : 'font-medium'}>{formatDate(v as string, time)}</span>
                    {days >= 0 && <span className={`block text-xs ${days <= 3 ? 'text-destructive' : 'text-muted-foreground'}`}>{inDays(days)}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">{tx('No dates yet.', 'Aún no hay fechas.')}</p>
        )}
      </CardContent>
    </Card>
  );
}

function People({ d }: { d: DealDetail }) {
  const { tx } = useI18n();
  const { can } = useSession();
  const directory = useDirectory();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[] | null>(null);
  const save = useMutation({
    mutationFn: (ids: string[]) => api.post<DealDetail>(`/deals/${d.id}/collaborators`, { ids }),
    onSuccess: (updated) => {
      qc.setQueryData(['deal', d.id], updated);
      void qc.invalidateQueries({ queryKey: ['deals'] });
      setSelected(null);
    },
  });
  const roles: TeamRole[] = [
    [d.responsibleUserId, tx('Deal responsible', 'Responsable de la operación')],
    [d.listingAgentId, tx('Listing agent', 'Captador')],
    [d.ownerAgentId, tx('Owner agent', 'Agente del propietario')],
    [d.buyerAgentId, tx('Buyer agent', 'Agente del comprador')],
    [d.sellingAgentId, d.sellingAgentId === d.buyerAgentId ? tx('Buyer agent', 'Agente del comprador') : tx('Selling agent', 'Agente de venta')],
    [d.advisorId, tx('Financial advisor', 'Asesor financiero')],
    ...(d.collaborators ?? []).map((id): TeamRole => [id, tx('Collaborator', 'Colaborador')]),
  ];
  const rows: { role: string; name: string; to?: string }[] = [
    { role: tx('Buyer', 'Comprador'), name: d.buyerName || '—', to: can('buyer', 'view') ? `/buyers/${d.buyerId}` : undefined },
    ...(d.ownerId ? [{ role: tx('Owner', 'Propietario'), name: d.ownerName || '—', to: can('owner', 'view') ? `/owners/${d.ownerId}` : undefined }] : []),
  ];
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4"><CardTitle>{tx('People', 'Personas')}</CardTitle></CardHeader>
      <CardContent className="px-4">
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {rows.map((r) => (
            <li key={r.role} className="flex items-center gap-2.5">
              <Avatar name={r.name} size={28} color={colorFor(r.name)} />
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{r.to ? <Link to={r.to}>{r.name}</Link> : r.name}</div>
                <div className="text-xs text-muted-foreground">{r.role}</div>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-col gap-3 border-t pt-3">
          <strong className="text-sm">{tx('Transaction team', 'Equipo de la operación')}</strong>
          <TeamMembers roles={roles} fallbackNames={d.advisorId && d.advisorName ? { [d.advisorId]: d.advisorName } : undefined} />
          {d.canManageTeam && (
            <>
              <Field label={tx('Collaborators', 'Colaboradores')} hint={tx('Read access to this deal. No commission is added.', 'Acceso de lectura a esta operación. No se añade comisión.')}>
                <MultiSelectField value={selected ?? d.collaborators} onChange={setSelected}
                  options={(directory.data ?? []).filter((u) => u.roleKey !== 'financial_advisor').map(userOption)} />
              </Field>
              {selected && <Button size="sm" disabled={save.isPending} onClick={() => save.mutate(selected)}>{tx('Save team', 'Guardar equipo')}</Button>}
              <ErrorAlert error={save.error} />
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function Offers({ d, closed, onSaved }: { d: DealDetail; closed: boolean; onSaved: (d: DealDetail) => void }) {
  const { tx, locale, formatDate } = useI18n();
  const [party, setParty] = useState<'buyer' | 'seller'>(d.offers.at(-1)?.party === 'buyer' ? 'seller' : 'buyer');
  const [amount, setAmount] = useState('');
  const [expires, setExpires] = useState('');
  const [conditions, setConditions] = useState('');
  const [adding, setAdding] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const pastCount = d.offers.filter((o) => o.status === 'superseded' || o.status === 'rejected').length;
  const add = useMutation({
    mutationFn: () => api.post<DealDetail>(`/deals/${d.id}/offers`, { party, amount: Number(amount), ...(conditions.trim() ? { conditions: conditions.trim() } : {}), ...(expires ? { expiresAt: new Date(expires).toISOString() } : {}) }),
    onSuccess: (r) => {
      onSaved(r);
      setAmount('');
      setConditions('');
      setExpires('');
      setAdding(false);
    },
  });
  const answer = useMutation({ mutationFn: ({ offer, a }: { offer: DealOffer; a: 'accepted' | 'rejected' }) => api.post<DealDetail>(`/deals/${d.id}/offers/${offer.id}/answer`, { answer: a }), onSuccess: onSaved });
  const editable = d.can.edit && d.fieldAccess.offer === 'edit' && !closed;
  const status: Record<DealOffer['status'], [string, string, string]> = {
    open: ['Waiting for an answer', 'Esperando respuesta', 'warn'],
    accepted: ['Accepted', 'Aceptada', 'ok'],
    rejected: ['Rejected', 'Rechazada', 'danger'],
    superseded: ['Countered', 'Contraofertada', ''],
  };
  return (
    <div className="stack tight">
      <div className="row">
        <h3 style={{ margin: 0 }}>{tx('Offers', 'Ofertas')}</h3>
        <span className="spacer" />
        {editable && !adding && <button className="btn small" onClick={() => setAdding(true)}>{tx('Record an offer or counter-offer', 'Registrar oferta o contraoferta')}</button>}
      </div>
      {d.offers.length ? (
        <ul className="offers">
          {[...d.offers].reverse().filter((o) => showPast || !(o.status === 'superseded' || o.status === 'rejected')).map((o) => (
            <li key={o.id} className={o.status === 'superseded' || o.status === 'rejected' ? 'closed' : ''}>
              <strong>{formatPrice(o.amount, locale)}</strong>
              <span>{o.party === 'buyer' ? tx('from the buyer', 'del comprador') : tx('from the seller', 'del vendedor')}</span>
              <span className="small muted">{formatDate(o.offeredAt, true)}{o.expiresAt ? ` · ${tx('valid until', 'válida hasta')} ${formatDate(o.expiresAt, true)}` : ''}</span>
              <span className={`badge ${status[o.status][2]}`}><StatusIcon value={o.status} />{tx(status[o.status][0], status[o.status][1])}</span>
              {o.conditions && <span className="small" style={{ flexBasis: '100%' }}>{o.conditions}</span>}
              {o.status === 'open' && editable && (
                <span className="row" style={{ marginLeft: 'auto' }}>
                  <button className="btn small primary" disabled={answer.isPending} onClick={() => answer.mutate({ offer: o, a: 'accepted' })}>{o.party === 'buyer' ? tx('Seller accepts', 'El vendedor acepta') : tx('Buyer accepts', 'El comprador acepta')}</button>
                  <button className="btn small ghost" disabled={answer.isPending} onClick={() => answer.mutate({ offer: o, a: 'rejected' })}>{tx('Rejected', 'Rechazada')}</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>{tx('No offers recorded.', 'No hay ofertas registradas.')}</p>
      )}
      {/* Countered and rejected offers fold into a history line (audit, "Detalle operación"). */}
      {pastCount > 0 && (
        <Button size="sm" variant="ghost" className="self-start text-muted-foreground" onClick={() => setShowPast(!showPast)}>
          {showPast ? tx('Hide earlier offers', 'Ocultar ofertas anteriores') : tx(`Earlier offers (${pastCount})`, `Ofertas anteriores (${pastCount})`)}
          <ChevronDownIcon className={showPast ? 'rotate-180' : ''} />
        </Button>
      )}
      <ErrorAlert error={answer.error} />
      {adding && (
        <form className="card card-pad stack tight" style={{ boxShadow: 'none' }} onSubmit={(e) => (e.preventDefault(), add.mutate())}>
          <div className="row">
            <label className="check"><input type="radio" checked={party === 'buyer'} onChange={() => setParty('buyer')} />{tx('Buyer offers', 'Oferta del comprador')}</label>
            <label className="check"><input type="radio" checked={party === 'seller'} onChange={() => setParty('seller')} />{tx('Seller counters', 'Contraoferta del vendedor')}</label>
          </div>
          <div className="grid2">
            <Field label={tx('Amount (€)', 'Importe (€)')}><input className="input" type="number" min={1} required value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
            <Field label={tx('Valid until (optional)', 'Válida hasta (opcional)')}><DateTimeField value={expires} onChange={setExpires} clearable /></Field>
          </div>
          <Field label={tx('Conditions (optional)', 'Condiciones (opcional)')}><textarea className="input" rows={2} value={conditions} onChange={(e) => setConditions(e.target.value)} /></Field>
          <div className="row">
            <button className="btn primary small" disabled={!(Number(amount) > 0) || add.isPending}>{tx('Save', 'Guardar')}</button>
            <button type="button" className="btn ghost small" onClick={() => setAdding(false)}>{tx('Cancel', 'Cancelar')}</button>
          </div>
          <ErrorAlert error={add.error} />
        </form>
      )}
    </div>
  );
}

/** Fees, tax and how the commission is shared, updated live while editing. */
function CommissionCard({ d, draft, setDraft }: { d: DealDetail; draft: Draft; setDraft: (f: (x: Draft) => Draft) => void }) {
  const { tx, locale } = useI18n();
  const directory = useDirectory();
  const value = <T,>(k: string) => (k in draft ? draft[k] : d[k]) as T;
  const splits: CommissionSplit[] = value<CommissionSplit[] | undefined>('splits') ?? [];
  const editable = d.can.editCommission && d.can.edit;
  const b = editable
    ? commissionBreakdown({
        price: value<number | null>('finalPrice') ?? value<number | null>('agreedPrice') ?? value<number | null>('offerAmount'),
        sellerFeeType: value('sellerFeeType'),
        sellerFeeValue: value('sellerFeeValue'),
        buyerFeeType: value('buyerFeeType'),
        buyerFeeValue: value('buyerFeeValue'),
        vatPercent: value('vatPercent'),
        externalAgencyPercent: value('externalAgencyPercent'),
        splits,
      })
    : d.commission;
  if (!b) return null;
  const money = (n: number) => formatPrice(n, locale);
  const setSplits = (next: CommissionSplit[]) => setDraft((x) => ({ ...x, splits: next }));
  const problem = editable ? splitProblem(splits) : null;
  const userName = (id: string | null) => {
    const u = directory.data?.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : '';
  };
  return (
    <div className="card card-pad stack tight" style={{ boxShadow: 'none' }}>
      <h3 style={{ margin: 0 }}>{tx('Commission', 'Comisión')}</h3>
      <dl className="figure-list">
        <dt>{tx('Price', 'Precio')}</dt><dd>{money(b.price)}</dd>
        <dt>{tx('Seller-side fee', 'Honorarios vendedor')}</dt><dd>{money(b.sellerFee)}</dd>
        {b.buyerFee > 0 && <><dt>{tx('Buyer-side fee', 'Honorarios comprador')}</dt><dd>{money(b.buyerFee)}</dd></>}
        <dt className="total">{tx('Fees before tax', 'Honorarios sin impuestos')}</dt><dd className="total">{money(b.net)}</dd>
        <dt>{tx('Tax on fees', 'Impuesto sobre honorarios')}</dt><dd>{money(b.vat)}</dd>
        <dt>{tx('To invoice', 'A facturar')}</dt><dd>{money(b.gross)}</dd>
        {b.external > 0 && <><dt>{tx('Other agency’s share', 'Parte de la otra agencia')}</dt><dd>−{money(b.external)}</dd></>}
        <dt className="total">{tx('To share', 'A repartir')}</dt><dd className="total">{money(b.distributable)}</dd>
      </dl>
      <h3 style={{ margin: '10px 0 0' }}>{editable ? tx('Split between agents', 'Reparto entre agentes') : tx('Your share', 'Tu parte')}</h3>
      {editable ? (
        <div className="stack tight">
          {splits.map((s, i) => (
            <div className="row" key={i} style={{ flexWrap: 'nowrap' }}>
              <SelectField
                size="sm"
                className="w-36 shrink-0"
                value={s.role}
                onChange={(v) => setSplits(splits.map((x, j) => (j === i ? { ...x, role: v as SplitRole, userId: v === 'agency' ? null : v === 'owner' ? d.ownerAgentId : v === 'listing' ? d.listingAgentId : v === 'selling' ? d.sellingAgentId ?? d.buyerAgentId ?? d.listingAgentId : x.userId } : x)))}
                options={SPLIT_ROLES.map((r) => ({ value: r, label: tx(SPLIT_ROLE_LABELS[r]![0], SPLIT_ROLE_LABELS[r]![1]), icon: SPLIT_ROLE_ICON[r] }))}
              />
              {s.role !== 'agency' ? (
                <UserSelect size="sm" className="min-w-0 flex-1" value={s.userId ?? ''} placeholder={tx('Choose the agent', 'Elige el agente')} onChange={(v) => setSplits(splits.map((x, j) => (j === i ? { ...x, userId: v || null } : x)))} />
              ) : (
                <span className="small muted" style={{ flex: 1 }}>{tx('Kept by the agency', 'Se queda la agencia')}</span>
              )}
              <input className="input compact" style={{ width: 80 }} type="number" min={0} max={100} value={s.percent} onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, percent: Number(e.target.value) } : x)))} aria-label="%" />
              <span className="small" style={{ width: 90, textAlign: 'right' }}>{money(b.lines[i]?.amount ?? 0)}</span>
              <button className="btn ghost small" onClick={() => setSplits(splits.filter((_, j) => j !== i))} aria-label={tx('Remove', 'Quitar')}>✕</button>
            </div>
          ))}
          <div className="row">
            <button className="btn small" onClick={() => setSplits([...splits, { role: 'other', userId: null, percent: 0 }])}>{tx('Add a share', 'Añadir una parte')}</button>
          </div>
          {problem && <div className="alert warn small">{problem}</div>}
        </div>
      ) : b.lines.length ? (
        <dl className="figure-list">
          {b.lines.map((l, i) => (
            <div key={i} style={{ display: 'contents' }}>
              <dt>{tx(SPLIT_ROLE_LABELS[l.role]![0], SPLIT_ROLE_LABELS[l.role]![1])} · {l.userId ? userName(l.userId) : l.role === 'agency' ? tx('Agency', 'Agencia') : tx('Unassigned', 'Sin asignar')} · {l.percent}%</dt>
              <dd>{money(l.amount)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>{tx('You have no share in this deal.', 'No tienes parte en esta operación.')}</p>
      )}
    </div>
  );
}

function DealTimeline({ id }: { id: string }) {
  const { tx, pick, formatDate } = useI18n();
  const actorFor = useActivityActor();
  const list = useQuery({ queryKey: ['deal', id, 'activity'], queryFn: () => api.get<Activity[]>(`/deals/${id}/activity`) });
  const label = (t: string) => (ACTIVITY_LABELS[t] ? tx(ACTIVITY_LABELS[t][0], ACTIVITY_LABELS[t][1]) : t.replace(/_/g, ' '));
  const meta = useLabels();
  const fieldLabel = (name: string) => {
    if (name === 'responsibleUserId') return tx('Agent', 'Agente');
    const f = meta.meta?.fields.find((x) => x.objectKey === 'deal' && (x.name === name || `custom.${x.name}` === name));
    return f ? pick(f.labelEn, f.labelEs) : name;
  };
  const shown = (name: string, v: unknown) => {
    if (v === null || v === undefined || v === '') return '—';
    if (name === 'responsibleUserId' || name === 'sellingAgentId') return actorFor(String(v)).name;
    return /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? formatDate(String(v)) : String(v);
  };
  const stages = useDealStages();
  const stageName = (k: unknown) => {
    const s = typeof k === 'string' ? stages.stage(k) : undefined;
    return s ? pick(s.labelEn, s.labelEs) : String(k ?? '');
  };
  if (list.isLoading) return <Loading />;
  return (
    <ul className="timeline">
      {list.data?.map((a) => {
        const actor = actorFor(a.userId);
        return (
          <li key={a.id}>
            {actor.avatar}
            <div>
              <div className="row small">
                <strong>{label(a.type)}</strong>
                <span className="muted">{formatDate(a.occurredAt, true)} · {actor.name}</span>
              </div>
              {a.type === 'stage_changed' ? (
                <div className="body">{stageName(a.meta.from)} → {stageName(a.meta.to)}{a.body ? `. ${a.body}` : ''}</div>
              ) : a.type === 'updated' ? (
                <ul className="body" style={{ margin: 0, paddingLeft: 16 }}>
                  {((a.meta.changes as { field: string; from?: unknown; to?: unknown }[]) ?? []).map((c, i) => (
                    <li key={i}>
                      {fieldLabel(c.field)}
                      {'to' in c ? `: ${shown(c.field, c.from)} → ${shown(c.field, c.to)}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                a.body && <div className="body">{a.body}</div>
              )}
            </div>
          </li>
        );
      })}
      {list.data?.length === 0 && <li className="muted">{tx('Nothing yet.', 'Aún nada.')}</li>}
    </ul>
  );
}

function RenameModal({ d, onClose, onSaved }: { d: DealDetail; onClose: () => void; onSaved: (d: DealDetail) => void }) {
  const { tx } = useI18n();
  const [title, setTitle] = useState(d.title);
  const save = useMutation({ mutationFn: () => api.patch<DealDetail>(`/deals/${d.id}`, { title: title.trim() }), onSuccess: (r) => (onSaved(r), onClose()) });
  return (
    <Modal title={tx('Rename the deal', 'Renombrar la operación')} onClose={onClose} footer={<button className="btn primary" disabled={!title.trim() || save.isPending} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</button>}>
      <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus />
      <ErrorAlert error={save.error} />
    </Modal>
  );
}

/** Moving to a stage that needs amounts, dates or a reason. */
function StageModal({ d, target, onClose, onSaved }: { d: DealDetail; target: string; onClose: () => void; onSaved: (d: DealDetail) => void }) {
  const { tx, pick } = useI18n();
  const labels = useDealStages();
  const s = labels.stage(target);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [values, setValues] = useState<Draft>({});
  const lost = !!s?.requiresReason;
  const hasDeposit = (Number(d.reservationDeposit) || 0) > 0 || (Number(d.arrasDeposit) || 0) > 0;
  const names = [...(s?.requiredFields ?? []), ...(lost && hasDeposit && !d.depositOutcome ? ['depositOutcome'] : [])];
  const fields = (labels.meta?.fields ?? []).filter((f) => f.objectKey === 'deal' && names.includes(f.name) && (f.isCustom ? d.custom?.[f.name] : d[f.name]) == null);
  const save = useMutation({
    mutationFn: () => {
      const body: Draft = { stage: target, ...values };
      if (lost) body.stageReason = reason;
      if (note) body.stageNote = note;
      return api.patch<DealDetail>(`/deals/${d.id}`, body);
    },
    onSuccess: (r) => (onSaved(r), onClose()),
  });
  if (!s) return null;
  const reasons = labels.list('loss_reasons').filter((i) => i.isActive);
  const ready = (!lost || reason) && fields.every((f) => values[f.name] !== undefined && values[f.name] !== null && values[f.name] !== '');
  return (
    <Modal
      title={tx(`Move to ${pick(s.labelEn, s.labelEs)}`, `Pasar a ${pick(s.labelEn, s.labelEs)}`)}
      onClose={onClose}
      footer={<button className="btn primary" disabled={!ready || save.isPending} onClick={() => save.mutate()}>{tx('Move', 'Mover')}</button>}
    >
      <div className="stack">
        {lost && (
          <Field label={tx('Why did it fall through?', '¿Por qué se cayó?')}>
            <SelectField value={reason} onChange={setReason} placeholder={tx('Choose a reason', 'Elige un motivo')} options={reasons.map((r) => ({ value: r.key!, label: pick(r.labelEn, r.labelEs), icon: listIcon('loss_reasons', r.key!) }))} />
          </Field>
        )}
        {fields.map((f) => (
          <Field key={f.name} label={pick(f.labelEn, f.labelEs)}>
            <FieldInput field={f} value={values[f.name]} onChange={(v) => setValues((x) => ({ ...x, [f.name]: v }))} disabled={false} />
          </Field>
        ))}
        {lost && (
          <>
            <Field label={tx('Note (optional)', 'Nota (opcional)')}><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <p className="small muted" style={{ margin: 0 }}>{tx('The buyer, owner and property go back to their earlier stages unless another deal holds them.', 'Comprador, propietario e inmueble vuelven a sus etapas anteriores salvo que otra operación los tenga.')}</p>
          </>
        )}
        {!lost && !fields.length && <p>{tx('Confirm the move.', 'Confirma el cambio.')}</p>}
        <ErrorAlert error={save.error} />
      </div>
    </Modal>
  );
}
