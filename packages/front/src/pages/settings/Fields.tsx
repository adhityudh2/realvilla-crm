import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CUSTOM_FIELD_TYPES, OBJECT_KEYS, type ObjectKey } from '@realvilla/shared';
import { useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { OBJECT_LABELS } from '../../labels';
import type { FieldGroup, FieldMeta } from '../../types';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { useMetadata } from './Customize';

const TYPE_LABELS: Record<string, [string, string]> = {
  TEXT: ['Short text', 'Texto corto'],
  RICH_TEXT: ['Long text', 'Texto largo'],
  NUMBER: ['Number', 'Número'],
  MONEY: ['Amount (€)', 'Importe (€)'],
  DATE: ['Date', 'Fecha'],
  DATE_TIME: ['Date and time', 'Fecha y hora'],
  BOOLEAN: ['Yes / no', 'Sí / no'],
  SELECT: ['One choice from a list', 'Una opción de una lista'],
  MULTI_SELECT: ['Several choices from a list', 'Varias opciones de una lista'],
  EMAIL: ['Email', 'Correo'],
  PHONE: ['Phone', 'Teléfono'],
  LINK: ['Link', 'Enlace'],
  FILE: ['File', 'Archivo'],
  RELATION: ['Link to another record', 'Vínculo a otro registro'],
  RATING: ['Rating', 'Valoración'],
};

function FieldModal({ objectKey, groups, field, onClose }: { objectKey: ObjectKey; groups: FieldGroup[]; field?: FieldMeta; onClose: () => void }) {
  const { tx, pick } = useI18n();
  const qc = useQueryClient();
  const meta = useMetadata();
  const [form, setForm] = useState({
    labelEn: field?.labelEn ?? '',
    labelEs: field?.labelEs ?? '',
    descriptionEn: field?.descriptionEn ?? '',
    descriptionEs: field?.descriptionEs ?? '',
    type: field?.type ?? 'TEXT',
    fieldGroupKey: field?.fieldGroupKey ?? groups[0]?.key ?? 'general',
    isRequired: field?.isRequired ?? false,
    listKey: (field?.settings?.listKey as string | undefined) ?? '',
  });
  const needsList = form.type === 'SELECT' || form.type === 'MULTI_SELECT';
  const m = useMutation({
    mutationFn: () => {
      const { listKey, type, ...rest } = form;
      const settings = needsList ? { listKey } : undefined;
      return field
        ? api.patch(`/fields/${field.id}`, { ...rest, ...(field.isCustom && settings ? { settings } : {}) })
        : api.post('/fields', { ...rest, objectKey, type, settings });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['metadata'] });
      onClose();
    },
  });
  return (
    <Modal
      title={field ? tx('Edit field', 'Editar campo') : tx('New field', 'Nuevo campo')}
      onClose={onClose}
      footer={<button className="btn primary" form="field-form" disabled={m.isPending}>{tx('Save', 'Guardar')}</button>}
    >
      <form id="field-form" className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <div className="grid2">
          <Field label={tx('Name in English', 'Nombre en inglés')}><input className="input" value={form.labelEn} onChange={(e) => setForm({ ...form, labelEn: e.target.value })} required autoFocus /></Field>
          <Field label={tx('Name in Spanish', 'Nombre en español')}><input className="input" value={form.labelEs} onChange={(e) => setForm({ ...form, labelEs: e.target.value })} required /></Field>
          <Field label={tx('Help text in English', 'Ayuda en inglés')}><input className="input" value={form.descriptionEn} onChange={(e) => setForm({ ...form, descriptionEn: e.target.value })} /></Field>
          <Field label={tx('Help text in Spanish', 'Ayuda en español')}><input className="input" value={form.descriptionEs} onChange={(e) => setForm({ ...form, descriptionEs: e.target.value })} /></Field>
        </div>
        <div className="grid2">
          <Field label={tx('Type', 'Tipo')} hint={field ? tx('The type cannot change after the field is created.', 'El tipo no se puede cambiar tras crear el campo.') : undefined}>
            <select className="input" value={form.type} disabled={!!field} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {(field ? [field.type] : CUSTOM_FIELD_TYPES).map((t) => <option key={t} value={t}>{tx(...(TYPE_LABELS[t] ?? [t, t]))}</option>)}
            </select>
          </Field>
          <Field label={tx('Group', 'Grupo')}>
            <select className="input" value={form.fieldGroupKey} disabled={!!field && !field.isCustom} onChange={(e) => setForm({ ...form, fieldGroupKey: e.target.value })}>
              {groups.map((g) => <option key={g.key} value={g.key}>{pick(g.labelEn, g.labelEs)}</option>)}
            </select>
          </Field>
        </div>
        {needsList && (!field || field.isCustom) && (
          <Field label={tx('Options come from', 'Las opciones vienen de')}>
            <select className="input" value={form.listKey} onChange={(e) => setForm({ ...form, listKey: e.target.value })} required>
              <option value="">{tx('Choose a list', 'Elige una lista')}</option>
              {meta.data?.lists.map((l) => <option key={l.key} value={l.key}>{pick(l.labelEn, l.labelEs)}</option>)}
            </select>
          </Field>
        )}
        {field && !field.isCustom && <p className="small muted">{tx('This is a built-in field: you can rename or hide it, but not move it.', 'Es un campo predefinido: puedes renombrarlo u ocultarlo, pero no moverlo.')}</p>}
        <label className="check"><input type="checkbox" checked={form.isRequired} disabled={!!field && !field.isCustom} onChange={(e) => setForm({ ...form, isRequired: e.target.checked })} />{tx('Required', 'Obligatorio')}</label>
        <ErrorAlert error={m.error} />
      </form>
    </Modal>
  );
}

function GroupModal({ objectKey, group, onClose }: { objectKey: ObjectKey; group?: FieldGroup; onClose: () => void }) {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const [form, setForm] = useState({ labelEn: group?.labelEn ?? '', labelEs: group?.labelEs ?? '', isSensitive: group?.isSensitive ?? false });
  const m = useMutation({
    mutationFn: () => (group ? api.patch(`/field-groups/${group.id}`, form) : api.post('/field-groups', { ...form, objectKey })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['metadata'] });
      await qc.invalidateQueries({ queryKey: ['roles'] });
      onClose();
    },
  });
  return (
    <Modal title={group ? tx('Edit group', 'Editar grupo') : tx('New group', 'Nuevo grupo')} onClose={onClose} footer={<button className="btn primary" form="group-form" disabled={m.isPending}>{tx('Save', 'Guardar')}</button>}>
      <form id="group-form" className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <Field label={tx('Name in English', 'Nombre en inglés')}><input className="input" value={form.labelEn} onChange={(e) => setForm({ ...form, labelEn: e.target.value })} required autoFocus /></Field>
        <Field label={tx('Name in Spanish', 'Nombre en español')}><input className="input" value={form.labelEs} onChange={(e) => setForm({ ...form, labelEs: e.target.value })} required /></Field>
        <label className="check"><input type="checkbox" checked={form.isSensitive} onChange={(e) => setForm({ ...form, isSensitive: e.target.checked })} />{tx('Sensitive: hidden from roles until you allow it', 'Sensible: oculto a los roles hasta que lo permitas')}</label>
        <ErrorAlert error={m.error} />
      </form>
    </Modal>
  );
}

export function FieldsPage() {
  const { tx, pick } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useMetadata();
  const [objectKey, setObjectKey] = useState<ObjectKey>('buyer');
  const [editing, setEditing] = useState<FieldMeta | 'new' | null>(null);
  const [groupEditing, setGroupEditing] = useState<FieldGroup | 'new' | null>(null);
  const toggle = useMutation({
    mutationFn: (f: FieldMeta) => api.patch(`/fields/${f.id}`, { isActive: !f.isActive }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['metadata'] }),
    onError: (e) => toast(e.message, true),
  });
  const reorder = useMutation({
    mutationFn: (ids: string[]) => api.put('/fields/order', { objectKey, ids }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['metadata'] }),
  });
  if (meta.isLoading) return <Loading />;
  const objects = OBJECT_KEYS.filter((o) => meta.data!.objects.find((x) => x.key === o)?.customizable);
  const groups = meta.data!.fieldGroups.filter((g) => g.objectKey === objectKey);
  const fields = meta.data!.fields.filter((f) => f.objectKey === objectKey);
  const moveField = (f: FieldMeta, d: number) => {
    const inGroup = fields.filter((x) => x.fieldGroupKey === f.fieldGroupKey);
    const i = inGroup.findIndex((x) => x.id === f.id);
    const other = inGroup[i + d];
    if (!other) return;
    const ids = fields.map((x) => x.id);
    const a = ids.indexOf(f.id);
    const b = ids.indexOf(other.id);
    [ids[a], ids[b]] = [ids[b]!, ids[a]!];
    reorder.mutate(ids);
  };
  return (
    <div className="stack">
      <div className="row between">
        <div>
          <h2>{tx('Fields', 'Campos')}</h2>
          <p className="muted">{tx('The information each record holds. Add your own fields and groups; hidden fields keep their data.', 'La información de cada registro. Añade tus propios campos y grupos; los campos ocultos conservan sus datos.')}</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setGroupEditing('new')}>{tx('New group', 'Nuevo grupo')}</button>
          <button className="btn primary" onClick={() => setEditing('new')}>{tx('New field', 'Nuevo campo')}</button>
        </div>
      </div>
      <div className="tabs">
        {objects.map((o) => <button key={o} className={o === objectKey ? 'active' : ''} onClick={() => setObjectKey(o)}>{tx(...OBJECT_LABELS[o])}</button>)}
      </div>
      {groups.map((g) => {
        const inGroup = fields.filter((f) => f.fieldGroupKey === g.key);
        return (
          <div key={g.id} className="card">
            <div className="card-pad row between" style={{ paddingBottom: 6 }}>
              <h3>{pick(g.labelEn, g.labelEs)} {g.isSensitive && <span className="badge danger" style={{ fontFamily: 'Manrope' }}>{tx('Sensitive', 'Sensible')}</span>}</h3>
              <button className="btn small ghost" onClick={() => setGroupEditing(g)}>{tx('Edit group', 'Editar grupo')}</button>
            </div>
            {inGroup.length === 0 ? (
              <div className="empty small">{tx('No fields yet', 'Aún no hay campos')}</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    {inGroup.map((f) => (
                      <tr key={f.id} style={{ opacity: f.isActive ? 1 : 0.45 }}>
                        <td style={{ width: 70 }}><span className="row" style={{ gap: 0, flexWrap: 'nowrap' }}>
                          <button className="btn ghost small" onClick={() => moveField(f, -1)} aria-label={tx('Move up', 'Subir')}>↑</button>
                          <button className="btn ghost small" onClick={() => moveField(f, 1)} aria-label={tx('Move down', 'Bajar')}>↓</button>
                        </span></td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{pick(f.labelEn, f.labelEs)} {f.isRequired && <span className="muted">*</span>}</div>
                          <div className="small muted">{tx(...(TYPE_LABELS[f.type] ?? [f.type, f.type]))}{f.isCustom ? ` · ${tx('custom', 'personalizado')}` : ''}</div>
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button className="btn small ghost" onClick={() => setEditing(f)}>{tx('Edit', 'Editar')}</button>
                          <button className="btn small ghost" onClick={() => toggle.mutate(f)}>{f.isActive ? tx('Hide', 'Ocultar') : tx('Show', 'Mostrar')}</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
      {editing && <FieldModal objectKey={objectKey} groups={groups} field={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {groupEditing && <GroupModal objectKey={objectKey} group={groupEditing === 'new' ? undefined : groupEditing} onClose={() => setGroupEditing(null)} />}
    </div>
  );
}
