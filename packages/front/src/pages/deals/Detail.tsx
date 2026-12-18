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
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { ACTIVITY_LABELS, type Activity } from '../contacts/shared';
import { RecordDocuments } from '../documents/shared';
import { formatPrice, useDirectory, useLabels } from '../properties/shared';
import { RecordTasks } from '../work/shared';
import { DealStageBadge, SPLIT_ROLE_LABELS, dealPrice, useDealStages, useOptionLabel, type DealDetail, type DealOffer } from './shared';

type Draft = Record<string, unknown>;

/** Shown in the header, the stage bar or the commission card instead of the form. */
const NOT_IN_FORM = new Set(['stage', 'splits', 'title']);

const TABS = [
  { key: 'summary', en: 'Summary', es: 'Resumen' },
  { key: 'general', en: 'Agents, bank and notary', es: 'Agentes, banco y notaría' },
  { key: 'offer', en: 'Offer and terms', es: 'Oferta y condiciones' },
  { key: 'commission', en: 'Commission', es: 'Comisión' },
  { key: 'documents', en: 'Documents', es: 'Documentos' },
  { key: 'tasks', en: 'Tasks', es: 'Tareas' },
  { key: 'timeline', en: 'Timeline', es: 'Cronología' },
] as const;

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
  const [tab, setTab] = useState<string>('summary');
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
  const position = activeStages.findIndex((s) => s.key === d.stage);
  // Stages the deal really went through, so one it jumped over (a counter-offer that never happened) is not shown as done (B17).
  const history = useQuery({ queryKey: ['deal', d.id, 'activity'], queryFn: () => api.get<Activity[]>(`/deals/${d.id}/activity`) });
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
    if (t.key === 'general' || t.key === 'offer' || t.key === 'commission') return canRead(t.key);
    if (t.key === 'documents') return can('document', 'view');
    if (t.key === 'tasks') return can('task', 'view');
    return true;
  });
  const shown = visibleTabs.find((t) => t.key === tab) ?? visibleTabs[0]!;

  return (
    <div className="page">
      <UnsavedChangesGuard dirty={dirty} />
      <div className="crumbs small"><Link to="/deals">{tx('Deals', 'Operaciones')}</Link> / {d.title}</div>
      <div className="contact-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>
            {d.title}
            {canEdit('general') && <button className="btn ghost small" style={{ marginLeft: 6 }} onClick={() => setRenaming(true)} aria-label={tx('Rename', 'Renombrar')}>✎</button>}
          </h1>
          <div className="row small muted">
            {/* A name the role cannot open stays plain text, not a link to a refusal (B32). */}
            {d.property && (can('property', 'view') ? <Link to={`/properties/${d.property.id}`}>{d.property.reference}</Link> : <span>{d.property.reference}</span>)}
            {can('buyer', 'view') ? <Link to={`/buyers/${d.buyerId}`}>{tx('Buyer', 'Comprador')}: {d.buyerName || '—'}</Link> : <span>{tx('Buyer', 'Comprador')}: {d.buyerName || '—'}</span>}
            {d.ownerId && (can('owner', 'view') ? <Link to={`/owners/${d.ownerId}`}>{tx('Owner', 'Propietario')}: {d.ownerName || '—'}</Link> : <span>{tx('Owner', 'Propietario')}: {d.ownerName || '—'}</span>)}
            <span>{tx('Agent', 'Agente')}: {d.responsibleName || tx('unassigned', 'sin asignar')}</span>
            {d.source === 'website' && <span className="badge gold">{tx('Offer from the website', 'Oferta desde la web')}</span>}
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <DealStageBadge stage={d.stage} />
            {price !== null && <strong>{formatPrice(price, locale)}</strong>}
            {d.property?.price ? <span className="small muted">{tx('Asking', 'Precio pedido')} {formatPrice(d.property.price, locale)}</span> : null}
            {current?.kind === 'lost' && d.stageReason && <span className="small muted">{labels.item('loss_reasons', d.stageReason)}</span>}
          </div>
        </div>
      </div>

      <div className="stagebar" role="group" aria-label={tx('Stage', 'Etapa')}>
        {activeStages.map((s, i) => (
          <button
            key={s.key}
            className={`${s.key === d.stage ? 'current' : i < position && s.kind !== 'lost' && current?.kind !== 'lost' ? (!visited || i === 0 || visited.has(s.key!) ? 'done' : 'skipped') : ''}${s.kind === 'lost' ? ' lost' : ''}`}
            aria-label={i < position && visited && i > 0 && !visited.has(s.key!) ? `${pick(s.labelEn, s.labelEs)} (${tx('skipped', 'omitida')})` : undefined}
            disabled={!(d.can.stage ?? d.can.edit) || changeStage.isPending || dirty}
            title={dirty ? tx('Save or discard your changes first.', 'Guarda o descarta tus cambios primero.') : undefined}
            onClick={() => s.key && pickStage(s.key)}
          >
            {pick(s.labelEn, s.labelEs)}
          </button>
        ))}
      </div>
      <ErrorAlert error={changeStage.error instanceof ApiError && ['REASON_REQUIRED', 'REQUIRED_FIELDS'].includes(changeStage.error.code) ? null : changeStage.error} />

      <div className="tabs">
        {visibleTabs.map((t) => (
          <button key={t.key} className={t.key === shown.key ? 'active' : ''} onClick={() => setTab(t.key)}>
            {tx(t.en, t.es)}
            {t.key === 'documents' && missingDocs.length > 0 && <span className="badge warn" style={{ marginLeft: 6 }}>{missingDocs.length}</span>}
          </button>
        ))}
      </div>

      <div className="card card-pad">
        {shown.key === 'summary' && (
          <div className="stack">
            {canRead('offer') && d.depositReceivedAt === null && typeof d.reservationDeposit === 'number' && d.reservationDeposit > 0 && !closed && (
              <DepositAlert d={d} onSaved={setSaved} />
            )}
            {missingDocs.length > 0 && can('document', 'view') && (
              <div className="alert warn row">
                <span style={{ flex: 1 }}>
                  {tx('Documents still missing: ', 'Documentos pendientes: ')}
                  {missingDocs.map((c) => labels.item('document_categories', c)).join(', ')}
                </span>
                <button className="btn small" onClick={() => setTab('documents')}>{tx('Add them', 'Añadirlos')}</button>
              </div>
            )}
            {canRead('offer') && <Offers d={d} closed={closed} onSaved={setSaved} />}
            <KeyDates d={d} />
            {d.commission && (
              <div className="row small">
                <span className="muted">{tx('Commission before tax', 'Comisión sin impuestos')}</span>
                <strong>{formatPrice(d.commission.net, locale)}</strong>
                <span className="muted">· {option((d.commissionStatus as string) ?? 'expected')}</span>
              </div>
            )}
          </div>
        )}
        {shown.key === 'general' && renderGroup('general')}
        {shown.key === 'offer' && renderGroup('offer')}
        {shown.key === 'commission' && (
          <div className="stack">
            {renderGroup('commission')}
            <CommissionCard d={d} draft={draft} setDraft={setDraft} />
          </div>
        )}
        {shown.key === 'documents' && <RecordDocuments objectKey="deal" recordId={d.id} canAdd={d.can.edit} missing={missingDocs} />}
        {shown.key === 'tasks' && <RecordTasks objectKey="deal" recordId={d.id} recordName={d.title} />}
        {shown.key === 'timeline' && <DealTimeline id={d.id} />}
      </div>

      {dirty && (
        <div className="save-bar">
          <span>{tx('You have unsaved changes.', 'Tienes cambios sin guardar.')}</span>
          <span className="spacer" />
          <ErrorAlert error={save.error} />
          <button className="btn ghost" onClick={() => setDraft({})}>{tx('Discard', 'Descartar')}</button>
          <button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</button>
        </div>
      )}

      <div className="row small muted" style={{ marginTop: 20 }}>
        <span>{tx('Opened', 'Abierta')} {formatDate(d.createdAt)} · {tx('Changed', 'Modificada')} {formatDate(d.updatedAt, true)}</span>
        <span className="spacer" />
        {d.can.delete && <button className="btn small ghost danger" onClick={() => setConfirmDelete(true)}>{tx('Delete', 'Eliminar')}</button>}
      </div>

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
  if (!set.length) return null;
  return (
    <div>
      <h3>{tx('Key dates', 'Fechas clave')}</h3>
      <dl className="figure-list">
        {set.map(([en, es, v, time]) => (
          <div key={en} style={{ display: 'contents' }}>
            <dt>{tx(en, es)}</dt>
            <dd>{formatDate(v as string, time)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Offers({ d, closed, onSaved }: { d: DealDetail; closed: boolean; onSaved: (d: DealDetail) => void }) {
  const { tx, locale, formatDate } = useI18n();
  const [party, setParty] = useState<'buyer' | 'seller'>(d.offers.at(-1)?.party === 'buyer' ? 'seller' : 'buyer');
  const [amount, setAmount] = useState('');
  const [expires, setExpires] = useState('');
  const [conditions, setConditions] = useState('');
  const [adding, setAdding] = useState(false);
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
          {[...d.offers].reverse().map((o) => (
            <li key={o.id} className={o.status === 'superseded' || o.status === 'rejected' ? 'closed' : ''}>
              <strong>{formatPrice(o.amount, locale)}</strong>
              <span>{o.party === 'buyer' ? tx('from the buyer', 'del comprador') : tx('from the seller', 'del vendedor')}</span>
              <span className="small muted">{formatDate(o.offeredAt, true)}{o.expiresAt ? ` · ${tx('valid until', 'válida hasta')} ${formatDate(o.expiresAt, true)}` : ''}</span>
              <span className={`badge ${status[o.status][2]}`}>{tx(status[o.status][0], status[o.status][1])}</span>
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
      <ErrorAlert error={answer.error} />
      {adding && (
        <form className="card card-pad stack tight" style={{ boxShadow: 'none' }} onSubmit={(e) => (e.preventDefault(), add.mutate())}>
          <div className="row">
            <label className="check"><input type="radio" checked={party === 'buyer'} onChange={() => setParty('buyer')} />{tx('Buyer offers', 'Oferta del comprador')}</label>
            <label className="check"><input type="radio" checked={party === 'seller'} onChange={() => setParty('seller')} />{tx('Seller counters', 'Contraoferta del vendedor')}</label>
          </div>
          <div className="grid2">
            <Field label={tx('Amount (€)', 'Importe (€)')}><input className="input" type="number" min={1} required value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
            <Field label={tx('Valid until (optional)', 'Válida hasta (opcional)')}><input className="input" type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} /></Field>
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
              <select className="input compact" style={{ width: 'auto' }} value={s.role} onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, role: e.target.value as SplitRole, userId: e.target.value === 'agency' ? null : x.userId } : x)))}>
                {SPLIT_ROLES.map((r) => <option key={r} value={r}>{tx(SPLIT_ROLE_LABELS[r]![0], SPLIT_ROLE_LABELS[r]![1])}</option>)}
              </select>
              {s.role !== 'agency' ? (
                <select className="input compact" value={s.userId ?? ''} onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, userId: e.target.value || null } : x)))}>
                  <option value="">{tx('Choose the agent', 'Elige el agente')}</option>
                  {directory.data?.map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
                </select>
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
              <dt>{tx(SPLIT_ROLE_LABELS[l.role]![0], SPLIT_ROLE_LABELS[l.role]![1])} · {l.userId ? userName(l.userId) : tx('Agency', 'Agencia')} · {l.percent}%</dt>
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
  const directory = useDirectory();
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
    if (name === 'responsibleUserId' || name === 'sellingAgentId') return who(String(v));
    return /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? formatDate(String(v)) : String(v);
  };
  const who = (uid: string | null) => {
    const u = directory.data?.find((x) => x.id === uid);
    return u ? `${u.firstName} ${u.lastName}`.trim() : '';
  };
  const stages = useDealStages();
  const stageName = (k: unknown) => {
    const s = typeof k === 'string' ? stages.stage(k) : undefined;
    return s ? pick(s.labelEn, s.labelEs) : String(k ?? '');
  };
  if (list.isLoading) return <Loading />;
  return (
    <ul className="timeline">
      {list.data?.map((a) => (
        <li key={a.id}>
          <span className="dot">{label(a.type).slice(0, 2).toUpperCase()}</span>
          <div>
            <div className="row small">
              <strong>{label(a.type)}</strong>
              <span className="muted">{formatDate(a.occurredAt, true)}{a.userId ? ` · ${who(a.userId)}` : ''}</span>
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
      ))}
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
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">—</option>
              {reasons.map((r) => <option key={r.key} value={r.key}>{pick(r.labelEn, r.labelEs)}</option>)}
            </select>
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
