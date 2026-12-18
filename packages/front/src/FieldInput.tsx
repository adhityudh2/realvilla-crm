import { isValidPhone } from '@realvilla/shared';
import { formatMoney, formatNumber, useI18n } from './i18n';
import { OPTION_LABELS } from './labels';
import { useDirectory, useLabels } from './pages/properties/shared';
import type { FieldMeta } from './types';

/** A field's value as plain text, for people who may read but not change it. */
export function FieldValue({ field, value }: { field: FieldMeta; value: unknown }) {
  const { tx, pick, formatDate, locale } = useI18n();
  const labels = useLabels();
  const directory = useDirectory();
  const listKey = field.settings.listKey as string | undefined;
  const empty = <span className="text-muted-foreground">—</span>;
  if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) return <div className="min-h-9 py-2 text-sm">{empty}</div>;
  const option = (k: string) => {
    if (listKey) {
      const i = labels.list(listKey).find((x) => x.key === k);
      return i ? pick(i.labelEn, i.labelEs) : k;
    }
    if (field.settings.tags) {
      const t = (labels.meta?.tags ?? []).find((x) => x.key === k);
      return t ? pick(t.labelEn, t.labelEs) : k;
    }
    return OPTION_LABELS[k] ? tx(OPTION_LABELS[k][0], OPTION_LABELS[k][1]) : k.replace(/_/g, ' ');
  };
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
      text = option(String(value));
      break;
    case 'MULTI_SELECT':
      text = (value as string[]).map(option).join(', ');
      break;
    case 'RELATION':
      if (field.settings.target === 'user') {
        const u = directory.data?.find((x) => x.id === value);
        text = u ? `${u.firstName} ${u.lastName}`.trim() : tx('Former user', 'Usuario anterior');
      } else text = String(value);
      break;
    default:
      text = String(value);
  }
  return <div className={field.type === 'RICH_TEXT' ? 'py-2 text-sm whitespace-pre-wrap' : 'min-h-9 py-2 text-sm'}>{text}</div>;
}

/** One input for a field from the metadata, by its type. Fields the user may not change read as text. */
export function FieldInput({ field, value, onChange, disabled, readOnlyAsText = true }: { field: FieldMeta; value: unknown; onChange: (v: unknown) => void; disabled: boolean; readOnlyAsText?: boolean }) {
  if (disabled && readOnlyAsText) return <FieldValue field={field} value={value} />;
  return <FieldEditor field={field} value={value} onChange={onChange} disabled={disabled} />;
}

function FieldEditor({ field, value, onChange, disabled }: { field: FieldMeta; value: unknown; onChange: (v: unknown) => void; disabled: boolean }) {
  const { tx, pick } = useI18n();
  const labels = useLabels();
  const directory = useDirectory();
  const listKey = field.settings.listKey as string | undefined;
  const options = field.settings.options as string[] | undefined;
  const str = value === null || value === undefined ? '' : String(value);
  switch (field.type) {
    case 'NUMBER':
    case 'MONEY':
    case 'RATING':
      return <input className="input" type="number" step="any" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'BOOLEAN':
      return (
        <select className="input" value={value === true ? 'yes' : value === false ? 'no' : ''} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value === 'yes')}>
          <option value="">—</option>
          <option value="yes">{tx('Yes', 'Sí')}</option>
          <option value="no">{tx('No', 'No')}</option>
        </select>
      );
    case 'DATE':
      return <input className="input" type="date" value={str.slice(0, 10)} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    case 'DATE_TIME':
      return <input className="input" type="datetime-local" value={str ? str.slice(0, 16) : ''} disabled={disabled} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />;
    case 'SELECT':
      return (
        <select className="input" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">—</option>
          {listKey
            ? labels.list(listKey).filter((i) => i.isActive || i.key === str).map((i) => <option key={i.key} value={i.key}>{pick(i.labelEn, i.labelEs)}</option>)
            : options?.map((o) => <option key={o} value={o}>{OPTION_LABELS[o] ? tx(OPTION_LABELS[o][0], OPTION_LABELS[o][1]) : o.replace(/_/g, ' ')}</option>)}
        </select>
      );
    case 'MULTI_SELECT': {
      const selected = Array.isArray(value) ? (value as string[]) : [];
      const items = listKey
        ? labels.list(listKey).filter((i) => i.isActive || selected.includes(i.key!))
        : field.settings.tags
          ? (labels.meta?.tags ?? []).filter((t) => t.isActive || selected.includes(t.key!))
          : [];
      return (
        <div className="row" style={{ gap: 6 }}>
          {items.map((i) => (
            <label key={i.key} className="check small">
              <input type="checkbox" disabled={disabled} checked={selected.includes(i.key!)} onChange={(e) => onChange(e.target.checked ? [...selected, i.key] : selected.filter((s) => s !== i.key))} />
              {pick(i.labelEn, i.labelEs)}
            </label>
          ))}
        </div>
      );
    }
    case 'RELATION':
      if (field.settings.target === 'user') {
        return (
          <select className="input" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
            <option value="">—</option>
            {(directory.data ?? []).map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
          </select>
        );
      }
      return <input className="input" value={str} disabled />;
    case 'RICH_TEXT':
      return <textarea className="input" rows={8} value={str} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
    case 'EMAIL':
      return <input className="input" type="email" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    case 'PHONE': {
      // Calls and WhatsApp buttons depend on this number, so letters are flagged while typing.
      const bad = !!str && !isValidPhone(str);
      return (
        <>
          <input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="+34 600 000 000" value={str} disabled={disabled} aria-invalid={bad || undefined} onChange={(e) => onChange(e.target.value || null)} />
          {bad && <span className="small" style={{ color: 'var(--destructive)' }}>{tx('Use digits only, with the country code if it is not Spanish.', 'Usa solo números, con el prefijo del país si no es español.')}</span>}
        </>
      );
    }
    case 'LINK':
      return <input className="input" type="url" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    default:
      return <input className="input" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  }
}
