import { CalendarIcon, ClockIcon, XIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { enGB, es } from 'react-day-picker/locale';
import { Calendar } from '@/components/ui/calendar';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useI18n } from '../i18n';
import { PickerTrigger } from './select-field';

const pad = (n: number) => String(n).padStart(2, '0');
/** A Date as "YYYY-MM-DD" in local time. */
export const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "YYYY-MM-DD" as a local Date, or undefined. */
export const fromYmd = (s: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
};

function useDateText() {
  const { locale } = useI18n();
  const loc = locale === 'es' ? 'es-ES' : 'en-GB';
  return (d: Date) => new Intl.DateTimeFormat(loc, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

function ClearButton({ onClear, label }: { onClear: () => void; label: string }) {
  return (
    <span
      role="button"
      tabIndex={-1}
      aria-label={label}
      className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
      onPointerDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        onClear();
      }}
    >
      <XIcon className="size-3.5" />
    </span>
  );
}

function DayCalendar({ selected, onPick, min, max, years }: { selected?: Date; onPick: (d: Date) => void; min?: string; max?: string; years?: [number, number] }) {
  const { locale, tx } = useI18n();
  const now = new Date();
  const from = fromYmd(min);
  const to = fromYmd(max);
  return (
    <>
      <Calendar
        mode="single"
        locale={locale === 'es' ? es : enGB}
        selected={selected}
        defaultMonth={selected ?? (to && to < now ? to : undefined)}
        onSelect={(d) => d && onPick(d)}
        captionLayout="dropdown"
        startMonth={new Date(years?.[0] ?? now.getFullYear() - 100, 0)}
        endMonth={new Date(years?.[1] ?? now.getFullYear() + 10, 11)}
        disabled={[...(from ? [{ before: from }] : []), ...(to ? [{ after: to }] : [])]}
      />
      <div className="flex justify-between border-t px-3 py-2">
        <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => onPick(new Date())}>
          {tx('Today', 'Hoy')}
        </button>
        <button
          type="button"
          className="text-xs font-medium text-muted-foreground hover:underline"
          onClick={() => {
            const t = new Date();
            t.setDate(t.getDate() + 1);
            onPick(t);
          }}
        >
          {tx('Tomorrow', 'Mañana')}
        </button>
      </div>
    </>
  );
}

/** A day, picked from a calendar. The value is "YYYY-MM-DD", or an empty string for none. */
export function DateField({
  value,
  onChange,
  placeholder,
  disabled,
  min,
  max,
  years,
  clearable = true,
  size = 'default',
  className,
  id,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  min?: string;
  max?: string;
  /** First and last year in the year menu. */
  years?: [number, number];
  clearable?: boolean;
  size?: 'sm' | 'default';
  className?: string;
  id?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
}) {
  const { tx } = useI18n();
  const text = useDateText();
  const [open, setOpen] = useState(false);
  const date = fromYmd(value);
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild disabled={disabled}>
        <PickerTrigger id={id} size={size} className={className} aria-label={ariaLabel} aria-invalid={ariaInvalid} placeholder={placeholder ?? tx('Pick a date', 'Elige una fecha')}>
          <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
          {date ? <span className="truncate">{text(date)}</span> : <span className="truncate text-muted-foreground">{placeholder ?? tx('Pick a date', 'Elige una fecha')}</span>}
          {date && clearable && !disabled && <span className="ml-auto flex"><ClearButton label={tx('Clear the date', 'Borrar la fecha')} onClear={() => onChange('')} /></span>}
        </PickerTrigger>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <DayCalendar
          selected={date}
          min={min}
          max={max}
          years={years}
          onPick={(d) => {
            onChange(toYmd(d));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Times of day every quarter hour, as "HH:mm". */
const QUARTERS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);

/** A time of day from a list of quarter hours; any other time can be typed in the search. The value is "HH:mm". */
export function TimeField({
  value,
  onChange,
  disabled,
  placeholder,
  size = 'default',
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
  size?: 'sm' | 'default';
  className?: string;
  'aria-label'?: string;
}) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const custom = /^([01]?\d|2[0-3])[:.h]?([0-5]\d)$/.exec(typed.trim());
  const customValue = custom ? `${pad(Number(custom[1]))}:${custom[2]}` : null;
  const list = useMemo(() => (value && !QUARTERS.includes(value) ? [...QUARTERS, value].sort() : QUARTERS), [value]);
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    setTyped('');
  };
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setTimeout(() => document.querySelector(`[data-time-option="${value || '09:00'}"]`)?.scrollIntoView({ block: 'center' }), 0);
      }}
      modal
    >
      <PopoverTrigger asChild disabled={disabled}>
        <PickerTrigger size={size} className={className} aria-label={ariaLabel ?? tx('Time', 'Hora')} placeholder={placeholder ?? '--:--'}>
          <ClockIcon className="size-4 shrink-0 text-muted-foreground" />
          {value ? <span className="tabular-nums">{value}</span> : <span className="text-muted-foreground">{placeholder ?? '--:--'}</span>}
        </PickerTrigger>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-40 p-0">
        <Command>
          <CommandInput placeholder="14:30" value={typed} onValueChange={setTyped} />
          <CommandList className="max-h-60">
            <CommandEmpty>
              {customValue ? (
                <button type="button" className="w-full px-2 text-left text-sm" onClick={() => pick(customValue)}>
                  {tx(`Use ${customValue}`, `Usar ${customValue}`)}
                </button>
              ) : (
                tx('Type a time like 14:30', 'Escribe una hora como 14:30')
              )}
            </CommandEmpty>
            <CommandGroup>
              {list.map((t) => (
                <CommandItem key={t} value={t} data-time-option={t} onSelect={() => pick(t)} className={cn('tabular-nums', t === value && 'font-semibold text-primary')}>
                  {t}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A day and a time. The value is a local "YYYY-MM-DDTHH:mm", the same as the browser's own date-and-time box, or an
 * empty string for none.
 */
export function DateTimeField({
  value,
  onChange,
  disabled,
  min,
  defaultTime = '09:00',
  clearable,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  min?: string;
  defaultTime?: string;
  /** Shows a cross that empties the field. */
  clearable?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const day = value.slice(0, 10);
  const time = value.slice(11, 16);
  return (
    <div className={cn('flex min-w-0 gap-2', className)}>
      <DateField
        className="flex-1"
        value={day}
        min={min?.slice(0, 10)}
        disabled={disabled}
        aria-label={ariaLabel}
        clearable={clearable}
        onChange={(d) => onChange(d ? `${d}T${time || defaultTime}` : '')}
      />
      <TimeField className="w-28 shrink-0" value={time} disabled={disabled || !day} onChange={(t) => onChange(`${day}T${t}`)} />
    </div>
  );
}

/** An ISO time as the local "YYYY-MM-DDTHH:mm" that DateTimeField takes. */
export const isoToLocal = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${toYmd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
