import { countryName, countryOptions } from '@/lib/intl-options';
import { isValidPhone } from '@realvilla/shared';
import { formatMoney, formatNumber, useI18n } from './i18n';
import { useDirectory } from './pages/properties/shared';
import { DateField, DateTimeField, isoToLocal } from './components/date-field';
import { useOptions } from './components/list-options';
import { UserSelect, userOption, formerUserOption } from './components/record-select';
import { RichText, RichTextEditor } from './components/rich-text';
import { OptionLead, MultiSelectField, SelectField, TriToggle } from './components/select-field';
import type { FieldMeta } from './types';

/** A field's value, with the same icons or avatar its picker uses, for people who may read but not change it. */
export function FieldValue({ field, value }: { field: FieldMeta; value: unknown }) {
  const { tx, formatDate, locale } = useI18n();
  const opts = useOptions();
  const directory = useDirectory();
  const listKey = field.settings.listKey as string | undefined;
  const empty = <span className="text-muted-foreground">—</span>;
  if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) return <div className="min-h-9 py-2 text-sm">{empty}</div>;
  let text: string;
  switch (field.type) {
    case 'MONEY':
      text = formatMoney(Number(value), locale);
      break;
    case 'NUMBER':
    case 'RATING':
      text = formatNumber(Number(value), locale);
      break;
    case 'BOOLEAN':
      text = value ? tx('Yes', 'Sí') : tx('No', 'No');
      break;
    case 'DATE':
      text = formatDate(String(value));
      break;
    case 'DATE_TIME':
      text = formatDate(String(value), true);
      break;
    case 'SELECT':
    case 'MULTI_SELECT': {
      const keys = Array.isArray(value) ? value as string[] : [String(value)];
      const items = field.settings.pipeline ? opts.pipeline(field.objectKey, keys[0]!)
        : listKey ? opts.list(listKey, keys) : field.settings.tags ? opts.tags(keys) : opts.fixed(keys);
      return (
        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
          {keys.map((key) => {
            const item = items.find((o) => o.value === key);
            return (
              <span key={key} className="inline-flex items-center gap-1.5">
                {item && <OptionLead o={item} size="sm" />}
                {item?.label ?? key}
              </span>
            );
          })}
        </div>
      );
    }
    case 'RELATION':
      if (field.settings.target === 'user') {
        const u = directory.data?.find((x) => x.id === value);
        const member = u ? userOption(u) : formerUserOption(String(value), tx('Former user', 'Usuario anterior'));
        return (
          <div className="flex min-h-9 items-center gap-2 py-2 text-sm">
            <OptionLead o={member} size="sm" />
            <span>{member.label}</span>
          </div>
        );
      }
      text = String(value);
      break;
    default:
      text = field.name === 'nationality' ? countryName(String(value), locale) : String(value);
  }
  if (field.type === 'RICH_TEXT') return <RichText text={text} className="py-2" />;
  return <div className="min-h-9 py-2 text-sm">{text}</div>;
}

/** One input for a field from the metadata, by its type. Fields the user may not change read as text. */
export function FieldInput({ field, value, onChange, disabled, readOnlyAsText = true }: { field: FieldMeta; value: unknown; onChange: (v: unknown) => void; disabled: boolean; readOnlyAsText?: boolean }) {
  if (disabled && readOnlyAsText) return <FieldValue field={field} value={value} />;
  return <FieldEditor field={field} value={value} onChange={onChange} disabled={disabled} />;
}

function FieldEditor({ field, value, onChange, disabled }: { field: FieldMeta; value: unknown; onChange: (v: unknown) => void; disabled: boolean }) {
  const { pick, tx, locale } = useI18n();
  const opts = useOptions();
  const listKey = field.settings.listKey as string | undefined;
  const options = field.settings.options as string[] | undefined;
  const str = value === null || value === undefined ? '' : String(value);
  const label = pick(field.labelEn, field.labelEs);
  switch (field.type) {
    case 'NUMBER':
    case 'MONEY':
    case 'RATING':
      return <input className="input" type="number" step="any" inputMode="decimal" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'BOOLEAN':
      return <div><TriToggle value={value as boolean | null} onChange={onChange} disabled={disabled} aria-label={label} /></div>;
    case 'DATE':
      return <DateField value={str.slice(0, 10)} disabled={disabled} aria-label={label} onChange={(v) => onChange(v || null)} />;
    case 'DATE_TIME':
      return <DateTimeField value={isoToLocal(str)} disabled={disabled} aria-label={label} onChange={(v) => onChange(v ? new Date(v).toISOString() : null)} />;
    case 'SELECT':
      return (
        <SelectField
          value={str}
          disabled={disabled}
          aria-label={label}
          emptyLabel="—"
          onChange={(v) => onChange(v || null)}
          options={field.settings.pipeline ? opts.pipeline(field.objectKey, str) : listKey ? opts.list(listKey, str) : opts.fixed(options ?? [])}
        />
      );
    case 'MULTI_SELECT': {
      const selected = Array.isArray(value) ? (value as string[]) : [];
      const items = listKey ? opts.list(listKey, selected) : field.settings.tags ? opts.tags(selected) : opts.fixed(options ?? []);
      return <MultiSelectField value={selected} disabled={disabled} aria-label={label} options={items} onChange={(v) => onChange(v)} />;
    }
    case 'RELATION':
      if (field.settings.target === 'user') return <UserSelect value={str} disabled={disabled} aria-label={label} emptyLabel="—" onChange={(v) => onChange(v || null)} />;
      return <input className="input" value={str} disabled />;
    case 'RICH_TEXT':
      return <RichTextEditor value={str} disabled={disabled} aria-label={label} onChange={(v) => onChange(v)} />;
    case 'EMAIL':
      return <input className="input" aria-label={label} type="email" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    case 'PHONE': {
      // Calls and WhatsApp buttons depend on this number, so letters are flagged while typing.
      const bad = !!str && !isValidPhone(str);
      return (
        <>
          <input className="input" aria-label={label} type="tel" inputMode="tel" autoComplete="tel" placeholder="+34 600 000 000" value={str} disabled={disabled} aria-invalid={bad || undefined} onChange={(e) => onChange(e.target.value || null)} />
          {bad && <span className="small" style={{ color: 'var(--destructive)' }}>{tx('Use digits only, with the country code if it is not Spanish.', 'Usa solo números, con el prefijo del país si no es español.')}</span>}
        </>
      );
    }
    case 'LINK':
      return <input className="input" aria-label={label} type="url" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    default:
      // Nationality comes from a fixed list of countries rather than free text.
      if (field.name === 'nationality')
        return <SelectField value={str} disabled={disabled} aria-label={label} emptyLabel="—" onChange={(v) => onChange(v || null)} options={countryOptions(locale, str || undefined)} />;
      return <input className="input" aria-label={label} value={str} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  }
}
