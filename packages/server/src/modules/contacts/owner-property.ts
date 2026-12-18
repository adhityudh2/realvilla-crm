import { BadRequestException } from '@nestjs/common';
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
