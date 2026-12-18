import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CALENDAR_PROVIDER_NAMES, type CalendarConnectionView, type CalendarProvider } from '@realvilla/shared';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, useToast } from '../../ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CalendarDaysIcon, RefreshCwIcon } from 'lucide-react';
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
  if (!data || (!data.available.length && !data.connections.length)) return null;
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
                  <Button size="sm" disabled={connect.isPending} onClick={() => connect.mutate(p)}>{tx('Connect', 'Conectar')}</Button>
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
