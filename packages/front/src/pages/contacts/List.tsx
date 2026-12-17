import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ContactObject } from '@realvilla/shared';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { formatPrice, useDirectory } from '../properties/shared';
import { OBJECTS, StageBadge, useAgentName, useStages, type ContactRow, type DuplicateMatch } from './shared';

const PAGE_SIZE = 50;

function DuplicateList({ matches }: { matches: DuplicateMatch[] }) {
  const { tx, formatDate } = useI18n();
  const agent = useAgentName();
  return (
    <ul className="stack tight" style={{ margin: 0, paddingLeft: 18 }}>
      {matches.map((m) => (
        <li key={`${m.objectKey}-${m.id}`} className="small">
          {m.canOpen ? <Link to={`${OBJECTS[m.objectKey].path}/${m.id}`}>{m.name ?? tx('A contact', 'Un contacto')}</Link> : <strong>{m.name ?? tx('A contact you cannot open', 'Un contacto que no puedes abrir')}</strong>}
          {' · '}
          {tx(OBJECTS[m.objectKey].one[0], OBJECTS[m.objectKey].one[1])}
          {m.responsibleUserId && ` · ${agent(m.responsibleUserId) || tx('another agent', 'otro agente')}`}
          {' · '}
          {tx('same', 'mismo')} {m.matchedOn.map((x) => (x === 'phone' ? tx('phone', 'teléfono') : 'email')).join(' + ')}
          {' · '}
          {tx('since', 'desde')} {formatDate(m.createdAt)}
        </li>
      ))}
    </ul>
  );
}

function NewContactModal({ object, onClose }: { object: ContactObject; onClose: () => void }) {
  const { tx, pick } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { list } = useStages(object);
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '', email: '', leadSource: '', preferredLanguage: '' });
  const [found, setFound] = useState<DuplicateMatch[]>([]);
  const [blocked, setBlocked] = useState<{ code: string; message: string } | null>(null);
  const check = async () => {
    if (!form.phone && !form.email) return setFound([]);
    const q = new URLSearchParams();
    if (form.phone) q.set('phone', form.phone);
    if (form.email) q.set('email', form.email);
    try {
      setFound(await api.get<DuplicateMatch[]>(`/contacts/duplicates?${q}`));
    } catch {
      /* the save checks again */
    }
  };
  const m = useMutation({
    mutationFn: (allowDuplicate: boolean) => {
      const values: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(form)) if (v.trim()) values[k] = v.trim();
      return api.post<{ id: string }>(OBJECTS[object].api, { values, allowDuplicate });
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['contacts', object] });
      navigate(`${OBJECTS[object].path}/${r.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) setBlocked({ code: e.code, message: e.message });
    },
  });
  const canForce = blocked?.code === 'DUPLICATE' || (!blocked && found.length > 0);
  return (
    <Modal
      title={tx(`New ${OBJECTS[object].one[0].toLowerCase()}`, `Nuevo ${OBJECTS[object].one[1].toLowerCase()}`)}
      onClose={onClose}
      footer={
        <>
          {canForce && (
            <button className="btn" disabled={m.isPending} onClick={() => m.mutate(true)}>
              {tx('It is another person: add anyway', 'Es otra persona: añadir igualmente')}
            </button>
          )}
          <button className="btn primary" form="new-contact" disabled={m.isPending || (blocked !== null && blocked.code !== 'DUPLICATE')}>{tx('Add', 'Añadir')}</button>
        </>
      }
    >
      <form id="new-contact" className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate(false))}>
        <div className="grid2">
          <Field label={tx('First name', 'Nombre')}><input className="input" required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} autoFocus /></Field>
          <Field label={tx('Last name', 'Apellidos')}><input className="input" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
          <Field label={tx('Phone', 'Teléfono')}><input className="input" type="tel" value={form.phone} onChange={(e) => (setForm({ ...form, phone: e.target.value }), setBlocked(null))} onBlur={check} /></Field>
          <Field label="Email"><input className="input" type="email" value={form.email} onChange={(e) => (setForm({ ...form, email: e.target.value }), setBlocked(null))} onBlur={check} /></Field>
          <Field label={tx('Lead source', 'Origen del lead')}>
            <select className="input" value={form.leadSource} onChange={(e) => setForm({ ...form, leadSource: e.target.value })}>
              <option value="">—</option>
              {list('lead_sources').filter((i) => i.isActive).map((i) => <option key={i.key} value={i.key}>{pick(i.labelEn, i.labelEs)}</option>)}
            </select>
          </Field>
          <Field label={tx('Language', 'Idioma')}>
            <select className="input" value={form.preferredLanguage} onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value })}>
              <option value="">—</option>
              {['es', 'en', 'fr', 'de', 'it', 'nl', 'ru', 'other'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
            </select>
          </Field>
        </div>
        {found.length > 0 && !blocked && (
          <div className="alert warn stack tight">
            <strong>{tx('This phone or email is already in the CRM:', 'Este teléfono o email ya está en el CRM:')}</strong>
            <DuplicateList matches={found} />
          </div>
        )}
        {blocked && (
          <div className="alert error stack tight">
            <strong>{blocked.code === 'DUPLICATE' ? tx('This phone or email is already in the CRM.', 'Este teléfono o email ya está en el CRM.') : blocked.message}</strong>
            <DuplicateList matches={found} />
          </div>
        )}
        {!blocked && <ErrorAlert error={m.error} />}
        <p className="small muted" style={{ margin: 0 }}>{tx('You can fill in the rest on the next screen.', 'El resto se rellena en la siguiente pantalla.')}</p>
      </form>
    </Modal>
  );
}

function Board({ object, items }: { object: ContactObject; items: ContactRow[] }) {
  const { tx } = useI18n();
  const { stages, item } = useStages(object);
  const agent = useAgentName();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [dragging, setDragging] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) => api.patch(`${OBJECTS[object].api}/${id}`, { stage }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['contacts', object] }),
    onError: (e, v) => {
      // Stages that need a reason, a date or more fields are finished on the record.
      if (e instanceof ApiError && ['REASON_REQUIRED', 'REQUIRED_FIELDS'].includes(e.code)) navigate(`${OBJECTS[object].path}/${v.id}?stage=${v.stage}`);
      else toast(e instanceof Error ? e.message : String(e), true);
    },
  });
  const columns = stages.filter((s) => s.isActive);
  return (
    <div className="board">
      {columns.map((s) => {
        const cards = items.filter((i) => i.stage === s.key);
        return (
          <div
            key={s.key}
            className={`board-col${dragging ? ' droppable' : ''}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData('text/plain');
              const card = items.find((i) => i.id === id);
              setDragging(null);
              if (card && card.stage !== s.key) move.mutate({ id, stage: s.key! });
            }}
          >
            <div className="board-head">
              <StageBadge object={object} stage={s.key!} />
              <span className="small muted">{cards.length}</span>
            </div>
            {cards.map((c) => (
              <Link
                key={c.id}
                to={`${OBJECTS[object].path}/${c.id}`}
                className={`board-card${c.escalatedAt && !c.contactedAt ? ' late' : ''}`}
                draggable={c.visibility === 'full'}
                onDragStart={(e) => (e.dataTransfer.setData('text/plain', c.id), setDragging(c.id))}
                onDragEnd={() => setDragging(null)}
              >
                <strong>{c.name}</strong>
                <span className="small muted">{agent(c.responsibleUserId) || tx('Unassigned', 'Sin asignar')}</span>
                {c.leadSource && <span className="small muted">{item('lead_sources', c.leadSource)}</span>}
              </Link>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function ContactsPage({ object }: { object: ContactObject }) {
  const { tx, pick, locale, formatDate } = useI18n();
  const { can } = useSession();
  const labels = useStages(object);
  const directory = useDirectory();
  const agent = useAgentName();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState(params.get('q') ?? '');
  const view = params.get('view') === 'board' ? 'board' : 'list';
  const filters = {
    q: params.get('q') ?? '',
    stage: params.get('stage') ?? '',
    responsibleUserId: params.get('agent') ?? '',
    leadSource: params.get('source') ?? '',
    needsContact: params.get('needsContact') ?? '',
    review: params.get('review') ?? '',
    sort: params.get('sort') ?? 'updated',
    page: Number(params.get('page') ?? 1),
  };
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...filters, page: view === 'board' ? '1' : String(filters.page), pageSize: String(view === 'board' ? 500 : PAGE_SIZE) })) if (v) query.set(k, v);
  const list = useQuery({
    queryKey: ['contacts', object, query.toString()],
    queryFn: () => api.get<{ items: ContactRow[]; total: number }>(`${OBJECTS[object].api}?${query}`),
    placeholderData: keepPreviousData,
  });
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;
  const many = OBJECTS[object].many;

  return (
    <div className="page wide">
      <div className="page-head">
        <div>
          <h1>{tx(many[0], many[1])}</h1>
          <p>{list.data ? tx(`${list.data.total} ${many[0].toLowerCase()}`, `${list.data.total} ${many[1].toLowerCase()}`) : ' '}</p>
        </div>
        <div className="row">
          <div className="row" style={{ gap: 2 }}>
            <button className={`btn small ${view === 'list' ? '' : 'ghost'}`} onClick={() => set('view', '')} aria-pressed={view === 'list'}>{tx('List', 'Lista')}</button>
            <button className={`btn small ${view === 'board' ? '' : 'ghost'}`} onClick={() => set('view', 'board')} aria-pressed={view === 'board'}>{tx('Board', 'Tablero')}</button>
          </div>
          {can(object, 'create') && <button className="btn primary" onClick={() => setCreating(true)}>{tx(`New ${OBJECTS[object].one[0].toLowerCase()}`, `Nuevo ${OBJECTS[object].one[1].toLowerCase()}`)}</button>}
        </div>
      </div>

      <div className="card card-pad filters">
        <form className="row" onSubmit={(e) => (e.preventDefault(), set('q', search.trim()))} style={{ flex: '1 1 260px' }}>
          <input className="input" type="search" placeholder={tx('Name, phone or email', 'Nombre, teléfono o email')} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => set('q', search.trim())} style={{ flex: 1 }} />
        </form>
        {view === 'list' && (
          <select className="input" value={filters.stage} onChange={(e) => set('stage', e.target.value)} aria-label={tx('Stage', 'Etapa')}>
            <option value="">{tx('Every stage', 'Todas las etapas')}</option>
            {labels.stages.map((s) => <option key={s.key} value={s.key}>{pick(s.labelEn, s.labelEs)}</option>)}
          </select>
        )}
        <select className="input" value={filters.responsibleUserId} onChange={(e) => set('agent', e.target.value)} aria-label={tx('Agent', 'Agente')}>
          <option value="">{tx('Every agent', 'Todos los agentes')}</option>
          <option value="none">{tx('Unassigned', 'Sin asignar')}</option>
          {directory.data?.map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
        </select>
        <select className="input" value={filters.leadSource} onChange={(e) => set('source', e.target.value)} aria-label={tx('Lead source', 'Origen del lead')}>
          <option value="">{tx('Every source', 'Todos los orígenes')}</option>
          {labels.list('lead_sources').map((i) => <option key={i.key} value={i.key}>{pick(i.labelEn, i.labelEs)}</option>)}
        </select>
        <label className="check small"><input type="checkbox" checked={!!filters.needsContact} onChange={(e) => set('needsContact', e.target.checked ? 'true' : '')} />{tx('Not contacted yet', 'Sin contactar')}</label>
        <label className="check small"><input type="checkbox" checked={!!filters.review} onChange={(e) => set('review', e.target.checked ? 'true' : '')} />{tx('Registered twice', 'Registrado dos veces')}</label>
        {view === 'list' && (
          <select className="input" value={filters.sort} onChange={(e) => set('sort', e.target.value)} aria-label={tx('Sort', 'Ordenar')}>
            <option value="updated">{tx('Recently changed', 'Cambios recientes')}</option>
            <option value="created">{tx('Newest', 'Más recientes')}</option>
            <option value="name">{tx('Name', 'Nombre')}</option>
          </select>
        )}
      </div>

      <ErrorAlert error={list.error} />
      {list.isLoading || !labels.ready ? (
        <Loading />
      ) : list.data && list.data.items.length === 0 ? (
        <div className="card empty">
          {params.toString() && params.toString() !== 'view=board'
            ? tx('Nobody matches these filters.', 'Nadie coincide con estos filtros.')
            : tx('Nobody here yet. Add someone, import a spreadsheet in Settings, or wait for the website forms.', 'Aún no hay nadie. Añade a alguien, importa una hoja de cálculo en Ajustes o espera a los formularios de la web.')}
        </div>
      ) : view === 'board' ? (
        <Board object={object} items={list.data?.items ?? []} />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{tx('Name', 'Nombre')}</th>
                  <th>{tx('Stage', 'Etapa')}</th>
                  <th className="hide-mobile">{tx('Contact', 'Contacto')}</th>
                  {object === 'buyer' && <th className="hide-mobile">{tx('Budget', 'Presupuesto')}</th>}
                  <th className="hide-mobile">{tx('Source', 'Origen')}</th>
                  <th className="hide-mobile">{tx('Agent', 'Agente')}</th>
                  <th className="hide-mobile">{tx('Added', 'Alta')}</th>
                </tr>
              </thead>
              <tbody>
                {list.data?.items.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={`${OBJECTS[object].path}/${c.id}`} className="row-link">{c.name}</Link>
                      {c.visibility === 'limited' && <div className="small muted">{tx('A colleague’s client', 'Cliente de un compañero')}</div>}
                      {c.ownershipReview && <span className="badge warn" style={{ marginLeft: 6 }}>{tx('Registered twice', 'Registrado dos veces')}</span>}
                      {c.escalatedAt && !c.contactedAt && <span className="badge danger" style={{ marginLeft: 6 }}>{tx('Waiting', 'Esperando')}</span>}
                    </td>
                    <td><StageBadge object={object} stage={c.stage} /></td>
                    <td className="hide-mobile small">{[c.phone, c.email].filter(Boolean).join(' · ')}</td>
                    {object === 'buyer' && <td className="hide-mobile small">{c.maxBudget ? formatPrice(c.maxBudget, locale) : ''}</td>}
                    <td className="hide-mobile small">{c.leadSource ? labels.item('lead_sources', c.leadSource) : ''}</td>
                    <td className="hide-mobile small">{agent(c.responsibleUserId) || <span className="muted">{tx('Unassigned', 'Sin asignar')}</span>}</td>
                    <td className="hide-mobile small muted">{c.createdAt ? formatDate(c.createdAt) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="row between card-pad" style={{ paddingTop: 12, paddingBottom: 12 }}>
              <button className="btn small" disabled={filters.page <= 1} onClick={() => set('page', String(filters.page - 1))}>{tx('Previous', 'Anterior')}</button>
              <span className="small muted">{tx(`Page ${filters.page} of ${pages}`, `Página ${filters.page} de ${pages}`)}</span>
              <button className="btn small" disabled={filters.page >= pages} onClick={() => set('page', String(filters.page + 1))}>{tx('Next', 'Siguiente')}</button>
            </div>
          )}
        </div>
      )}
      {creating && <NewContactModal object={object} onClose={() => setCreating(false)} />}
    </div>
  );
}
