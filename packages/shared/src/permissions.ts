/**
 * REALVILLA permission model.
 *
 * Permission = object + action + scope (brief: "Users, roles and permissions").
 * Sensitive field groups are granted per role separately from the record.
 * Role-wide capabilities (manage users, reassign, publish...) are flags.
 */

export const OBJECT_KEYS = [
  'buyer',
  'owner',
  'property',
  'deal',
  'document',
  'task',
  'event',
  'template',
] as const;
export type ObjectKey = (typeof OBJECT_KEYS)[number];

export const ACTIONS = ['view', 'create', 'edit', 'delete', 'export', 'assign'] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * none     - no access
 * own      - records where the user is the responsible user
 * assigned - own records plus records shared with or assigned to the user
 * all      - every record
 */
export const SCOPES = ['none', 'own', 'assigned', 'all'] as const;
export type Scope = (typeof SCOPES)[number];

export const scopeRank = (scope: Scope): number => SCOPES.indexOf(scope);
export const maxScope = (a: Scope, b: Scope): Scope => (scopeRank(a) >= scopeRank(b) ? a : b);

/** How an agent sees colleagues' buyers and owners (brief: "Visibility between agents"). */
export const VISIBILITY_MODES = ['private', 'limited', 'open'] as const;
export type VisibilityMode = (typeof VISIBILITY_MODES)[number];

/** Objects that the colleague-visibility setting applies to. */
export const VISIBILITY_OBJECTS: ObjectKey[] = ['buyer', 'owner'];

export const FIELD_ACCESS = ['none', 'read', 'edit'] as const;
export type FieldAccess = (typeof FIELD_ACCESS)[number];

export const PERMISSION_FLAGS = [
  'users.manage',
  'roles.manage',
  'settings.manage',
  'records.reassign',
  'records.bulk_export',
  'records.hard_delete',
  'audit.read',
  'website.publish',
  'templates.brand_edit',
  'dashboard.agency',
] as const;
export type PermissionFlag = (typeof PERMISSION_FLAGS)[number];

/** Publishing to the website: publish live, send for approval, or not at all. */
export const PUBLISH_MODES = ['direct', 'approval', 'none'] as const;
export type PublishMode = (typeof PUBLISH_MODES)[number];

export type ObjectPermissions = Record<Action, Scope>;

export interface RoleDefinition {
  key: string;
  name: { en: string; es: string };
  description: { en: string; es: string };
  /** System roles cannot be deleted; Super Admin cannot be edited. */
  isSystem: boolean;
  isExternal: boolean;
  requireTwoFactor: boolean;
  /** null = follow the agency setting */
  colleagueVisibility: VisibilityMode | null;
  publishMode: PublishMode;
  objects: Record<ObjectKey, ObjectPermissions>;
  /** objectKey -> fieldGroupKey -> access. Missing = 'read' for non-sensitive, 'none' for sensitive. */
  fieldGroups: Partial<Record<ObjectKey, Record<string, FieldAccess>>>;
  flags: PermissionFlag[];
}

export const noAccess = (): ObjectPermissions => ({
  view: 'none',
  create: 'none',
  edit: 'none',
  delete: 'none',
  export: 'none',
  assign: 'none',
});

const perms = (p: Partial<ObjectPermissions>): ObjectPermissions => ({ ...noAccess(), ...p });

const allAccess = (): ObjectPermissions => ({
  view: 'all',
  create: 'all',
  edit: 'all',
  delete: 'all',
  export: 'all',
  assign: 'all',
});

export const SUPER_ADMIN_ROLE_KEY = 'super_admin';

/** Default roles from the brief's permission matrix. */
export const DEFAULT_ROLES: RoleDefinition[] = [
  {
    key: SUPER_ADMIN_ROLE_KEY,
    name: { en: 'Super Admin', es: 'Superadministrador' },
    description: {
      en: 'Everything, including users, roles, settings, data export and deletion.',
      es: 'Todo, incluidos usuarios, roles, ajustes, exportación y borrado de datos.',
    },
    isSystem: true,
    isExternal: false,
    requireTwoFactor: true,
    colleagueVisibility: 'open',
    publishMode: 'direct',
    objects: {
      buyer: allAccess(),
      owner: allAccess(),
      property: allAccess(),
      deal: allAccess(),
      document: allAccess(),
      task: allAccess(),
      event: allAccess(),
      template: allAccess(),
    },
    fieldGroups: {
      buyer: { finances: 'edit', consent: 'edit' },
      owner: { confidential: 'edit' },
      property: { owner_terms: 'edit' },
      deal: { commission: 'edit' },
      document: { sensitive: 'edit' },
    },
    flags: [...PERMISSION_FLAGS],
  },
  {
    key: 'manager',
    name: { en: 'Manager', es: 'Responsable de equipo' },
    description: {
      en: 'Sees and edits all clients and properties, reassigns work, sees team reports. No system settings.',
      es: 'Ve y edita todos los clientes e inmuebles, reasigna trabajo y ve informes del equipo. Sin ajustes del sistema.',
    },
    isSystem: true,
    isExternal: false,
    requireTwoFactor: false,
    colleagueVisibility: 'open',
    publishMode: 'direct',
    objects: {
      buyer: { ...allAccess(), delete: 'all', export: 'none' },
      owner: { ...allAccess(), export: 'none' },
      property: { ...allAccess(), export: 'none' },
      deal: { ...allAccess(), export: 'none' },
      document: { ...allAccess(), export: 'none' },
      task: allAccess(),
      event: allAccess(),
      template: allAccess(),
    },
    fieldGroups: {
      buyer: { finances: 'edit', consent: 'edit' },
      owner: { confidential: 'edit' },
      property: { owner_terms: 'edit' },
      deal: { commission: 'edit' },
      document: { sensitive: 'edit' },
    },
    flags: ['records.reassign', 'audit.read', 'website.publish', 'templates.brand_edit', 'dashboard.agency'],
  },
  {
    key: 'agent',
    name: { en: 'Agent', es: 'Agente' },
    description: {
      en: 'Full control of their own buyers, owners, tasks, documents and templates. Limited view of colleagues’ records.',
      es: 'Control total de sus compradores, propietarios, tareas, documentos y plantillas. Vista limitada de los registros de compañeros.',
    },
    isSystem: true,
    isExternal: false,
    requireTwoFactor: false,
    colleagueVisibility: null,
    publishMode: 'approval',
    objects: {
      buyer: perms({ view: 'assigned', create: 'own', edit: 'assigned', delete: 'own' }),
      owner: perms({ view: 'assigned', create: 'own', edit: 'assigned', delete: 'own' }),
      property: perms({ view: 'all', create: 'own', edit: 'assigned', delete: 'own' }),
      deal: perms({ view: 'assigned', create: 'own', edit: 'assigned' }),
      document: perms({ view: 'assigned', create: 'assigned', edit: 'assigned', delete: 'own' }),
      task: perms({ view: 'assigned', create: 'own', edit: 'assigned', delete: 'own', assign: 'own' }),
      event: perms({ view: 'assigned', create: 'own', edit: 'assigned', delete: 'own' }),
      template: perms({ view: 'all', create: 'own', edit: 'own', delete: 'own' }),
    },
    fieldGroups: {
      buyer: { finances: 'edit', consent: 'edit' },
      owner: { confidential: 'edit' },
      property: { owner_terms: 'read' },
      deal: { commission: 'read' },
      document: { sensitive: 'edit' },
    },
    flags: [],
  },
  {
    key: 'marketing_assistant',
    name: { en: 'Marketing assistant', es: 'Asistente de marketing' },
    description: {
      en: 'Marketing studio and property listings only. No buyer finances, owner confidential data or commissions.',
      es: 'Solo estudio de marketing y anuncios de inmuebles. Sin finanzas de compradores, datos confidenciales de propietarios ni comisiones.',
    },
    isSystem: true,
    isExternal: false,
    requireTwoFactor: false,
    colleagueVisibility: 'private',
    publishMode: 'none',
    objects: {
      buyer: noAccess(),
      owner: perms({ view: 'all' }),
      property: perms({ view: 'all', edit: 'all' }),
      deal: noAccess(),
      document: perms({ view: 'all', create: 'all' }),
      task: perms({ view: 'assigned', create: 'own', edit: 'assigned' }),
      event: perms({ view: 'own', create: 'own', edit: 'own', delete: 'own' }),
      template: perms({ view: 'all', create: 'all', edit: 'all', delete: 'own' }),
    },
    fieldGroups: {
      // Owner "name only": every owner group except general is hidden.
      owner: { contact: 'none', confidential: 'none', agreement: 'none', consent: 'none', notes: 'none', valuation: 'none' },
      // Property: may edit description and photos only.
      property: {
        listing: 'read',
        characteristics: 'read',
        location: 'read',
        legal: 'read',
        owner_terms: 'none',
        content: 'edit',
        media: 'edit',
      },
      document: { sensitive: 'none' },
    },
    flags: ['templates.brand_edit'],
  },
  {
    key: 'financial_advisor',
    name: { en: 'Financial advisor', es: 'Asesor financiero' },
    description: {
      en: 'External partner. Only buyers assigned to them, and only their personal, contact and financial sections.',
      es: 'Colaborador externo. Solo los compradores asignados y solo sus datos personales, de contacto y financieros.',
    },
    isSystem: true,
    isExternal: true,
    requireTwoFactor: true,
    colleagueVisibility: 'private',
    publishMode: 'none',
    objects: {
      buyer: perms({ view: 'assigned', edit: 'assigned' }),
      owner: noAccess(),
      property: noAccess(),
      deal: perms({ view: 'assigned' }),
      document: perms({ view: 'assigned', create: 'assigned' }),
      task: perms({ view: 'own', create: 'own', edit: 'own' }),
      event: perms({ view: 'own', create: 'own', edit: 'own' }),
      template: noAccess(),
    },
    fieldGroups: {
      buyer: {
        general: 'read',
        contact: 'read',
        finances: 'edit',
        lead: 'none',
        search: 'read',
        notes: 'none',
        consent: 'read',
      },
      deal: { offer: 'none', commission: 'none' },
      document: { sensitive: 'edit' },
    },
    flags: [],
  },
];
