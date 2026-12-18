import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INTEGRATIONS, PORTALS, fieldApplies, type IntegrationDefinition, type IntegrationView } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, useToast } from '../../ui';

type Form = { config: Record<string, string | string[]>; secrets: Record<string, string> };

/** Each integration's switch, settings and keys (brief: "each integration can be switched on and managed from the admin settings"). */
export function IntegrationsPage() {
  const { tx } = useI18n();
  const q = useQuery({ queryKey: ['integrations'], queryFn: () => api.get<IntegrationView[]>('/integrations') });
  if (q.isLoading) return <Loading />;
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>
        {tx(
          'Keys and passwords are kept encrypted and are never shown again after saving. To change one, type the new value.',
          'Las claves y contraseñas se guardan cifradas y no se vuelven a mostrar al guardarlas. Para cambiar una, escribe el valor nuevo.',
        )}
      </p>
      <ErrorAlert error={q.error} />
      {INTEGRATIONS.map((def) => {
        const v = q.data?.find((x) => x.key === def.key);
        return v ? <IntegrationCard key={def.key} def={def} view={v} /> : null;
      })}
    </div>
  );
}

function IntegrationCard({ def, view }: { def: IntegrationDefinition; view: IntegrationView }) {
  const { tx, pick, formatDate, errorText } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<Form>({ config: view.config, secrets: {} });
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
  return (
    <div className="card card-pad stack" id={def.key}>
      <div className="row">
        <h2 style={{ margin: 0 }}>{pick(def.name.en, def.name.es)}</h2>
        <span className={`badge ${status === 'on' ? 'ok' : status === 'error' ? 'danger' : ''}`}>
          {status === 'on' ? tx('On', 'Activa') : status === 'error' ? tx('Problem', 'Con problemas') : tx('Off', 'Desactivada')}
        </span>
        <span className="spacer" />
        {def.fields.length > 0 && (
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={view.enabled} disabled={save.isPending} onChange={(e) => save.mutate(e.target.checked)} />
            {tx('Switched on', 'Activada')}
          </label>
        )}
      </div>
      <p className="small" style={{ margin: 0 }}>{pick(def.description.en, def.description.es)}</p>
      <p className="small muted" style={{ margin: 0 }}>
        <strong>{tx('Needs: ', 'Necesita: ')}</strong>
        {pick(def.needs.en, def.needs.es)}
      </p>
      {view.lastError && <div className="alert error small">{view.lastError}</div>}
      {view.testError && (
        <div className="alert error small">
          {tx('Connection test failed, so nobody sees its buttons yet: ', 'La prueba de conexión ha fallado, así que nadie ve sus botones todavía: ')}
          {view.testError}
        </div>
      )}
      {view.testedAt && !view.testError && (
        <p className="small muted" style={{ margin: 0 }}>{tx('Connection tested', 'Conexión probada')} {formatDate(view.testedAt, true)}</p>
      )}
      {def.key === 'document_templates' && (
        <p className="small" style={{ margin: 0 }}>
          <a href="/settings/document-templates">{tx('Manage the templates', 'Gestionar las plantillas')}</a>
        </p>
      )}
      {def.fields.length > 0 && (
        <form
          className="stack tight"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(undefined);
          }}
        >
          <div className="grid2">
            {def.fields.filter((f) => fieldApplies(f, form.config)).map((f) => {
              const label = pick(f.label.en, f.label.es) + (f.required ? ' *' : '');
              const hint = f.help ? pick(f.help.en, f.help.es) : undefined;
              if (f.kind === 'multi') {
                const value = (form.config[f.key] as string[] | undefined) ?? [];
                return (
                  <Field key={f.key} label={label} hint={hint}>
                    <div className="row wrap" style={{ gap: 12 }}>
                      {f.options?.map((o) => (
                        <label key={o.key} className="row small" style={{ gap: 6 }}>
                          <input
                            type="checkbox"
                            checked={value.includes(o.key)}
                            onChange={(e) => setForm({ ...form, config: { ...form.config, [f.key]: e.target.checked ? [...value, o.key] : value.filter((x) => x !== o.key) } })}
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
                    <select className="input" value={(form.config[f.key] as string) ?? ''} onChange={(e) => setForm({ ...form, config: { ...form.config, [f.key]: e.target.value } })}>
                      <option value="">{tx('Choose…', 'Elige…')}</option>
                      {f.options?.map((o) => <option key={o.key} value={o.key}>{pick(o.label.en, o.label.es)}</option>)}
                    </select>
                  </Field>
                );
              }
              if (f.kind === 'secret') {
                const set = view.secretsSet.includes(f.key);
                if (f.multiline) {
                  return (
                    <Field key={f.key} label={label} hint={set ? tx('Saved. Paste a new value to change it.', 'Guardada. Pega un valor nuevo para cambiarla.') : hint}>
                      <textarea
                        className="input mono-text"
                        rows={5}
                        spellCheck={false}
                        placeholder={set ? '••••••••' : '-----BEGIN RSA PRIVATE KEY-----'}
                        value={form.secrets[f.key] ?? ''}
                        onChange={(e) => setForm({ ...form, secrets: { ...form.secrets, [f.key]: e.target.value } })}
                      />
                    </Field>
                  );
                }
                return (
                  <Field key={f.key} label={label} hint={set ? tx('Saved. Type a new value to change it.', 'Guardada. Escribe un valor nuevo para cambiarla.') : hint}>
                    <input
                      className="input"
                      type="password"
                      autoComplete="new-password"
                      placeholder={set ? '••••••••' : ''}
                      value={form.secrets[f.key] ?? ''}
                      onChange={(e) => setForm({ ...form, secrets: { ...form.secrets, [f.key]: e.target.value } })}
                    />
                  </Field>
                );
              }
              return (
                <Field key={f.key} label={label} hint={hint}>
                  <input className="input" value={(form.config[f.key] as string) ?? ''} maxLength={500} onChange={(e) => setForm({ ...form, config: { ...form.config, [f.key]: e.target.value } })} />
                </Field>
              );
            })}
          </div>
          <div className="row">
            <button className="btn primary small" disabled={save.isPending}>{tx('Save', 'Guardar')}</button>
            {view.configured && (
              <button type="button" className="btn small" disabled={test.isPending || save.isPending} onClick={() => test.mutate()}>
                {test.isPending ? tx('Testing…', 'Probando…') : tx('Test connection', 'Probar conexión')}
              </button>
            )}
          </div>
        </form>
      )}
      {def.key === 'portal_feeds' && feeds.length > 0 && (
        <div className="stack tight">
          <h3 style={{ margin: 0 }}>{tx('Feed addresses', 'Direcciones de los feeds')}</h3>
          <p className="small muted" style={{ margin: 0 }}>
            {tx(
              'Give each portal its address. The listings are those marked for that portal on their property page, available or reserved and with a price.',
              'Da a cada portal su dirección. Salen los inmuebles marcados para ese portal en su ficha, disponibles o reservados y con precio.',
            )}
          </p>
          {feeds.map((f) => (
            <div key={f.portal} className="row small" style={{ gap: 8 }}>
              <strong style={{ minWidth: 90 }}>{PORTALS.find((p) => p.key === f.portal)?.name ?? f.portal}</strong>
              <code className="feed-url">{f.url}</code>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => {
                  void navigator.clipboard?.writeText(f.url);
                  toast(tx('Copied', 'Copiado'));
                }}
              >
                {tx('Copy', 'Copiar')}
              </button>
            </div>
          ))}
          <div className="row">
            <button type="button" className="btn small" disabled={newKey.isPending} onClick={() => window.confirm(tx('The old addresses stop working. Continue?', 'Las direcciones antiguas dejarán de funcionar. ¿Continuar?')) && newKey.mutate()}>
              {tx('Make new addresses', 'Crear direcciones nuevas')}
            </button>
          </div>
        </div>
      )}
      {(def.key === 'google_calendar' || def.key === 'outlook_calendar') && typeof view.info.redirectUrl === 'string' && (
        <div className="stack tight">
          <h3 style={{ margin: 0 }}>{tx('Return address', 'Dirección de vuelta')}</h3>
          <p className="small muted" style={{ margin: 0 }}>
            {def.key === 'google_calendar'
              ? tx('Add it under Authorised redirect URIs of the OAuth client in Google Cloud.', 'Añádela en URI de redirección autorizados del cliente OAuth en Google Cloud.')
              : tx('Add it as a Web redirect URI in the app registration in Microsoft Entra.', 'Añádela como URI de redirección Web en el registro de la aplicación en Microsoft Entra.')}{' '}
            {tx('Once switched on, each person connects their calendar in Settings, Profile.', 'Una vez activada, cada persona conecta su calendario en Ajustes, Perfil.')}
          </p>
          <div className="row small" style={{ gap: 8 }}>
            <code className="feed-url">{view.info.redirectUrl as string}</code>
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                void navigator.clipboard?.writeText(view.info.redirectUrl as string);
                toast(tx('Copied', 'Copiado'));
              }}
            >
              {tx('Copy', 'Copiar')}
            </button>
          </div>
        </div>
      )}
      {def.key === 'whatsapp' && typeof view.info.webhookUrl === 'string' && (
        <div className="stack tight">
          <h3 style={{ margin: 0 }}>{tx('Replies and delivery', 'Respuestas y entregas')}</h3>
          <p className="small muted" style={{ margin: 0 }}>
            {tx(
              'In the Meta app, under WhatsApp, Configuration, set this callback address and verify token, and subscribe to "messages". Replies then show on the contact’s timeline, and a reply of STOP or BAJA ends automatic messages to them.',
              'En la app de Meta, en WhatsApp, Configuración, pon esta dirección de callback y este token de verificación, y suscríbete a "messages". Las respuestas aparecen en el historial del contacto, y quien responda STOP o BAJA deja de recibir mensajes automáticos.',
            )}
          </p>
          {[
            [tx('Callback address', 'Dirección de callback'), view.info.webhookUrl as string],
            [tx('Verify token', 'Token de verificación'), String(view.info.verifyToken ?? '')],
          ].map(([k, v]) => (
            <div key={k} className="row small" style={{ gap: 8 }}>
              <strong style={{ minWidth: 140 }}>{k}</strong>
              <code className="feed-url">{v}</code>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => {
                  void navigator.clipboard?.writeText(v);
                  toast(tx('Copied', 'Copiado'));
                }}
              >
                {tx('Copy', 'Copiar')}
              </button>
            </div>
          ))}
        </div>
      )}
      <ErrorAlert error={save.error ?? newKey.error} />
    </div>
  );
}
