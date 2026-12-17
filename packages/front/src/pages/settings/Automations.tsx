import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SUPER_ADMIN_ROLE_KEY, type AgencySettings, type AutomationSettings } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, useToast } from '../../ui';
import { useStages } from '../contacts/shared';

type Key = keyof AutomationSettings;

const RULES: { key: Key; en: string; es: string; den: string; des: string; days?: [string, string] }[] = [
  { key: 'leadUncontacted', en: 'Lead not contacted in time', es: 'Lead no contactado a tiempo', den: 'Alerts the manager when a website lead waits too long. The hours are set under Agency.', des: 'Avisa al responsable cuando un lead de la web espera demasiado. Las horas se ajustan en Agencia.' },
  { key: 'buyerNoContact', en: 'Buyer without contact', es: 'Comprador sin contacto', den: 'Creates a follow-up task for the agent when a buyer has had no contact for a while.', des: 'Crea una tarea de seguimiento para el agente cuando un comprador lleva tiempo sin contacto.', days: ['Days without contact', 'Días sin contacto'] },
  { key: 'viewingReport', en: 'Viewing report', es: 'Informe de visita', den: 'Asks the agent for the report once a viewing has ended.', des: 'Pide el informe al agente cuando termina una visita.' },
  { key: 'viewingFeedback', en: 'Feedback after a viewing', es: 'Opinión tras la visita', den: 'Task to ask the buyers what they thought, a few days after the viewing.', des: 'Tarea para preguntar a los compradores qué les pareció, unos días después de la visita.', days: ['Days after the viewing', 'Días después de la visita'] },
  { key: 'onHoldReturn', en: 'Buyer back from pause', es: 'Comprador vuelve de pausa', den: 'Task on the date a buyer was put on hold until.', des: 'Tarea en la fecha hasta la que el comprador estaba en pausa.' },
  { key: 'newListingAlert', en: 'New or cheaper listing', es: 'Inmueble nuevo o más barato', den: 'Tells the agents of matching buyers when a property becomes available or drops its price.', des: 'Avisa a los agentes de compradores que encajan cuando un inmueble pasa a disponible o baja de precio.' },
  { key: 'propertyNoViewing', en: 'Property without viewings', es: 'Inmueble sin visitas', den: 'Alerts the agent when an available property has had no viewing for a while.', des: 'Avisa al agente cuando un inmueble disponible lleva tiempo sin visitas.', days: ['Days without a viewing', 'Días sin visita'] },
  { key: 'exclusivityExpiry', en: 'Exclusivity ending', es: 'Fin de la exclusiva', den: 'Alerts before an owner agreement ends. The days are set under Agency.', des: 'Avisa antes de que termine un encargo. Los días se ajustan en Agencia.' },
  { key: 'documentExpiry', en: 'Document expiring', es: 'Documento que caduca', den: 'Alerts before an energy certificate or a mortgage pre-approval expires.', des: 'Avisa antes de que caduque un certificado energético o una preaprobación hipotecaria.', days: ['Days before', 'Días antes'] },
];

/** Settings > Automations: the follow-up rules that create tasks and alerts by themselves. */
export function AutomationsPage() {
  const { tx, pick, errorText } = useI18n();
  const { me } = useSession();
  const stages = useStages('buyer');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['agency'], queryFn: () => api.get<AgencySettings>('/settings/agency') });
  const [form, setForm] = useState<AgencySettings | null>(null);
  useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.put('/settings/agency', form),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['agency'] });
      toast(tx('Automations saved', 'Automatizaciones guardadas'));
    },
  });
  const run = useMutation({
    mutationFn: () => api.post<Record<string, number>>('/settings/automations/run'),
    onSuccess: (r) => {
      const total = Object.values(r).reduce((a, b) => a + b, 0);
      toast(tx(`Done: ${total} new tasks or alerts`, `Hecho: ${total} tareas o avisos nuevos`));
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['my-day'] });
    },
    onError: (e) => toast(errorText(e), true),
  });
  if (q.isLoading || !form) return <Loading />;
  const a = form.automations;
  const setRule = <K extends Key>(k: K, v: Partial<AutomationSettings[K]>) => setForm({ ...form, automations: { ...a, [k]: { ...a[k], ...v } } });
  const stageDays = a.buyerNoContact.stageDays;

  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
      <div className="row between">
        <div>
          <h2>{tx('Automations', 'Automatizaciones')}</h2>
          <p className="muted">{tx('Rules that create tasks and alerts by themselves, every hour.', 'Reglas que crean tareas y avisos solas, cada hora.')}</p>
        </div>
        {me?.role.key === SUPER_ADMIN_ROLE_KEY && (
          <button type="button" className="btn" disabled={run.isPending} onClick={() => run.mutate()}>{tx('Run now', 'Ejecutar ahora')}</button>
        )}
      </div>
      <div className="card">
        <table className="table">
          <tbody>
            {RULES.map((r) => {
              const rule = a[r.key] as { enabled: boolean; days?: number };
              return (
                <tr key={r.key}>
                  <td style={{ width: 40 }}>
                    <input type="checkbox" checked={rule.enabled} onChange={(e) => setRule(r.key, { enabled: e.target.checked } as never)} aria-label={tx(r.en, r.es)} />
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{tx(r.en, r.es)}</div>
                    <div className="small muted">{tx(r.den, r.des)}</div>
                    {r.key === 'buyerNoContact' && rule.enabled && (
                      <div className="row small" style={{ marginTop: 8 }}>
                        {stages.stages
                          .filter((s): s is typeof s & { key: string } => !!s.key && s.key in stageDays)
                          .map((s) => (
                            <label key={s.key} className="row" style={{ gap: 4 }}>
                              {pick(s.labelEn, s.labelEs)}
                              <input
                                className="input"
                                type="number"
                                min={1}
                                max={365}
                                style={{ width: 64, height: 28 }}
                                value={stageDays[s.key]}
                                onChange={(e) => setRule('buyerNoContact', { stageDays: { ...stageDays, [s.key]: Number(e.target.value) } })}
                              />
                            </label>
                          ))}
                      </div>
                    )}
                  </td>
                  <td style={{ width: 170, textAlign: 'right' }}>
                    {r.days && rule.days != null && (
                      <label className="small muted">
                        {tx(...r.days)}
                        <input className="input" type="number" min={1} max={365} disabled={!rule.enabled} value={rule.days} onChange={(e) => setRule(r.key, { days: Number(e.target.value) } as never)} />
                      </label>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {save.error && <ErrorAlert error={save.error} />}
      <div><button className="btn primary" disabled={save.isPending}>{tx('Save', 'Guardar')}</button></div>
    </form>
  );
}
