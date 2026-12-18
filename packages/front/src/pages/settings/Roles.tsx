import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ACTIONS, FIELD_ACCESS, OBJECT_KEYS, PERMISSION_FLAGS, PUBLISH_MODES, SCOPES, SUPER_ADMIN_ROLE_KEY, VISIBILITY_MODES, type Action, type FieldAccess, type ObjectKey, type Scope } from '@realvilla/shared';
import { InfoIcon, MoreHorizontalIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ACTION_LABELS, FIELD_ACCESS_LABELS, FLAG_LABELS, OBJECT_LABELS, PUBLISH_LABELS, SCOPE_LABELS, VISIBILITY_LABELS } from '../../labels';
import type { Metadata, Role } from '../../types';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { SaveBar } from '@/components/save-bar';
import { SelectField } from '@/components/select-field';
import { SwitchRow } from '@/components/switch-row';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { SettingsHeader } from './Layout';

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
    <Modal title={tx('New role', 'Nuevo rol')} onClose={onClose} footer={<Button form="new-role" disabled={m.isPending}>{tx('Create', 'Crear')}</Button>}>
      <form id="new-role" className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Name in English', 'Nombre en inglés')}><Input value={nameEn} onChange={(e) => setNameEn(e.target.value)} required autoFocus /></Field>
          <Field label={tx('Name in Spanish', 'Nombre en español')}><Input value={nameEs} onChange={(e) => setNameEs(e.target.value)} required /></Field>
        </div>
        <Field label={tx('Start from', 'Partir de')} hint={tx('The new role copies these permissions. You can change them next.', 'El nuevo rol copia estos permisos. Después puedes cambiarlos.')}>
          <SelectField
            value={copyFromId}
            onChange={setCopy}
            emptyLabel={tx('No access (blank)', 'Sin acceso (en blanco)')}
            options={roles.filter((r) => r.key !== SUPER_ADMIN_ROLE_KEY).map((r) => ({ value: r.id, label: pick(r.nameEn, r.nameEs) }))}
          />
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
    <Card className="gap-0 py-0">
      <UnsavedChangesGuard dirty={dirty} />
      <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3>{pick(draft.nameEn, draft.nameEs)}</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {(role.userCount ?? 0) === 1 ? tx('1 person has this role.', '1 persona tiene este rol.') : tx(`${role.userCount ?? 0} people have this role.`, `${role.userCount ?? 0} personas tienen este rol.`)}
            </p>
          </div>
          {!role.isSystem && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={tx('More', 'Más')}><MoreHorizontalIcon /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                  <Trash2Icon />
                  {tx('Delete role', 'Eliminar rol')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {locked && (
          <Alert>
            <InfoIcon />
            <AlertDescription>{tx('The Super Admin can always do everything, so the agency can never lock itself out. Only the name and description can change.', 'El Super Admin siempre puede hacerlo todo, para que la agencia nunca se quede sin acceso. Solo se puede cambiar el nombre y la descripción.')}</AlertDescription>
          </Alert>
        )}
        <ErrorAlert error={remove.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Name in English', 'Nombre en inglés')}><Input value={draft.nameEn} onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })} /></Field>
          <Field label={tx('Name in Spanish', 'Nombre en español')}><Input value={draft.nameEs} onChange={(e) => setDraft({ ...draft, nameEs: e.target.value })} /></Field>
          <Field label={tx('Description in English', 'Descripción en inglés')}><Input value={draft.descriptionEn} onChange={(e) => setDraft({ ...draft, descriptionEn: e.target.value })} /></Field>
          <Field label={tx('Description in Spanish', 'Descripción en español')}><Input value={draft.descriptionEs} onChange={(e) => setDraft({ ...draft, descriptionEs: e.target.value })} /></Field>
        </div>
      </CardContent>
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="gap-0">
        <div className="border-b px-4 sm:px-5">
          <TabsList variant="line" className="max-w-full overflow-x-auto [scrollbar-width:none]">
            <TabsTrigger value="records">{tx('Records', 'Registros')}</TabsTrigger>
            <TabsTrigger value="fields">{tx('Field groups', 'Grupos de campos')}</TabsTrigger>
            <TabsTrigger value="other">{tx('Other permissions', 'Otros permisos')}</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="records" className="flex flex-col gap-3 pt-4 pb-2">
          <p className="px-4 text-xs text-muted-foreground sm:px-5">
            {tx('“Own” means records where this user is the responsible agent. “Own + assigned” also includes records shared with them or assigned to them.', '“Propios” son los registros donde este usuario es el agente responsable. “Propios + asignados” incluye además los compartidos con él o asignados a él.')}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="sticky left-0 z-10 bg-card pl-4 sm:pl-5" />
                {ACTIONS.map((a) => <TableHead key={a}>{tx(...ACTION_LABELS[a])}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {OBJECT_KEYS.map((o) => (
                <TableRow key={o} className="hover:bg-transparent">
                  <TableCell className="sticky left-0 z-10 bg-card pl-4 font-medium sm:pl-5">{tx(...OBJECT_LABELS[o])}</TableCell>
                  {ACTIONS.map((a) =>
                    APPLIES[o] && !APPLIES[o]!.includes(a) ? (
                      <TableCell key={a} className="text-muted-foreground">—</TableCell>
                    ) : (
                      <TableCell key={a}>
                        <SelectField
                          size="sm"
                          className="w-full min-w-24"
                          aria-label={`${tx(...OBJECT_LABELS[o])}: ${tx(...ACTION_LABELS[a])}`}
                          disabled={locked}
                          value={locked ? 'all' : draft.objects[o]?.[a] ?? 'none'}
                          onChange={(v) => setScope(o, a, v as Scope)}
                          options={SCOPES.map((sc) => ({ value: sc, label: tx(...SCOPE_LABELS[sc]) }))}
                        />
                      </TableCell>
                    ),
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>
        <TabsContent value="fields" className="flex flex-col gap-5 p-4 sm:p-5">
          <p className="text-xs text-muted-foreground">{tx('Field groups limit what this role sees inside a record it can open. Groups marked sensitive start hidden.', 'Los grupos de campos limitan lo que este rol ve dentro de un registro que puede abrir. Los grupos sensibles empiezan ocultos.')}</p>
          {objectsWithGroups.map((o) => (
            <div key={o} className="flex flex-col gap-1">
              <div className="text-sm font-semibold">{tx(...OBJECT_LABELS[o])}</div>
              <div className="divide-y rounded-lg border">
                {meta.fieldGroups.filter((g) => g.objectKey === o).map((g) => (
                  <div key={g.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      <span className="truncate">{pick(g.labelEn, g.labelEs)}</span>
                      {g.isSensitive && <Badge variant="destructive">{tx('Sensitive', 'Sensible')}</Badge>}
                    </span>
                    <SelectField
                      size="sm"
                      className="w-40 shrink-0"
                      aria-label={pick(g.labelEn, g.labelEs)}
                      disabled={locked}
                      value={groupAccess(o, g)}
                      onChange={(v) => setGroup(o, g.key, v as FieldAccess)}
                      options={FIELD_ACCESS.map((f) => ({ value: f, label: tx(...FIELD_ACCESS_LABELS[f]) }))}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </TabsContent>
        <TabsContent value="other" className="flex flex-col gap-5 p-4 sm:p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tx('Colleagues’ buyers and owners', 'Compradores y propietarios de compañeros')} hint={draft.colleagueVisibility ? tx(VISIBILITY_LABELS[draft.colleagueVisibility][2], VISIBILITY_LABELS[draft.colleagueVisibility][3]) : tx('Uses the agency setting.', 'Usa el ajuste de la agencia.')}>
              <SelectField
                disabled={locked}
                value={draft.colleagueVisibility ?? ''}
                onChange={(v) => setDraft({ ...draft, colleagueVisibility: (v || null) as Role['colleagueVisibility'] })}
                emptyLabel={tx('Agency default', 'Valor de la agencia')}
                options={VISIBILITY_MODES.map((v) => ({ value: v, label: tx(VISIBILITY_LABELS[v][0], VISIBILITY_LABELS[v][1]) }))}
              />
            </Field>
            <Field label={tx('Website publishing', 'Publicación en la web')}>
              <SelectField
                disabled={locked}
                value={draft.publishMode}
                onChange={(v) => setDraft({ ...draft, publishMode: v as Role['publishMode'] })}
                options={PUBLISH_MODES.map((p) => ({ value: p, label: tx(...PUBLISH_LABELS[p]) }))}
              />
            </Field>
          </div>
          <div className="divide-y rounded-lg border px-3">
            <SwitchRow
              disabled
              checked
              onChange={() => undefined}
              label={tx('Require two-step sign-in', 'Exigir verificación en dos pasos')}
              description={tx('Required for every role. People get a code by email when they sign in.', 'Obligatoria para todos los roles. Cada persona recibe un código por email al iniciar sesión.')}
            />
            <SwitchRow
              disabled={locked}
              checked={draft.isExternal}
              onChange={(v) => setDraft({ ...draft, isExternal: v })}
              label={tx('External person', 'Persona externa')}
              description={tx('Not shown in the agent lists, for example the financial advisor.', 'No aparece en las listas de agentes, por ejemplo el asesor financiero.')}
            />
          </div>
          <div className="flex flex-col gap-1">
            <div className="text-sm font-semibold">{tx('Admin permissions', 'Permisos de administración')}</div>
            <div className="divide-y rounded-lg border px-3">
              {PERMISSION_FLAGS.map((f) => (
                <SwitchRow
                  key={f}
                  disabled={locked}
                  checked={locked || draft.flags.includes(f)}
                  onChange={(on) => setDraft({ ...draft, flags: on ? [...draft.flags, f] : draft.flags.filter((x) => x !== f) })}
                  label={tx(...FLAG_LABELS[f])}
                />
              ))}
            </div>
          </div>
        </TabsContent>
      </Tabs>
      <SaveBar show={dirty} onDiscard={() => setDraft(role)} onSave={() => save.mutate()} pending={save.isPending} saveLabel={tx('Save changes', 'Guardar cambios')} error={save.error ? <ErrorAlert error={save.error} /> : null} />
      {confirmDelete && (
        <Modal
          title={tx('Delete this role?', '¿Eliminar este rol?')}
          onClose={() => setConfirmDelete(false)}
          footer={<Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>{tx('Delete', 'Eliminar')}</Button>}
        >
          <p>{tx(`“${pick(draft.nameEn, draft.nameEs)}” will be deleted. People with this role must get another one first.`, `«${pick(draft.nameEn, draft.nameEs)}» se eliminará. Las personas con este rol deben tener otro antes.`)}</p>
          <ErrorAlert error={remove.error} />
        </Modal>
      )}
    </Card>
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
    <div className="flex flex-col gap-4">
      <SettingsHeader
        title={tx('Roles and permissions', 'Roles y permisos')}
        description={tx('Each user has one role. Changes apply at once.', 'Cada usuario tiene un rol. Los cambios se aplican al momento.')}
        action={
          <Button onClick={() => setCreating(true)}>
            <PlusIcon />
            {tx('New role', 'Nuevo rol')}
          </Button>
        }
      />
      <ErrorAlert error={roles.error ?? meta.error} />
      <div className="2xl:hidden">
        <SelectField
          aria-label={tx('Role', 'Rol')}
          value={current?.id ?? ''}
          onChange={setSelected}
          options={list.map((r) => ({ value: r.id, label: `${pick(r.nameEn, r.nameEs)} · ${r.userCount ?? 0}` }))}
        />
      </div>
      <div className="grid items-start gap-4 2xl:grid-cols-[220px_minmax(0,1fr)]">
        <Card className="gap-0 p-1.5 max-2xl:hidden">
          {list.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelected(r.id)}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent',
                current?.id === r.id && 'bg-accent font-medium shadow-[inset_2px_0_0_var(--brand)]',
              )}
            >
              <span className="truncate">{pick(r.nameEn, r.nameEs)}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{r.userCount ?? 0}</span>
            </button>
          ))}
        </Card>
        <div className="min-w-0">
          {current && meta.data && <RoleEditor key={current.id} role={current} meta={meta.data} onDeleted={() => setSelected(null)} />}
        </div>
      </div>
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
