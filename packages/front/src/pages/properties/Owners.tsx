import { TeamMembers } from '../../components/team-members';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { OWNER_PROPERTY_ROLES } from '@realvilla/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { AgentConflict, type AgentDecision, invalidateOwnership, ROLE_ICON, ROLE_LABELS, usePropertyOwners } from '../../components/ownership';
import { colorFor, RecordPicker, type PickResult } from '../../components/record-select';
import { SelectField } from '../../components/select-field';
import { Button } from '../../components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { useI18n } from '../../i18n';
import { Avatar, ErrorAlert, Field, Loading } from '../../ui';

export function PropertyOwners({ propertyId }: { propertyId: string }) {
  const { tx } = useI18n();
  const { can } = useSession();
  const qc = useQueryClient();
  const list = usePropertyOwners(propertyId);
  const [adding, setAdding] = useState(false);
  const [owner, setOwner] = useState<PickResult | null>(null);
  const [role, setRole] = useState('owner');
  const link = useMutation({
    mutationFn: ({ ownerId, decision }: { ownerId: string; decision?: AgentDecision }) => api.post(`/contacts/owners/${ownerId}/properties`, { propertyId, role, decision, sharePercent: null }),
    onSuccess: (_, { ownerId }) => {
      invalidateOwnership(qc, ownerId, propertyId);
      setAdding(false);
      setOwner(null);
    },
  });
  const roleLabel = (key: string) => ROLE_LABELS[key] ? tx(...ROLE_LABELS[key]) : key;
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle>{tx('Owners', 'Propietarios')}</CardTitle>
        {!adding && list.isSuccess && can('owner', 'edit') && (
          <CardAction><Button type="button" size="sm" variant="outline" onClick={() => {
            setRole(list.data.length ? 'co_owner' : 'owner');
            setOwner(null);
            link.reset();
            setAdding(true);
          }}>{tx('Link owner', 'Vincular propietario')}</Button></CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-4">
        {list.isLoading && <Loading />}
        <ErrorAlert error={list.error} />
        {list.data?.length === 0 && <p className="m-0 text-sm text-muted-foreground">{tx('No owners linked yet.', 'Aún no hay propietarios vinculados.')}</p>}
        {list.data?.map((o) => (
          <div key={o.id} className="flex flex-wrap items-center gap-2 text-sm">
            {o.canOpen && o.name ? (
              <Link className="flex min-w-0 items-center gap-2 hover:underline" to={`/owners/${o.ownerId}`}>
                <Avatar name={o.name} color={colorFor(o.name)} size={28} />
                <span className="truncate">{o.name}</span>
              </Link>
            ) : <span>{tx('Restricted contact', 'Contacto restringido')}</span>}
            {o.agentId && <TeamMembers roles={[[o.agentId, tx('Owner agent', 'Agente del propietario')]]} />}
            <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground [&_svg]:size-4">
              {ROLE_ICON[o.role]} {roleLabel(o.role)}{o.sharePercent != null && ` · ${o.sharePercent}%`}
            </span>
          </div>
        ))}
        {adding && (
          <>
            <div className="grid2">
              <Field label={tx('Owner', 'Propietario')}>
                <RecordPicker object="owner" disabled={link.isPending} value={owner} onPick={(o) => { link.reset(); setOwner(o); }} exclude={list.data?.map((l) => l.ownerId)} />
              </Field>
              <Field label={tx('Role', 'Función')}>
                <SelectField value={role} disabled={link.isPending} onChange={setRole} options={OWNER_PROPERTY_ROLES.map((r) => ({ value: r, label: roleLabel(r), icon: ROLE_ICON[r] }))} />
              </Field>
            </div>
            <AgentConflict error={link.error} decide={(decision) => owner && link.mutate({ ownerId: owner.id, decision })} />
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={link.isPending} onClick={() => setAdding(false)}>{tx('Cancel', 'Cancelar')}</Button>
              <Button type="button" size="sm" disabled={!owner || link.isPending} onClick={() => owner && link.mutate({ ownerId: owner.id })}>{tx('Link', 'Vincular')}</Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
