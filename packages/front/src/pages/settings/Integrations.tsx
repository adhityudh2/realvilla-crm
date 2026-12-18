import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INTEGRATIONS, INTEGRATION_STEPS, PORTALS, fieldApplies, type IntegrationDefinition, type IntegrationView } from '@realvilla/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { SelectField } from '@/components/select-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { AlertTriangleIcon, CopyIcon, ExternalLinkIcon, KeyRoundIcon, PlugZapIcon, SettingsIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SettingsHeader } from './Layout';

type Form = { config: Record<string, string | string[]>; secrets: Record<string, string> };

/** Each integration's switch, settings and keys (brief: "each integration can be switched on and managed from the admin settings"). */
export function IntegrationsPage() {
  const { tx } = useI18n();
  const q = useQuery({ queryKey: ['integrations'], queryFn: () => api.get<IntegrationView[]>('/integrations') });
  if (q.isLoading) return <Loading />;
  const on = q.data?.filter((v) => v.enabled).length ?? 0;
  const cards = (scope: 'agency' | 'user_accounts') =>
    INTEGRATIONS.filter((d) => (d.scope ?? 'agency') === scope).map((def) => {
      const v = q.data?.find((x) => x.key === def.key);
      return v ? <IntegrationCard key={def.key} def={def} view={v} /> : null;
    });
  return (
    <div className="flex flex-col gap-4">
      <SettingsHeader
        title={tx('Agency integrations', 'Integraciones de la agencia')}
        description={tx(
          `${on} of ${INTEGRATIONS.length} switched on. These are set once for the whole agency, with keys from each provider's own account. Keys are kept encrypted and never shown again after saving; to change one, type the new value. Sample values are refused.`,
          `${on} de ${INTEGRATIONS.length} activadas. Se configuran una vez para toda la agencia, con las claves de la cuenta de cada proveedor. Las claves se guardan cifradas y no se vuelven a mostrar; para cambiar una, escribe el valor nuevo. Los valores de ejemplo se rechazan.`,
        )}
      />
      <ErrorAlert error={q.error} />
      <GroupHeading
        title={tx('For the whole agency', 'Para toda la agencia')}
        description={tx('One setup that everyone uses: nobody connects anything of their own.', 'Una sola configuración que usan todos: nadie conecta nada propio.')}
      />
      {cards('agency')}
      <GroupHeading
        title={tx('For each person’s own accounts', 'Para las cuentas de cada persona')}
        description={tx(
          'Set up the agency’s app once here. Then each person connects their own calendar in Settings, My connections, with one button: they pick their account, allow access once, and they are connected.',
          'Configura aquí una vez la app de la agencia. Después cada persona conecta su propio calendario en Ajustes, Mis conexiones, con un botón: elige su cuenta, da acceso una vez y queda conectada.',
        )}
      />
      {cards('user_accounts')}
    </div>
  );
}

function GroupHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mt-2">
      <h3 className="font-sans text-sm font-semibold normal-case tracking-normal">{title}</h3>
      <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

/** A value to hand to another service, with a copy button. */
function CopyRow({ label, value }: { label: string; value: string }) {
  const { tx } = useI18n();
  const toast = useToast();
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
      <span className="text-sm font-medium sm:w-36 sm:shrink-0">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border bg-muted px-2 py-1.5 font-mono text-xs" title={value}>{value}</code>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label={tx('Copy', 'Copiar')}
          onClick={() => {
            void navigator.clipboard?.writeText(value);
            toast(tx('Copied', 'Copiado'));
          }}
        >
          <CopyIcon />
        </Button>
      </div>
    </div>
  );
}

function Extra({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <div>
        <h4 className="text-sm font-semibold">{title}</h4>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function IntegrationCard({ def, view }: { def: IntegrationDefinition; view: IntegrationView }) {
  const { tx, pick, formatDate, errorText } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<Form>({ config: view.config, secrets: {} });
  const [confirmNewKey, setConfirmNewKey] = useState(false);
  // Integrations nobody has set up yet stay one short card until someone chooses to set them up.
  const [open, setOpen] = useState(view.enabled || view.configured || def.fields.length === 0);
  useEffect(() => setForm({ config: view.config, secrets: {} }), [view]);
  const save = useMutation({
    mutationFn: (enabled?: boolean) => api.put<IntegrationView>(`/integrations/${def.key}`, { enabled, config: form.config, secrets: form.secrets }),
    onSuccess: async (r) => {
      qc.setQueryData<IntegrationView[]>(['integrations'], (old) => old?.map((x) => (x.key === r.key ? r : x)));
      await qc.invalidateQueries({ queryKey: ['portals'] });
      await qc.invalidateQueries({ queryKey: ['integrations-available'] });
      toast(tx('Saved', 'Guardado'));
    },
  });
  const newKey = useMutation({
    mutationFn: () => api.post<IntegrationView>('/integrations/portal_feeds/new-key'),
    onSuccess: (r) => {
      setConfirmNewKey(false);
      qc.setQueryData<IntegrationView[]>(['integrations'], (old) => old?.map((x) => (x.key === r.key ? r : x)));
      toast(tx('New feed addresses made. Give them to each portal.', 'Nuevas direcciones creadas. Dáselas a cada portal.'));
    },
  });
  const test = useMutation({
    mutationFn: () => api.post<IntegrationView>(`/integrations/${def.key}/test`),
    onSuccess: async (r) => {
      qc.setQueryData<IntegrationView[]>(['integrations'], (old) => old?.map((x) => (x.key === r.key ? r : x)));
      await qc.invalidateQueries({ queryKey: ['integrations-available'] });
      toast(r.testError ? tx('The test failed. See the message on the card.', 'La prueba ha fallado. Mira el mensaje en la tarjeta.') : tx('Connection works', 'La conexión funciona'), !!r.testError);
    },
    onError: (e) => toast(errorText(e), true),
  });
  const status = view.enabled ? (view.lastError || view.testError ? 'error' : 'on') : 'off';
  const feeds = (view.info.feeds as { portal: string; url: string }[] | undefined) ?? [];
  const dirty = JSON.stringify(form.config) !== JSON.stringify(view.config) || Object.values(form.secrets).some(Boolean);
  const setConfig = (k: string, v: string | string[]) => setForm({ ...form, config: { ...form.config, [k]: v } });
  const setSecret = (k: string, v: string) => setForm({ ...form, secrets: { ...form.secrets, [k]: v } });
  return (
    <Card id={def.key} className="scroll-mt-20 gap-0 py-0">
      <div className="flex items-start gap-3 border-b px-4 py-3 sm:px-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-sans text-base font-semibold normal-case tracking-normal">{pick(def.name.en, def.name.es)}</h3>
            <Badge variant={status === 'on' ? 'success' : status === 'error' ? 'destructive' : 'secondary'}>
              {status === 'on' ? tx('On', 'Activa') : status === 'error' ? tx('Problem', 'Con problemas') : tx('Off', 'Desactivada')}
            </Badge>
            {typeof view.info.connectedUsers === 'number' && view.enabled && (
              <Badge variant="outline">
                {view.info.connectedUsers === 1
                  ? tx('1 person connected', '1 persona conectada')
                  : tx(`${view.info.connectedUsers} people connected`, `${view.info.connectedUsers} personas conectadas`)}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{pick(def.description.en, def.description.es)}</p>
        </div>
        {def.fields.length > 0 && (
          <Switch
            checked={view.enabled}
            disabled={save.isPending}
            onCheckedChange={(on) => save.mutate(on)}
            aria-label={tx(`Switch ${pick(def.name.en, def.name.es)} on or off`, `Activar o desactivar ${pick(def.name.en, def.name.es)}`)}
          />
        )}
      </div>
      <CardContent className="flex flex-col gap-4 px-4 py-4 sm:px-5">
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{tx('Needs: ', 'Necesita: ')}</span>
          {pick(def.needs.en, def.needs.es)}
        </p>
        <details className="group rounded-md border bg-muted/30 px-3 py-2 text-sm" open={!view.configured || undefined}>
          <summary className="cursor-pointer font-medium select-none">{tx('How to set it up', 'Cómo configurarla')}</summary>
          <ol className="mt-2 mb-1 flex list-decimal flex-col gap-1.5 pl-5 text-muted-foreground">
            {INTEGRATION_STEPS[def.key].map((step, i) => (
              <li key={i}>{pick(step.en, step.es)}</li>
            ))}
          </ol>
        </details>
        {view.lastError && (
          <Alert variant="destructive">
            <AlertTriangleIcon />
            <AlertDescription>{view.lastError}</AlertDescription>
          </Alert>
        )}
        {view.testError && (
          <Alert variant="destructive">
            <AlertTriangleIcon />
            <AlertDescription>
              {tx('Connection test failed, so nobody sees its buttons yet: ', 'La prueba de conexión ha fallado, así que nadie ve sus botones todavía: ')}
              {view.testError}
            </AlertDescription>
          </Alert>
        )}
        {def.key === 'document_templates' && (
          <div>
            <Button variant="outline" size="sm" asChild>
              <Link to="/settings/document-templates">
                <ExternalLinkIcon />
                {tx('Manage the templates', 'Gestionar las plantillas')}
              </Link>
            </Button>
          </div>
        )}
        {!open && (
          <div>
            <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
              <SettingsIcon />
              {tx('Set up', 'Configurar')}
            </Button>
          </div>
        )}
        {open && def.fields.length > 0 && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(undefined);
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              {def.fields.filter((f) => fieldApplies(f, form.config)).map((f) => {
                const label = pick(f.label.en, f.label.es) + (f.required ? ' *' : '');
                const hint = f.help ? pick(f.help.en, f.help.es) : undefined;
                if (f.kind === 'multi') {
                  const value = (form.config[f.key] as string[] | undefined) ?? [];
                  return (
                    <Field key={f.key} label={label} hint={hint}>
                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {f.options?.map((o) => (
                          <label key={o.key} className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox
                              checked={value.includes(o.key)}
                              onCheckedChange={(on) => setConfig(f.key, on === true ? [...value, o.key] : value.filter((x) => x !== o.key))}
                            />
                            {pick(o.label.en, o.label.es)}
                          </label>
                        ))}
                      </div>
                    </Field>
                  );
                }
                if (f.kind === 'select') {
                  return (
                    <Field key={f.key} label={label} hint={hint}>
                      <SelectField
                        value={(form.config[f.key] as string) ?? ''}
                        onChange={(v) => setConfig(f.key, v)}
                        placeholder={tx('Choose…', 'Elige…')}
                        options={(f.options ?? []).map((o) => ({ value: o.key, label: pick(o.label.en, o.label.es) }))}
                      />
                    </Field>
                  );
                }
                if (f.kind === 'secret') {
                  const set = view.secretsSet.includes(f.key);
                  const secretHint = set
                    ? f.multiline
                      ? tx('Saved. Paste a new value to change it.', 'Guardada. Pega un valor nuevo para cambiarla.')
                      : tx('Saved. Type a new value to change it.', 'Guardada. Escribe un valor nuevo para cambiarla.')
                    : hint;
                  return (
                    <Field key={f.key} label={label} hint={secretHint}>
                      {f.multiline ? (
                        <Textarea
                          className="font-mono text-xs"
                          rows={5}
                          spellCheck={false}
                          placeholder={set ? '••••••••' : '-----BEGIN RSA PRIVATE KEY-----'}
                          value={form.secrets[f.key] ?? ''}
                          onChange={(e) => setSecret(f.key, e.target.value)}
                        />
                      ) : (
                        <Input type="password" autoComplete="new-password" placeholder={set ? '••••••••' : ''} value={form.secrets[f.key] ?? ''} onChange={(e) => setSecret(f.key, e.target.value)} />
                      )}
                    </Field>
                  );
                }
                return (
                  <Field key={f.key} label={label} hint={hint}>
                    <Input value={(form.config[f.key] as string) ?? ''} maxLength={500} onChange={(e) => setConfig(f.key, e.target.value)} />
                  </Field>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" disabled={save.isPending || !dirty}>{save.isPending ? tx('Saving…', 'Guardando…') : tx('Save', 'Guardar')}</Button>
              {view.configured && (
                <Button type="button" variant="outline" size="sm" disabled={test.isPending || save.isPending} onClick={() => test.mutate()}>
                  <PlugZapIcon />
                  {test.isPending ? tx('Testing…', 'Probando…') : tx('Test connection', 'Probar conexión')}
                </Button>
              )}
              {view.testedAt && !view.testError && (
                <span className="text-xs text-muted-foreground">{tx('Tested', 'Probada')} {formatDate(view.testedAt, true)}</span>
              )}
            </div>
          </form>
        )}
        {def.key === 'portal_feeds' && feeds.length > 0 && (
          <Extra
            title={tx('Feed addresses', 'Direcciones de los feeds')}
            description={tx(
              'Give each portal its address. The listings are those marked for that portal on their property page, available or reserved and with a price.',
              'Da a cada portal su dirección. Salen los inmuebles marcados para ese portal en su ficha, disponibles o reservados y con precio.',
            )}
          >
            {feeds.map((f) => <CopyRow key={f.portal} label={PORTALS.find((p) => p.key === f.portal)?.name ?? f.portal} value={f.url} />)}
            <div>
              <Button type="button" variant="outline" size="sm" disabled={newKey.isPending} onClick={() => setConfirmNewKey(true)}>
                <KeyRoundIcon />
                {tx('Make new addresses', 'Crear direcciones nuevas')}
              </Button>
            </div>
          </Extra>
        )}
        {(def.key === 'google_calendar' || def.key === 'outlook_calendar') && typeof view.info.redirectUrl === 'string' && (
          <Extra
            title={tx('Return address', 'Dirección de vuelta')}
            description={`${
              def.key === 'google_calendar'
                ? tx('Add it under Authorised redirect URIs of the OAuth client in Google Cloud.', 'Añádela en URI de redirección autorizados del cliente OAuth en Google Cloud.')
                : tx('Add it as a Web redirect URI in the app registration in Microsoft Entra.', 'Añádela como URI de redirección Web en el registro de la aplicación en Microsoft Entra.')
            } ${tx('Once switched on, each person connects their calendar in Settings, My connections.', 'Una vez activada, cada persona conecta su calendario en Ajustes, Mis conexiones.')}`}
          >
            <CopyRow label={tx('Redirect URI', 'URI de redirección')} value={view.info.redirectUrl} />
          </Extra>
        )}
        {def.key === 'whatsapp' && typeof view.info.webhookUrl === 'string' && (
          <Extra
            title={tx('Replies and delivery', 'Respuestas y entregas')}
            description={tx(
              'In the Meta app, under WhatsApp, Configuration, set this callback address and verify token, and subscribe to "messages". Every message then shows in the CRM under WhatsApp, where the team reads and answers it, and on the contact’s timeline. A reply of STOP or BAJA ends automatic messages to them. Once the number is on the API, the WhatsApp app on the phone no longer opens it, so the CRM is where the chats live.',
              'En la app de Meta, en WhatsApp, Configuración, pon esta dirección de callback y este token de verificación, y suscríbete a "messages". Así cada mensaje aparece en el CRM, en WhatsApp, donde el equipo lo lee y responde, y en el historial del contacto. Quien responda STOP o BAJA deja de recibir mensajes automáticos. Cuando el número pasa a la API, la app de WhatsApp del móvil ya no lo abre, así que las conversaciones están en el CRM.',
            )}
          >
            <CopyRow label={tx('Callback address', 'Dirección de callback')} value={view.info.webhookUrl} />
            <CopyRow label={tx('Verify token', 'Token de verificación')} value={String(view.info.verifyToken ?? '')} />
          </Extra>
        )}
        <ErrorAlert error={save.error ?? newKey.error} />
      </CardContent>
      {confirmNewKey && (
        <Modal
          title={tx('Make new feed addresses?', '¿Crear direcciones nuevas?')}
          onClose={() => setConfirmNewKey(false)}
          footer={
            <Button variant="destructive" disabled={newKey.isPending} onClick={() => newKey.mutate()}>
              {tx('Make new addresses', 'Crear direcciones nuevas')}
            </Button>
          }
        >
          <p className="text-sm">{tx('The old addresses stop working, so each portal needs its new one.', 'Las direcciones antiguas dejarán de funcionar, así que cada portal necesita la nueva.')}</p>
        </Modal>
      )}
    </Card>
  );
}
