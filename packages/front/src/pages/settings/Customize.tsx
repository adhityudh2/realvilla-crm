import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEAL_CASCADE, STAGE_COLORS } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import type { ListItem, Metadata, OptionList, Pipeline, Stage, Tag } from '../../types';
import { COLOR_LABELS } from '../../labels';
import { ErrorAlert, Field, Loading, Modal, STAGE_COLOR_HEX, useToast } from '../../ui';
import { SaveBar } from '@/components/save-bar';

export const useMetadata = () => useQuery({ queryKey: ['metadata'], queryFn: () => api.get<Metadata>('/metadata') });

const move = <T,>(arr: T[], i: number, d: number): T[] => {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
};

function MoveButtons({ onUp, onDown }: { onUp: () => void; onDown: () => void }) {
  const { tx } = useI18n();
  return (
    <span className="row" style={{ gap: 0, flexWrap: 'nowrap' }}>
      <button type="button" className="btn ghost small" onClick={onUp} aria-label={tx('Move up', 'Subir')}>↑</button>
      <button type="button" className="btn ghost small" onClick={onDown} aria-label={tx('Move down', 'Bajar')}>↓</button>
    </span>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const { tx } = useI18n();
  return (
    <select className="input compact" value={value} onChange={(e) => onChange(e.target.value)} style={{ width: 110, borderLeft: `6px solid ${STAGE_COLOR_HEX[value]}` }}>
      {STAGE_COLORS.map((c) => <option key={c} value={c}>{COLOR_LABELS[c] ? tx(COLOR_LABELS[c][0], COLOR_LABELS[c][1]) : c}</option>)}
    </select>
  );
}

// ---------------------------------------------------------------- pipelines

const CASCADE_OBJECTS = [
  { key: 'buyer', en: 'Buyer', es: 'Comprador' },
  { key: 'owner', en: 'Owner', es: 'Propietario' },
  { key: 'property', en: 'Property', es: 'Inmueble' },
] as const;

/** What a deal stage does to linked records: the saved rule, or the built-in one when none is saved. */
const effectiveCascade = (s: Stage) => s.cascade ?? (s.key ? DEAL_CASCADE[s.key] : undefined) ?? {};

/** Deal stages only: pick where the buyer, owner and property move when a deal reaches this stage. */
function CascadeEditor({ stage, pipelines, onChange }: { stage: Stage; pipelines: Pipeline[]; onChange: (c: Stage['cascade']) => void }) {
  const { tx, pick } = useI18n();
  const current = effectiveCascade(stage);
  const builtIn = stage.key ? DEAL_CASCADE[stage.key] : undefined;
  return (
    <div className="stack tight">
      <strong>{tx('When a deal reaches this stage, move', 'Al llegar una operación a esta etapa, mover')}</strong>
      <p className="small muted">{tx('Records only move forward. One that is already further along stays where it is.', 'Los registros solo avanzan. Si uno ya está más adelante, se queda donde está.')}</p>
      <div className="grid2">
        {CASCADE_OBJECTS.map((o) => {
          const p = pipelines.find((x) => x.objectKey === o.key);
          return (
            <Field key={o.key} label={tx(`${o.en} to`, `${o.es} a`)}>
              <select className="input" value={current[o.key] ?? ''} onChange={(e) => onChange({ ...current, [o.key]: e.target.value || undefined })}>
                <option value="">{tx("Don't change", 'No cambiar')}</option>
                {(p?.stages ?? []).filter((x) => x.isActive || x.key === current[o.key]).map((x) => <option key={x.key} value={x.key}>{pick(x.labelEn, x.labelEs)}</option>)}
              </select>
            </Field>
          );
        })}
      </div>
      {stage.cascade != null && builtIn && (
        <div>
          <button type="button" className="btn small ghost" onClick={() => onChange(null)}>{tx('Use the default rule', 'Usar la regla por defecto')}</button>
        </div>
      )}
    </div>
  );
}

function StageModal({ stage, fields, pipelines, onSave, onClose }: { stage: Stage; fields: { name: string; label: string }[]; pipelines?: Pipeline[]; onSave: (s: Stage) => void; onClose: () => void }) {
  const { tx } = useI18n();
  const [s, setS] = useState(stage);
  return (
    <Modal title={tx('Stage', 'Etapa')} onClose={onClose} footer={<button className="btn primary" onClick={() => onSave(s)}>{tx('Apply', 'Aplicar')}</button>}>
      <div className="stack">
        <div className="grid2">
          <Field label={tx('Name in English', 'Nombre en inglés')}><input className="input" value={s.labelEn} onChange={(e) => setS({ ...s, labelEn: e.target.value })} /></Field>
          <Field label={tx('Name in Spanish', 'Nombre en español')}><input className="input" value={s.labelEs} onChange={(e) => setS({ ...s, labelEs: e.target.value })} /></Field>
          <Field label={tx('Color', 'Color')}><ColorPicker value={s.color} onChange={(color) => setS({ ...s, color })} /></Field>
          <Field label={tx('Type', 'Tipo')}>
            <select className="input" value={s.kind} onChange={(e) => setS({ ...s, kind: e.target.value as Stage['kind'] })}>
              <option value="open">{tx('In progress', 'En curso')}</option>
              <option value="won">{tx('Won / closed', 'Ganada / cerrada')}</option>
              <option value="lost">{tx('Lost', 'Perdida')}</option>
              <option value="paused">{tx('Paused', 'En pausa')}</option>
            </select>
          </Field>
        </div>
        <label className="check"><input type="checkbox" checked={s.requiresReason} onChange={(e) => setS({ ...s, requiresReason: e.target.checked })} />{tx('Ask for a reason when a record moves here', 'Pedir un motivo al mover un registro aquí')}</label>
        <div className="stack tight">
          <strong>{tx('Fields that must be filled before moving here', 'Campos obligatorios antes de mover aquí')}</strong>
          <div className="row" style={{ gap: 6 }}>
            {fields.map((f) => {
              const on = s.requiredFields.includes(f.name);
              return (
                <button
                  type="button"
                  key={f.name}
                  className={`btn small ${on ? 'primary' : ''}`}
                  onClick={() => setS({ ...s, requiredFields: on ? s.requiredFields.filter((x) => x !== f.name) : [...s.requiredFields, f.name] })}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>
        {pipelines && <CascadeEditor stage={s} pipelines={pipelines} onChange={(cascade) => setS({ ...s, cascade })} />}
      </div>
    </Modal>
  );
}

export function PipelinesPage() {
  const { tx, pick } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useMetadata();
  const [pipelineId, setPipelineId] = useState<string | null>(null);
  const pipeline = meta.data?.pipelines.find((p) => p.id === pipelineId) ?? meta.data?.pipelines[0];
  const [stages, setStages] = useState<Stage[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  useEffect(() => setStages(pipeline?.stages ?? []), [pipeline]);
  const save = useMutation({
    mutationFn: () => api.put(`/pipelines/${pipeline!.id}/stages`, stages.map(({ id, key, labelEn, labelEs, color, kind, requiresReason, requiredFields, requiredDocuments, cascade, isActive }) => ({ id, key, labelEn, labelEs, color, kind, requiresReason, requiredFields, requiredDocuments, ...(pipeline!.objectKey === 'deal' ? { cascade: cascade ?? null } : {}), isActive }))),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['metadata'] });
      toast(tx('Pipeline saved', 'Embudo guardado'));
    },
  });
  if (meta.isLoading || !pipeline) return <Loading />;
  const fields = meta.data!.fields.filter((f) => f.objectKey === pipeline.objectKey && f.isActive).map((f) => ({ name: f.name, label: pick(f.labelEn, f.labelEs) }));
  const dirty = JSON.stringify(stages) !== JSON.stringify(pipeline.stages);
  return (
    <div className="stack">
      <UnsavedChangesGuard dirty={dirty} />
      <div>
        <h2>{tx('Pipelines', 'Embudos')}</h2>
        <p className="muted">{tx('The stages each record goes through. Removing a stage hides it; records keep their history.', 'Las etapas por las que pasa cada registro. Quitar una etapa la oculta; los registros conservan su historial.')}</p>
      </div>
      <div className="tabs">
        {meta.data!.pipelines.map((p) => (
          <button key={p.id} className={p.id === pipeline.id ? 'active' : ''} onClick={() => setPipelineId(p.id)}>{pick(p.nameEn, p.nameEs)}</button>
        ))}
      </div>
      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {stages.map((s, i) => (
                <tr key={s.id ?? `new-${i}`} style={{ opacity: s.isActive ? 1 : 0.45 }}>
                  <td style={{ width: 70 }}><MoveButtons onUp={() => setStages(move(stages, i, -1))} onDown={() => setStages(move(stages, i, 1))} /></td>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <span className="swatch" style={{ background: STAGE_COLOR_HEX[s.color] }} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{pick(s.labelEn, s.labelEs)}</div>
                        <div className="small muted">
                          {s.kind !== 'open' && <span className="badge" style={{ marginRight: 6 }}>{s.kind === 'won' ? tx('Won', 'Ganada') : s.kind === 'lost' ? tx('Lost', 'Perdida') : tx('Paused', 'En pausa')}</span>}
                          {s.requiredFields.length > 0 && tx(`${s.requiredFields.length} required field(s)`, `${s.requiredFields.length} campo(s) obligatorio(s)`)}
                          {s.requiresReason && ` · ${tx('asks for a reason', 'pide motivo')}`}
                          {pipeline.objectKey === 'deal' && Object.values(effectiveCascade(s)).some(Boolean) && ` · ${tx('moves linked records', 'mueve registros vinculados')}`}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button className="btn small ghost" onClick={() => setEditing(i)}>{tx('Edit', 'Editar')}</button>
                    <button className="btn small ghost" onClick={() => setStages(stages.map((x, j) => (j === i ? { ...x, isActive: !x.isActive } : x)))}>
                      {s.isActive ? tx('Hide', 'Ocultar') : tx('Show', 'Mostrar')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card-pad row between">
          <button
            className="btn small"
            onClick={() => {
              setStages([...stages, { labelEn: 'New stage', labelEs: 'Nueva etapa', color: 'gray', kind: 'open', requiresReason: false, requiredFields: [], requiredDocuments: [], isActive: true }]);
              setEditing(stages.length);
            }}
          >
            {tx('Add stage', 'Añadir etapa')}
          </button>
        </div>
      </div>
      <SaveBar show={dirty} onDiscard={() => setStages(pipeline.stages)} onSave={() => save.mutate()} pending={save.isPending} saveLabel={tx('Save pipeline', 'Guardar embudo')} error={save.error ? <ErrorAlert error={save.error} /> : null} />
      {editing !== null && stages[editing] && (
        <StageModal
          stage={stages[editing]!}
          fields={fields}
          pipelines={pipeline.objectKey === 'deal' ? meta.data!.pipelines : undefined}
          onClose={() => setEditing(null)}
          onSave={(s) => {
            setStages(stages.map((x, j) => (j === editing ? s : x)));
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- lists

function ItemsEditor<T extends ListItem | Tag>({ items, onChange, withColor, blank }: { items: T[]; onChange: (items: T[]) => void; withColor?: boolean; blank: () => T }) {
  const { tx } = useI18n();
  const set = (i: number, patch: Partial<T>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="list-editor">
      <div className="item small muted" style={{ borderBottom: '1px solid var(--line)' }}>
        <span className="drag" />
        <span>{tx('English', 'Inglés')}</span>
        <span>{tx('Spanish', 'Español')}</span>
        <span />
        <span />
      </div>
      {items.map((it, i) => (
        <div key={it.id ?? `new-${i}`} className={`item${it.isActive ? '' : ' inactive'}`}>
          <span className="drag" style={withColor ? undefined : {}}>
            {withColor ? <span className="swatch" style={{ display: 'inline-block', background: STAGE_COLOR_HEX[(it as Tag).color] }} /> : '⋮⋮'}
          </span>
          <input className="input compact" value={it.labelEn} onChange={(e) => set(i, { labelEn: e.target.value } as Partial<T>)} aria-label={tx('English', 'Inglés')} />
          <input className="input compact" value={it.labelEs} onChange={(e) => set(i, { labelEs: e.target.value } as Partial<T>)} aria-label={tx('Spanish', 'Español')} />
          <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
            {withColor && <ColorPicker value={(it as Tag).color} onChange={(color) => set(i, { color } as unknown as Partial<T>)} />}
            <MoveButtons onUp={() => onChange(move(items, i, -1))} onDown={() => onChange(move(items, i, 1))} />
          </span>
          <button type="button" className="btn ghost small" onClick={() => (it.id ? set(i, { isActive: !it.isActive } as Partial<T>) : onChange(items.filter((_, j) => j !== i)))}>
            {it.id ? (it.isActive ? tx('Hide', 'Ocultar') : tx('Show', 'Mostrar')) : tx('Remove', 'Quitar')}
          </button>
        </div>
      ))}
      <div style={{ paddingTop: 10 }}>
        <button type="button" className="btn small" onClick={() => onChange([...items, blank()])}>{tx('Add value', 'Añadir valor')}</button>
      </div>
    </div>
  );
}

export function ListsPage() {
  const { tx, pick } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useMetadata();
  const [listId, setListId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [names, setNames] = useState({ labelEn: '', labelEs: '' });
  const list: OptionList | undefined = meta.data?.lists.find((l) => l.id === listId) ?? meta.data?.lists[0];
  const [items, setItems] = useState<ListItem[]>([]);
  useEffect(() => setItems(list?.items ?? []), [list]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['metadata'] });
  const save = useMutation({
    mutationFn: () => api.put(`/lists/${list!.id}/items`, items.map(({ id, key, labelEn, labelEs, isActive }) => ({ id, key, labelEn, labelEs, isActive }))),
    onSuccess: async () => {
      await refresh();
      toast(tx('List saved', 'Lista guardada'));
    },
  });
  const create = useMutation({
    mutationFn: () => api.post<OptionList>('/lists', names),
    onSuccess: async (l) => {
      await refresh();
      setListId(l.id);
      setCreating(false);
      setNames({ labelEn: '', labelEs: '' });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/lists/${list!.id}`),
    onSuccess: async () => {
      setListId(null);
      await refresh();
    },
  });
  if (meta.isLoading || !list) return <Loading />;
  const dirty = JSON.stringify(items) !== JSON.stringify(list.items);
  return (
    <div className="stack">
      <UnsavedChangesGuard dirty={dirty} />
      <div className="row between">
        <div>
          <h2>{tx('Lists', 'Listas')}</h2>
          <p className="muted">{tx('The choices people pick from, such as property types or lead sources. Hidden values stay on old records.', 'Las opciones para elegir, como tipos de inmueble u orígenes de lead. Los valores ocultos se mantienen en los registros antiguos.')}</p>
        </div>
        <button className="btn" onClick={() => setCreating(true)}>{tx('New list', 'Nueva lista')}</button>
      </div>
      <div className="row">
        <select className="input" style={{ maxWidth: 320 }} value={list.id} onChange={(e) => setListId(e.target.value)}>
          {meta.data!.lists.map((l) => <option key={l.id} value={l.id}>{pick(l.labelEn, l.labelEs)}</option>)}
        </select>
        {!list.isSystem && <button className="btn small danger" onClick={() => remove.mutate()}>{tx('Delete list', 'Eliminar lista')}</button>}
      </div>
      <div className="card card-pad stack">
        <ItemsEditor items={items} onChange={setItems} blank={() => ({ labelEn: '', labelEs: '', isActive: true })} />
        <ErrorAlert error={remove.error} />
      </div>
      <SaveBar
        show={dirty}
        onDiscard={() => setItems(list.items)}
        onSave={() => save.mutate()}
        pending={save.isPending}
        disabled={items.some((i) => !i.labelEn || !i.labelEs)}
        note={items.some((i) => !i.labelEn || !i.labelEs) ? tx('Every item needs a name in both languages.', 'Cada elemento necesita nombre en los dos idiomas.') : null}
        saveLabel={tx('Save list', 'Guardar lista')}
        error={save.error ? <ErrorAlert error={save.error} /> : null}
      />
      {creating && (
        <Modal title={tx('New list', 'Nueva lista')} onClose={() => setCreating(false)} footer={<button className="btn primary" form="new-list" disabled={create.isPending}>{tx('Create', 'Crear')}</button>}>
          <form id="new-list" className="stack" onSubmit={(e) => (e.preventDefault(), create.mutate())}>
            <Field label={tx('Name in English', 'Nombre en inglés')}><input className="input" value={names.labelEn} onChange={(e) => setNames({ ...names, labelEn: e.target.value })} required autoFocus /></Field>
            <Field label={tx('Name in Spanish', 'Nombre en español')}><input className="input" value={names.labelEs} onChange={(e) => setNames({ ...names, labelEs: e.target.value })} required /></Field>
            <ErrorAlert error={create.error} />
          </form>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- tags

export function TagsPage() {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useMetadata();
  const [tags, setTags] = useState<Tag[]>([]);
  useEffect(() => setTags(meta.data?.tags ?? []), [meta.data]);
  const save = useMutation({
    mutationFn: () => api.put('/tags', tags.map(({ id, key, labelEn, labelEs, color, isActive }) => ({ id, key, labelEn, labelEs, color, isActive }))),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['metadata'] });
      toast(tx('Tags saved', 'Etiquetas guardadas'));
    },
  });
  if (meta.isLoading) return <Loading />;
  const dirty = JSON.stringify(tags) !== JSON.stringify(meta.data!.tags);
  return (
    <div className="stack">
      <UnsavedChangesGuard dirty={dirty} />
      <div>
        <h2>{tx('Tags', 'Etiquetas')}</h2>
        <p className="muted">{tx('Labels any record can carry, such as VIP or Investor.', 'Etiquetas que cualquier registro puede llevar, como VIP o Inversor.')}</p>
      </div>
      <div className="card card-pad stack">
        <ItemsEditor items={tags} onChange={setTags} withColor blank={() => ({ labelEn: '', labelEs: '', color: 'gray', isActive: true })} />
      </div>
      <SaveBar
        show={dirty}
        onDiscard={() => setTags(meta.data!.tags)}
        onSave={() => save.mutate()}
        pending={save.isPending}
        disabled={tags.some((i) => !i.labelEn || !i.labelEs)}
        note={tags.some((i) => !i.labelEn || !i.labelEs) ? tx('Every tag needs a name in both languages.', 'Cada etiqueta necesita nombre en los dos idiomas.') : null}
        saveLabel={tx('Save tags', 'Guardar etiquetas')}
        error={save.error ? <ErrorAlert error={save.error} /> : null}
      />
    </div>
  );
}
