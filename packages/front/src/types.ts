import type {
  AgencySettings,
  SavedView,
  FieldAccess,
  ObjectKey,
  ObjectPermissions,
  PermissionFlag,
  PublishMode,
  VisibilityMode,
} from '@realvilla/shared';

export type Locale = 'en' | 'es';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  locale: Locale;
  status: 'invited' | 'active' | 'deactivated';
  roleId: string;
  totpEnabled: boolean;
  twoFactorMethod?: 'totp' | 'email';
  lastLoginAt: string | null;
  deactivatedAt: string | null;
  avatarColor: string;
  /** The profile photo, or null to show initials. */
  avatarUrl: string | null;
  /** Notification groups this person turned off. */
  mutedNotifications: string[];
  savedViews?: SavedView[];
  createdAt: string;
}

export interface Role {
  id: string;
  key: string;
  nameEn: string;
  nameEs: string;
  descriptionEn: string;
  descriptionEs: string;
  isSystem: boolean;
  isExternal: boolean;
  requireTwoFactor: boolean;
  colleagueVisibility: VisibilityMode | null;
  publishMode: PublishMode;
  objects: Record<ObjectKey, ObjectPermissions>;
  fieldGroups: Partial<Record<ObjectKey, Record<string, FieldAccess>>>;
  flags: PermissionFlag[];
  userCount?: number;
}

export interface Me {
  user: User;
  role: Omit<Role, 'isSystem' | 'descriptionEn' | 'descriptionEs'>;
  mustSetUpTwoFactor: boolean;
  agency: Pick<AgencySettings, 'agencyName' | 'colleagueVisibility' | 'defaultLocale' | 'timeZone' | 'currency'>;
}

export type LoginResult =
  | { next: 'done'; recoveryCodes?: string[] }
  | { next: 'two_factor'; challengeToken: string; method?: 'totp' | 'email'; emailHint?: string; demoCode?: string }
  | { next: 'two_factor_setup'; challengeToken: string };

export interface ObjectMeta {
  key: ObjectKey;
  labelSingularEn: string;
  labelSingularEs: string;
  labelPluralEn: string;
  labelPluralEs: string;
  icon: string;
  customizable: boolean;
  hasPipeline: boolean;
}
export interface FieldGroup {
  id: string;
  objectKey: ObjectKey;
  key: string;
  labelEn: string;
  labelEs: string;
  isSensitive: boolean;
  isSystem: boolean;
  position: number;
}
export interface FieldMeta {
  id: string;
  objectKey: ObjectKey;
  name: string;
  type: string;
  labelEn: string;
  labelEs: string;
  descriptionEn: string;
  descriptionEs: string;
  fieldGroupKey: string;
  isCustom: boolean;
  isRequired: boolean;
  isActive: boolean;
  position: number;
  settings: Record<string, unknown>;
}
export interface Stage {
  id?: string;
  key?: string;
  labelEn: string;
  labelEs: string;
  color: string;
  kind: 'open' | 'won' | 'lost' | 'paused';
  requiresReason: boolean;
  requiredFields: string[];
  requiredDocuments: string[];
  /** Deal stages only: where the buyer, owner and property go. null keeps the built-in rule. */
  cascade?: { buyer?: string; owner?: string; property?: string } | null;
  isActive: boolean;
}
export interface Pipeline {
  id: string;
  key: string;
  objectKey: ObjectKey;
  nameEn: string;
  nameEs: string;
  stages: Stage[];
}
export interface ListItem {
  id?: string;
  key?: string;
  labelEn: string;
  labelEs: string;
  isActive: boolean;
}
export interface OptionList {
  id: string;
  key: string;
  labelEn: string;
  labelEs: string;
  isSystem: boolean;
  items: ListItem[];
}
export interface Tag {
  id?: string;
  key?: string;
  labelEn: string;
  labelEs: string;
  color: string;
  isActive: boolean;
}
export interface Metadata {
  objects: ObjectMeta[];
  fieldGroups: FieldGroup[];
  fields: FieldMeta[];
  pipelines: Pipeline[];
  lists: OptionList[];
  tags: Tag[];
}
export interface AuditEntry {
  id: string;
  at: string;
  userId: string | null;
  action: string;
  objectKey: string | null;
  recordId: string | null;
  summary: string;
  before: unknown;
  after: unknown;
  ip: string | null;
  userAgent: string | null;
}
