import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CALENDAR_PROVIDER_NAMES, type CalendarConnectionView, type CalendarProvider } from '@realvilla/shared';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, useToast } from '../../ui';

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
    <div className="card card-pad stack tight">
      <h3>{tx('Your calendar', 'Tu calendario')}</h3>
      <p className="small muted" style={{ margin: 0 }}>
        {tx(
          'Connect your own calendar: your CRM appointments are copied there and kept up to date, a change of time there comes back here, and your other events show here as busy so clashes are caught. Private events come in as "Busy" only.',
          'Conecta tu propio calendario: tus citas del CRM se copian allí y se mantienen al día, un cambio de hora allí vuelve aquí, y tus otros eventos aparecen aquí como ocupado para ver los solapes. Los eventos privados solo entran como "Ocupado".',
        )}
      </p>
      {providers.map((p) => {
        const c = data.connections.find((x) => x.provider === p);
        return (
          <div key={p} className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
            <div style={{ flex: 1 }}>
              <strong>{CALENDAR_PROVIDER_NAMES[p]}</strong>
              {c ? (
                <div className="small muted">
                  {c.accountEmail}
                  {c.lastSyncAt ? ` · ${tx('synced', 'sincronizado')} ${formatDate(c.lastSyncAt, true)}` : ''}
                  {c.status === 'error' && <span className="badge danger" style={{ marginLeft: 6 }}>{tx('Connect again', 'Vuelve a conectar')}</span>}
                  {c.lastError && <div style={{ color: 'var(--danger)' }}>{c.lastError}</div>}
                </div>
              ) : (
                <div className="small muted">{tx('Not connected', 'Sin conectar')}</div>
              )}
            </div>
            {c && c.status === 'active' && <button className="btn small" disabled={sync.isPending} onClick={() => sync.mutate(p)}>{tx('Sync now', 'Sincronizar')}</button>}
            {(!c || c.status === 'error') && data.available.includes(p) && (
              <button className="btn small primary" disabled={connect.isPending} onClick={() => connect.mutate(p)}>{tx('Connect', 'Conectar')}</button>
            )}
            {c && <button className="btn small ghost danger" disabled={remove.isPending} onClick={() => remove.mutate(p)}>{tx('Disconnect', 'Desconectar')}</button>}
          </div>
        );
      })}
      <ErrorAlert error={connect.error ?? sync.error ?? remove.error} />
    </div>
  );
}
