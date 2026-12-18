import { LANGUAGE_OPTIONS } from '@/components/list-options';
import { StatusIcon } from '@/components/status-options';
import { ariaSort, SortButton, useSort } from '@/components/sort';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import type { Locale, Role, User } from '../../types';
import { Avatar, ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { CheckIcon, CopyIcon, MinusIcon, UserPlusIcon } from 'lucide-react';
import { SelectField } from '../../components/select-field';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { SettingsHeader } from './Layout';

function InviteLink({ link }: { link: string }) {
  const { tx } = useI18n();
  const toast = useToast();
  return (
    <div className="flex flex-col gap-2">
      <Alert>
        <CheckIcon />
        <AlertDescription>{tx('Invitation sent by email. You can also share this link with them directly. It works for 7 days.', 'Invitación enviada por correo. También puedes compartir este enlace directamente. Es válido durante 7 días.')}</AlertDescription>
      </Alert>
      <div className="flex gap-2">
        <Input readOnly value={link} onFocus={(e) => e.target.select()} className="flex-1" />
        <Button type="button" variant="outline" onClick={() => (navigator.clipboard?.writeText(link), toast(tx('Link copied', 'Enlace copiado')))}>
          <CopyIcon />
          {tx('Copy', 'Copiar')}
        </Button>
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
          <Button onClick={onClose}>{tx('Done', 'Hecho')}</Button>
        ) : (
          <Button form="invite-form" disabled={m.isPending}>{tx('Send invitation', 'Enviar invitación')}</Button>
        )
      }
    >
      {m.isSuccess ? (
        <InviteLink link={m.data.inviteLink} />
      ) : (
        <form id="invite-form" className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tx('First name', 'Nombre')}><Input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required autoFocus /></Field>
            <Field label={tx('Last name', 'Apellidos')}><Input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
          </div>
          <Field label={tx('Email', 'Correo')}><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tx('Phone', 'Teléfono')}><Input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label={tx('Language', 'Idioma')}>
              <SelectField value={form.locale} onChange={(v) => setForm({ ...form, locale: v as Locale })} options={LANGUAGE_OPTIONS} />
            </Field>
          </div>
          <Field label={tx('Role', 'Rol')} hint={role ? pick(role.descriptionEn, role.descriptionEs) : undefined}>
            <SelectField value={form.roleId} onChange={(roleId) => setForm({ ...form, roleId })} options={roles.map((r) => ({ value: r.id, label: pick(r.nameEn, r.nameEs) }))} />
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
  const [confirm, setConfirm] = useState(false);
  return (
    <Modal
      title={`${user.firstName} ${user.lastName}`.trim()}
      onClose={onClose}
      footer={<Button form="edit-user" disabled={save.isPending}>{tx('Save', 'Guardar')}</Button>}
    >
      <form id="edit-user" className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('First name', 'Nombre')}><Input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></Field>
          <Field label={tx('Last name', 'Apellidos')}><Input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
          <Field label={tx('Phone', 'Teléfono')}><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label={tx('Language', 'Idioma')}>
            <SelectField value={form.locale} onChange={(v) => setForm({ ...form, locale: v as Locale })} options={LANGUAGE_OPTIONS} />
          </Field>
        </div>
        <Field label={tx('Role', 'Rol')} hint={form.roleId !== user.roleId ? tx('Changing the role signs this user out so the new permissions apply at once.', 'Cambiar el rol cierra la sesión de este usuario para aplicar los nuevos permisos al momento.') : undefined}>
          <SelectField value={form.roleId} onChange={(roleId) => setForm({ ...form, roleId })} options={roles.map((r) => ({ value: r.id, label: pick(r.nameEn, r.nameEs) }))} />
        </Field>
        <ErrorAlert error={save.error ?? action.error} />
        {action.data?.inviteLink && <InviteLink link={action.data.inviteLink} />}
        {(user.status === 'invited' || user.totpEnabled || user.status === 'deactivated') && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            {user.status === 'invited' && <Button type="button" variant="outline" size="sm" disabled={action.isPending} onClick={() => action.mutate('resend-invite')}>{tx('Resend invitation', 'Reenviar invitación')}</Button>}
            {user.totpEnabled && <Button type="button" variant="outline" size="sm" disabled={action.isPending} onClick={() => action.mutate('reset-two-factor')}>{tx('Reset two-step sign-in', 'Restablecer verificación en dos pasos')}</Button>}
            {user.status === 'deactivated' && <Button type="button" variant="outline" size="sm" disabled={action.isPending} onClick={() => action.mutate('reactivate')}>{tx('Reactivate', 'Reactivar')}</Button>}
          </div>
        )}
        {!self && user.status !== 'deactivated' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 p-3">
            <p className="max-w-sm text-sm text-muted-foreground">{tx('Deactivating signs them out at once. Their records stay and can be reassigned.', 'Al desactivar se cierra su sesión al momento. Sus registros se mantienen y se pueden reasignar.')}</p>
            {confirm ? (
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm(false)}>{tx('Cancel', 'Cancelar')}</Button>
                <Button type="button" variant="destructive" size="sm" disabled={action.isPending} onClick={() => action.mutate('deactivate')}>{tx('Yes, deactivate', 'Sí, desactivar')}</Button>
              </div>
            ) : (
              <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setConfirm(true)}>{tx('Deactivate', 'Desactivar')}</Button>
            )}
          </div>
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
  const { sorted, sort, onSort } = useSort(users.data ?? [], {
    name: (u) => `${u.firstName} ${u.lastName}`,
    role: (u) => {
      const r = roles.data?.find((x) => x.id === u.roleId);
      return r ? pick(r.nameEn, r.nameEs) : '';
    },
    status: (u) => u.status,
    twoStep: (u) => u.totpEnabled,
    login: (u) => u.lastLoginAt,
  });
  if (users.isLoading || roles.isLoading) return <Loading />;
  const roleName = (id: string) => {
    const r = roles.data?.find((x) => x.id === id);
    return r ? pick(r.nameEn, r.nameEs) : '';
  };
  const status = (u: User) =>
    u.status === 'active' ? <Badge variant="success"><StatusIcon value="active" />{tx('Active', 'Activo')}</Badge> : u.status === 'invited' ? <Badge variant="warning"><StatusIcon value="invited" />{tx('Invited', 'Invitado')}</Badge> : <Badge variant="secondary"><StatusIcon value="deactivated" />{tx('Deactivated', 'Desactivado')}</Badge>;
  return (
    <div className="flex flex-col gap-4">
      <SettingsHeader
        title={tx('Users', 'Usuarios')}
        description={tx('Everyone who can sign in, and their role.', 'Todas las personas que pueden entrar y su rol.')}
        action={
          <Button onClick={() => setInviting(true)}>
            <UserPlusIcon />
            {tx('Invite user', 'Invitar usuario')}
          </Button>
        }
      />
      <ErrorAlert error={users.error ?? roles.error} />
      <Card className="gap-0 overflow-hidden py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4" aria-sort={ariaSort(sort, 'name')}><SortButton label={tx('Name', 'Nombre')} sortKey="name" sort={sort} onSort={onSort} /></TableHead>
              <TableHead aria-sort={ariaSort(sort, 'role')}><SortButton label={tx('Role', 'Rol')} sortKey="role" sort={sort} onSort={onSort} /></TableHead>
              <TableHead aria-sort={ariaSort(sort, 'status')}><SortButton label={tx('Status', 'Estado')} sortKey="status" sort={sort} onSort={onSort} /></TableHead>
              <TableHead className="max-md:hidden" aria-sort={ariaSort(sort, 'twoStep')}><SortButton label={tx('Two-step', 'Dos pasos')} sortKey="twoStep" sort={sort} onSort={onSort} /></TableHead>
              <TableHead className="pr-4 max-md:hidden" aria-sort={ariaSort(sort, 'login')}><SortButton label={tx('Last sign-in', 'Último acceso')} sortKey="login" sort={sort} onSort={onSort} /></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((u) => (
              <TableRow key={u.id} className="cursor-pointer" onClick={() => setEditing(u)}>
                <TableCell className="pl-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={`${u.firstName} ${u.lastName}`} color={u.avatarColor} src={u.avatarUrl} />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{u.firstName} {u.lastName}</div>
                      <div className="truncate text-xs text-muted-foreground">{u.email}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell>{roleName(u.roleId)}</TableCell>
                <TableCell>{status(u)}</TableCell>
                <TableCell className="max-md:hidden">
                  {u.totpEnabled ? <CheckIcon className="size-4 text-[var(--success)]" aria-label={tx('On', 'Activada')} /> : <MinusIcon className="size-4 text-muted-foreground" aria-label={tx('Off', 'Desactivada')} />}
                </TableCell>
                <TableCell className="pr-4 text-xs text-muted-foreground max-md:hidden">{u.lastLoginAt ? formatDate(u.lastLoginAt, true) : tx('Never', 'Nunca')}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {inviting && roles.data && <InviteModal roles={roles.data} onClose={() => setInviting(false)} />}
      {editing && roles.data && <EditModal user={editing} roles={roles.data} onClose={() => setEditing(null)} />}
    </div>
  );
}
