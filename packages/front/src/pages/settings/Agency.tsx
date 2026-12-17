import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { VISIBILITY_MODES, type AgencySettings } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { VISIBILITY_LABELS } from '../../labels';
import { ErrorAlert, Field, Loading, useToast } from '../../ui';

export function AgencyPage() {
  const { tx } = useI18n();
  const { refresh } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['agency'], queryFn: () => api.get<AgencySettings>('/settings/agency') });
  const [form, setForm] = useState<AgencySettings | null>(null);
  const [days, setDays] = useState('');
  useEffect(() => {
    if (q.data) {
      setForm(q.data);
      setDays(q.data.exclusivityReminderDays.join(', '));
    }
  }, [q.data]);
  const save = useMutation({
    mutationFn: () =>
      api.put('/settings/agency', {
        ...form,
        exclusivityReminderDays: days.split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n)),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['agency'] });
      await refresh();
      toast(tx('Agency settings saved', 'Ajustes de la agencia guardados'));
    },
  });
  if (q.isLoading || !form) return <Loading />;
  const set = <K extends keyof AgencySettings>(k: K, v: AgencySettings[K]) => setForm({ ...form, [k]: v });
  const num = (k: keyof AgencySettings) => (e: React.ChangeEvent<HTMLInputElement>) => set(k, Number(e.target.value) as never);
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
      <div>
        <h2>{tx('Agency', 'Agencia')}</h2>
        <p className="muted">{tx('Rules that apply to everyone in the CRM.', 'Reglas que se aplican a todos en el CRM.')}</p>
      </div>
      <div className="card card-pad stack">
        <h3>{tx('General', 'General')}</h3>
        <div className="grid2">
          <Field label={tx('Agency name', 'Nombre de la agencia')}><input className="input" value={form.agencyName} onChange={(e) => set('agencyName', e.target.value)} required /></Field>
          <Field label={tx('Default language', 'Idioma por defecto')}>
            <select className="input" value={form.defaultLocale} onChange={(e) => set('defaultLocale', e.target.value as 'en' | 'es')}>
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
          </Field>
          <Field label={tx('Time zone', 'Zona horaria')}><input className="input" value={form.timeZone} onChange={(e) => set('timeZone', e.target.value)} /></Field>
          <Field label={tx('Currency', 'Moneda')}><input className="input" value={form.currency} maxLength={3} onChange={(e) => set('currency', e.target.value.toUpperCase())} /></Field>
        </div>
      </div>
      <div className="card card-pad stack">
        <h3>{tx('Agents and leads', 'Agentes y leads')}</h3>
        <Field label={tx('How agents see colleagues’ buyers and owners', 'Cómo ven los agentes los compradores y propietarios de sus compañeros')} hint={tx(VISIBILITY_LABELS[form.colleagueVisibility][2], VISIBILITY_LABELS[form.colleagueVisibility][3])}>
          <select className="input" value={form.colleagueVisibility} onChange={(e) => set('colleagueVisibility', e.target.value as AgencySettings['colleagueVisibility'])}>
            {VISIBILITY_MODES.map((v) => <option key={v} value={v}>{tx(VISIBILITY_LABELS[v][0], VISIBILITY_LABELS[v][1])}</option>)}
          </select>
        </Field>
        <div className="grid2">
          <Field label={tx('When two agents register the same contact', 'Cuando dos agentes registran el mismo contacto')}>
            <select className="input" value={form.duplicateOwnership} onChange={(e) => set('duplicateOwnership', e.target.value as AgencySettings['duplicateOwnership'])}>
              <option value="first_registered">{tx('The first agent keeps it', 'Lo mantiene el primer agente')}</option>
              <option value="admin_decides">{tx('An admin decides', 'Decide un administrador')}</option>
              <option value="shared">{tx('They share it', 'Lo comparten')}</option>
            </select>
          </Field>
          <Field label={tx('New website leads go to', 'Los leads nuevos de la web van a')}>
            <select className="input" value={form.leadAssignment} onChange={(e) => set('leadAssignment', e.target.value as AgencySettings['leadAssignment'])}>
              <option value="by_property_agent">{tx('The property’s agent', 'El agente del inmueble')}</option>
              <option value="round_robin">{tx('Each agent in turn', 'Cada agente por turnos')}</option>
              <option value="by_municipality">{tx('The agent for that area', 'El agente de esa zona')}</option>
              <option value="manual">{tx('Nobody: an admin assigns them', 'Nadie: los asigna un administrador')}</option>
            </select>
          </Field>
          <Field label={tx('Alert if a new lead is not contacted within (hours)', 'Avisar si un lead nuevo no se contacta en (horas)')}><input className="input" type="number" min={1} max={168} value={form.uncontactedLeadHours} onChange={num('uncontactedLeadHours')} /></Field>
          <Field label={tx('Price margin when matching buyers (%)', 'Margen de precio al cruzar compradores (%)')} hint={tx('Shows homes slightly above a buyer’s budget.', 'Muestra inmuebles algo por encima del presupuesto.')}><input className="input" type="number" min={0} max={50} step={0.5} value={form.stretchPricePercent} onChange={num('stretchPricePercent')} /></Field>
          <Field label={tx('Remind before an exclusive agreement ends (days)', 'Avisar antes de que acabe una exclusiva (días)')} hint={tx('Separate with commas, e.g. 30, 7', 'Separados por comas, p. ej. 30, 7')}><input className="input" value={days} onChange={(e) => setDays(e.target.value)} /></Field>
        </div>
      </div>
      <div className="card card-pad stack">
        <h3>{tx('Security and data', 'Seguridad y datos')}</h3>
        <div className="grid2">
          <Field label={tx('Sign out after inactivity (minutes)', 'Cerrar sesión tras inactividad (minutos)')}><input className="input" type="number" min={15} max={10080} value={form.sessionTimeoutMinutes} onChange={num('sessionTimeoutMinutes')} /></Field>
          <Field label={tx('Keep data of inactive contacts (months)', 'Conservar datos de contactos inactivos (meses)')} hint={tx('For GDPR. After this, the CRM asks to anonymise them.', 'Por el RGPD. Después, el CRM propone anonimizarlos.')}><input className="input" type="number" min={6} max={120} value={form.dataRetentionMonths} onChange={num('dataRetentionMonths')} /></Field>
        </div>
      </div>
      <ErrorAlert error={save.error} />
      <div><button className="btn primary" disabled={save.isPending}>{tx('Save settings', 'Guardar ajustes')}</button></div>
    </form>
  );
}
