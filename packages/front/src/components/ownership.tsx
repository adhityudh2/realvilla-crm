import { useQuery, type QueryClient } from '@tanstack/react-query';
import { BuildingIcon, GavelIcon, ScaleIcon, UserIcon, UsersIcon } from 'lucide-react';
import { useI18n } from '../i18n';
import { ErrorAlert } from '../ui';
import { Button } from './ui/button';
import { api, ApiError } from '../api';

export interface OwnerPropertyLink {
  id: string;
  propertyId: string;
  role: string;
  sharePercent: number | null;
  reference: string;
  agentId?: string | null;
  canOpen: boolean;
  title?: string;
  municipality?: string | null;
  status?: string;
  price?: number | null;
}

export const ROLE_LABELS: Record<string, [string, string]> = {
  owner: ['Owner', 'Propietario'],
  co_owner: ['Co-owner', 'Copropietario'],
  heir: ['Heir', 'Heredero'],
  company: ['Company', 'Empresa'],
  legal_representative: ['Legal representative', 'Representante legal'],
};

export const ROLE_ICON: Record<string, React.ReactNode> = {
  owner: <UserIcon />,
  co_owner: <UsersIcon />,
  heir: <ScaleIcon />,
  company: <BuildingIcon />,
  legal_representative: <GavelIcon />,
};

interface PropertyOwner {
  id: string;
  ownerId: string;
  agentId?: string | null;
  name: string | null;
  canLink: boolean;
  role: string;
  sharePercent: number | null;
  canOpen: boolean;
}

export function usePropertyOwners(propertyId?: string) {
  return useQuery({
    queryKey: ['property', propertyId, 'owners'],
    queryFn: () => api.get<PropertyOwner[]>(`/properties/${propertyId}/owners`),
    enabled: !!propertyId,
  });
}

export function useOwnerProperties(ownerId?: string) {
  return useQuery({
    queryKey: ['contact', 'owner', ownerId, 'properties'],
    queryFn: () => api.get<OwnerPropertyLink[]>(`/contacts/owners/${ownerId}/properties`),
    enabled: !!ownerId,
  });
}

export function invalidateOwnership(qc: QueryClient, ownerId: string, propertyId?: string) {
  void qc.invalidateQueries({ queryKey: ['contact', 'owner', ownerId] });
  if (propertyId) void qc.invalidateQueries({ queryKey: ['property', propertyId] });
  void qc.invalidateQueries({ queryKey: ['properties'] });
  void qc.invalidateQueries({ queryKey: ['matches'] });
  void qc.invalidateQueries({ queryKey: ['pick'] });
}

export type AgentDecision = 'align' | 'keep';

export function AgentConflict({ error, decide }: { error: unknown; decide: (decision: AgentDecision) => void }) {
  const { tx } = useI18n();
  if (!(error instanceof ApiError) || error.code !== 'AGENT_MISMATCH') return <ErrorAlert error={error} />;
  return (
    <div role="alert" className="alert warn stack tight">
      <strong>{tx('Different responsible agents', 'Agentes responsables distintos')}</strong>
      <span>{tx('Keeping different agents leaves each record with its own agent. This does not share the contact.', 'Mantener agentes distintos deja cada ficha con su agente. No se comparte el contacto.')}</span>
      <div className="row">
        {error.details.canAlign === true && <Button type="button" size="sm" onClick={() => decide('align')}>{tx('Assign property to owner’s agent', 'Asignar inmueble al agente del propietario')}</Button>}
        <Button type="button" size="sm" variant="outline" onClick={() => decide('keep')}>{tx('Confirm different agents', 'Confirmar agentes distintos')}</Button>
      </div>
    </div>
  );
}
