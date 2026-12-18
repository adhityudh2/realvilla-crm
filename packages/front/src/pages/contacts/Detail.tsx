import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SEARCH_FEATURES, emptySearchCriteria, type BuyerSearchCriteria, type ContactObject, type Importance } from '@realvilla/shared';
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
import { RecordDeals } from '../deals/shared';
import { RecordDocuments } from '../documents/shared';
import { OwnerReportModal } from './OwnerReport';
import { OBJECTS, StageBadge, useAgentName, useStages, waNumber, type ContactDetail, type DuplicateMatch } from './shared';

type Draft = Record<string, unknown>;

/** Fields the page shows elsewhere (header, team tab, search editor). */
const NOT_IN_FORM = new Set(['stage', 'responsibleUserId', 'searchCriteria', 'stageReason', 'stageNote']);

const TABS: Record<ContactObject, { key: string; groups: string[]; en: string; es: string }[]> = {
  buyer: [
    { key: 'details', groups: ['general', 'contact', 'lead'], en: 'Details', es: 'Datos' },
    { key: 'timeline', groups: [], en: 'Timeline', es: 'Cronología' },
    { key: 'work', groups: [], en: 'Tasks and appointments', es: 'Tareas y citas' },
    { key: 'finances', groups: ['finances'], en: 'Finances', es: 'Finanzas' },
    { key: 'search', groups: ['search'], en: 'What they want', es: 'Qué busca' },
    { key: 'matches', groups: [], en: 'Matches', es: 'Coincidencias' },
    { key: 'deals', groups: [], en: 'Deals', es: 'Operaciones' },
    { key: 'documents', groups: [], en: 'Documents', es: 'Documentos' },
    { key: 'portal', groups: [], en: 'Portal links', es: 'Enlaces de portales' },
    { key: 'notes', groups: ['notes'], en: 'Notes', es: 'Notas' },
    { key: 'consent', groups: ['consent'], en: 'Consent', es: 'Consentimiento' },
    { key: 'other', groups: [], en: 'Other fields', es: 'Otros campos' },
    { key: 'team', groups: [], en: 'Team', es: 'Equipo' },
    { key: 'history', groups: [], en: 'History', es: 'Historial' },
  ],
  owner: [
    { key: 'details', groups: ['general', 'contact'], en: 'Details', es: 'Datos' },
    { key: 'timeline', groups: [], en: 'Timeline', es: 'Cronología' },
    { key: 'work', groups: [], en: 'Tasks and appointments', es: 'Tareas y citas' },
    { key: 'properties', groups: [], en: 'Properties', es: 'Inmuebles' },
    { key: 'deals', groups: [], en: 'Deals', es: 'Operaciones' },
    { key: 'documents', groups: [], en: 'Documents', es: 'Documentos' },
    { key: 'valuation', groups: ['valuation'], en: 'Valuation', es: 'Valoración' },
    { key: 'confidential', groups: ['confidential'], en: 'Confidential', es: 'Confidencial' },
    { key: 'agreement', groups: ['agreement'], en: 'Agreement', es: 'Encargo' },
    { key: 'notes', groups: ['notes'], en: 'Notes', es: 'Notas' },
    { key: 'consent', groups: ['consent'], en: 'Consent', es: 'Consentimiento' },
    { key: 'other', groups: [], en: 'Other fields', es: 'Otros campos' },
    { key: 'team', groups: [], en: 'Team', es: 'Equipo' },
    { key: 'history', groups: [], en: 'History', es: 'Historial' },
  ],
};
const ALWAYS = new Set(['timeline', 'team', 'history']);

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
  const [tab, setTab] = useState(() => params.get('tab') ?? 'details');
  const [stageTarget, setStageTarget] = useState<string | null>(null);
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
    const known = new Set(tabs.flatMap((t) => t.groups));
    for (const f of labels.meta?.fields ?? []) {
      if (f.objectKey !== object || !f.isActive || NOT_IN_FORM.has(f.name)) continue;
      const g = known.has(f.fieldGroupKey) ? f.fieldGroupKey : '__other';
      map.set(g, [...(map.get(g) ?? []), f]);
    }
    for (const list of map.values()) list.sort((a, b) => a.position - b.position);
    return map;
  }, [labels.meta, object, tabs]);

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
    if (ALWAYS.has(t.key)) return true;
    if (t.key === 'portal') return c.visibility === 'full';
    if (t.key === 'work') return can('task', 'view') || can('event', 'view');
    if (t.key === 'matches') return c.visibility !== 'limited' && can('property', 'view');
    if (t.key === 'properties') return c.visibility !== 'limited';
    if (t.key === 'deals') return c.visibility !== 'limited' && can('deal', 'view');
    if (t.key === 'documents') return c.visibility !== 'limited' && can('document', 'view');
    if (t.key === 'other') return (fieldsByGroup.get('__other') ?? []).some((f) => canRead(f.fieldGroupKey));
    return t.groups.some(canRead);
  });
  const current = visibleTabs.find((t) => t.key === tab) ?? visibleTabs[0]!;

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
  const stageOptions = labels.stages.filter((s) => s.isActive || s.key === c.stage);
  const wa = waNumber((c.whatsapp as string | null) || c.phone);
  const firstStage = labels.stages[0]?.key;
  const needsContact = !c.contactedAt && c.stage === firstStage;
  const criteria = { ...emptySearchCriteria(), ...((('searchCriteria' in draft ? draft.searchCriteria : c.searchCriteria) as BuyerSearchCriteria | undefined) ?? {}) };

  const pickStage = (key: string) => {
    const s = labels.stage(key);
    if (!s || key === c.stage) return;
    if (s.requiresReason || (s.kind === 'paused' && object === 'buyer') || s.requiredFields.length) setStageTarget(key);
    else changeStage.mutate(key);
  };

  return (
    <div className="page">
      <UnsavedChangesGuard dirty={dirty} />
      <div className="crumbs small"><Link to={conf.path}>{tx(conf.many[0], conf.many[1])}</Link> / {name}</div>
      <div className="contact-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{name}</h1>
          <div className="row small muted">
            {c.phone && <a href={`tel:${c.phone}`}>{c.phone}</a>}
            {c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}
            {c.responsibleUserId && <span>{agentName(c.responsibleUserId)}</span>}
            {c.leadSource && <span>{labels.item('lead_sources', c.leadSource)}</span>}
            {c.createdAt && <span>{tx('Added', 'Alta')} {formatDate(c.createdAt)}</span>}
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <StageBadge object={object} stage={c.stage} />
            {canEdit('general') && (
              <select className="input" style={{ width: 'auto' }} value={c.stage} disabled={changeStage.isPending || dirty} onChange={(e) => pickStage(e.target.value)} aria-label={tx('Change stage', 'Cambiar etapa')}>
                {stageOptions.map((s) => <option key={s.key} value={s.key}>{pick(s.labelEn, s.labelEs)}</option>)}
              </select>
            )}
            {stage?.kind === 'lost' && typeof c.stageReason === 'string' && <span className="small muted">{labels.item('loss_reasons', c.stageReason)}</span>}
            {stage?.kind === 'paused' && typeof c.onHoldUntil === 'string' && <span className="small muted">{tx('Until', 'Hasta')} {formatDate(c.onHoldUntil)}</span>}
          </div>
          <ErrorAlert error={changeStage.error instanceof ApiError && ['REASON_REQUIRED', 'REQUIRED_FIELDS'].includes(changeStage.error.code) ? null : changeStage.error} />
        </div>
        <div className="row">
          {c.phone && <a className="btn small" href={`tel:${c.phone}`}>{tx('Call', 'Llamar')}</a>}
          {wa && <a className="btn small" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer noopener">WhatsApp</a>}
          {c.email && <a className="btn small" href={`mailto:${c.email}`}>Email</a>}
          {object === 'owner' && c.visibility === 'full' && (
            <button className="btn small" onClick={() => setReporting(true)}>{tx('Owner report', 'Informe al propietario')}</button>
          )}
          {needsContact && c.permissions.edit && (
            <button className="btn small gold" disabled={contacted.isPending} onClick={() => contacted.mutate()}>{tx('Mark as contacted', 'Marcar como contactado')}</button>
          )}
        </div>
      </div>

      {needsContact && (
        <div className={`alert ${c.escalatedAt ? 'error' : 'warn'}`} style={{ marginBottom: 14 }}>
          {c.escalatedAt
            ? tx('This lead was not contacted in time and a manager was told. Call or message them now, then log it on the timeline.', 'Este lead no se contactó a tiempo y se avisó a un responsable. Llama o escribe ahora y regístralo en la cronología.')
            : tx('New lead waiting for a first contact. Logging a call, WhatsApp, email or meeting marks it as contacted.', 'Lead nuevo pendiente de primer contacto. Registrar una llamada, WhatsApp, email o reunión lo marca como contactado.')}
        </div>
      )}
      {c.ownershipReview && (
        <div className="alert warn row" style={{ marginBottom: 14 }}>
          <span style={{ flex: 1 }}>{tx('Two agents registered this person. A manager decides who keeps the lead.', 'Dos agentes registraron a esta persona. Un responsable decide quién se queda el lead.')}</span>
          {c.permissions.resolveReview && <button className="btn small" onClick={() => setReviewing(true)}>{tx('Decide', 'Decidir')}</button>}
        </div>
      )}
      {(c.collaborationRequests?.length ?? 0) > 0 && current.key !== 'team' && (
        <div className="alert warn row" style={{ marginBottom: 14 }}>
          <span style={{ flex: 1 }}>
            {tx(`${c.collaborationRequests!.length} colleague(s) asked to collaborate on this client.`, `${c.collaborationRequests!.length} compañero(s) piden colaborar en este cliente.`)}
          </span>
          <button className="btn small" onClick={() => setTab('team')}>{tx('Answer', 'Responder')}</button>
        </div>
      )}
      {c.visibility === 'limited' && (
        <div className="alert info row" style={{ marginBottom: 14 }}>
          <span style={{ flex: 1 }}>{tx('This lead belongs to a colleague. You see the name, stage and agent only.', 'Este lead es de un compañero. Solo ves el nombre, la etapa y el agente.')}</span>
          {c.myCollaborationRequest ? (
            <span className="badge">{tx('Request sent, waiting for an answer', 'Petición enviada, esperando respuesta')}</span>
          ) : c.permissions.requestCollaboration !== false ? (
            <button className="btn small" disabled={join.isPending} onClick={() => join.mutate()}>{tx('Ask to collaborate', 'Pedir colaborar')}</button>
          ) : null}
        </div>
      )}
      <ErrorAlert error={join.error || contacted.error} />
      {duplicates.length > 0 && (
        <div className="alert warn" style={{ marginBottom: 14 }}>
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

      <div className="tabs">
        {visibleTabs.map((t) => (
          <button key={t.key} className={t.key === current.key ? 'active' : ''} onClick={() => setTab(t.key)}>{tx(t.en, t.es)}</button>
        ))}
      </div>

      <div className="card card-pad">
        {current.key === 'timeline' && <TimelineTab object={object} c={c} />}
        {current.key === 'portal' && <PortalLinksTab c={c} />}
        {current.key === 'matches' && <BuyerMatches buyerId={c.id} buyerName={c.firstName || name} />}
        {current.key === 'work' && (
          <div className="stack">
            <RecordEvents objectKey={object} recordId={c.id} defaults={object === 'buyer' ? { buyers: [{ id: c.id, name }] } : { owner: { id: c.id, name }, type: 'valuation' }} />
            <RecordTasks objectKey={object} recordId={c.id} recordName={name} />
          </div>
        )}
        {current.key === 'properties' && <OwnerPropertiesTab c={c} />}
        {current.key === 'deals' && <RecordDeals filter={object === 'buyer' ? { buyerId: c.id } : { ownerId: c.id }} defaults={object === 'buyer' ? { buyer: { id: c.id, name } } : undefined} />}
        {current.key === 'documents' && <RecordDocuments objectKey={object} recordId={c.id} canAdd={c.permissions.edit} />}
        {current.key === 'team' && <TeamTab object={object} c={c} onSaved={setSaved} />}
        {current.key === 'history' && <HistoryTab object={object} c={c} />}
        {current.key === 'search' && renderGroup('search', <SearchEditor value={criteria} disabled={!canEdit('search')} onChange={(v) => setDraft((d) => ({ ...d, searchCriteria: v }))} />)}
        {current.key === 'consent' && renderGroup('consent', <ConsentRecords object={object} c={c} />)}
        {current.key === 'other' && (
          <div className="grid2">
            {(fieldsByGroup.get('__other') ?? []).filter((f) => canRead(f.fieldGroupKey)).map((f) => (
              <Field key={f.name} label={pick(f.labelEn, f.labelEs)}>
                <FieldInput field={f} value={valueOf(f)} onChange={(v) => setValue(f, v)} disabled={!canEdit(f.fieldGroupKey)} />
              </Field>
            ))}
          </div>
        )}
        {!['timeline', 'portal', 'properties', 'deals', 'documents', 'team', 'history', 'search', 'consent', 'other'].includes(current.key) && <div className="stack">{current.groups.map((g) => renderGroup(g))}</div>}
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
        <span>{tx('Changed', 'Modificado')} {formatDate(c.updatedAt, true)}</span>
        <span className="spacer" />
        {c.permissions.merge && <button className="btn small ghost" onClick={() => setMerging(true)}>{tx('Merge a duplicate', 'Fusionar un duplicado')}</button>}
        {c.permissions.delete && <button className="btn small ghost danger" onClick={() => setConfirmDelete(true)}>{tx('Delete', 'Eliminar')}</button>}
      </div>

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

/** Moving to a stage that needs a reason, a follow-up date or required fields. */
function StageModal({ object, c, target, onClose, onSaved }: { object: ContactObject; c: ContactDetail; target: string; onClose: () => void; onSaved: (d: ContactDetail) => void }) {
  const { tx, pick } = useI18n();
  const labels = useStages(object);
  const s = labels.stage(target);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [until, setUntil] = useState((c.onHoldUntil as string | null)?.slice(0, 10) ?? '');
  const [values, setValues] = useState<Draft>({});
  const fields = (labels.meta?.fields ?? []).filter((f) => f.objectKey === object && s?.requiredFields.includes(f.name));
  const missing = fields.filter((f) => {
    const v = f.isCustom ? c.custom?.[f.name] : c[f.name];
    return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
  });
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
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">—</option>
              {reasons.map((r) => <option key={r.key} value={r.key}>{pick(r.labelEn, r.labelEs)}</option>)}
            </select>
          </Field>
        )}
        {s.kind === 'paused' && object === 'buyer' && (
          <Field label={tx('Follow up on', 'Retomar el')} hint={tx('You get a reminder on this date.', 'Recibirás un aviso en esta fecha.')}>
            <input className="input" type="date" value={until} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setUntil(e.target.value)} />
          </Field>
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
  const agentName = useAgentName();
  const candidates = [c.responsibleUserId, ...c.shares.map((s) => s.userId)].filter((x): x is string => !!x);
  const [keep, setKeep] = useState<string>(c.responsibleUserId ?? '');
  const save = useMutation({
    mutationFn: () => api.post<ContactDetail>(`${OBJECTS[object].api}/${c.id}/review`, { keepUserId: keep || null }),
    onSuccess: (r) => (onSaved(r), onClose()),
  });
  return (
    <Modal title={tx('Who keeps this lead?', '¿Quién se queda este lead?')} onClose={onClose} footer={<button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{tx('Confirm', 'Confirmar')}</button>}>
      <div className="stack tight">
        {candidates.map((u) => (
          <label key={u} className="check"><input type="radio" checked={keep === u} onChange={() => setKeep(u)} />{agentName(u) || u}</label>
        ))}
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

function SearchEditor({ value, onChange, disabled }: { value: BuyerSearchCriteria; onChange: (v: BuyerSearchCriteria) => void; disabled: boolean }) {
  const { tx, pick } = useI18n();
  const labels = useStages('buyer');
  const set = (patch: Partial<BuyerSearchCriteria>) => onChange({ ...value, ...patch });
  const num = (v: string) => (v === '' ? null : Number(v));
  const imp = (k: keyof BuyerSearchCriteria) => (
    <select className="input compact" style={{ width: 'auto' }} disabled={disabled} value={value[k] as Importance} onChange={(e) => set({ [k]: e.target.value } as Partial<BuyerSearchCriteria>)}>
      <option value="required">{tx('Must have', 'Imprescindible')}</option>
      <option value="preferred">{tx('Nice to have', 'Deseable')}</option>
    </select>
  );
  const chips = (listKey: string, selected: string[], key: 'locations' | 'propertyTypes') => (
    <div className="row" style={{ gap: 6 }}>
      {labels.list(listKey).filter((i) => i.isActive || selected.includes(i.key!)).map((i) => (
        <label key={i.key} className="check small">
          <input type="checkbox" disabled={disabled} checked={selected.includes(i.key!)} onChange={(e) => set({ [key]: e.target.checked ? [...selected, i.key!] : selected.filter((s) => s !== i.key) })} />
          {pick(i.labelEn, i.labelEs)}
        </label>
      ))}
    </div>
  );
  return (
    <div className="stack">
      <p className="small muted">{tx('Used later to match this buyer with properties. “Must have” filters; “Nice to have” ranks.', 'Se usa después para cruzar al comprador con inmuebles. “Imprescindible” filtra; “Deseable” ordena.')}</p>
      <div className="stack tight">
        <div className="row"><strong>{tx('Areas', 'Zonas')}</strong>{imp('locationsImportance')}</div>
        {chips('municipalities', value.locations, 'locations')}
      </div>
      <div className="stack tight">
        <div className="row"><strong>{tx('Property types', 'Tipos de inmueble')}</strong>{imp('propertyTypesImportance')}</div>
        {chips('property_types', value.propertyTypes, 'propertyTypes')}
      </div>
      <div className="grid2">
        <Field label={tx('Price from / to (€)', 'Precio desde / hasta (€)')}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="input" type="number" min={0} disabled={disabled} value={value.minPrice ?? ''} onChange={(e) => set({ minPrice: num(e.target.value) })} />
            <input className="input" type="number" min={0} disabled={disabled} value={value.maxPrice ?? ''} onChange={(e) => set({ maxPrice: num(e.target.value) })} />
            {imp('priceImportance')}
          </div>
        </Field>
        <Field label={tx('Area from / to (m²)', 'Superficie desde / hasta (m²)')}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="input" type="number" min={0} disabled={disabled} value={value.minArea ?? ''} onChange={(e) => set({ minArea: num(e.target.value) })} />
            <input className="input" type="number" min={0} disabled={disabled} value={value.maxArea ?? ''} onChange={(e) => set({ maxArea: num(e.target.value) })} />
            {imp('areaImportance')}
          </div>
        </Field>
        <Field label={tx('Bedrooms at least', 'Dormitorios mínimo')}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="input" type="number" min={0} disabled={disabled} value={value.minBedrooms ?? ''} onChange={(e) => set({ minBedrooms: num(e.target.value) })} />
            {imp('minBedroomsImportance')}
          </div>
        </Field>
        <Field label={tx('Bathrooms at least', 'Baños mínimo')}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="input" type="number" min={0} disabled={disabled} value={value.minBathrooms ?? ''} onChange={(e) => set({ minBathrooms: num(e.target.value) })} />
            {imp('minBathroomsImportance')}
          </div>
        </Field>
        <Field label={tx('New or resale', 'Obra nueva o segunda mano')}>
          <select className="input" disabled={disabled} value={value.newBuild ?? ''} onChange={(e) => set({ newBuild: (e.target.value || null) as BuyerSearchCriteria['newBuild'] })}>
            <option value="">{tx('Either', 'Indiferente')}</option>
            <option value="new">{tx('New build', 'Obra nueva')}</option>
            <option value="resale">{tx('Resale', 'Segunda mano')}</option>
          </select>
        </Field>
        <Field label={tx('Floor', 'Planta')}>
          <select className="input" disabled={disabled} value={value.floorLevel ?? ''} onChange={(e) => set({ floorLevel: (e.target.value || null) as BuyerSearchCriteria['floorLevel'] })}>
            <option value="">{tx('Any', 'Cualquiera')}</option>
            <option value="ground">{tx('Ground floor', 'Planta baja')}</option>
            <option value="middle">{tx('Middle floors', 'Plantas intermedias')}</option>
            <option value="top">{tx('Top floor', 'Última planta')}</option>
          </select>
        </Field>
      </div>
      <div>
        <strong>{tx('Features', 'Características')}</strong>
        <div className="stack tight" style={{ marginTop: 6 }}>
          {SEARCH_FEATURES.map((f) => (
            <div className="row" key={f}>
              <span style={{ width: 140 }}>{tx(FEATURE_LABELS[f]![0], FEATURE_LABELS[f]![1])}</span>
              <select className="input compact" style={{ width: 'auto' }} disabled={disabled} value={value.features[f] ?? ''} onChange={(e) => {
                const features = { ...value.features };
                if (e.target.value) features[f] = e.target.value as Importance;
                else delete features[f];
                set({ features });
              }}>
                <option value="">{tx('Doesn’t matter', 'Indiferente')}</option>
                <option value="required">{tx('Must have', 'Imprescindible')}</option>
                <option value="preferred">{tx('Nice to have', 'Deseable')}</option>
              </select>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
