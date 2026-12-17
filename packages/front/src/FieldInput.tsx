import { useI18n } from './i18n';
import { OPTION_LABELS } from './labels';
import { useDirectory, useLabels } from './pages/properties/shared';
import type { FieldMeta } from './types';

/** One input for a field from the metadata, by its type. */
export function FieldInput({ field, value, onChange, disabled }: { field: FieldMeta; value: unknown; onChange: (v: unknown) => void; disabled: boolean }) {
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
    case 'PHONE':
      return <input className="input" type="tel" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    case 'LINK':
      return <input className="input" type="url" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    default:
      return <input className="input" value={str} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  }
}
