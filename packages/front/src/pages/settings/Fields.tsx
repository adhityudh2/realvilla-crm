import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CUSTOM_FIELD_TYPES, OBJECT_KEYS, type ObjectKey } from '@realvilla/shared';
import { useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { OBJECT_LABELS } from '../../labels';
import type { FieldGroup, FieldMeta } from '../../types';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { useMetadata } from './Customize';
import { SelectField } from '@/components/select-field';
import { SwitchRow } from '@/components/switch-row';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ChevronDownIcon, ChevronUpIcon, EyeIcon, EyeOffIcon, FolderPlusIcon, MoreHorizontalIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SettingsHeader, SettingsSection } from './Layout';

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
      footer={<Button form="field-form" disabled={m.isPending || (needsList && (!field || field.isCustom) && !form.listKey)}>{tx('Save', 'Guardar')}</Button>}
    >
      <form id="field-form" className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Name in English', 'Nombre en inglés')}><Input value={form.labelEn} onChange={(e) => setForm({ ...form, labelEn: e.target.value })} required autoFocus /></Field>
          <Field label={tx('Name in Spanish', 'Nombre en español')}><Input value={form.labelEs} onChange={(e) => setForm({ ...form, labelEs: e.target.value })} required /></Field>
          <Field label={tx('Help text in English', 'Ayuda en inglés')}><Input value={form.descriptionEn} onChange={(e) => setForm({ ...form, descriptionEn: e.target.value })} /></Field>
          <Field label={tx('Help text in Spanish', 'Ayuda en español')}><Input value={form.descriptionEs} onChange={(e) => setForm({ ...form, descriptionEs: e.target.value })} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Type', 'Tipo')} hint={field ? tx('The type cannot change after the field is created.', 'El tipo no se puede cambiar tras crear el campo.') : undefined}>
            <SelectField value={form.type} disabled={!!field} onChange={(type) => setForm({ ...form, type })} options={(field ? [field.type] : CUSTOM_FIELD_TYPES).map((t) => ({ value: t, label: tx(...(TYPE_LABELS[t] ?? [t, t])) }))} />
          </Field>
          <Field label={tx('Group', 'Grupo')}>
            <SelectField value={form.fieldGroupKey} disabled={!!field && !field.isCustom} onChange={(fieldGroupKey) => setForm({ ...form, fieldGroupKey })} options={groups.map((g) => ({ value: g.key, label: pick(g.labelEn, g.labelEs) }))} />
          </Field>
        </div>
        {needsList && (!field || field.isCustom) && (
          <Field label={tx('Options come from', 'Las opciones vienen de')}>
            <SelectField value={form.listKey} onChange={(listKey) => setForm({ ...form, listKey })} placeholder={tx('Choose a list', 'Elige una lista')} options={(meta.data?.lists ?? []).map((l) => ({ value: l.key, label: pick(l.labelEn, l.labelEs) }))} />
          </Field>
        )}
        {field && !field.isCustom && <p className="text-xs text-muted-foreground">{tx('This is a built-in field: you can rename or hide it, but not move it.', 'Es un campo predefinido: puedes renombrarlo u ocultarlo, pero no moverlo.')}</p>}
        <SwitchRow className="py-0" checked={form.isRequired} disabled={!!field && !field.isCustom} onChange={(isRequired) => setForm({ ...form, isRequired })} label={tx('Required', 'Obligatorio')} />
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
    <Modal title={group ? tx('Edit group', 'Editar grupo') : tx('New group', 'Nuevo grupo')} onClose={onClose} footer={<Button form="group-form" disabled={m.isPending}>{tx('Save', 'Guardar')}</Button>}>
      <form id="group-form" className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <Field label={tx('Name in English', 'Nombre en inglés')}><Input value={form.labelEn} onChange={(e) => setForm({ ...form, labelEn: e.target.value })} required autoFocus /></Field>
        <Field label={tx('Name in Spanish', 'Nombre en español')}><Input value={form.labelEs} onChange={(e) => setForm({ ...form, labelEs: e.target.value })} required /></Field>
        <SwitchRow className="py-0" checked={form.isSensitive} onChange={(isSensitive) => setForm({ ...form, isSensitive })} label={tx('Sensitive', 'Sensible')} description={tx('Hidden from roles until you allow it.', 'Oculto a los roles hasta que lo permitas.')} />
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
    <div className="flex flex-col gap-4">
      <SettingsHeader
        title={tx('Fields', 'Campos')}
        description={tx('The information each record holds. Add your own fields and groups; hidden fields keep their data.', 'La información de cada registro. Añade tus propios campos y grupos; los campos ocultos conservan sus datos.')}
        action={
          <>
            <Button onClick={() => setEditing('new')}>
              <PlusIcon />
              {tx('New field', 'Nuevo campo')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label={tx('More', 'Más')}><MoreHorizontalIcon /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setGroupEditing('new')}>
                  <FolderPlusIcon />
                  {tx('New group', 'Nuevo grupo')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      <Tabs value={objectKey} onValueChange={(v) => setObjectKey(v as ObjectKey)} className="gap-0 border-b">
        <TabsList variant="line" className="max-w-full overflow-x-auto [scrollbar-width:none]">
          {objects.map((o) => <TabsTrigger key={o} value={o}>{tx(...OBJECT_LABELS[o])}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      {groups.map((g) => {
        const inGroup = fields.filter((f) => f.fieldGroupKey === g.key);
        return (
          <SettingsSection
            key={g.id}
            title={pick(g.labelEn, g.labelEs)}
            description={g.isSensitive ? <Badge variant="destructive">{tx('Sensitive', 'Sensible')}</Badge> : undefined}
            className="gap-0 px-0 py-0 sm:px-0"
            action={
              <Button variant="ghost" size="sm" onClick={() => setGroupEditing(g)}>
                <PencilIcon />
                {tx('Edit group', 'Editar grupo')}
              </Button>
            }
          >
            {inGroup.length === 0 ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-muted-foreground sm:px-5">
                {tx('No fields yet', 'Aún no hay campos')}
                <Button variant="outline" size="sm" onClick={() => setEditing('new')}><PlusIcon />{tx('Add a field', 'Añadir un campo')}</Button>
              </div>
            ) : (
              <div className="divide-y">
                {inGroup.map((f, i) => (
                  <div key={f.id} className={cn('flex items-center gap-2 px-2 py-2 sm:px-3', !f.isActive && 'opacity-50')}>
                    <div className="flex shrink-0 flex-col">
                      <Button variant="ghost" size="icon-xs" disabled={i === 0 || reorder.isPending} onClick={() => moveField(f, -1)} aria-label={tx('Move up', 'Subir')}><ChevronUpIcon /></Button>
                      <Button variant="ghost" size="icon-xs" disabled={i === inGroup.length - 1 || reorder.isPending} onClick={() => moveField(f, 1)} aria-label={tx('Move down', 'Bajar')}><ChevronDownIcon /></Button>
                    </div>
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(f)}>
                      <div className="truncate text-sm font-medium">
                        {pick(f.labelEn, f.labelEs)} {f.isRequired && <span className="text-muted-foreground">*</span>}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {tx(...(TYPE_LABELS[f.type] ?? [f.type, f.type]))}
                        {f.isCustom ? ` · ${tx('custom', 'personalizado')}` : ''}
                        {!f.isActive ? ` · ${tx('hidden', 'oculto')}` : ''}
                      </div>
                    </button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={tx('More', 'Más')}><MoreHorizontalIcon /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(f)}><PencilIcon />{tx('Edit', 'Editar')}</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => toggle.mutate(f)}>
                          {f.isActive ? <EyeOffIcon /> : <EyeIcon />}
                          {f.isActive ? tx('Hide', 'Ocultar') : tx('Show', 'Mostrar')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ))}
              </div>
            )}
          </SettingsSection>
        );
      })}
      {editing && <FieldModal objectKey={objectKey} groups={groups} field={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {groupEditing && <GroupModal objectKey={objectKey} group={groupEditing === 'new' ? undefined : groupEditing} onClose={() => setGroupEditing(null)} />}
    </div>
  );
}
