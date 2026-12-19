import { useEffect, useState } from 'react';
import { useOwnerProperties, usePropertyOwners } from '@/components/ownership';
import type { PickResult } from '@/components/record-select';
import { useI18n } from '../../i18n';
import { formatPrice, useLabels } from '../properties/shared';

interface Pair {
  property: PickResult | null;
  owner: PickResult | null;
}

// Fill the other side only once, after an explicit pick or a new appointment's default.
// A cleared field stays empty, and opening an existing appointment never rewrites its links.
function missingSide({ property, owner }: Pair) {
  return property && !owner ? 'owner' : owner && !property ? 'property' : null;
}

export function useAppointmentLinks(initial: Pair, editing: boolean) {
  const { tx, locale } = useI18n();
  const labels = useLabels();
  const [pair, setPair] = useState(initial);
  const [fill, setFill] = useState(() => editing ? null : missingSide(initial));
  const { property, owner } = pair;
  const owners = usePropertyOwners(property?.id);
  const properties = useOwnerProperties(owner?.id);
  const linkedOwners = owners.data?.flatMap((o) => o.canOpen && o.canLink && o.name ? [{ id: o.ownerId, name: o.name, responsibleUserId: o.agentId }] : []) ?? [];
  const linkedProperties = properties.data?.flatMap((p) => p.canOpen ? [{
    id: p.propertyId,
    responsibleUserId: p.agentId,
    name: p.title || p.reference,
    reference: p.reference,
    description: [p.price != null ? formatPrice(p.price, locale) : '', labels.item('municipalities', p.municipality)].filter(Boolean).join(' · '),
  }] : []) ?? [];

  const source = fill === 'owner' ? owners : properties;
  const choices = fill === 'owner' ? linkedOwners : linkedProperties;
  // Never infer ownership from a partial list when another linked record is restricted.
  const single = source.data?.length === 1 ? choices[0] : undefined;
  useEffect(() => {
    if (!fill || source.isFetching || source.isPending) return;
    if (source.isSuccess && single) setPair((prev) => ({ ...prev, [fill]: single }));
    setFill(null);
  }, [fill, single, source.isFetching, source.isPending, source.isSuccess]);

  const change = (field: keyof Pair, record: PickResult | null) => {
    const next = { ...pair, [field]: record };
    setPair(next);
    setFill(record ? missingSide(next) : null);
  };
  const mismatch = !!(property && owner && owners.isSuccess && !owners.data.some((o) => o.ownerId === owner.id));
  const unchanged = editing && property?.id === initial.property?.id && owner?.id === initial.owner?.id;
  const hint = (isLoading: boolean, isError: boolean, count: number, hasSelection: boolean, empty: string) => {
    if (isLoading) return tx('Checking links…', 'Comprobando vínculos…');
    if (isError) return tx('Could not load linked records.', 'No se pudieron cargar los registros vinculados.');
    if (!count && !hasSelection) return empty;
    if (count > 1 && !hasSelection) return tx('Choose a linked record.', 'Elige un registro vinculado.');
    return undefined;
  };
  return {
    property, owner, change, mismatch,
    ownerAgents: (owners.data ?? []).filter((o) => !owner || owner.id === o.ownerId).map((o) => o.agentId),
    blocked: !!fill || (mismatch && !unchanged),
    propertyChoices: owner ? linkedProperties : undefined,
    ownerChoices: property ? linkedOwners : undefined,
    propertyHint: owner ? hint(properties.isPending, properties.isError, linkedProperties.length, !!property,
      tx('No linked properties available. Clear the owner to search all properties.', 'No hay inmuebles vinculados disponibles. Quita el propietario para buscar todos.')) : undefined,
    ownerHint: property ? hint(owners.isPending, owners.isError, linkedOwners.length, !!owner,
      owners.data?.length
        ? tx('Linked owners are restricted. You can leave this blank.', 'Los propietarios vinculados son de acceso restringido. Puedes dejarlo vacío.')
        : tx('No linked owners available. You can leave this blank or link an owner on the property.', 'No hay propietarios vinculados disponibles. Puedes dejarlo vacío o vincular uno en el inmueble.')) : undefined,
  };
}
