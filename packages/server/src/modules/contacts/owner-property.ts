import type { AuthState } from '../../common/request-context';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { OwnerProperty } from '../../entities';

/** Check the pair after the caller has authorized both individual records. */
export async function requireOwnerProperty(manager: EntityManager, ownerId: string, propertyId: string) {
  if (!(await manager.getRepository(OwnerProperty).existsBy({ ownerId, propertyId }))) {
    throw new BadRequestException({
      code: 'OWNER_PROPERTY_MISMATCH',
      message: 'This owner is not linked to this property. Choose a linked record or update the ownership first.',
    });
  }
}

export type AgentDecision = 'align' | 'keep';

export function confirmDifferentAgents(auth: AuthState, confirmed: boolean, canAlign = false) {
  if (!['manager', 'super_admin'].includes(auth.role.key)) {
    throw new ForbiddenException({ code: 'AGENT_APPROVAL', message: 'Different agents require a Manager or Super Admin. Ask them to link or reassign these records.' });
  }
  if (!confirmed) throw new ConflictException({
    code: 'AGENT_MISMATCH', canAlign,
    message: 'The owner and property have different responsible agents. Confirm how to proceed.',
  });
}

// Link and reassignment paths lock the affected record before checking its neighbours.
export async function checkAgentChange(tx: EntityManager, auth: AuthState, side: 'owner' | 'property', id: string, userId: string | null, confirmed = false) {
  const other = side === 'owner' ? 'property' : 'owner';
  const rows = await tx.query(
    `SELECT 1 FROM owner_property l JOIN ${other} r ON r.id=l.${other}_id
     WHERE l.${side}_id=$1 AND r.responsible_user_id IS DISTINCT FROM $2::uuid LIMIT 1`,
    [id, userId],
  );
  if (rows.length) confirmDifferentAgents(auth, confirmed);
}
