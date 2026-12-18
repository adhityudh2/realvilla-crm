import { CheckIcon, ChevronsUpDownIcon, XIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useI18n } from '../i18n';
import { Avatar } from '../ui';

export interface Option {
  value: string;
  label: string;
  /** Draws a line above this option. */
  separator?: boolean;
  /** A second, muted line under the label. */
  description?: string;
  /** A small icon in front of the label. */
  icon?: ReactNode;
  /** A coloured dot in front of the label, for tags and colour choices. */
  color?: string;
  /** A person: their photo or initials in front of the label. */
  avatar?: { name: string; color?: string; src?: string | null };
  /** A thumbnail in front of the label, for properties. */
  image?: string | null;
  /** More addresses for the same picture, tried in turn when the one before fails to load. */
  images?: string[];
  disabled?: boolean;
  /** Extra words the search matches. */
  keywords?: string[];
}

// Lists longer than this get a search box at the top.
const SEARCH_FROM = 8;

/** What goes in front of an option's label: thumbnail, avatar, dot or icon. */
/** A small photo that tries each address in turn, and shows a quiet block when none loads. */
function Thumb({ sources, className }: { sources: string[]; className: string }) {
  const [tried, setTried] = useState(0);
  const key = sources.join('|');
  useEffect(() => setTried(0), [key]);
  const src = sources[tried];
  if (!src) return <span className={cn('shrink-0 rounded bg-muted', className)} />;
  return <img src={src} alt="" loading="lazy" className={cn('shrink-0 rounded bg-muted object-cover', className)} onError={() => setTried((t) => t + 1)} />;
}

export function OptionLead({ o, size = 'md' }: { o: Pick<Option, 'icon' | 'color' | 'avatar' | 'image' | 'images' | 'label'>; size?: 'sm' | 'md' }) {
  if (o.image !== undefined || o.images) {
    const sources = [...new Set([o.image, ...(o.images ?? [])].filter((s): s is string => !!s))];
    return <Thumb sources={sources} className={size === 'sm' ? 'h-5 w-7' : 'h-7 w-10'} />;
  }
  if (o.avatar) return (
    <span aria-hidden="true" className="inline-flex shrink-0">
      <Avatar name={o.avatar.name} color={o.avatar.color} src={o.avatar.src} size={size === 'sm' ? 20 : 24} />
    </span>
  );
  if (o.color) return <span className="size-2.5 shrink-0 rounded-full" style={{ background: o.color }} />;
  if (o.icon) return <span aria-hidden="true" className="flex shrink-0 text-muted-foreground [&_svg]:size-4">{o.icon}</span>;
  return null;
}

/** One row in a list: lead, label and an optional description. */
export function OptionRow({ o }: { o: Option }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      <OptionLead o={o} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{o.label}</span>
        {o.description && <span className="truncate text-xs text-muted-foreground">{o.description}</span>}
      </span>
    </span>
  );
}

const triggerClass = (size: 'sm' | 'default') =>
  cn(
    'flex w-full min-w-0 items-center gap-2 rounded-md border border-input bg-card text-left text-sm shadow-xs outline-none transition-[color,box-shadow]',
    'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive',
    'dark:bg-input/30 data-[state=open]:border-ring',
    size === 'sm' ? 'h-8 px-2.5' : 'h-9 px-3',
  );

/** The button that opens a list, styled like the other inputs. */
export function PickerTrigger({
  size = 'default',
  className,
  children,
  placeholder,
  ...props
}: React.ComponentProps<'button'> & { size?: 'sm' | 'default'; placeholder?: string }) {
  return (
    <button type="button" className={cn(triggerClass(size), className)} {...props}>
      <span className="flex min-w-0 flex-1 items-center gap-2">{children ?? <span className="truncate text-muted-foreground">{placeholder}</span>}</span>
      <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground opacity-70" />
    </button>
  );
}

/**
 * A select that shows every choice straight away, each with its icon, colour, avatar or thumbnail, and a search box
 * when the list is long. An empty string means "nothing chosen".
 */
export function SelectField({
  value,
  onChange,
  options,
  placeholder,
  emptyLabel,
  className,
  size = 'default',
  disabled,
  id,
  searchable,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
}: {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
  /** When given, the list starts with this choice, which clears the value. */
  emptyLabel?: string;
  className?: string;
  size?: 'sm' | 'default';
  disabled?: boolean;
  id?: string;
  /** Show the search box whatever the length of the list. */
  searchable?: boolean;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
}) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  const search = searchable ?? options.length >= SEARCH_FROM;
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild disabled={disabled}>
        <PickerTrigger id={id} size={size} className={className} aria-label={ariaLabel} aria-invalid={ariaInvalid} role="combobox" aria-expanded={open} placeholder={placeholder ?? emptyLabel ?? tx('Choose…', 'Elige…')}>
          {current && (
            <>
              <OptionLead o={current} size="sm" />
              <span className="truncate">{current.label}</span>
            </>
          )}
        </PickerTrigger>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-56 p-0">
        <Command>
          {search && <CommandInput placeholder={tx('Search…', 'Buscar…')} />}
          <CommandList className="max-h-72">
            <CommandEmpty>{tx('Nothing matches.', 'Nada coincide.')}</CommandEmpty>
            <CommandGroup>
              {emptyLabel && (
                <CommandItem value="__none__" keywords={[emptyLabel]} onSelect={() => pick('')}>
                  <span className="flex-1 text-muted-foreground">{emptyLabel}</span>
                  {value === '' && <CheckIcon className="size-4" />}
                </CommandItem>
              )}
              {options.map((o) => [
                o.separator ? <CommandSeparator key={`${o.value}-sep`} className="my-1" /> : null,
                <CommandItem key={o.value} value={o.value} keywords={[o.label, o.description ?? '', ...(o.keywords ?? [])]} disabled={o.disabled} onSelect={() => pick(o.value)}>
                  <OptionRow o={o} />
                  {o.value === value && <CheckIcon className="size-4 shrink-0" />}
                </CommandItem>,
              ])}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Several choices from a list, shown as chips; the list stays open while picking. */
export function MultiSelectField({
  value,
  onChange,
  options,
  placeholder,
  className,
  disabled,
  max = 4,
  'aria-label': ariaLabel,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  options: Option[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  /** Chips shown before "+n". */
  max?: number;
  'aria-label'?: string;
}) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const chosen = value.map((v) => options.find((o) => o.value === v) ?? { value: v, label: v });
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          className={cn(triggerClass('default'), 'h-auto min-h-9 flex-wrap py-1', className)}
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {chosen.length ? (
              <>
                {chosen.slice(0, max).map((o) => (
                  <span key={o.value} className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/60 px-1.5 py-0.5 text-xs font-medium">
                    <OptionLead o={o} size="sm" />
                    <span className="truncate">{o.label}</span>
                    {!disabled && (
                      <span
                        role="button"
                        tabIndex={-1}
                        aria-label={tx(`Remove ${o.label}`, `Quitar ${o.label}`)}
                        className="-mr-0.5 rounded-sm text-muted-foreground hover:text-foreground"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(o.value);
                        }}
                      >
                        <XIcon className="size-3" />
                      </span>
                    )}
                  </span>
                ))}
                {chosen.length > max && <span className="text-xs text-muted-foreground">+{chosen.length - max}</span>}
              </>
            ) : (
              <span className="truncate text-muted-foreground">{placeholder ?? tx('Choose…', 'Elige…')}</span>
            )}
          </span>
          <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground opacity-70" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-60 p-0">
        <Command>
          {options.length >= 6 && <CommandInput placeholder={tx('Search…', 'Buscar…')} />}
          <CommandList className="max-h-72">
            <CommandEmpty>{tx('Nothing matches.', 'Nada coincide.')}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => {
                const on = value.includes(o.value);
                return (
                  <CommandItem key={o.value} value={o.value} keywords={[o.label, o.description ?? '', ...(o.keywords ?? [])]} disabled={o.disabled} onSelect={() => toggle(o.value)}>
                    <span className={cn('flex size-4 shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>
                      {on && <CheckIcon className="size-3" />}
                    </span>
                    <OptionRow o={o} />
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
          {value.length > 0 && (
            <div className="flex items-center justify-between border-t px-2 py-1.5 text-xs text-muted-foreground">
              <span>{tx(`${value.length} chosen`, `${value.length} elegidos`)}</span>
              <button type="button" className="rounded px-1.5 py-0.5 hover:bg-accent hover:text-foreground" onClick={() => onChange([])}>
                {tx('Clear', 'Borrar')}
              </button>
            </div>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Yes, no or not set, as three buttons side by side, for answers that may be left open. */
export function TriToggle({
  value,
  onChange,
  disabled,
  labels,
  size = 'default',
  'aria-label': ariaLabel,
}: {
  value: boolean | null | undefined;
  onChange: (v: boolean | null) => void;
  disabled?: boolean;
  /** Words for yes, no and not set. */
  labels?: [string, string, string];
  size?: 'sm' | 'default';
  'aria-label'?: string;
}) {
  const { tx } = useI18n();
  const [yes, no, unset] = labels ?? [tx('Yes', 'Sí'), tx('No', 'No'), '—'];
  const cur = value === true ? 'yes' : value === false ? 'no' : 'unset';
  return (
    <Segmented
      aria-label={ariaLabel}
      size={size}
      disabled={disabled}
      value={cur}
      onChange={(v) => onChange(v === 'yes' ? true : v === 'no' ? false : null)}
      options={[
        { value: 'yes', label: yes, tone: 'positive' },
        { value: 'no', label: no, tone: 'negative' },
        { value: 'unset', label: unset },
      ]}
    />
  );
}

/** A row of buttons where one is chosen, for short lists of two to five choices. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  disabled,
  size = 'default',
  className,
  'aria-label': ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: ReactNode; tone?: 'positive' | 'negative' }[];
  disabled?: boolean;
  size?: 'sm' | 'default';
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn('inline-flex max-w-full rounded-md border bg-muted/40 p-0.5', disabled && 'opacity-60', className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex min-w-0 items-center justify-center gap-1.5 rounded-[5px] font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed [&_svg]:size-3.5',
              size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-[13px]',
              on && 'bg-card text-foreground shadow-xs',
              on && o.tone === 'positive' && 'text-emerald-700 dark:text-emerald-400',
              on && o.tone === 'negative' && 'text-rose-700 dark:text-rose-400',
            )}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** One to five stars; pressing the chosen star again clears it. */
export function StarRating({ value, onChange, disabled, 'aria-label': ariaLabel }: { value: number | null; onChange: (v: number | null) => void; disabled?: boolean; 'aria-label'?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex h-9 items-center gap-0.5" onMouseLeave={() => setHover(null)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n}/5`}
          disabled={disabled}
          onMouseEnter={() => setHover(n)}
          onClick={() => onChange(value === n ? null : n)}
          className={cn('text-xl leading-none transition-colors disabled:cursor-not-allowed', n <= shown ? 'text-amber-500' : 'text-muted-foreground/30 hover:text-amber-300')}
        >
          ★
        </button>
      ))}
    </div>
  );
}
