import { municipalityName } from '@realvilla/shared';
import { useQuery } from '@tanstack/react-query';
import { BriefcaseBusinessIcon, CheckIcon, HouseIcon, PlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { api } from '../api';
import { formatMoney, useI18n } from '../i18n';
import { useDirectory, useImageSources, useLabels } from '../pages/properties/shared';
import type { DirectoryUser } from '../pages/properties/shared';
import { OptionRow, PickerTrigger, SelectField, OptionLead, type Option } from './select-field';

export type RecordObject = 'property' | 'buyer' | 'owner' | 'deal';

/** A record chosen in a picker: its id and the name to show for it, with its picture where it has one. */
export interface PickResult {
  id: string;
  name: string;
  description?: string;
  reference?: string;
  responsibleUserId?: string | null;
  municipality?: string | null;
  image?: string | null;
  /** The whole row the search returned. */
  row?: Record<string, unknown>;
}

const URL_OF: Record<RecordObject, string> = { property: '/properties', deal: '/deals', buyer: '/contacts/buyers', owner: '/contacts/owners' };

const PALETTE = ['#8a7a55', '#4f7a6b', '#6b5b95', '#b5651d', '#3f6e9c', '#9c3f5a', '#5f7f3a', '#7a4f3f'];
/** The same colour for the same name, so a person's initials always look alike. */
export const colorFor = (s: string) => PALETTE[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length]!;

/** Turns a search row into what a picker shows. */
function useRecordFormatting(object: RecordObject) {
  const { pick, locale } = useI18n();
  const labels = useLabels();
  const img = useImageSources();
  const toResult = (r: Record<string, unknown>): PickResult & { option: Option } => {
    const id = String(r.id);
    if (object === 'property') {
      const title = pick(r.titleEn as string, r.titleEs as string);
      const name = [r.reference, title].filter(Boolean).join(' · ');
      const description = [
        r.price != null ? formatMoney(Number(r.price), locale) : '',
        labels.item('property_types', r.propertyType as string),
        municipalityName(labels.item('municipalities', r.municipality as string)),
      ]
        .filter(Boolean)
        .join(' · ');
      const images = img(r.cover as never, 160);
      const image = images[0] ?? null;
      return { id, name, description, image, row: r, option: { value: id, label: name, description, ...(image ? { image, images } : { icon: <HouseIcon /> }) } };
    }
    if (object === 'deal') {
      const name = String(r.title ?? '');
      const description = [r.buyerName, (r.property as { reference?: string } | null)?.reference].filter(Boolean).join(' · ');
      return { id, name, description, row: r, option: { value: id, label: name, description, icon: <BriefcaseBusinessIcon /> } };
    }
    const name = String(r.name || `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim());
    const description = [r.phone, r.email].filter(Boolean).join(' · ');
    return { id, name, description, row: r, option: { value: id, label: name, description, avatar: { name, color: colorFor(name) } } };
  };

  // Calendar and task responses contain lightweight labels instead of the original search rows.
  const optionFor = (record: PickResult): Option => {
    if (record.row) return toResult(record.row).option;
    const { id: value, name, description, reference, image, municipality } = record;
    const base = { value, label: name, description };
    if (object === 'buyer' || object === 'owner') return { ...base, avatar: { name, color: colorFor(name), src: image } };
    if (object === 'deal') return { ...base, icon: <BriefcaseBusinessIcon /> };
    return {
      ...base,
      label: reference && !name.startsWith(reference) ? `${reference} · ${name}` : name,
      description: description || municipalityName(labels.item('municipalities', municipality)),
      ...(image ? { image } : { icon: <HouseIcon /> }),
    };
  };
  return { toResult, optionFor };
}

/** The first records straight away, then the matches as the search is typed. */
function useRecordSearch(object: RecordObject, q: string, enabled: boolean, extra?: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ['pick', object, term, extra ?? ''],
    queryFn: () => api.get<{ items: Record<string, unknown>[] }>(`${URL_OF[object]}?pageSize=8${term ? `&q=${encodeURIComponent(term)}` : ''}${extra ? `&${extra}` : ''}`),
    enabled,
    staleTime: 15_000,
    placeholderData: (prev, query) => query?.queryKey[1] === object && query.queryKey[3] === (extra ?? '') ? prev : undefined,
  });
}

const HINT: Record<RecordObject, [string, string]> = {
  property: ['Search by reference, title or town', 'Busca por referencia, título o municipio'],
  buyer: ['Search buyers by name, phone or email', 'Busca compradores por nombre, teléfono o email'],
  owner: ['Search owners by name, phone or email', 'Busca propietarios por nombre, teléfono o email'],
  deal: ['Search deals', 'Busca operaciones'],
};

function RecordList({
  object,
  selectedId,
  exclude,
  extra,
  linked,
  onPick,
}: {
  object: RecordObject;
  selectedId?: string;
  exclude?: string[];
  extra?: string;
  /** Restrict the list to these already authorized records, including an empty list. */
  linked?: PickResult[];
  onPick: (r: PickResult) => void;
}) {
  const { tx } = useI18n();
  const [q, setQ] = useState('');
  const search = useRecordSearch(object, q, !linked, extra);
  const { optionFor, toResult } = useRecordFormatting(object);
  const rows = linked
    ? linked.map((r) => ({ ...r, option: optionFor(r) }))
    : (search.data?.items ?? [])
        // Colleague previews can be read but cannot be attached to work records.
        .filter((row) => (object !== 'owner' && object !== 'buyer') || !row.visibility || row.visibility === 'full')
        .map(toResult)
        .filter((r) => !exclude?.includes(r.id));
  return (
    <Command shouldFilter={!!linked}>
      <CommandInput placeholder={tx(...HINT[object])} value={q} onValueChange={setQ} />
      <CommandList className="max-h-80">
        {!linked && search.isFetching && !rows.length ? (
          <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
            <Spinner /> {tx('Loading…', 'Cargando…')}
          </div>
        ) : (
          <CommandEmpty>{q.trim() ? tx('Nothing found.', 'No se ha encontrado nada.') : tx('Nothing here yet.', 'Aún no hay nada.')}</CommandEmpty>
        )}
        {rows.length > 0 && (
          <CommandGroup heading={linked ? tx('Linked records', 'Registros vinculados') : q.trim() ? tx('Matches', 'Coincidencias') : tx('Recent', 'Recientes')}>
            {rows.map((r) => (
              <CommandItem key={r.id} value={r.id} keywords={[r.option.label, r.option.description ?? '']} onSelect={() => onPick(r)} className="py-2">
                <OptionRow o={r.option} />
                {r.id === selectedId && <CheckIcon className="size-4 shrink-0" />}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {!linked && search.isFetching && rows.length > 0 && <div className="flex justify-center py-1"><Spinner className="size-3" /></div>}
      </CommandList>
    </Command>
  );
}

/**
 * Picks a property, buyer, owner or deal: the list opens with the most recent records and narrows as the search is
 * typed, with property photos and people's initials. With `value` it works as a select; without, as an "add" button.
 */
export function RecordPicker({
  object,
  onPick,
  placeholder,
  value,
  exclude,
  extra,
  linked,
  size = 'default',
  disabled,
  className,
  onClear,
}: {
  object: RecordObject;
  onPick: (r: PickResult) => void;
  /** With a value: shows a cross that clears it. */
  onClear?: () => void;
  placeholder?: string;
  /** The record chosen now, to show in the button. */
  value?: PickResult | null;
  /** Records to leave out, such as those already linked. */
  exclude?: string[];
  /** Extra filters for the search, as a query string. */
  extra?: string;
  /** Restrict the list to these already authorized records, including an empty list. */
  linked?: PickResult[];
  size?: 'sm' | 'default';
  disabled?: boolean;
  className?: string;
}) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const { optionFor } = useRecordFormatting(object);
  const shown = value ? optionFor(value) : null;
  const label =
    placeholder ??
    (object === 'property' ? tx('Choose a property', 'Elige un inmueble') : object === 'deal' ? tx('Choose a deal', 'Elige una operación') : object === 'buyer' ? tx('Choose a buyer', 'Elige un comprador') : tx('Choose an owner', 'Elige un propietario'));
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild disabled={disabled}>
        <PickerTrigger size={size} className={cn(shown?.description && 'h-auto min-h-11 py-1', className)} placeholder={label} aria-label={label}>
          {shown ? (
            <>
              <OptionLead o={shown} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{shown.label}</span>
                {shown.description && <span className="truncate text-xs text-muted-foreground">{shown.description}</span>}
              </span>
              {onClear && !disabled && (
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label={tx('Remove', 'Quitar')}
                  className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onClear();
                  }}
                >
                  <XIcon className="size-3.5" />
                </span>
              )}
            </>
          ) : (
            <>
              <PlusIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate text-muted-foreground">{label}</span>
            </>
          )}
        </PickerTrigger>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-72 p-0">
        <RecordList
          object={object}
          selectedId={value?.id}
          exclude={exclude}
          extra={extra}
          linked={linked}
          onPick={(r) => {
            onPick(r);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** A team member as a list option, with their photo or initials. */
export const userOption = (u: Omit<DirectoryUser, 'roleKey'> & { roleKey?: string }): Option => {
  const name = `${u.firstName} ${u.lastName}`.trim();
  return { value: u.id, label: name, avatar: { name, color: u.avatarColor, src: u.avatarUrl }, keywords: u.roleKey ? [u.roleKey] : [] };
};

export const formerUserOption = (value: string, label: string): Option => ({
  value, label, avatar: { name: label }, disabled: true,
});

/** A team member, with their photo or initials. The value is the user's id, or an empty string. */
export function UserSelect({
  value,
  onChange,
  emptyLabel,
  placeholder,
  disabled,
  size,
  className,
  only,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  emptyLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'default';
  className?: string;
  /** Limits the list to these users (the current one stays). */
  only?: (u: { id: string; roleKey: string }) => boolean;
  'aria-label'?: string;
}) {
  const directory = useDirectory();
  const { tx } = useI18n();
  const options: Option[] = (directory.data ?? [])
    .filter((u) => !only || only(u) || u.id === value)
    .map(userOption);
  if (value && directory.isSuccess && !options.some((o) => o.value === value)) {
    const name = tx('Former user', 'Usuario anterior');
    options.unshift(formerUserOption(value, name));
  }
  return <SelectField value={value} onChange={onChange} options={options} emptyLabel={emptyLabel} placeholder={placeholder} disabled={disabled} size={size} className={className} aria-label={ariaLabel} searchable={options.length > 6} />;
}
