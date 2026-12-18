import { SPLIT_ROLE_ICON } from '@/components/list-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SPLIT_ROLES, type AgencySettings, type CommissionSettings, type SplitRole } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, useToast } from '../../ui';
import { SPLIT_ROLE_LABELS } from '../deals/shared';
import { SaveBar } from '@/components/save-bar';
import { SelectField } from '@/components/select-field';
import { UnsavedChangesGuard } from '@/components/unsaved-guard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoreHorizontalIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { SettingsHeader, SettingsSection } from './Layout';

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
  const dirty = JSON.stringify(form) !== JSON.stringify(q.data!.commissions);
  const roleOptions = SPLIT_ROLES.map((r) => ({ value: r, label: tx(SPLIT_ROLE_LABELS[r]![0], SPLIT_ROLE_LABELS[r]![1]), icon: SPLIT_ROLE_ICON[r] }));
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), !bad && save.mutate())}>
      <UnsavedChangesGuard dirty={dirty} />
      <SettingsHeader title={tx('Commissions', 'Comisiones')} description={tx('Tax on fees, the buyer’s fee and how each deal’s commission is shared.', 'El impuesto sobre honorarios, los honorarios del comprador y cómo se reparte la comisión de cada operación.')} />
      <SettingsSection title={tx('Tax and fees', 'Impuestos y honorarios')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Tax on fees (%)', 'Impuesto sobre honorarios (%)')} hint={tx('IGIC in the Canary Islands is 7%. IVA elsewhere in Spain is 21%.', 'El IGIC en Canarias es el 7%. El IVA en el resto de España es el 21%.')}>
            <Input type="number" min={0} max={30} step="0.01" value={form.vatPercent} onChange={(e) => set({ vatPercent: Number(e.target.value) })} />
          </Field>
          <Field label={tx('Name of the tax', 'Nombre del impuesto')}>
            <Input value={form.vatLabel} maxLength={20} onChange={(e) => set({ vatLabel: e.target.value })} />
          </Field>
          <Field label={tx('Default buyer-side fee (%)', 'Honorarios del comprador por defecto (%)')} hint={tx('0 if buyers do not pay a fee. The seller’s fee comes from the owner’s agreement.', '0 si el comprador no paga honorarios. Los del vendedor vienen del encargo del propietario.')}>
            <Input type="number" min={0} max={20} step="0.01" value={form.defaultBuyerFeePercent} onChange={(e) => set({ defaultBuyerFeePercent: Number(e.target.value) })} />
          </Field>
          <Field label={tx('Split used for new deals', 'Reparto para operaciones nuevas')}>
            <SelectField value={form.defaultTemplateKey} onChange={(v) => set({ defaultTemplateKey: v })} options={form.splitTemplates.map((t) => ({ value: t.key, label: t.label || '—' }))} />
          </Field>
        </div>
      </SettingsSection>

      <SettingsSection
        title={tx('How commissions are shared', 'Cómo se reparten las comisiones')}
        description={tx('Shares of the fees before tax, after any other agency’s part. The listing agent is the property’s agent; the buyer’s agent is set on each deal. Each deal can be changed by hand.', 'Partes de los honorarios sin impuestos, después de la parte de otra agencia. El captador es el agente del inmueble; el agente del comprador se fija en cada operación. Cada operación se puede cambiar a mano.')}
        action={
          <Button type="button" variant="outline" size="sm" onClick={() => set({ splitTemplates: [...form.splitTemplates, { key: `split_${Date.now().toString(36)}`, label: tx('New split', 'Nuevo reparto'), lines: [{ role: 'agency', percent: 100 }] }] })}>
            <PlusIcon />
            {tx('Add a split', 'Añadir un reparto')}
          </Button>
        }
      >
        {form.splitTemplates.map((t, i) => {
          const total = sum(t.lines);
          const removable = form.splitTemplates.length > 1 && t.key !== form.defaultTemplateKey;
          return (
            <div key={t.key} className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex items-center gap-2">
                <Input className="max-w-64" value={t.label} maxLength={60} onChange={(e) => setTemplate(i, { label: e.target.value })} aria-label={tx('Name', 'Nombre')} />
                <Badge variant={total === 100 ? 'success' : 'destructive'} className="tabular-nums">{total}%</Badge>
                {t.key === form.defaultTemplateKey && <Badge variant="secondary">{tx('Default', 'Por defecto')}</Badge>}
                <span className="flex-1" />
                {removable && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={tx('More', 'Más')}><MoreHorizontalIcon /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem variant="destructive" onSelect={() => set({ splitTemplates: form.splitTemplates.filter((_, j) => j !== i) })}>
                        <Trash2Icon />
                        {tx('Remove split', 'Quitar reparto')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {t.lines.map((l, k) => (
                <div className="flex items-center gap-2" key={k}>
                  <SelectField size="sm" className="w-48" aria-label={tx('Who', 'Quién')} value={l.role} onChange={(v) => setTemplate(i, { lines: t.lines.map((x, m) => (m === k ? { ...x, role: v as SplitRole } : x)) })} options={roleOptions} />
                  <Input className="h-8 w-24 tabular-nums" type="number" min={0} max={100} step="0.01" value={l.percent} onChange={(e) => setTemplate(i, { lines: t.lines.map((x, m) => (m === k ? { ...x, percent: Number(e.target.value) } : x)) })} aria-label="%" />
                  <span className="text-sm text-muted-foreground">%</span>
                  {t.lines.length > 1 && (
                    <Button type="button" variant="ghost" size="icon-sm" onClick={() => setTemplate(i, { lines: t.lines.filter((_, m) => m !== k) })} aria-label={tx('Remove', 'Quitar')}><XIcon /></Button>
                  )}
                </div>
              ))}
              <div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setTemplate(i, { lines: [...t.lines, { role: 'other', percent: 0 }] })}>
                  <PlusIcon />
                  {tx('Add a share', 'Añadir una parte')}
                </Button>
              </div>
            </div>
          );
        })}
      </SettingsSection>
      <SaveBar
        show={dirty}
        onDiscard={() => setForm(q.data!.commissions)}
        onSave={() => save.mutate()}
        pending={save.isPending}
        disabled={bad}
        note={bad ? tx('Every split needs a name and shares that add up to 100%.', 'Cada reparto necesita un nombre y partes que sumen el 100%.') : null}
        saveLabel={tx('Save', 'Guardar')}
        error={save.error ? <ErrorAlert error={save.error} /> : null}
      />
    </form>
  );
}
