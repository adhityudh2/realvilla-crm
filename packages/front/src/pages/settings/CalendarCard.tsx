import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CALENDAR_PROVIDER_NAMES, type CalendarConnectionView, type CalendarProvider } from '@realvilla/shared';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSession } from '../../auth';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, useToast } from '../../ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CalendarDaysIcon, CalendarOffIcon, PlugIcon, RefreshCwIcon } from 'lucide-react';
import { SettingsSection } from './Layout';

interface Mine {
  available: CalendarProvider[];
  connections: CalendarConnectionView[];
}

const RESULTS: Record<string, [string, string, boolean]> = {
  connected: ['Calendar connected. Your appointments are being copied.', 'Calendario conectado. Tus citas se están copiando.', true],
  declined: ['The calendar was not connected: access was not given.', 'No se conectó el calendario: no se dio acceso.', false],
  expired: ['That took too long. Try connecting again.', 'Ha tardado demasiado. Vuelve a intentarlo.', false],
  off: ['An admin has switched this calendar off.', 'Un administrador ha desactivado este calendario.', false],
  error: ['The calendar could not be connected. Try again, or ask an admin to check the settings.', 'No se pudo conectar el calendario. Vuelve a intentarlo o pide a un administrador que revise los ajustes.', false],
};

/** Each person connects their own Google or Outlook calendar; appointments go both ways. */
export function CalendarCard() {
  const { tx, formatDate } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const manage = useSession().flag('settings.manage');
  const [params, setParams] = useSearchParams();
  const q = useQuery({ queryKey: ['calendar-sync'], queryFn: () => api.get<Mine>('/calendar-sync') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['calendar-sync'] });
  const connect = useMutation({
    mutationFn: (p: CalendarProvider) => api.post<{ url: string }>(`/calendar-sync/${p}/connect`, {}),
    onSuccess: (r) => window.location.assign(r.url),
  });
  const sync = useMutation({ mutationFn: (p: CalendarProvider) => api.post(`/calendar-sync/${p}/sync`, {}), onSuccess: () => (toast(tx('Synced', 'Sincronizado')), refresh()), onError: refresh });
  const remove = useMutation({ mutationFn: (p: CalendarProvider) => api.del(`/calendar-sync/${p}`), onSuccess: refresh });

  const result = params.get('calendar');
  useEffect(() => {
    if (!result) return;
    const r = RESULTS[result] ?? RESULTS.error;
    toast(tx(r[0], r[1]));
    params.delete('calendar');
    setParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const data = q.data;
  if (q.isLoading) return <Loading />;
  if (!data) return <ErrorAlert error={q.error} />;
  if (!data.available.length && !data.connections.length) {
    return (
      <SettingsSection
        title={tx('Your calendar', 'Tu calendario')}
        description={tx('Copy your CRM appointments to your own Google or Outlook calendar and see your other events here as busy.', 'Copia tus citas del CRM a tu propio calendario de Google u Outlook y ve aquí tus otros eventos como ocupado.')}
      >
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-8 text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground"><CalendarOffIcon className="size-5" /></span>
          <div className="flex flex-col gap-1">
            <p className="font-medium">{tx('Calendar sync is not switched on yet', 'La sincronización de calendario aún no está activada')}</p>
            <p className="max-w-md text-sm text-muted-foreground">
              {manage
                ? tx(
                    'Google Calendar and Outlook first need the agency’s app keys, set once in Settings, Agency integrations. After that, each person connects their own calendar here with one button.',
                    'Google Calendar y Outlook necesitan antes las claves de la app de la agencia, que se ponen una vez en Ajustes, Integraciones de la agencia de la agencia. Después, cada persona conecta aquí su propio calendario con un botón.',
                  )
                : tx(
                    'Ask an admin to set up the Google or Microsoft app in Agency integrations. Then you connect your calendar here with one button. Your appointments still show in the CRM calendar meanwhile.',
                    'Pide a un administrador que configure la app de Google o de Microsoft en Integraciones de la agencia. Después conectas aquí tu calendario con un botón. Mientras tanto tus citas siguen en el calendario del CRM.',
                  )}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {manage && (
              <Button asChild>
                <Link to="/settings/integrations">
                  <PlugIcon />
                  {tx('Set up in Agency integrations', 'Configurar en Integraciones de la agencia')}
                </Link>
              </Button>
            )}
            <Button variant="outline" asChild>
              <Link to="/calendar">
                <CalendarDaysIcon />
                {tx('Open the CRM calendar', 'Abrir el calendario del CRM')}
              </Link>
            </Button>
          </div>
        </div>
      </SettingsSection>
    );
  }
  const providers = [...new Set<CalendarProvider>([...data.available, ...data.connections.map((c) => c.provider)])];
  return (
    <SettingsSection
      title={tx('Your calendar', 'Tu calendario')}
      description={tx(
        'Connect your own calendar: your CRM appointments are copied there and kept up to date, a change of time there comes back here, and your other events show here as busy so clashes are caught. Private events come in as "Busy" only.',
        'Conecta tu propio calendario: tus citas del CRM se copian allí y se mantienen al día, un cambio de hora allí vuelve aquí, y tus otros eventos aparecen aquí como ocupado para ver los solapes. Los eventos privados solo entran como "Ocupado".',
      )}
    >
      <div className="divide-y rounded-lg border">
        {providers.map((p) => {
          const c = data.connections.find((x) => x.provider === p);
          return (
            <div key={p} className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"><CalendarDaysIcon className="size-4" /></span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{CALENDAR_PROVIDER_NAMES[p]}</span>
                    {c ? (
                      c.status === 'error' ? <Badge variant="destructive">{tx('Connect again', 'Vuelve a conectar')}</Badge> : <Badge variant="success">{tx('Connected', 'Conectado')}</Badge>
                    ) : (
                      <Badge variant="secondary">{tx('Not connected', 'Sin conectar')}</Badge>
                    )}
                  </div>
                  {c && (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {c.accountEmail}
                      {c.lastSyncAt ? ` · ${tx('synced', 'sincronizado')} ${formatDate(c.lastSyncAt, true)}` : ''}
                    </p>
                  )}
                  {c?.lastError && <p className="mt-0.5 text-xs text-destructive">{c.lastError}</p>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                {c && c.status === 'active' && (
                  <Button variant="outline" size="sm" disabled={sync.isPending} onClick={() => sync.mutate(p)}>
                    <RefreshCwIcon className={sync.isPending ? 'animate-spin' : undefined} />
                    {tx('Sync now', 'Sincronizar')}
                  </Button>
                )}
                {(!c || c.status === 'error') && data.available.includes(p) && (
                  <Button size="sm" disabled={connect.isPending} onClick={() => connect.mutate(p)}>
                    {tx(`Connect ${CALENDAR_PROVIDER_NAMES[p]}`, `Conectar ${CALENDAR_PROVIDER_NAMES[p]}`)}
                  </Button>
                )}
                {c && (
                  <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={remove.isPending} onClick={() => remove.mutate(p)}>
                    {tx('Disconnect', 'Desconectar')}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <ErrorAlert error={connect.error ?? sync.error ?? remove.error} />
    </SettingsSection>
  );
}
