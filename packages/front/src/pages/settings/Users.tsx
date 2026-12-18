import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import type { Locale, Role, User } from '../../types';
import { Avatar, ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';

function InviteLink({ link }: { link: string }) {
  const { tx } = useI18n();
  const toast = useToast();
  return (
    <div className="stack tight">
      <div className="alert ok">{tx('Invitation sent by email. You can also share this link with them directly. It works for 7 days.', 'Invitación enviada por correo. También puedes compartir este enlace directamente. Es válido durante 7 días.')}</div>
      <div className="row">
        <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} style={{ flex: 1 }} />
        <button className="btn" onClick={() => (navigator.clipboard?.writeText(link), toast(tx('Link copied', 'Enlace copiado')))}>{tx('Copy', 'Copiar')}</button>
      </div>
    </div>
  );
}

function InviteModal({ roles, onClose }: { roles: Role[]; onClose: () => void }) {
  const { tx, pick, locale } = useI18n();
  const qc = useQueryClient();
  const agentRole = roles.find((r) => r.key === 'agent') ?? roles[0];
  const [form, setForm] = useState({ email: '', firstName: '', lastName: '', phone: '', roleId: agentRole?.id ?? '', locale: locale as Locale });
  const m = useMutation({
    mutationFn: () => api.post<{ inviteLink: string }>('/users/invite', { ...form, lastName: form.lastName || undefined, phone: form.phone || undefined }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });
  const role = roles.find((r) => r.id === form.roleId);
  return (
    <Modal
      title={tx('Invite a user', 'Invitar a un usuario')}
      onClose={onClose}
      footer={
        m.isSuccess ? (
          <button className="btn primary" onClick={onClose}>{tx('Done', 'Hecho')}</button>
        ) : (
          <button className="btn primary" form="invite-form" disabled={m.isPending}>{tx('Send invitation', 'Enviar invitación')}</button>
        )
      }
    >
      {m.isSuccess ? (
        <InviteLink link={m.data.inviteLink} />
      ) : (
        <form id="invite-form" className="stack" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
          <div className="grid2">
            <Field label={tx('First name', 'Nombre')}><input className="input" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required autoFocus /></Field>
            <Field label={tx('Last name', 'Apellidos')}><input className="input" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
          </div>
          <Field label={tx('Email', 'Correo')}><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></Field>
          <div className="grid2">
            <Field label={tx('Phone', 'Teléfono')}><input className="input" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label={tx('Language', 'Idioma')}>
              <select className="input" value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value as Locale })}>
                <option value="es">Español</option>
                <option value="en">English</option>
              </select>
            </Field>
          </div>
          <Field label={tx('Role', 'Rol')} hint={role ? pick(role.descriptionEn, role.descriptionEs) : undefined}>
            <select className="input" value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
              {roles.map((r) => <option key={r.id} value={r.id}>{pick(r.nameEn, r.nameEs)}</option>)}
            </select>
          </Field>
          <ErrorAlert error={m.error} />
        </form>
      )}
    </Modal>
  );
}

function EditModal({ user, roles, onClose }: { user: User; roles: Role[]; onClose: () => void }) {
  const { tx, pick } = useI18n();
  const { me } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ firstName: user.firstName, lastName: user.lastName, phone: user.phone, locale: user.locale, roleId: user.roleId });
  const done = async (msg: string) => {
    await qc.invalidateQueries({ queryKey: ['users'] });
    toast(msg);
    onClose();
  };
  const save = useMutation({ mutationFn: () => api.patch(`/users/${user.id}`, form), onSuccess: () => done(tx('User saved', 'Usuario guardado')) });
  const action = useMutation({
    mutationFn: (path: string) => api.post<{ inviteLink?: string }>(`/users/${user.id}/${path}`),
    onSuccess: async (r, path) => {
      if (path === 'resend-invite' && r.inviteLink) return;
      await done(tx('Done', 'Hecho'));
    },
  });
  const self = me?.user.id === user.id;
  return (
    <Modal
      title={`${user.firstName} ${user.lastName}`.trim()}
      onClose={onClose}
      footer={<button className="btn primary" form="edit-user" disabled={save.isPending}>{tx('Save', 'Guardar')}</button>}
    >
      <form id="edit-user" className="stack" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <div className="grid2">
          <Field label={tx('First name', 'Nombre')}><input className="input" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></Field>
          <Field label={tx('Last name', 'Apellidos')}><input className="input" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
          <Field label={tx('Phone', 'Teléfono')}><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label={tx('Language', 'Idioma')}>
            <select className="input" value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value as Locale })}>
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
          </Field>
        </div>
        <Field label={tx('Role', 'Rol')} hint={form.roleId !== user.roleId ? tx('Changing the role signs this user out so the new permissions apply at once.', 'Cambiar el rol cierra la sesión de este usuario para aplicar los nuevos permisos al momento.') : undefined}>
          <select className="input" value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
            {roles.map((r) => <option key={r.id} value={r.id}>{pick(r.nameEn, r.nameEs)}</option>)}
          </select>
        </Field>
        <ErrorAlert error={save.error ?? action.error} />
        {action.data?.inviteLink && <InviteLink link={action.data.inviteLink} />}
        <div className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
          {user.status === 'invited' && <button type="button" className="btn small" onClick={() => action.mutate('resend-invite')}>{tx('Resend invitation', 'Reenviar invitación')}</button>}
          {user.totpEnabled && <button type="button" className="btn small" onClick={() => action.mutate('reset-two-factor')}>{tx('Reset two-step sign-in', 'Restablecer verificación en dos pasos')}</button>}
          <span className="spacer" />
          {!self && user.status !== 'deactivated' && (
            <button type="button" className="btn small danger" onClick={() => action.mutate('deactivate')}>{tx('Deactivate', 'Desactivar')}</button>
          )}
          {user.status === 'deactivated' && <button type="button" className="btn small" onClick={() => action.mutate('reactivate')}>{tx('Reactivate', 'Reactivar')}</button>}
        </div>
        {!self && user.status !== 'deactivated' && (
          <p className="small muted">{tx('Deactivating signs them out at once. Their records stay and can be reassigned.', 'Al desactivar se cierra su sesión al momento. Sus registros se mantienen y se pueden reasignar.')}</p>
        )}
      </form>
    </Modal>
  );
}

export function UsersPage() {
  const { tx, pick, formatDate } = useI18n();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<Role[]>('/roles') });
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  if (users.isLoading || roles.isLoading) return <Loading />;
  const roleName = (id: string) => {
    const r = roles.data?.find((x) => x.id === id);
    return r ? pick(r.nameEn, r.nameEs) : '';
  };
  const status = (u: User) =>
    u.status === 'active' ? <span className="badge ok">{tx('Active', 'Activo')}</span> : u.status === 'invited' ? <span className="badge warn">{tx('Invited', 'Invitado')}</span> : <span className="badge">{tx('Deactivated', 'Desactivado')}</span>;
  return (
    <div className="stack">
      <div className="row between">
        <div>
          <h2>{tx('Users', 'Usuarios')}</h2>
          <p className="muted">{tx('Everyone who can sign in, and their role.', 'Todas las personas que pueden entrar y su rol.')}</p>
        </div>
        <button className="btn primary" onClick={() => setInviting(true)}>{tx('Invite user', 'Invitar usuario')}</button>
      </div>
      <ErrorAlert error={users.error ?? roles.error} />
      <div className="card table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{tx('Name', 'Nombre')}</th>
              <th>{tx('Role', 'Rol')}</th>
              <th>{tx('Status', 'Estado')}</th>
              <th className="hide-mobile">{tx('Two-step', 'Dos pasos')}</th>
              <th className="hide-mobile">{tx('Last sign-in', 'Último acceso')}</th>
            </tr>
          </thead>
          <tbody>
            {(users.data ?? []).map((u) => (
              <tr key={u.id} className="clickable" onClick={() => setEditing(u)}>
                <td>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <Avatar name={`${u.firstName} ${u.lastName}`} color={u.avatarColor} src={u.avatarUrl} />
                    <div>
                      <div style={{ fontWeight: 600 }}>{u.firstName} {u.lastName}</div>
                      <div className="small muted">{u.email}</div>
                    </div>
                  </div>
                </td>
                <td>{roleName(u.roleId)}</td>
                <td>{status(u)}</td>
                <td className="hide-mobile">{u.totpEnabled ? '✓' : '—'}</td>
                <td className="hide-mobile small muted">{formatDate(u.lastLoginAt, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {inviting && roles.data && <InviteModal roles={roles.data} onClose={() => setInviting(false)} />}
      {editing && roles.data && <EditModal user={editing} roles={roles.data} onClose={() => setEditing(null)} />}
    </div>
  );
}
