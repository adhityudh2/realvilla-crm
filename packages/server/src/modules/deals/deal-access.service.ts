import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { RecordOwnership, canDo } from '@realvilla/shared';
import { DataSource, EntityManager } from 'typeorm';
import type { AuthState } from '../../common/request-context';
import { Buyer, Deal, Owner, Property, RecordShare } from '../../entities';

/**
 * Who may open a deal. Kept apart from DealsService so tasks and documents can check deals
 * without depending on everything deals depend on.
 *
 * The responsible agent owns the deal. The buyer's agent, the listing agent and the buyer's
 * financial advisor are assigned to it, and colleagues can be added as collaborators.
 */
@Injectable()
export class DealAccessService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async findOrFail(id: string, manager: EntityManager = this.db.manager) {
    const d = await manager.getRepository(Deal).findOne({ where: { id } });
    if (!d) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Deal not found.' });
    return d;
  }

  async ownership(d: Pick<Deal, 'id' | 'responsibleUserId' | 'sellingAgentId' | 'propertyId' | 'buyerId' | 'ownerId'>): Promise<RecordOwnership> {
    const [shares, property, buyer, owner] = await Promise.all([
      this.db.getRepository(RecordShare).find({ where: { objectKey: 'deal', recordId: d.id } }),
      this.db.getRepository(Property).findOne({ where: { id: d.propertyId }, select: { id: true, responsibleUserId: true } }),
      this.db.getRepository(Buyer).findOne({ where: { id: d.buyerId }, select: { id: true, advisorUserId: true, responsibleUserId: true } }),
      d.ownerId ? this.db.getRepository(Owner).findOne({ where: { id: d.ownerId }, select: { id: true, responsibleUserId: true } }) : null,
    ]);
    const assigned = [d.sellingAgentId, property?.responsibleUserId, buyer?.advisorUserId].filter((x): x is string => !!x);
    // Derived membership expires on reassignment. It never creates a contact share.
    const readers = shares.map(({ userId, access }) => ({ userId, access }));
    for (const userId of [owner?.responsibleUserId, buyer?.responsibleUserId]) {
      if (userId && !readers.some((s) => s.userId === userId)) readers.push({ userId, access: 'view' });
    }
    return { responsibleUserId: d.responsibleUserId, assignedUserIds: [...new Set(assigned)], shares: readers };
  }

  async authorize(auth: AuthState, id: string, action: 'view' | 'edit' | 'delete' | 'assign') {
    const d = await this.findOrFail(id);
    const own = await this.ownership(d);
    if (!canDo(auth.access, 'deal', action, own)) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: action === 'view' ? 'You cannot open this deal.' : 'You cannot change this deal.' });
    }
    return { d, own };
  }

  /** SQL for deals in the user's own or assigned scope (alias is the deal table). */
  inScopeSql(alias: string) {
    return `(${alias}.responsible_user_id = :me OR ${alias}.selling_agent_id = :me
      OR EXISTS (SELECT 1 FROM property sp WHERE sp.id = ${alias}.property_id AND sp.responsible_user_id = :me)
      OR EXISTS (SELECT 1 FROM buyer sb WHERE sb.id = ${alias}.buyer_id AND (sb.advisor_user_id = :me OR sb.responsible_user_id = :me))
      OR EXISTS (SELECT 1 FROM owner so WHERE so.id = ${alias}.owner_id AND so.responsible_user_id = :me)
      OR EXISTS (SELECT 1 FROM record_share s WHERE s.object_key = 'deal' AND s.record_id = ${alias}.id AND s.user_id = :me))`;
  }
}
