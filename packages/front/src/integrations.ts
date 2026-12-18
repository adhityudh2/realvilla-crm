import { useQuery } from '@tanstack/react-query';
import type { IntegrationsAvailable } from '@realvilla/shared';
import { api } from './api';

/** Which optional connections are switched on, for showing their buttons. */
export function useIntegrationsAvailable() {
  const q = useQuery({ queryKey: ['integrations-available'], queryFn: () => api.get<IntegrationsAvailable>('/integrations/available'), staleTime: 5 * 60_000 });
  return q.data ?? { portals: [], esignature: false, whatsappAlerts: false, whatsappInbox: false, calendars: [], socialPublishing: false };
}
