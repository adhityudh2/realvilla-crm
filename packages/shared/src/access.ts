import {
  Action,
  FieldAccess,
  ObjectKey,
  ObjectPermissions,
  PermissionFlag,
  PublishMode,
  SUPER_ADMIN_ROLE_KEY,
  Scope,
  VISIBILITY_OBJECTS,
  VisibilityMode,
  scopeRank,
} from './permissions';

/** The parts of a role the access engine needs. */
export interface RoleGrant {
  key: string;
  objects: Partial<Record<ObjectKey, ObjectPermissions>>;
  fieldGroups: Partial<Record<ObjectKey, Record<string, FieldAccess>>>;
  colleagueVisibility: VisibilityMode | null;
  publishMode: PublishMode;
  flags: PermissionFlag[];
}

export interface AccessContext {
  userId: string;
  role: RoleGrant;
  /** Agency-wide default from the settings, used when the role has no override. */
  agencyVisibility: VisibilityMode;
}

export interface RecordOwnership {
  responsibleUserId: string | null;
  /** Collaborators the record is shared with. */
  shares?: { userId: string; access: 'view' | 'edit' }[];
  /** Users assigned to the record in a working role, e.g. the financial advisor on a buyer. */
  assignedUserIds?: string[];
}

export type Relation = 'own' | 'assigned_edit' | 'assigned_view' | 'other';

/** 'full' = within the role's scope, 'read' = open colleague view, 'limited' = name, stage, agent only. */
export type RecordVisibility = 'full' | 'read' | 'limited' | 'none';

export const relationTo = (ctx: AccessContext, rec: RecordOwnership): Relation => {
  if (rec.responsibleUserId && rec.responsibleUserId === ctx.userId) return 'own';
  if (rec.assignedUserIds?.includes(ctx.userId)) return 'assigned_edit';
  const share = rec.shares?.find((s) => s.userId === ctx.userId);
  if (share) return share.access === 'edit' ? 'assigned_edit' : 'assigned_view';
  return 'other';
};

export const scopeOf = (ctx: AccessContext, object: ObjectKey, action: Action): Scope =>
  ctx.role.objects[object]?.[action] ?? 'none';

const scopeCovers = (scope: Scope, relation: Relation, action: Action): boolean => {
  switch (scope) {
    case 'all':
      return true;
    case 'assigned':
      if (relation === 'own' || relation === 'assigned_edit') return true;
      // A view-only share lets the collaborator see the record, nothing more.
      return relation === 'assigned_view' && action === 'view';
    case 'own':
      return relation === 'own';
    default:
      return false;
  }
};

/** Can the user perform the action at all (ignoring a specific record)? */
export const canDoAny = (ctx: AccessContext, object: ObjectKey, action: Action): boolean =>
  scopeRank(scopeOf(ctx, object, action)) > 0;

/** Can the user perform the action on this record? */
export const canDo = (
  ctx: AccessContext,
  object: ObjectKey,
  action: Action,
  rec: RecordOwnership,
): boolean => scopeCovers(scopeOf(ctx, object, action), relationTo(ctx, rec), action);

export const effectiveVisibility = (ctx: AccessContext): VisibilityMode =>
  ctx.role.colleagueVisibility ?? ctx.agencyVisibility;

export const recordVisibility = (
  ctx: AccessContext,
  object: ObjectKey,
  rec: RecordOwnership,
): RecordVisibility => {
  if (canDo(ctx, object, 'view', rec)) return 'full';
  // Colleague visibility only applies to internal users who can see at least their own records.
  if (!VISIBILITY_OBJECTS.includes(object) || !canDoAny(ctx, object, 'view')) return 'none';
  switch (effectiveVisibility(ctx)) {
    case 'open':
      return 'read';
    case 'limited':
      return 'limited';
    default:
      return 'none';
  }
};

/** The field group that stays visible in a limited view: name, stage and responsible agent. */
export const GENERAL_FIELD_GROUP = 'general';

const accessRank: Record<FieldAccess, number> = { none: 0, read: 1, edit: 2 };
const minAccess = (a: FieldAccess, b: FieldAccess): FieldAccess => (accessRank[a] <= accessRank[b] ? a : b);

/**
 * Effective access to one field group on one record.
 * The role's field-group setting is a cap; record-level access is the other cap.
 */
export const fieldGroupAccess = (
  ctx: AccessContext,
  object: ObjectKey,
  group: { key: string; isSensitive: boolean },
  rec: RecordOwnership,
): FieldAccess => {
  const visibility = recordVisibility(ctx, object, rec);
  if (visibility === 'none') return 'none';
  if (visibility === 'limited') return group.key === GENERAL_FIELD_GROUP ? 'read' : 'none';
  if (visibility === 'read') return group.isSensitive ? 'none' : 'read';

  const configured = ctx.role.fieldGroups[object]?.[group.key];
  // The Super Admin always sees every group, including sensitive custom groups added later.
  const cap: FieldAccess = ctx.role.key === SUPER_ADMIN_ROLE_KEY ? 'edit' : (configured ?? (group.isSensitive ? 'none' : 'edit'));
  const recordLevel: FieldAccess = canDo(ctx, object, 'edit', rec) ? 'edit' : 'read';
  return minAccess(cap, recordLevel);
};

/** Field-group access when creating a new record the user will own. */
export const fieldGroupAccessOnCreate = (
  ctx: AccessContext,
  object: ObjectKey,
  group: { key: string; isSensitive: boolean },
): FieldAccess => {
  if (!canDoAny(ctx, object, 'create')) return 'none';
  if (ctx.role.key === SUPER_ADMIN_ROLE_KEY) return 'edit';
  const configured = ctx.role.fieldGroups[object]?.[group.key];
  return configured ?? (group.isSensitive ? 'none' : 'edit');
};

export const hasFlag = (ctx: AccessContext, flag: PermissionFlag): boolean => ctx.role.flags.includes(flag);
