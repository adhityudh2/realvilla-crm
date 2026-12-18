import { stageOptions, StatusIcon, statusOption } from '@/components/status-options';
import { UnsavedChangesGuard } from '../../components/unsaved-guard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEAL_CASCADE, STAGE_COLORS } from '@realvilla/shared';
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, EyeIcon, EyeOffIcon, MoreHorizontalIcon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import type { ListItem, Metadata, OptionList, Pipeline, Stage, Tag } from '../../types';
import { COLOR_LABELS } from '../../labels';
import { ErrorAlert, Field, Loading, Modal, STAGE_COLOR_HEX, useToast } from '../../ui';
import { SaveBar } from '@/components/save-bar';
import { SelectField } from '@/components/select-field';
import { SwitchRow } from '@/components/switch-row';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { SettingsHeader, SettingsSection } from './Layout';

export const useMetadata = () => useQuery({ queryKey: ['metadata'], queryFn: () => api.get<Metadata>('/metadata') });

const move = <T,>(arr: T[], i: number, d: number): T[] => {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
};

function MoveButtons({ onUp, onDown, first, last }: { onUp: () => void; onDown: () => void; first?: boolean; last?: boolean }) {
  const { tx } = useI18n();
  return (
    <div className="flex shrink-0 flex-col">
      <Button type="button" variant="ghost" size="icon-xs" disabled={first} onClick={onUp} aria-label={tx('Move up', 'Subir')}><ChevronUpIcon /></Button>
      <Button type="button" variant="ghost" size="icon-xs" disabled={last} onClick={onDown} aria-label={tx('Move down', 'Bajar')}><ChevronDownIcon /></Button>
    </div>
  );
}

const Swatch = ({ color, className }: { color: string; className?: string }) => (
  <span className={cn('inline-block size-3.5 shrink-0 rounded-full ring-1 ring-border ring-offset-1 ring-offset-card', className)} style={{ background: STAGE_COLOR_HEX[color] }} />
);

/** A colour from the brand's stage palette, picked from a small grid of swatches. */
function ColorPicker({ value, onChange, compact }: { value: string; onChange: (c: string) => void; compact?: boolean }) {
  const { tx } = useI18n();
  const name = (c: string) => (COLOR_LABELS[c] ? tx(COLOR_LABELS[c][0], COLOR_LABELS[c][1]) : c);
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size={compact ? 'icon-sm' : 'default'} className={compact ? '' : 'w-full justify-start'} aria-label={`${tx('Color', 'Color')}: ${name(value)}`}>
          <Swatch color={value} />
          {!compact && <span className="truncate">{name(value)}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="start">
        <div className="grid grid-cols-6 gap-1.5">
          {STAGE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              title={name(c)}
              aria-label={name(c)}
              onClick={() => (onChange(c), setOpen(false))}
              className="flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-popover transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              style={{ background: STAGE_COLOR_HEX[c] }}
            >
              {c === value && <CheckIcon className="size-3.5 text-white drop-shadow" />}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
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
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div>
        <div className="text-sm font-medium">{tx('When a deal reaches this stage, move', 'Al llegar una operación a esta etapa, mover')}</div>
        <p className="mt-0.5 text-xs text-muted-foreground">{tx('Records only move forward. One that is already further along stays where it is.', 'Los registros solo avanzan. Si uno ya está más adelante, se queda donde está.')}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {CASCADE_OBJECTS.map((o) => {
          const p = pipelines.find((x) => x.objectKey === o.key);
          return (
            <Field key={o.key} label={tx(`${o.en} to`, `${o.es} a`)}>
              <SelectField
                value={current[o.key] ?? ''}
                onChange={(v) => onChange({ ...current, [o.key]: v || undefined })}
                emptyLabel={tx("Don't change", 'No cambiar')}
                options={stageOptions((p?.stages ?? []).filter((x) => x.isActive || x.key === current[o.key]), pick)}
              />
            </Field>
          );
        })}
      </div>
      {stage.cascade != null && builtIn && (
        <div>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>{tx('Use the default rule', 'Usar la regla por defecto')}</Button>
        </div>
      )}
    </div>
  );
}

function StageModal({ stage, fields, pipelines, onSave, onClose }: { stage: Stage; fields: { name: string; label: string }[]; pipelines?: Pipeline[]; onSave: (s: Stage) => void; onClose: () => void }) {
  const { tx } = useI18n();
  const [s, setS] = useState(stage);
  return (
    <Modal title={tx('Stage', 'Etapa')} onClose={onClose} wide={!!pipelines} footer={<Button disabled={!s.labelEn.trim() || !s.labelEs.trim()} onClick={() => onSave(s)}>{tx('Apply', 'Aplicar')}</Button>}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Name in English', 'Nombre en inglés')}><Input value={s.labelEn} onChange={(e) => setS({ ...s, labelEn: e.target.value })} /></Field>
          <Field label={tx('Name in Spanish', 'Nombre en español')}><Input value={s.labelEs} onChange={(e) => setS({ ...s, labelEs: e.target.value })} /></Field>
          <Field label={tx('Color', 'Color')}><ColorPicker value={s.color} onChange={(color) => setS({ ...s, color })} /></Field>
          <Field label={tx('Type', 'Tipo')}>
            <SelectField
              value={s.kind}
              onChange={(v) => setS({ ...s, kind: v as Stage['kind'] })}
              options={[
                statusOption('open', tx('In progress', 'En curso')),
                statusOption('won', tx('Won / closed', 'Ganada / cerrada')),
                statusOption('lost', tx('Lost', 'Perdida')),
                statusOption('paused', tx('Paused', 'En pausa')),
              ]}
            />
          </Field>
        </div>
        <SwitchRow className="py-0" checked={s.requiresReason} onChange={(requiresReason) => setS({ ...s, requiresReason })} label={tx('Ask for a reason when a record moves here', 'Pedir un motivo al mover un registro aquí')} />
        {fields.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-sm font-medium">{tx('Fields that must be filled before moving here', 'Campos obligatorios antes de mover aquí')}</div>
            <ToggleGroup type="multiple" variant="outline" size="sm" className="flex-wrap justify-start" value={s.requiredFields} onValueChange={(requiredFields) => setS({ ...s, requiredFields })}>
              {fields.map((f) => <ToggleGroupItem key={f.name} value={f.name} className="px-2.5">{f.label}</ToggleGroupItem>)}
            </ToggleGroup>
          </div>
        )}
        {pipelines && <CascadeEditor stage={s} pipelines={pipelines} onChange={(cascade) => setS({ ...s, cascade })} />}
      </div>
    </Modal>
  );
}

const KIND_BADGE: Record<Stage['kind'], { en: string; es: string; variant: 'success' | 'destructive' | 'secondary' } | null> = {
  open: null,
  won: { en: 'Won', es: 'Ganada', variant: 'success' },
  lost: { en: 'Lost', es: 'Perdida', variant: 'destructive' },
  paused: { en: 'Paused', es: 'En pausa', variant: 'secondary' },
};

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
    mutationFn: () =>
      api.put(
        `/pipelines/${pipeline!.id}/stages`,
        stages.map(({ id, key, labelEn, labelEs, color, kind, requiresReason, requiredFields, requiredDocuments, cascade, isActive }) => ({
          id,
          key,
          labelEn,
          labelEs,
          color,
          kind,
          requiresReason,
          requiredFields,
          requiredDocuments,
          ...(pipeline!.objectKey === 'deal' ? { cascade: cascade ?? null } : {}),
          isActive,
        })),
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['metadata'] });
      toast(tx('Pipeline saved', 'Embudo guardado'));
    },
  });
  if (meta.isLoading || !pipeline) return <Loading />;
  const fields = meta.data!.fields.filter((f) => f.objectKey === pipeline.objectKey && f.isActive).map((f) => ({ name: f.name, label: pick(f.labelEn, f.labelEs) }));
  const dirty = JSON.stringify(stages) !== JSON.stringify(pipeline.stages);
  const addStage = () => {
    setStages([...stages, { labelEn: 'New stage', labelEs: 'Nueva etapa', color: 'gray', kind: 'open', requiresReason: false, requiredFields: [], requiredDocuments: [], isActive: true }]);
    setEditing(stages.length);
  };
  return (
    <div className="flex flex-col gap-4">
      <UnsavedChangesGuard dirty={dirty} />
      <SettingsHeader
        title={tx('Pipelines', 'Embudos')}
        description={tx('The stages each record goes through. Removing a stage hides it; records keep their history.', 'Las etapas por las que pasa cada registro. Quitar una etapa la oculta; los registros conservan su historial.')}
        action={
          <Button onClick={addStage}>
            <PlusIcon />
            {tx('Add stage', 'Añadir etapa')}
          </Button>
        }
      />
      <Tabs value={pipeline.id} onValueChange={setPipelineId} className="gap-0 border-b">
        <TabsList variant="line" className="max-w-full overflow-x-auto [scrollbar-width:none]">
          {meta.data!.pipelines.map((p) => <TabsTrigger key={p.id} value={p.id} disabled={dirty && p.id !== pipeline.id}>{pick(p.nameEn, p.nameEs)}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      <Card className="gap-0 divide-y py-0">
        {stages.map((s, i) => {
          const kind = KIND_BADGE[s.kind];
          const notes = [
            s.requiredFields.length > 0 && tx(`${s.requiredFields.length} required field(s)`, `${s.requiredFields.length} campo(s) obligatorio(s)`),
            s.requiresReason && tx('asks for a reason', 'pide motivo'),
            pipeline.objectKey === 'deal' && Object.values(effectiveCascade(s)).some(Boolean) && tx('moves linked records', 'mueve registros vinculados'),
            !s.isActive && tx('hidden', 'oculta'),
          ].filter(Boolean);
          return (
            <div key={s.id ?? `new-${i}`} className={cn('flex items-center gap-2 px-2 py-2 sm:px-3', !s.isActive && 'opacity-50')}>
              <MoveButtons first={i === 0} last={i === stages.length - 1} onUp={() => setStages(move(stages, i, -1))} onDown={() => setStages(move(stages, i, 1))} />
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setEditing(i)}>
                <StatusIcon value={s.key ?? s.kind} stage={s} />
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{pick(s.labelEn, s.labelEs)}</span>
                    {kind && <Badge variant={kind.variant}>{tx(kind.en, kind.es)}</Badge>}
                  </span>
                  {notes.length > 0 && <span className="block truncate text-xs text-muted-foreground">{notes.join(' · ')}</span>}
                </span>
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={tx('More', 'Más')}><MoreHorizontalIcon /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setEditing(i)}><PencilIcon />{tx('Edit', 'Editar')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setStages(stages.map((x, j) => (j === i ? { ...x, isActive: !x.isActive } : x)))}>
                    {s.isActive ? <EyeOffIcon /> : <EyeIcon />}
                    {s.isActive ? tx('Hide', 'Ocultar') : tx('Show', 'Mostrar')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        })}
      </Card>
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

function ItemsEditor<T extends ListItem | Tag>({ items, onChange, withColor, blank, addLabel }: { items: T[]; onChange: (items: T[]) => void; withColor?: boolean; blank: () => T; addLabel: string }) {
  const { tx } = useI18n();
  const set = (i: number, patch: Partial<T>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="flex flex-col">
      <div className="hidden items-center gap-2 border-b px-3 pb-2 text-xs font-medium text-muted-foreground sm:flex">
        <span className="w-6" />
        {withColor && <span className="w-8" />}
        <span className="flex-1">{tx('English', 'Inglés')}</span>
        <span className="flex-1">{tx('Spanish', 'Español')}</span>
        <span className="w-8" />
      </div>
      <div className="divide-y">
        {items.map((it, i) => (
          <div key={it.id ?? `new-${i}`} className={cn('flex items-center gap-2 px-1 py-2 sm:px-3', !it.isActive && 'opacity-50')}>
            <MoveButtons first={i === 0} last={i === items.length - 1} onUp={() => onChange(move(items, i, -1))} onDown={() => onChange(move(items, i, 1))} />
            {withColor && <ColorPicker compact value={(it as Tag).color} onChange={(color) => set(i, { color } as unknown as Partial<T>)} />}
            <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
              <Input className={cn('h-8', !it.isActive && 'line-through')} value={it.labelEn} placeholder={tx('English', 'Inglés')} onChange={(e) => set(i, { labelEn: e.target.value } as Partial<T>)} aria-label={tx('English', 'Inglés')} />
              <Input className={cn('h-8', !it.isActive && 'line-through')} value={it.labelEs} placeholder={tx('Spanish', 'Español')} onChange={(e) => set(i, { labelEs: e.target.value } as Partial<T>)} aria-label={tx('Spanish', 'Español')} />
            </div>
            {it.id ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => set(i, { isActive: !it.isActive } as Partial<T>)}
                aria-label={it.isActive ? tx('Hide', 'Ocultar') : tx('Show', 'Mostrar')}
                title={it.isActive ? tx('Hide', 'Ocultar') : tx('Show', 'Mostrar')}
              >
                {it.isActive ? <EyeOffIcon /> : <EyeIcon />}
              </Button>
            ) : (
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label={tx('Remove', 'Quitar')} title={tx('Remove', 'Quitar')}>
                <XIcon />
              </Button>
            )}
          </div>
        ))}
      </div>
      <div className="border-t px-1 pt-3 sm:px-3">
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, blank()])}>
          <PlusIcon />
          {addLabel}
        </Button>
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
  const [confirmDelete, setConfirmDelete] = useState(false);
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
      setConfirmDelete(false);
      await refresh();
      toast(tx('List deleted', 'Lista eliminada'));
    },
  });
  if (meta.isLoading || !list) return <Loading />;
  const dirty = JSON.stringify(items) !== JSON.stringify(list.items);
  const missing = items.some((i) => !i.labelEn || !i.labelEs);
  return (
    <div className="flex flex-col gap-4">
      <UnsavedChangesGuard dirty={dirty} />
      <SettingsHeader
        title={tx('Lists', 'Listas')}
        description={tx('The choices people pick from, such as property types or lead sources. Hidden values stay on old records.', 'Las opciones para elegir, como tipos de inmueble u orígenes de lead. Los valores ocultos se mantienen en los registros antiguos.')}
        action={
          <Button onClick={() => setCreating(true)}>
            <PlusIcon />
            {tx('New list', 'Nueva lista')}
          </Button>
        }
      />
      <SettingsSection
        title={pick(list.labelEn, list.labelEs)}
        description={list.isSystem ? tx('Built-in list: you can change its values, not delete it.', 'Lista predefinida: puedes cambiar sus valores, no eliminarla.') : undefined}
        className="px-0 sm:px-0"
        action={
          <div className="flex items-center gap-1">
            <SelectField
              size="sm"
              className="w-48 sm:w-64"
              aria-label={tx('List', 'Lista')}
              value={list.id}
              disabled={dirty}
              onChange={setListId}
              options={meta.data!.lists.map((l) => ({ value: l.id, label: pick(l.labelEn, l.labelEs) }))}
            />
            {!list.isSystem && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={tx('More', 'Más')}><MoreHorizontalIcon /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                    <Trash2Icon />
                    {tx('Delete list', 'Eliminar lista')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        }
      >
        <ItemsEditor items={items} onChange={setItems} addLabel={tx('Add value', 'Añadir valor')} blank={() => ({ labelEn: '', labelEs: '', isActive: true })} />
      </SettingsSection>
      <SaveBar
        show={dirty}
        onDiscard={() => setItems(list.items)}
        onSave={() => save.mutate()}
        pending={save.isPending}
        disabled={missing}
        note={missing ? tx('Every item needs a name in both languages.', 'Cada elemento necesita nombre en los dos idiomas.') : null}
        saveLabel={tx('Save list', 'Guardar lista')}
        error={save.error ? <ErrorAlert error={save.error} /> : null}
      />
      {creating && (
        <Modal title={tx('New list', 'Nueva lista')} onClose={() => setCreating(false)} footer={<Button form="new-list" disabled={create.isPending}>{tx('Create', 'Crear')}</Button>}>
          <form id="new-list" className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), create.mutate())}>
            <Field label={tx('Name in English', 'Nombre en inglés')}><Input value={names.labelEn} onChange={(e) => setNames({ ...names, labelEn: e.target.value })} required autoFocus /></Field>
            <Field label={tx('Name in Spanish', 'Nombre en español')}><Input value={names.labelEs} onChange={(e) => setNames({ ...names, labelEs: e.target.value })} required /></Field>
            <ErrorAlert error={create.error} />
          </form>
        </Modal>
      )}
      {confirmDelete && (
        <Modal
          title={tx('Delete this list?', '¿Eliminar esta lista?')}
          onClose={() => setConfirmDelete(false)}
          footer={<Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>{tx('Delete', 'Eliminar')}</Button>}
        >
          <p className="text-sm">{tx(`“${pick(list.labelEn, list.labelEs)}” and its values will be deleted. Fields that use it must use another list first.`, `«${pick(list.labelEn, list.labelEs)}» y sus valores se eliminarán. Los campos que la usan deben usar otra lista antes.`)}</p>
          <ErrorAlert error={remove.error} />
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
  const missing = tags.some((i) => !i.labelEn || !i.labelEs);
  return (
    <div className="flex flex-col gap-4">
      <UnsavedChangesGuard dirty={dirty} />
      <SettingsHeader title={tx('Tags', 'Etiquetas')} description={tx('Labels any record can carry, such as VIP or Investor.', 'Etiquetas que cualquier registro puede llevar, como VIP o Inversor.')} />
      <Card className="py-3">
        <ItemsEditor items={tags} onChange={setTags} withColor addLabel={tx('Add tag', 'Añadir etiqueta')} blank={() => ({ labelEn: '', labelEs: '', color: 'gray', isActive: true })} />
      </Card>
      <SaveBar
        show={dirty}
        onDiscard={() => setTags(meta.data!.tags)}
        onSave={() => save.mutate()}
        pending={save.isPending}
        disabled={missing}
        note={missing ? tx('Every tag needs a name in both languages.', 'Cada etiqueta necesita nombre en los dos idiomas.') : null}
        saveLabel={tx('Save tags', 'Guardar etiquetas')}
        error={save.error ? <ErrorAlert error={save.error} /> : null}
      />
    </div>
  );
}
