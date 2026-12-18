import type { EntityManager } from 'typeorm';
import type { AuthState } from '../../common/request-context';
import { CalendarEvent, OwnerProperty, User } from '../../entities';
import { DealsService } from '../deals/deals.service';
import { CalendarService } from '../work/calendar.service';

const auth = { user: { id: 'agent' } } as AuthState;
const input = {
  type: 'valuation', startAt: '2026-12-01T09:00:00Z', endAt: '2026-12-01T10:00:00Z',
  ownerId: 'owner', propertyId: 'property',
};
const mismatch = { response: { code: 'OWNER_PROPERTY_MISMATCH' } };

function fixture(linked: boolean) {
  const existsBy = jest.fn().mockResolvedValue(linked);
  const manager = {
    getRepository: (entity: unknown) => {
      if (entity === OwnerProperty) return { existsBy };
      if (entity === User) return { find: async () => [{ id: 'agent', status: 'active' }] };
      return { findOne: async () => null, findOneOrFail: async ({ where }: { where: { id: string } }) => where };
    },
  };
  const service: CalendarService = Object.assign(Object.create(CalendarService.prototype), {
    db: { ...manager, manager }, links: { check: jest.fn() },
  });
  return { service, existsBy, manager: manager as unknown as EntityManager };
}

describe('Owner and property links', () => {
  it('rejects unrelated records even when booking over a conflict', async () => {
    const { service, existsBy } = fixture(false);
    await expect(service['validate'](auth, { ...input, force: true })).rejects.toMatchObject(mismatch);
    expect(existsBy).toHaveBeenCalledWith({ ownerId: input.ownerId, propertyId: input.propertyId });
  });

  it('accepts a linked pair and permits either field on its own', async () => {
    const { service, existsBy } = fixture(true);
    await expect(service['validate'](auth, input)).resolves.toMatchObject({ ownerId: input.ownerId, propertyId: input.propertyId });
    await expect(service['validate'](auth, { ...input, ownerId: null })).resolves.toMatchObject({ ownerId: null });
    await expect(service['validate'](auth, { ...input, propertyId: null })).resolves.toMatchObject({ propertyId: null });
    expect(existsBy).toHaveBeenCalledTimes(1);
  });

  it('preserves history but checks either side when changing an appointment', async () => {
    const { service, existsBy } = fixture(false);
    const before = Object.assign(new CalendarEvent(), { ownerId: input.ownerId, propertyId: input.propertyId, userId: 'agent' });
    await expect(service['validate'](auth, input, before)).resolves.toMatchObject({ ownerId: input.ownerId });
    expect(existsBy).not.toHaveBeenCalled();
    await expect(service['validate'](auth, { ...input, ownerId: 'different' }, before)).rejects.toMatchObject(mismatch);
    await expect(service['validate'](auth, { ...input, propertyId: 'different' }, before)).rejects.toMatchObject(mismatch);
  });

  it('refuses an explicit unrelated owner when opening a deal', async () => {
    const { manager } = fixture(false);
    const deals: DealsService = Object.create(DealsService.prototype);
    await expect(deals.insert(manager, { ...input, source: 'manual', buyerId: 'buyer', offerAmount: 100 }, 'agent')).rejects.toMatchObject(mismatch);
  });
});
