import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SUPER_ADMIN_ROLE_KEY,
  type AgencySettings,
  type AutomationSettings,
} from "@realvilla/shared";
import { useEffect, useState } from "react";
import { api } from "../../api";
import { useSession } from "../../auth";
import { useI18n } from "../../i18n";
import { ErrorAlert, Loading, useToast } from "../../ui";
import { useStages } from "../contacts/shared";
import { SaveBar } from "@/components/save-bar";
import { UnsavedChangesGuard } from "@/components/unsaved-guard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { PlayIcon } from "lucide-react";
import { SettingsHeader } from "./Layout";

type Key = keyof AutomationSettings;

const RULES: {
  key: Key;
  en: string;
  es: string;
  den: string;
  des: string;
  days?: [string, string];
}[] = [
  {
    key: "leadUncontacted",
    en: "Lead not contacted in time",
    es: "Lead no contactado a tiempo",
    den: "Alerts the manager when a website lead waits too long. The hours are set under Agency.",
    des: "Avisa al responsable cuando un lead de la web espera demasiado. Las horas se ajustan en Agencia.",
  },
  {
    key: "buyerNoContact",
    en: "Buyer without contact",
    es: "Comprador sin contacto",
    den: "Creates a follow-up task for the agent when a buyer has had no contact for a while.",
    des: "Crea una tarea de seguimiento para el agente cuando un comprador lleva tiempo sin contacto.",
    days: ["Days without contact", "Días sin contacto"],
  },
  {
    key: "viewingReport",
    en: "Viewing report",
    es: "Informe de visita",
    den: "Asks the agent for the report once a viewing has ended.",
    des: "Pide el informe al agente cuando termina una visita.",
  },
  {
    key: "viewingFeedback",
    en: "Feedback after a viewing",
    es: "Opinión tras la visita",
    den: "Task to ask the buyers what they thought, a few days after the viewing.",
    des: "Tarea para preguntar a los compradores qué les pareció, unos días después de la visita.",
    days: ["Days after the viewing", "Días después de la visita"],
  },
  {
    key: "onHoldReturn",
    en: "Buyer back from pause",
    es: "Comprador vuelve de pausa",
    den: "Task on the date a buyer was put on hold until.",
    des: "Tarea en la fecha hasta la que el comprador estaba en pausa.",
  },
  {
    key: "newListingAlert",
    en: "New or cheaper listing",
    es: "Inmueble nuevo o más barato",
    den: "Tells the agents of matching buyers when a property becomes available or drops its price.",
    des: "Avisa a los agentes de compradores que encajan cuando un inmueble pasa a disponible o baja de precio.",
  },
  {
    key: "propertyNoViewing",
    en: "Property without viewings",
    es: "Inmueble sin visitas",
    den: "Alerts the agent when an available property has had no viewing for a while.",
    des: "Avisa al agente cuando un inmueble disponible lleva tiempo sin visitas.",
    days: ["Days without a viewing", "Días sin visita"],
  },
  {
    key: "exclusivityExpiry",
    en: "Exclusivity ending",
    es: "Fin de la exclusiva",
    den: "Alerts before an owner agreement ends. The days are set under Agency.",
    des: "Avisa antes de que termine un encargo. Los días se ajustan en Agencia.",
  },
  {
    key: "documentExpiry",
    en: "Document expiring",
    es: "Documento que caduca",
    den: "Alerts before an energy certificate or a mortgage pre-approval expires.",
    des: "Avisa antes de que caduque un certificado energético o una preaprobación hipotecaria.",
    days: ["Days before", "Días antes"],
  },
];

/** Settings > Automations: the follow-up rules that create tasks and alerts by themselves. */
export function AutomationsPage() {
  const { tx, pick, errorText } = useI18n();
  const { me } = useSession();
  const stages = useStages("buyer");
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["agency"],
    queryFn: () => api.get<AgencySettings>("/settings/agency"),
  });
  const [form, setForm] = useState<AgencySettings | null>(null);
  useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.put("/settings/agency", form),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["agency"] });
      toast(tx("Automations saved", "Automatizaciones guardadas"));
    },
  });
  const run = useMutation({
    mutationFn: () =>
      api.post<Record<string, number>>("/settings/automations/run"),
    onSuccess: (r) => {
      const total = Object.values(r).reduce((a, b) => a + b, 0);
      toast(
        tx(
          `Done: ${total} new tasks or alerts`,
          `Hecho: ${total} tareas o avisos nuevos`,
        ),
      );
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["my-day"] });
    },
    onError: (e) => toast(errorText(e), true),
  });
  if (q.isLoading || !form) return <Loading />;
  const a = form.automations;
  const setRule = <K extends Key>(k: K, v: Partial<AutomationSettings[K]>) =>
    setForm({ ...form, automations: { ...a, [k]: { ...a[k], ...v } } });
  const stageDays = a.buyerNoContact.stageDays;

  const dirty =
    JSON.stringify(form.automations) !== JSON.stringify(q.data!.automations);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => (e.preventDefault(), save.mutate())}
    >
      <UnsavedChangesGuard dirty={dirty} />
      <SettingsHeader
        title={tx("Automations", "Automatizaciones")}
        description={tx(
          "Rules that create tasks and alerts by themselves, every hour.",
          "Reglas que crean tareas y avisos solas, cada hora.",
        )}
        action={
          me?.role.key === SUPER_ADMIN_ROLE_KEY && (
            <Button
              type="button"
              variant="outline"
              disabled={run.isPending || dirty}
              title={
                dirty
                  ? tx("Save your changes first", "Guarda antes tus cambios")
                  : undefined
              }
              onClick={() => run.mutate()}
            >
              <PlayIcon />
              {tx("Run now", "Ejecutar ahora")}
            </Button>
          )
        }
      />
      <Card className="gap-0 divide-y py-0">
        {RULES.map((r) => {
          const rule = a[r.key] as { enabled: boolean; days?: number };
          const id = `auto-${r.key}`;
          return (
            <div
              key={r.key}
              className="flex items-start gap-3 px-4 py-3.5 sm:px-5"
            >
              <Switch
                id={id}
                className="mt-0.5"
                checked={rule.enabled}
                onCheckedChange={(v) => setRule(r.key, { enabled: v } as never)}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor={id}
                    className="cursor-pointer text-sm font-medium"
                  >
                    {tx(r.en, r.es)}
                  </label>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {tx(r.den, r.des)}
                  </p>
                  {r.key === "buyerNoContact" && rule.enabled && (
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                      {stages.stages
                        .filter(
                          (s): s is typeof s & { key: string } =>
                            !!s.key && s.key in stageDays,
                        )
                        .map((s) => (
                          <label
                            key={s.key}
                            className="flex items-center gap-2 text-xs text-muted-foreground"
                          >
                            {pick(s.labelEn, s.labelEs)}
                            <Input
                              className="h-8 w-16 tabular-nums"
                              type="number"
                              min={1}
                              max={365}
                              value={stageDays[s.key]}
                              onChange={(e) =>
                                setRule("buyerNoContact", {
                                  stageDays: {
                                    ...stageDays,
                                    [s.key]: Number(e.target.value),
                                  },
                                })
                              }
                            />
                          </label>
                        ))}
                    </div>
                  )}
                </div>
                {r.days && rule.days != null && (
                  <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground sm:w-48 sm:justify-end">
                    {tx(...r.days)}
                    <Input
                      className="h-8 w-16 tabular-nums"
                      type="number"
                      min={1}
                      max={365}
                      disabled={!rule.enabled}
                      value={rule.days}
                      onChange={(e) =>
                        setRule(r.key, {
                          days: Number(e.target.value),
                        } as never)
                      }
                    />
                  </label>
                )}
              </div>
            </div>
          );
        })}
      </Card>
      <SaveBar
        show={dirty}
        onDiscard={() => setForm(q.data!)}
        onSave={() => save.mutate()}
        pending={save.isPending}
        saveLabel={tx("Save", "Guardar")}
        error={save.error ? <ErrorAlert error={save.error} /> : null}
      />
    </form>
  );
}
