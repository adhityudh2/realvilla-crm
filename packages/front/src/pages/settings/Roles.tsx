import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ACTIONS, FIELD_ACCESS, OBJECT_KEYS, PERMISSION_FLAGS, PUBLISH_MODES, SCOPES, SUPER_ADMIN_ROLE_KEY, VISIBILITY_MODES, type Action, type FieldAccess, type ObjectKey, type Scope } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ACTION_LABELS, FIELD_ACCESS_LABELS, FLAG_LABELS, OBJECT_LABELS, PUBLISH_LABELS, SCOPE_LABELS, VISIBILITY_LABELS } from '../../labels';
import type { Metadata, Role } from '../../types';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { SaveBar } from '@/components/save-bar';

/** Which actions make sense for each object; the rest are shown as "—". */
const APPLIES: Partial<Record<ObjectKey, Action[]>> = {
  document: ['view', 'create', 'edit', 'delete', 'export'],
  event: ['view', 'create', 'edit', 'delete'],
  template: ['view', 'create', 'edit', 'delete'],
};

function NewRoleModal({ roles, onClose, onCreated }: { roles: Role[]; onClose: () => void; onCreated: (r: Role) => void }) {
  const { tx, pick } = useI18n();
  const [nameEn, setNameEn] = useState('');
  const [nameEs, setNameEs] = useState('');
  const [copyFromId, setCopy] = useState(roles.find((r) => r.key === 'agent')?.id ?? '');
  const m = useMutation({
    mutationFn: () => api.post<Role>('/roles', { nameEn, nameEs, copyFromId: copyFromId || undefined }),
    onSuccess: onCreated,
  });
  return (
    <Modal title={tx('New role', 'Nuevo rol')} onClose={onClose} footer={<button className="btn primary" form="new-role" disabled={m.isPending}>{tx('Create', 'Crear')}</button>}>
      <form id="new-role" className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <div className="grid2">
          <Field label={tx('Name in English', 'Nombre en inglés')}><input className="input" value={nameEn} onChange={(e) => setNameEn(e.target.value)} required autoFocus /></Field>
          <Field label={tx('Name in Spanish', 'Nombre en español')}><input className="input" value={nameEs} onChange={(e) => setNameEs(e.target.value)} required /></Field>
        </div>
        <Field label={tx('Start from', 'Partir de')} hint={tx('The new role copies these permissions. You can change them next.', 'El nuevo rol copia estos permisos. Después puedes cambiarlos.')}>
          <select className="input" value={copyFromId} onChange={(e) => setCopy(e.target.value)}>
            <option value="">{tx('No access (blank)', 'Sin acceso (en blanco)')}</option>
            {roles.filter((r) => r.key !== SUPER_ADMIN_ROLE_KEY).map((r) => <option key={r.id} value={r.id}>{pick(r.nameEn, r.nameEs)}</option>)}
          </select>
        </Field>
        <ErrorAlert error={m.error} />
      </form>
    </Modal>
  );
}

function RoleEditor({ role, meta, onDeleted }: { role: Role; meta: Metadata; onDeleted: () => void }) {
  const { tx, pick } = useI18n();
  const { refresh } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<Role>(role);
  const [tab, setTab] = useState<'records' | 'fields' | 'other'>('records');
  useEffect(() => setDraft(role), [role]);
  const locked = role.key === SUPER_ADMIN_ROLE_KEY;
  const dirty = JSON.stringify(draft) !== JSON.stringify(role);
  const save = useMutation({
    mutationFn: () =>
      api.patch<Role>(`/roles/${role.id}`, {
        nameEn: draft.nameEn,
        nameEs: draft.nameEs,
        descriptionEn: draft.descriptionEn,
        descriptionEs: draft.descriptionEs,
        ...(locked
          ? {}
          : {
              isExternal: draft.isExternal,
              requireTwoFactor: draft.requireTwoFactor,
              colleagueVisibility: draft.colleagueVisibility,
              publishMode: draft.publishMode,
              objects: draft.objects,
              fieldGroups: draft.fieldGroups,
              flags: draft.flags,
            }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['roles'] });
      await refresh();
      toast(tx('Role saved. It applies at once.', 'Rol guardado. Se aplica al momento.'));
    },
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.del(`/roles/${role.id}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['roles'] });
      onDeleted();
    },
  });
  const setScope = (o: ObjectKey, a: Action, s: Scope) => setDraft({ ...draft, objects: { ...draft.objects, [o]: { ...draft.objects[o], [a]: s } } });
  const setGroup = (o: ObjectKey, g: string, v: FieldAccess) =>
    setDraft({ ...draft, fieldGroups: { ...draft.fieldGroups, [o]: { ...(draft.fieldGroups[o] ?? {}), [g]: v } } });
  const groupAccess = (o: ObjectKey, g: { key: string; isSensitive: boolean }): FieldAccess =>
    locked ? 'edit' : (draft.fieldGroups[o]?.[g.key] ?? (g.isSensitive ? 'none' : 'edit'));
  const objectsWithGroups = OBJECT_KEYS.filter((o) => meta.fieldGroups.some((g) => g.objectKey === o));

  return (
    <div className="card">
      <UnsavedChangesGuard dirty={dirty} />
      <div className="card-pad stack">
        <div className="row between">
          <h2>{pick(draft.nameEn, draft.nameEs)}</h2>
          {!role.isSystem && (
            <button className="btn small ghost danger" onClick={() => setConfirmDelete(true)}>{tx('Delete role', 'Eliminar rol')}</button>
          )}
        </div>
        {locked && <div className="alert info">{tx('The Super Admin can always do everything, so the agency can never lock itself out. Only the name and description can change.', 'El Super Admin siempre puede hacerlo todo, para que la agencia nunca se quede sin acceso. Solo se puede cambiar el nombre y la descripción.')}</div>}
        <ErrorAlert error={remove.error} />
        <div className="grid2">
          <Field label={tx('Name in English', 'Nombre en inglés')}><input className="input" value={draft.nameEn} onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })} /></Field>
          <Field label={tx('Name in Spanish', 'Nombre en español')}><input className="input" value={draft.nameEs} onChange={(e) => setDraft({ ...draft, nameEs: e.target.value })} /></Field>
          <Field label={tx('Description in English', 'Descripción en inglés')}><input className="input" value={draft.descriptionEn} onChange={(e) => setDraft({ ...draft, descriptionEn: e.target.value })} /></Field>
          <Field label={tx('Description in Spanish', 'Descripción en español')}><input className="input" value={draft.descriptionEs} onChange={(e) => setDraft({ ...draft, descriptionEs: e.target.value })} /></Field>
        </div>
      </div>
      <div style={{ padding: '0 20px' }}>
        <div className="tabs">
          <button className={tab === 'records' ? 'active' : ''} onClick={() => setTab('records')}>{tx('Records', 'Registros')}</button>
          <button className={tab === 'fields' ? 'active' : ''} onClick={() => setTab('fields')}>{tx('Field groups', 'Grupos de campos')}</button>
          <button className={tab === 'other' ? 'active' : ''} onClick={() => setTab('other')}>{tx('Other permissions', 'Otros permisos')}</button>
        </div>
      </div>
      {tab === 'records' && (
        <div className="stack" style={{ paddingBottom: 16 }}>
          <p className="small muted" style={{ padding: '0 20px' }}>
            {tx('“Own” means records where this user is the responsible agent. “Own + assigned” also includes records shared with them or assigned to them.', '“Propios” son los registros donde este usuario es el agente responsable. “Propios + asignados” incluye además los compartidos con él o asignados a él.')}
          </p>
          <div className="table-wrap perm-grid">
            <table className="table">
              <thead>
                <tr>
                  <th />
                  {ACTIONS.map((a) => <th key={a}>{tx(...ACTION_LABELS[a])}</th>)}
                </tr>
              </thead>
              <tbody>
                {OBJECT_KEYS.map((o) => (
                  <tr key={o}>
                    <td>{tx(...OBJECT_LABELS[o])}</td>
                    {ACTIONS.map((a) =>
                      APPLIES[o] && !APPLIES[o]!.includes(a) ? (
                        <td key={a} className="muted">—</td>
                      ) : (
                        <td key={a}>
                          <select className="input compact" disabled={locked} value={locked ? 'all' : draft.objects[o]?.[a] ?? 'none'} onChange={(e) => setScope(o, a, e.target.value as Scope)}>
                            {SCOPES.map((s) => <option key={s} value={s}>{tx(...SCOPE_LABELS[s])}</option>)}
                          </select>
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {tab === 'fields' && (
        <div className="card-pad stack" style={{ paddingTop: 0 }}>
          <p className="small muted">{tx('Field groups limit what this role sees inside a record it can open. Groups marked sensitive start hidden.', 'Los grupos de campos limitan lo que este rol ve dentro de un registro que puede abrir. Los grupos sensibles empiezan ocultos.')}</p>
          {objectsWithGroups.map((o) => (
            <div key={o} className="stack tight">
              <h3>{tx(...OBJECT_LABELS[o])}</h3>
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    {meta.fieldGroups.filter((g) => g.objectKey === o).map((g) => (
                      <tr key={g.id}>
                        <td>{pick(g.labelEn, g.labelEs)} {g.isSensitive && <span className="badge danger">{tx('Sensitive', 'Sensible')}</span>}</td>
                        <td style={{ width: 170 }}>
                          <select className="input compact" disabled={locked} value={groupAccess(o, g)} onChange={(e) => setGroup(o, g.key, e.target.value as FieldAccess)}>
                            {FIELD_ACCESS.map((f) => <option key={f} value={f}>{tx(...FIELD_ACCESS_LABELS[f])}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
      {tab === 'other' && (
        <div className="card-pad stack" style={{ paddingTop: 0 }}>
          <div className="grid2">
            <Field label={tx('Colleagues’ buyers and owners', 'Compradores y propietarios de compañeros')} hint={draft.colleagueVisibility ? tx(VISIBILITY_LABELS[draft.colleagueVisibility][2], VISIBILITY_LABELS[draft.colleagueVisibility][3]) : tx('Uses the agency setting.', 'Usa el ajuste de la agencia.')}>
              <select className="input" disabled={locked} value={draft.colleagueVisibility ?? ''} onChange={(e) => setDraft({ ...draft, colleagueVisibility: (e.target.value || null) as Role['colleagueVisibility'] })}>
                <option value="">{tx('Agency default', 'Valor de la agencia')}</option>
                {VISIBILITY_MODES.map((v) => <option key={v} value={v}>{tx(VISIBILITY_LABELS[v][0], VISIBILITY_LABELS[v][1])}</option>)}
              </select>
            </Field>
            <Field label={tx('Website publishing', 'Publicación en la web')}>
              <select className="input" disabled={locked} value={draft.publishMode} onChange={(e) => setDraft({ ...draft, publishMode: e.target.value as Role['publishMode'] })}>
                {PUBLISH_MODES.map((p) => <option key={p} value={p}>{tx(...PUBLISH_LABELS[p])}</option>)}
              </select>
            </Field>
          </div>
          <label className="check"><input type="checkbox" disabled={locked} checked={draft.requireTwoFactor} onChange={(e) => setDraft({ ...draft, requireTwoFactor: e.target.checked })} />{tx('Require two-step sign-in', 'Exigir verificación en dos pasos')}</label>
          <label className="check"><input type="checkbox" disabled={locked} checked={draft.isExternal} onChange={(e) => setDraft({ ...draft, isExternal: e.target.checked })} />{tx('External person (not shown in the agent lists, e.g. the financial advisor)', 'Persona externa (no aparece en las listas de agentes, p. ej. el asesor financiero)')}</label>
          <div className="stack tight">
            <strong>{tx('Admin permissions', 'Permisos de administración')}</strong>
            {PERMISSION_FLAGS.map((f) => (
              <label key={f} className="check">
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={locked || draft.flags.includes(f)}
                  onChange={(e) => setDraft({ ...draft, flags: e.target.checked ? [...draft.flags, f] : draft.flags.filter((x) => x !== f) })}
                />
                {tx(...FLAG_LABELS[f])}
              </label>
            ))}
          </div>
        </div>
      )}
      <SaveBar show={dirty} onDiscard={() => setDraft(role)} onSave={() => save.mutate()} pending={save.isPending} saveLabel={tx('Save changes', 'Guardar cambios')} error={save.error ? <ErrorAlert error={save.error} /> : null} />
      {confirmDelete && (
        <Modal
          title={tx('Delete this role?', '¿Eliminar este rol?')}
          onClose={() => setConfirmDelete(false)}
          footer={<button className="btn danger solid" disabled={remove.isPending} onClick={() => remove.mutate()}>{tx('Delete', 'Eliminar')}</button>}
        >
          <p>{tx(`“${pick(draft.nameEn, draft.nameEs)}” will be deleted. People with this role must get another one first.`, `«${pick(draft.nameEn, draft.nameEs)}» se eliminará. Las personas con este rol deben tener otro antes.`)}</p>
          <ErrorAlert error={remove.error} />
        </Modal>
      )}
    </div>
  );
}

export function RolesPage() {
  const { tx, pick } = useI18n();
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<Role[]>('/roles') });
  const meta = useQuery({ queryKey: ['metadata'], queryFn: () => api.get<Metadata>('/metadata') });
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  if (roles.isLoading || meta.isLoading) return <Loading />;
  const list = roles.data ?? [];
  const current = list.find((r) => r.id === selected) ?? list[0];
  return (
    <div className="stack">
      <div className="row between">
        <div>
          <h2>{tx('Roles and permissions', 'Roles y permisos')}</h2>
          <p className="muted">{tx('Each user has one role. Changes apply at once.', 'Cada usuario tiene un rol. Los cambios se aplican al momento.')}</p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}>{tx('New role', 'Nuevo rol')}</button>
      </div>
      <ErrorAlert error={roles.error ?? meta.error} />
      <div className="row" style={{ gap: 6 }}>
        {list.map((r) => (
          <button key={r.id} className={`btn small ${current?.id === r.id ? 'primary' : ''}`} onClick={() => setSelected(r.id)}>
            {pick(r.nameEn, r.nameEs)} <span style={{ opacity: 0.6 }}>· {r.userCount ?? 0}</span>
          </button>
        ))}
      </div>
      {current && meta.data && <RoleEditor key={current.id} role={current} meta={meta.data} onDeleted={() => setSelected(null)} />}
      {creating && (
        <NewRoleModal
          roles={list}
          onClose={() => setCreating(false)}
          onCreated={async (r) => {
            await qc.invalidateQueries({ queryKey: ['roles'] });
            setSelected(r.id);
            setCreating(false);
          }}
        />
      )}
    </div>
  );
}
