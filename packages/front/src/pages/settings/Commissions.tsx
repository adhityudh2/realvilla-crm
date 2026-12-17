import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SPLIT_ROLES, type AgencySettings, type CommissionSettings, type SplitRole } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, useToast } from '../../ui';
import { SPLIT_ROLE_LABELS } from '../deals/shared';

const sum = (lines: { percent: number }[]) => Math.round(lines.reduce((t, l) => t + (Number(l.percent) || 0), 0) * 100) / 100;

/** Tax on fees, the default buyer fee and how commissions are usually shared (brief: "Commissions"). */
export function CommissionsPage() {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['agency'], queryFn: () => api.get<AgencySettings>('/settings/agency') });
  const [form, setForm] = useState<CommissionSettings | null>(null);
  useEffect(() => {
    if (q.data) setForm(q.data.commissions);
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.put('/settings/agency', { ...q.data, commissions: form }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['agency'] });
      toast(tx('Commission settings saved', 'Ajustes de comisiones guardados'));
    },
  });
  if (q.isLoading || !form) return <><ErrorAlert error={q.error} /><Loading /></>;
  const set = (patch: Partial<CommissionSettings>) => setForm({ ...form, ...patch });
  const setTemplate = (i: number, patch: Partial<CommissionSettings['splitTemplates'][number]>) => set({ splitTemplates: form.splitTemplates.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const bad = form.splitTemplates.some((t) => sum(t.lines) !== 100 || !t.label.trim());
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
      <div className="card card-pad stack">
        <h2 style={{ margin: 0 }}>{tx('Tax and fees', 'Impuestos y honorarios')}</h2>
        <div className="grid2">
          <Field label={tx('Tax on fees (%)', 'Impuesto sobre honorarios (%)')} hint={tx('IGIC in the Canary Islands is 7%. IVA elsewhere in Spain is 21%.', 'El IGIC en Canarias es el 7%. El IVA en el resto de España es el 21%.')}>
            <input className="input" type="number" min={0} max={30} step="0.01" value={form.vatPercent} onChange={(e) => set({ vatPercent: Number(e.target.value) })} />
          </Field>
          <Field label={tx('Name of the tax', 'Nombre del impuesto')}>
            <input className="input" value={form.vatLabel} maxLength={20} onChange={(e) => set({ vatLabel: e.target.value })} />
          </Field>
          <Field label={tx('Default buyer-side fee (%)', 'Honorarios del comprador por defecto (%)')} hint={tx('0 if buyers do not pay a fee. The seller’s fee comes from the owner’s agreement.', '0 si el comprador no paga honorarios. Los del vendedor vienen del encargo del propietario.')}>
            <input className="input" type="number" min={0} max={20} step="0.01" value={form.defaultBuyerFeePercent} onChange={(e) => set({ defaultBuyerFeePercent: Number(e.target.value) })} />
          </Field>
          <Field label={tx('Split used for new deals', 'Reparto para operaciones nuevas')}>
            <select className="input" value={form.defaultTemplateKey} onChange={(e) => set({ defaultTemplateKey: e.target.value })}>
              {form.splitTemplates.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </Field>
        </div>
      </div>

      <div className="card card-pad stack">
        <h2 style={{ margin: 0 }}>{tx('How commissions are shared', 'Cómo se reparten las comisiones')}</h2>
        <p className="small muted" style={{ margin: 0 }}>{tx('Shares of the fees before tax, after any other agency’s part. The listing agent is the property’s agent; the buyer’s agent is set on each deal. Each deal can be changed by hand.', 'Partes de los honorarios sin impuestos, después de la parte de otra agencia. El captador es el agente del inmueble; el agente del comprador se fija en cada operación. Cada operación se puede cambiar a mano.')}</p>
        {form.splitTemplates.map((t, i) => (
          <div key={t.key} className="card card-pad stack tight" style={{ boxShadow: 'none' }}>
            <div className="row">
              <input className="input" style={{ maxWidth: 260 }} value={t.label} maxLength={60} onChange={(e) => setTemplate(i, { label: e.target.value })} aria-label={tx('Name', 'Nombre')} />
              <span className={`badge ${sum(t.lines) === 100 ? 'ok' : 'danger'}`}>{sum(t.lines)}%</span>
              <span className="spacer" />
              {form.splitTemplates.length > 1 && t.key !== form.defaultTemplateKey && (
                <button type="button" className="btn ghost small" onClick={() => set({ splitTemplates: form.splitTemplates.filter((_, j) => j !== i) })}>{tx('Remove', 'Quitar')}</button>
              )}
            </div>
            {t.lines.map((l, k) => (
              <div className="row" key={k} style={{ flexWrap: 'nowrap' }}>
                <select className="input compact" style={{ width: 'auto' }} value={l.role} onChange={(e) => setTemplate(i, { lines: t.lines.map((x, m) => (m === k ? { ...x, role: e.target.value as SplitRole } : x)) })}>
                  {SPLIT_ROLES.map((r) => <option key={r} value={r}>{tx(SPLIT_ROLE_LABELS[r]![0], SPLIT_ROLE_LABELS[r]![1])}</option>)}
                </select>
                <input className="input compact" style={{ width: 90 }} type="number" min={0} max={100} step="0.01" value={l.percent} onChange={(e) => setTemplate(i, { lines: t.lines.map((x, m) => (m === k ? { ...x, percent: Number(e.target.value) } : x)) })} aria-label="%" />
                <span className="small muted">%</span>
                {t.lines.length > 1 && <button type="button" className="btn ghost small" onClick={() => setTemplate(i, { lines: t.lines.filter((_, m) => m !== k) })} aria-label={tx('Remove', 'Quitar')}>✕</button>}
              </div>
            ))}
            <div><button type="button" className="btn small" onClick={() => setTemplate(i, { lines: [...t.lines, { role: 'other', percent: 0 }] })}>{tx('Add a share', 'Añadir una parte')}</button></div>
          </div>
        ))}
        <div>
          <button type="button" className="btn small" onClick={() => set({ splitTemplates: [...form.splitTemplates, { key: `split_${Date.now().toString(36)}`, label: tx('New split', 'Nuevo reparto'), lines: [{ role: 'agency', percent: 100 }] }] })}>
            {tx('Add a split', 'Añadir un reparto')}
          </button>
        </div>
      </div>

      {bad && <div className="alert warn">{tx('Every split needs a name and shares that add up to 100%.', 'Cada reparto necesita un nombre y partes que sumen el 100%.')}</div>}
      <ErrorAlert error={save.error} />
      <div><button className="btn primary" disabled={bad || save.isPending}>{tx('Save', 'Guardar')}</button></div>
    </form>
  );
}
