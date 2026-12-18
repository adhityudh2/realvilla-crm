import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_WORKING_HOURS, VISIBILITY_MODES, type AgencySettings } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { VISIBILITY_LABELS } from '../../labels';
import { ErrorAlert, Field, Loading, useToast } from '../../ui';
import { useDirectory, useLabels } from '../properties/shared';
import { SaveBar } from '@/components/save-bar';
import { SelectField } from '@/components/select-field';
import { SwitchRow } from '@/components/switch-row';
import { UnsavedChangesGuard } from '@/components/unsaved-guard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TimeField } from '@/components/date-field';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SendIcon } from 'lucide-react';
import { SettingsHeader, SettingsSection } from './Layout';
import { currencyOptions, timeZoneOptions } from '@/lib/intl-options';

const LOCALES = [
  { value: 'es', label: 'Español' },
  { value: 'en', label: 'English' },
];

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
  const { tx, pick, locale } = useI18n();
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
  const daysOf = (txt: string) => txt.split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n));
  const dirty = !!q.data && JSON.stringify({ ...form, exclusivityReminderDays: daysOf(days) }) !== JSON.stringify(q.data);
  const userOptions = users.map((u) => ({ value: u.id, label: `${u.firstName} ${u.lastName}`.trim() }));
  const participantEdits = form.dealParticipantEdits ?? ['offer'];
  const zoneOptions = timeZoneOptions(form.timeZone);
  const moneyOptions = currencyOptions(locale, form.currency);
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
      <UnsavedChangesGuard dirty={dirty} />
      <SettingsHeader title={tx('Agency', 'Agencia')} description={tx('Rules that apply to everyone in the CRM.', 'Reglas que se aplican a todos en el CRM.')} />
      <SettingsSection title={tx('General', 'General')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Agency name', 'Nombre de la agencia')}><Input value={form.agencyName} onChange={(e) => set('agencyName', e.target.value)} required /></Field>
          <Field label={tx('Default language', 'Idioma por defecto')}>
            <SelectField value={form.defaultLocale} onChange={(v) => set('defaultLocale', v as 'en' | 'es')} options={LOCALES} />
          </Field>
          <Field label={tx('Time zone', 'Zona horaria')}>
            <SelectField aria-label={tx('Time zone', 'Zona horaria')} value={form.timeZone} onChange={(v) => v && set('timeZone', v)} options={zoneOptions} />
          </Field>
          <Field label={tx('Currency', 'Moneda')}>
            <SelectField aria-label={tx('Currency', 'Moneda')} value={form.currency} onChange={(v) => v && set('currency', v)} options={moneyOptions} />
          </Field>
        </div>
      </SettingsSection>
      <SettingsSection title={tx('Sharing between agents', 'Compartir entre agentes')} description={tx('Who sees and changes a colleague’s clients and deals.', 'Quién ve y cambia los clientes y operaciones de un compañero.')}>
        <Field label={tx('How agents see colleagues’ buyers and owners', 'Cómo ven los agentes los compradores y propietarios de sus compañeros')} hint={tx(VISIBILITY_LABELS[form.colleagueVisibility][2], VISIBILITY_LABELS[form.colleagueVisibility][3])}>
          <SelectField
            value={form.colleagueVisibility}
            onChange={(v) => set('colleagueVisibility', v as AgencySettings['colleagueVisibility'])}
            options={VISIBILITY_MODES.map((v) => ({ value: v, label: tx(VISIBILITY_LABELS[v][0], VISIBILITY_LABELS[v][1]) }))}
          />
        </Field>
        <Field label={tx('When two agents register the same contact', 'Cuando dos agentes registran el mismo contacto')}>
          <SelectField
            value={form.duplicateOwnership}
            onChange={(v) => set('duplicateOwnership', v as AgencySettings['duplicateOwnership'])}
            options={[
              { value: 'first_registered', label: tx('The first agent keeps it', 'Lo mantiene el primer agente') },
              { value: 'admin_decides', label: tx('An admin decides', 'Decide un administrador') },
              { value: 'shared', label: tx('They share it', 'Lo comparten') },
            ]}
          />
        </Field>
        <div className="divide-y rounded-lg border px-3">
          <SwitchRow
            checked={form.agentsShareOwnClients ?? true}
            onChange={(v) => set('agentsShareOwnClients', v)}
            label={tx('Agents can share their own clients and hand them to a colleague', 'Los agentes pueden compartir sus propios clientes y pasárselos a un compañero')}
            description={tx('Without a manager. Managers can always do it.', 'Sin un responsable. Los responsables siempre pueden.')}
          />
          <SwitchRow
            checked={form.collaborationRequests ?? true}
            onChange={(v) => set('collaborationRequests', v)}
            label={tx('Agents can ask to collaborate on a colleague’s client', 'Los agentes pueden pedir colaborar en el cliente de un compañero')}
            description={tx('The client’s agent accepts or declines.', 'El agente del cliente acepta o rechaza.')}
          />
        </div>
        <div className="flex flex-col gap-2">
          <div>
            <div className="text-sm font-medium">{tx('On a colleague’s deal, the buyer’s agent and the listing agent can change', 'En la operación de un compañero, el agente del comprador y el captador pueden cambiar')}</div>
            <p className="mt-0.5 text-xs text-muted-foreground">{tx('They can always read the deal, add notes, tasks and documents, and read the buyer. The deal’s agent and managers can change everything.', 'Siempre pueden ver la operación, añadir notas, tareas y documentos, y ver al comprador. El agente de la operación y los responsables pueden cambiarlo todo.')}</p>
          </div>
          <ToggleGroup type="multiple" variant="outline" size="sm" className="flex-wrap" value={participantEdits} onValueChange={(v) => set('dealParticipantEdits', v as typeof participantEdits)}>
            {([
              ['stage', 'The stage', 'La etapa'],
              ['general', 'Title, agents and dates', 'Título, agentes y fechas'],
              ['offer', 'Offers and prices', 'Ofertas y precios'],
              ['commission', 'Commission', 'Comisión'],
            ] as const).map(([k, en, es]) => (
              <ToggleGroupItem key={k} value={k} className="px-3">{tx(en, es)}</ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </SettingsSection>
      <SettingsSection title={tx('Website leads', 'Leads de la web')} description={tx('Who gets a new lead, and who hears when nobody answers it.', 'Quién recibe un lead nuevo y a quién se avisa si nadie lo atiende.')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('New website leads go to', 'Los leads nuevos de la web van a')}>
            <SelectField
              value={form.leadAssignment}
              onChange={(v) => set('leadAssignment', v as AgencySettings['leadAssignment'])}
              options={[
                { value: 'by_property_agent', label: tx('The property’s agent', 'El agente del inmueble') },
                { value: 'round_robin', label: tx('Each agent in turn', 'Cada agente por turnos') },
                { value: 'by_municipality', label: tx('The agent for that area', 'El agente de esa zona') },
                { value: 'manual', label: tx('Nobody: an admin assigns them', 'Nadie: los asigna un administrador') },
              ]}
            />
          </Field>
          <Field label={tx('If nobody fits, leads go to', 'Si no encaja nadie, los leads van a')} hint={tx('Also used when assignment is manual.', 'También se usa cuando la asignación es manual.')}>
            <SelectField value={form.leadFallbackUserId ?? ''} onChange={(v) => set('leadFallbackUserId', v || null)} emptyLabel={tx('Nobody: managers are told', 'Nadie: se avisa a los responsables')} options={userOptions} />
          </Field>
        </div>
        {form.leadAssignment === 'round_robin' && (
          <div className="flex flex-col gap-2">
            <div className="text-sm font-medium">{tx('Roles that take turns', 'Roles que entran en el turno')}</div>
            <ToggleGroup type="multiple" variant="outline" size="sm" className="flex-wrap" value={form.leadRotationRoleKeys} onValueChange={(v) => set('leadRotationRoleKeys', v)}>
              {roles.map((r) => <ToggleGroupItem key={r[0]} value={r[0]} className="px-3">{tx(r[1], r[2])}</ToggleGroupItem>)}
            </ToggleGroup>
          </div>
        )}
        {form.leadAssignment === 'by_municipality' && (
          <div className="flex flex-col gap-2">
            <div>
              <div className="text-sm font-medium">{tx('Agent for each area', 'Agente de cada zona')}</div>
              <p className="mt-0.5 text-xs text-muted-foreground">{tx('Areas without an agent go to the property’s agent, then to the fallback above.', 'Las zonas sin agente van al agente del inmueble y después al indicado arriba.')}</p>
            </div>
            <div className="grid gap-x-6 rounded-lg border px-3 sm:grid-cols-2">
              {labels.list('municipalities').filter((m) => m.isActive).map((m) => (
                <div className="flex items-center justify-between gap-3 border-b py-2 last:border-b-0 sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0" key={m.key}>
                  <span className="min-w-0 truncate text-sm">{pick(m.labelEn, m.labelEs)}</span>
                  <SelectField
                    size="sm"
                    className="w-44 shrink-0"
                    aria-label={pick(m.labelEn, m.labelEs)}
                    value={form.leadMunicipalityAgents[m.key!] ?? ''}
                    emptyLabel="—"
                    options={userOptions}
                    onChange={(v) => {
                      const next = { ...form.leadMunicipalityAgents };
                      if (v) next[m.key!] = v;
                      else delete next[m.key!];
                      set('leadMunicipalityAgents', next);
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Alert if a new lead is not contacted within (hours)', 'Avisar si un lead nuevo no se contacta en (horas)')}><Input type="number" min={1} max={168} value={form.uncontactedLeadHours} onChange={num('uncontactedLeadHours')} /></Field>
          <Field label={tx('Who hears about leads not contacted in time', 'Quién se entera de los leads no contactados a tiempo')}>
            <SelectField
              value={form.leadEscalateTo}
              onChange={(v) => set('leadEscalateTo', v as AgencySettings['leadEscalateTo'])}
              options={[
                { value: 'both', label: tx('Managers and super admins', 'Responsables y superadministradores') },
                { value: 'managers', label: tx('Managers', 'Responsables') },
                { value: 'super_admins', label: tx('Super admins', 'Superadministradores') },
              ]}
            />
          </Field>
        </div>
        <div className="flex flex-col gap-2">
          <div>
            <div className="text-sm font-medium">{tx('Working hours', 'Horario laboral')}</div>
            <p className="mt-0.5 text-xs text-muted-foreground">{tx('The not-contacted alert only counts these hours.', 'El aviso de lead sin contactar solo cuenta estas horas.')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="multiple"
              variant="outline"
              size="sm"
              value={wh.days.map(String)}
              onValueChange={(v) => set('workingHours', { ...wh, days: v.map(Number).sort() })}
              aria-label={tx('Working days', 'Días laborables')}
            >
              {WEEKDAYS.map(([d, en, es]) => <ToggleGroupItem key={d} value={String(d)} className="px-2.5">{tx(en, es)}</ToggleGroupItem>)}
            </ToggleGroup>
            <div className="flex items-center gap-2">
              <TimeField className="w-28" value={wh.start} onChange={(v) => set('workingHours', { ...wh, start: v })} aria-label={tx('From', 'Desde')} />
              <span className="text-muted-foreground">–</span>
              <TimeField className="w-28" value={wh.end} onChange={(v) => set('workingHours', { ...wh, end: v })} aria-label={tx('To', 'Hasta')} />
            </div>
          </div>
        </div>
      </SettingsSection>
      <SettingsSection title={tx('Matching and reminders', 'Cruces y recordatorios')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Price margin when matching buyers (%)', 'Margen de precio al cruzar compradores (%)')} hint={tx('Shows homes slightly above a buyer’s budget.', 'Muestra inmuebles algo por encima del presupuesto.')}><Input type="number" min={0} max={50} step={0.5} value={form.stretchPricePercent} onChange={num('stretchPricePercent')} /></Field>
          <Field label={tx('Remind before an exclusive agreement ends (days)', 'Avisar antes de que acabe una exclusiva (días)')} hint={tx('Separate with commas, e.g. 30, 7', 'Separados por comas, p. ej. 30, 7')}><Input value={days} onChange={(e) => setDays(e.target.value)} /></Field>
        </div>
      </SettingsSection>
      <SettingsSection title={tx('Security and data', 'Seguridad y datos')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Sign out after inactivity (minutes)', 'Cerrar sesión tras inactividad (minutos)')}><Input type="number" min={15} max={10080} value={form.sessionTimeoutMinutes} onChange={num('sessionTimeoutMinutes')} /></Field>
          <Field label={tx('Keep data of inactive contacts (months)', 'Conservar datos de contactos inactivos (meses)')} hint={tx('For GDPR. After this, the CRM asks to anonymise them.', 'Por el RGPD. Después, el CRM propone anonimizarlos.')}><Input type="number" min={6} max={120} value={form.dataRetentionMonths} onChange={num('dataRetentionMonths')} /></Field>
        </div>
      </SettingsSection>
      <SettingsSection
        title={tx('Reports', 'Informes')}
        action={
          <Button type="button" variant="outline" size="sm" disabled={testSummary.isPending} onClick={() => testSummary.mutate()}>
            <SendIcon />
            {tx('Send me last month', 'Envíame el mes pasado')}
          </Button>
        }
      >
        <div className="-my-3">
          <SwitchRow
            checked={form.monthlySummaryEmail ?? true}
            onChange={(v) => set('monthlySummaryEmail', v)}
            label={tx('Monthly summary by email', 'Resumen mensual por correo')}
            description={tx('Sent to the Super Admins on the 1st of each month.', 'Se envía a los Super Admin el día 1 de cada mes.')}
          />
        </div>
        <ErrorAlert error={testSummary.error} />
      </SettingsSection>
      <SaveBar
        show={dirty}
        onDiscard={() => {
          setForm(q.data!);
          setDays(q.data!.exclusivityReminderDays.join(', '));
        }}
        onSave={() => save.mutate()}
        pending={save.isPending}
        saveLabel={tx('Save settings', 'Guardar ajustes')}
        error={save.error ? <ErrorAlert error={save.error} /> : null}
      />
    </form>
  );
}
