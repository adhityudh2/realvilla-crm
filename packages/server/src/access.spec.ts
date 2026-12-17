import {
  AccessContext,
  DEFAULT_ROLES,
  RecordOwnership,
  canDo,
  canDoAny,
  fieldGroupAccess,
  recordVisibility,
} from '@realvilla/shared';

const role = (key: string) => {
  const r = DEFAULT_ROLES.find((x) => x.key === key)!;
  return { key: r.key, objects: r.objects, fieldGroups: r.fieldGroups, colleagueVisibility: r.colleagueVisibility, publishMode: r.publishMode, flags: r.flags };
};
const ctx = (key: string, userId = 'me', agencyVisibility: AccessContext['agencyVisibility'] = 'limited'): AccessContext => ({
  userId,
  role: role(key),
  agencyVisibility,
});

const mine: RecordOwnership = { responsibleUserId: 'me' };
const colleague: RecordOwnership = { responsibleUserId: 'other' };
const sharedView: RecordOwnership = { responsibleUserId: 'other', shares: [{ userId: 'me', access: 'view' }] };
const sharedEdit: RecordOwnership = { responsibleUserId: 'other', shares: [{ userId: 'me', access: 'edit' }] };
const assignedToMe: RecordOwnership = { responsibleUserId: 'other', assignedUserIds: ['me'] };

const finances = { key: 'finances', isSensitive: true };
const contact = { key: 'contact', isSensitive: false };
const general = { key: 'general', isSensitive: false };

describe('access engine with the default permission matrix', () => {
  it('Super Admin can do everything on any record', () => {
    const c = ctx('super_admin');
    expect(canDo(c, 'buyer', 'delete', colleague)).toBe(true);
    expect(fieldGroupAccess(c, 'buyer', finances, colleague)).toBe('edit');
  });

  it('Agent edits own buyers and sees finances', () => {
    const c = ctx('agent');
    expect(canDo(c, 'buyer', 'edit', mine)).toBe(true);
    expect(fieldGroupAccess(c, 'buyer', finances, mine)).toBe('edit');
  });

  it('Agent sees only name, stage and agent of a colleague buyer under Limited visibility', () => {
    const c = ctx('agent', 'me', 'limited');
    expect(recordVisibility(c, 'buyer', colleague)).toBe('limited');
    expect(fieldGroupAccess(c, 'buyer', general, colleague)).toBe('read');
    expect(fieldGroupAccess(c, 'buyer', contact, colleague)).toBe('none');
    expect(fieldGroupAccess(c, 'buyer', finances, colleague)).toBe('none');
    expect(canDo(c, 'buyer', 'edit', colleague)).toBe(false);
  });

  it('Agent sees nothing of a colleague buyer under Private visibility', () => {
    expect(recordVisibility(ctx('agent', 'me', 'private'), 'buyer', colleague)).toBe('none');
  });

  it('Agent reads but cannot edit a colleague buyer under Open visibility, and never sees their finances', () => {
    const c = ctx('agent', 'me', 'open');
    expect(recordVisibility(c, 'buyer', colleague)).toBe('read');
    expect(fieldGroupAccess(c, 'buyer', contact, colleague)).toBe('read');
    expect(fieldGroupAccess(c, 'buyer', finances, colleague)).toBe('none');
  });

  it('A view-only share lets an agent see but not edit; an edit share lets them edit', () => {
    const c = ctx('agent');
    expect(recordVisibility(c, 'buyer', sharedView)).toBe('full');
    expect(canDo(c, 'buyer', 'edit', sharedView)).toBe(false);
    expect(fieldGroupAccess(c, 'buyer', contact, sharedView)).toBe('read');
    expect(canDo(c, 'buyer', 'edit', sharedEdit)).toBe(true);
  });

  it('Properties are visible to every agent, but owner terms stay read-only', () => {
    const c = ctx('agent');
    expect(canDo(c, 'property', 'view', colleague)).toBe(true);
    expect(canDo(c, 'property', 'edit', colleague)).toBe(false);
    expect(fieldGroupAccess(c, 'property', { key: 'owner_terms', isSensitive: true }, mine)).toBe('read');
  });

  it('Financial advisor sees only assigned buyers and edits only their finances', () => {
    const c = ctx('financial_advisor');
    expect(recordVisibility(c, 'buyer', colleague)).toBe('none');
    expect(recordVisibility(c, 'buyer', assignedToMe)).toBe('full');
    expect(fieldGroupAccess(c, 'buyer', finances, assignedToMe)).toBe('edit');
    expect(fieldGroupAccess(c, 'buyer', contact, assignedToMe)).toBe('read');
    expect(fieldGroupAccess(c, 'buyer', { key: 'notes', isSensitive: false }, assignedToMe)).toBe('none');
    expect(canDoAny(c, 'owner', 'view')).toBe(false);
    expect(canDoAny(c, 'buyer', 'create')).toBe(false);
  });

  it('Marketing assistant has no buyer access, sees owner names only, and edits property content and photos only', () => {
    const c = ctx('marketing_assistant');
    expect(canDoAny(c, 'buyer', 'view')).toBe(false);
    expect(fieldGroupAccess(c, 'owner', general, colleague)).toBe('read');
    expect(fieldGroupAccess(c, 'owner', contact, colleague)).toBe('none');
    expect(fieldGroupAccess(c, 'property', { key: 'media', isSensitive: false }, colleague)).toBe('edit');
    expect(fieldGroupAccess(c, 'property', { key: 'listing', isSensitive: false }, colleague)).toBe('read');
    expect(fieldGroupAccess(c, 'property', { key: 'owner_terms', isSensitive: true }, colleague)).toBe('none');
  });

  it('A sensitive custom field group is hidden from roles that were not granted it', () => {
    const custom = { key: 'tax_details', isSensitive: true };
    expect(fieldGroupAccess(ctx('agent'), 'buyer', custom, mine)).toBe('none');
    expect(fieldGroupAccess(ctx('agent'), 'buyer', { key: 'hobbies', isSensitive: false }, mine)).toBe('edit');
    expect(fieldGroupAccess(ctx('super_admin'), 'buyer', custom, colleague)).toBe('edit');
  });
});
