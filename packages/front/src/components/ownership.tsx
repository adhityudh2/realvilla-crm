import { useQuery, type QueryClient } from '@tanstack/react-query';
import { BuildingIcon, GavelIcon, ScaleIcon, UserIcon, UsersIcon } from 'lucide-react';
import { api } from '../api';

export interface OwnerPropertyLink {
  id: string;
  propertyId: string;
  role: string;
  sharePercent: number | null;
  reference: string;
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
  if (propertyId) void qc.invalidateQueries({ queryKey: ['property', propertyId, 'owners'] });
}
