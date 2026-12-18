import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface Option {
  value: string;
  label: string;
  /** Draws a line above this option. */
  separator?: boolean;
}

// Radix Select cannot hold an empty value, so "no choice" travels under this key.
const EMPTY = '__none__';

/** shadcn Select that takes a plain list of options and an empty string for "nothing chosen". */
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
  'aria-label': ariaLabel,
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
  'aria-label'?: string;
}) {
  return (
    <Select value={value === '' ? (emptyLabel ? EMPTY : undefined) : value} onValueChange={(v) => onChange(v === EMPTY ? '' : v)} disabled={disabled}>
      <SelectTrigger id={id} size={size} className={cn('w-full bg-card', className)} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder ?? emptyLabel} />
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-72">
        {emptyLabel && <SelectItem value={EMPTY}>{emptyLabel}</SelectItem>}
        {options.map((o) => [
          o.separator ? <SelectSeparator key={`${o.value}-sep`} /> : null,
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>,
        ])}
      </SelectContent>
    </Select>
  );
}
