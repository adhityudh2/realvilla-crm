import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_WORKING_HOURS, VISIBILITY_MODES, type AgencySettings } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { VISIBILITY_LABELS } from '../../labels';
import { ErrorAlert, Field, Loading, useToast } from '../../ui';
import { useDirectory, useLabels } from '../properties/shared';

const WEEKDAYS: [number, string, string][] = [
  [1, 'Mon', 'Lun'],
  [2, 'Tue', 'Mar'],
  [3, 'Wed', 'Mié'],
  [4, 'Thu', 'Jue'],
  [5, 'Fri', 'Vie'],
  [6, 'Sat', 'Sáb'],
  [0, 'Sun', 'Dom'],
];

export function AgencyPage() {
  const { tx, pick } = useI18n();
  const { refresh } = useSession();
  const directory = useDirectory();
  const labels = useLabels();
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
  const testSummary = useMutation({
    mutationFn: () => api.post('/dashboard/summary/test'),
    onSuccess: () => toast(tx('Summary sent to your email', 'Resumen enviado a tu correo')),
  });
  if (q.isLoading || !form) return <Loading />;
  const set = <K extends keyof AgencySettings>(k: K, v: AgencySettings[K]) => setForm({ ...form, [k]: v });
  const users = (directory.data ?? []).filter((u) => u.roleKey !== 'marketing_assistant' && u.roleKey !== 'financial_advisor');
  const roles: [string, string, string][] = [
    ['agent', 'Agents', 'Agentes'],
    ['manager', 'Managers', 'Responsables'],
    ['super_admin', 'Super admins', 'Superadministradores'],
  ];
  const wh = form.workingHours ?? DEFAULT_WORKING_HOURS;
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
          <label className="row small" style={{ gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={form.agentsShareOwnClients ?? true} onChange={(e) => set('agentsShareOwnClients', e.target.checked)} />
            <span>
              {tx('Agents can share their own clients and hand them to a colleague', 'Los agentes pueden compartir sus propios clientes y pasárselos a un compañero')}
              <br />
              <span className="muted">{tx('Without a manager. Managers can always do it.', 'Sin un responsable. Los responsables siempre pueden.')}</span>
            </span>
          </label>
          <label className="row small" style={{ gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={form.collaborationRequests ?? true} onChange={(e) => set('collaborationRequests', e.target.checked)} />
            <span>
              {tx('Agents can ask to collaborate on a colleague’s client', 'Los agentes pueden pedir colaborar en el cliente de un compañero')}
              <br />
              <span className="muted">{tx('The client’s agent accepts or declines.', 'El agente del cliente acepta o rechaza.')}</span>
            </span>
          </label>
          <div className="small" style={{ gridColumn: '1 / -1' }}>
            <strong>{tx('On a colleague’s deal, the buyer’s agent and the listing agent can change', 'En la operación de un compañero, el agente del comprador y el captador pueden cambiar')}</strong>
            <div className="muted">{tx('They can always read the deal, add notes, tasks and documents, and read the buyer. The deal’s agent and managers can change everything.', 'Siempre pueden ver la operación, añadir notas, tareas y documentos, y ver al comprador. El agente de la operación y los responsables pueden cambiarlo todo.')}</div>
            <div className="row" style={{ gap: 12, marginTop: 6, flexWrap: 'wrap' }}>
              {([
                ['stage', 'The stage', 'La etapa'],
                ['general', 'Title, agents and dates', 'Título, agentes y fechas'],
                ['offer', 'Offers and prices', 'Ofertas y precios'],
                ['commission', 'Commission', 'Comisión'],
              ] as const).map(([k, en, es]) => {
                const list = form.dealParticipantEdits ?? ['offer'];
                return (
                  <label key={k} className="check">
                    <input type="checkbox" checked={list.includes(k)} onChange={(e) => set('dealParticipantEdits', e.target.checked ? [...list, k] : list.filter((x) => x !== k))} />
                    {tx(en, es)}
                  </label>
                );
              })}
            </div>
          </div>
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
          <Field label={tx('If nobody fits, leads go to', 'Si no encaja nadie, los leads van a')} hint={tx('Also used when assignment is manual.', 'También se usa cuando la asignación es manual.')}>
            <select className="input" value={form.leadFallbackUserId ?? ''} onChange={(e) => set('leadFallbackUserId', e.target.value || null)}>
              <option value="">{tx('Nobody: managers are told', 'Nadie: se avisa a los responsables')}</option>
              {users.map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
            </select>
          </Field>
          <Field label={tx('Who hears about leads not contacted in time', 'Quién se entera de los leads no contactados a tiempo')}>
            <select className="input" value={form.leadEscalateTo} onChange={(e) => set('leadEscalateTo', e.target.value as AgencySettings['leadEscalateTo'])}>
              <option value="both">{tx('Managers and super admins', 'Responsables y superadministradores')}</option>
              <option value="managers">{tx('Managers', 'Responsables')}</option>
              <option value="super_admins">{tx('Super admins', 'Superadministradores')}</option>
            </select>
          </Field>
        </div>
        {form.leadAssignment === 'round_robin' && (
          <Field label={tx('Roles that take turns', 'Roles que entran en el turno')}>
            <div className="row">
              {roles.map((r) => (
                <label key={r[0]} className="check">
                  <input type="checkbox" checked={form.leadRotationRoleKeys.includes(r[0])} onChange={(e) => set('leadRotationRoleKeys', e.target.checked ? [...form.leadRotationRoleKeys, r[0]] : form.leadRotationRoleKeys.filter((k) => k !== r[0]))} />
                  {tx(r[1], r[2])}
                </label>
              ))}
            </div>
          </Field>
        )}
        {form.leadAssignment === 'by_municipality' && (
          <div className="stack tight">
            <strong>{tx('Agent for each area', 'Agente de cada zona')}</strong>
            <p className="small muted">{tx('Areas without an agent go to the property’s agent, then to the fallback above.', 'Las zonas sin agente van al agente del inmueble y después al indicado arriba.')}</p>
            <div className="grid2">
              {labels.list('municipalities').filter((m) => m.isActive).map((m) => (
                <div className="row" key={m.key} style={{ flexWrap: 'nowrap' }}>
                  <span style={{ flex: 1 }}>{pick(m.labelEn, m.labelEs)}</span>
                  <select className="input compact" style={{ width: 180 }} value={form.leadMunicipalityAgents[m.key!] ?? ''} onChange={(e) => {
                    const next = { ...form.leadMunicipalityAgents };
                    if (e.target.value) next[m.key!] = e.target.value;
                    else delete next[m.key!];
                    set('leadMunicipalityAgents', next);
                  }}>
                    <option value="">—</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}
        <Field label={tx('Working hours', 'Horario laboral')} hint={tx('The not-contacted alert only counts these hours.', 'El aviso de lead sin contactar solo cuenta estas horas.')}>
          <div className="row">
            {WEEKDAYS.map(([d, en, es]) => (
              <label key={d} className="check small">
                <input type="checkbox" checked={wh.days.includes(d)} onChange={(e) => set('workingHours', { ...wh, days: e.target.checked ? [...wh.days, d].sort() : wh.days.filter((x) => x !== d) })} />
                {tx(en, es)}
              </label>
            ))}
            <input className="input compact" style={{ width: 110 }} type="time" value={wh.start} onChange={(e) => set('workingHours', { ...wh, start: e.target.value })} aria-label={tx('From', 'Desde')} />
            <span>–</span>
            <input className="input compact" style={{ width: 110 }} type="time" value={wh.end} onChange={(e) => set('workingHours', { ...wh, end: e.target.value })} aria-label={tx('To', 'Hasta')} />
          </div>
        </Field>
      </div>
      <div className="card card-pad stack">
        <h3>{tx('Security and data', 'Seguridad y datos')}</h3>
        <div className="grid2">
          <Field label={tx('Sign out after inactivity (minutes)', 'Cerrar sesión tras inactividad (minutos)')}><input className="input" type="number" min={15} max={10080} value={form.sessionTimeoutMinutes} onChange={num('sessionTimeoutMinutes')} /></Field>
          <Field label={tx('Keep data of inactive contacts (months)', 'Conservar datos de contactos inactivos (meses)')} hint={tx('For GDPR. After this, the CRM asks to anonymise them.', 'Por el RGPD. Después, el CRM propone anonimizarlos.')}><input className="input" type="number" min={6} max={120} value={form.dataRetentionMonths} onChange={num('dataRetentionMonths')} /></Field>
        </div>
      </div>
      <div className="card card-pad stack">
        <h3>{tx('Reports', 'Informes')}</h3>
        <label className="check">
          <input type="checkbox" checked={form.monthlySummaryEmail ?? true} onChange={(e) => set('monthlySummaryEmail', e.target.checked)} />
          {tx('Email a summary of the month to the Super Admins on the 1st', 'Enviar a los Super Admin un resumen del mes el día 1')}
        </label>
        <div>
          <button type="button" className="btn small" disabled={testSummary.isPending} onClick={() => testSummary.mutate()}>
            {tx('Send me last month now', 'Envíame ahora el del mes pasado')}
          </button>
        </div>
        <ErrorAlert error={testSummary.error} />
      </div>
      <ErrorAlert error={save.error} />
      <div><button className="btn primary" disabled={save.isPending}>{tx('Save settings', 'Guardar ajustes')}</button></div>
    </form>
  );
}
