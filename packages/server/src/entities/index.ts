import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type {
  ActivityType,
  BuyerSearchCriteria,
  ConsentChannel,
  ConsentKind,
  ContactObject,
  OwnerPropertyRole,
  PortalLinkStatus,
  WebsiteForm,
  PropertyAttributeValue,
  PropertyMedia,
  SyncStatus,
  WebsiteState,
  FieldAccess,
  ObjectKey,
  ObjectPermissions,
  PermissionFlag,
  PublishMode,
  VisibilityMode,
  EventStatus,
  MatchState,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
  ViewingReportEntry,
  WorkLinkObject,
  CommissionSplit,
  DocumentObject,
  DocumentStatus,
  OfferParty,
  OfferStatus,
  AssetStatus,
  MarketingFormat,
  TemplateKind,
  TemplateLayout,
  TemplateOptions,
  TemplateScope,
  TemplateTheme,
  EsignProvider,
  SignatureSigner,
  SignatureStatus,
  WhatsappChatKind,
  WhatsappPurpose,
  CalendarProvider,
  SocialNetwork,
  SocialPostStatus,
  SavedView,
} from '@realvilla/shared';

@Entity('role')
export class Role {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() key: string;
  @Column() nameEn: string;
  @Column() nameEs: string;
  @Column({ default: '' }) descriptionEn: string;
  @Column({ default: '' }) descriptionEs: string;
  @Column({ default: false }) isSystem: boolean;
  @Column({ default: false }) isExternal: boolean;
  /** Every role requires two-step sign-in; the column stays so older data reads the same. */
  @Column({ default: true }) requireTwoFactor: boolean;
  @Column({ type: 'varchar', nullable: true }) colleagueVisibility: VisibilityMode | null;
  @Column({ type: 'varchar', default: 'none' }) publishMode: PublishMode;
  @Column({ type: 'jsonb', default: {} }) objects: Partial<Record<ObjectKey, ObjectPermissions>>;
  @Column({ type: 'jsonb', default: {} }) fieldGroups: Partial<Record<ObjectKey, Record<string, FieldAccess>>>;
  @Column({ type: 'jsonb', default: [] }) flags: PermissionFlag[];
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('user')
export class User {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() email: string;
  @Column() firstName: string;
  @Column({ default: '' }) lastName: string;
  @Column({ default: '' }) phone: string;
  @Column({ type: 'varchar', nullable: true }) passwordHash: string | null;
  @Column() roleId: string;
  @ManyToOne(() => Role, { eager: false }) @JoinColumn({ name: 'role_id' }) role: Role;
  @Column({ type: 'varchar', default: 'es' }) locale: 'en' | 'es';
  /** invited = waiting for the user to set a password */
  @Column({ type: 'varchar', default: 'invited' }) status: 'invited' | 'active' | 'deactivated';
  @Column({ type: 'varchar', nullable: true }) totpSecretEnc: string | null;
  @Column({ default: false }) totpEnabled: boolean;
  /** How the second step works once two-factor sign-in is on: an authenticator app, or a code sent by email. */
  @Column({ type: 'varchar', default: 'totp' }) twoFactorMethod: 'totp' | 'email';
  /** The last emailed sign-in code (hashed), when it runs out, and how many wrong tries it has had. */
  @Column({ type: 'varchar', nullable: true }) emailCodeHash: string | null;
  @Column({ type: 'timestamptz', nullable: true }) emailCodeExpiresAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) emailCodeSentAt: Date | null;
  @Column({ default: 0 }) emailCodeAttempts: number;
  @Column({ type: 'jsonb', default: [] }) recoveryCodeHashes: string[];
  @Column({ default: 0 }) failedLoginCount: number;
  @Column({ type: 'timestamptz', nullable: true }) lockedUntil: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) lastLoginAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) deactivatedAt: Date | null;
  @Column({ default: 'gold' }) avatarColor: string;
  /** The profile photo, a small square picture; null shows initials on the avatar colour. */
  @Column({ type: 'varchar', nullable: true }) avatarPath: string | null;
  /** Notification groups (see NOTIFICATION_GROUPS) this person turned off for themselves. */
  @Column({ type: 'jsonb', default: [] }) mutedNotifications: string[];
  /** Filters the person saved on a list, under a name of their own. */
  @Column({ type: 'jsonb', default: [] }) savedViews: SavedView[];
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('session')
export class Session {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() userId: string;
  @Index({ unique: true }) @Column() tokenHash: string;
  @Column({ type: 'varchar', default: '' }) ip: string;
  @Column({ type: 'varchar', default: '' }) userAgent: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @Column({ type: 'timestamptz' }) lastSeenAt: Date;
  @Column({ type: 'timestamptz' }) expiresAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) revokedAt: Date | null;
}

export type AuthTokenType = 'invite' | 'password_reset' | 'two_factor_challenge';

@Entity('auth_token')
export class AuthToken {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() userId: string;
  @Column({ type: 'varchar' }) type: AuthTokenType;
  @Index({ unique: true }) @Column() tokenHash: string;
  @Column({ type: 'timestamptz' }) expiresAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) usedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('object_metadata')
export class ObjectMetadata {
  @PrimaryColumn({ type: 'varchar' }) key: ObjectKey;
  @Column() labelSingularEn: string;
  @Column() labelSingularEs: string;
  @Column() labelPluralEn: string;
  @Column() labelPluralEs: string;
  @Column() icon: string;
  @Column({ default: true }) customizable: boolean;
  @Column({ default: false }) hasPipeline: boolean;
}

@Entity('field_group')
@Index(['objectKey', 'key'], { unique: true })
export class FieldGroup {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) objectKey: ObjectKey;
  @Column() key: string;
  @Column() labelEn: string;
  @Column() labelEs: string;
  @Column({ default: false }) isSensitive: boolean;
  @Column({ default: false }) isSystem: boolean;
  @Column({ default: 0 }) position: number;
}

@Entity('field_metadata')
@Index(['objectKey', 'name'], { unique: true })
export class FieldMetadata {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) objectKey: ObjectKey;
  /** camelCase API name. Custom fields are stored in the record's `custom` JSON column. */
  @Column() name: string;
  @Column() type: string;
  @Column() labelEn: string;
  @Column() labelEs: string;
  @Column({ default: '' }) descriptionEn: string;
  @Column({ default: '' }) descriptionEs: string;
  @Column() fieldGroupKey: string;
  @Column({ default: false }) isCustom: boolean;
  @Column({ default: false }) isRequired: boolean;
  @Column({ default: true }) isActive: boolean;
  @Column({ default: 0 }) position: number;
  /** e.g. { listKey: 'banks' } for SELECT fields, { target: 'property' } for relations */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb', default: {} }) settings: Record<string, any>;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('pipeline')
export class Pipeline {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ type: 'varchar' }) objectKey: ObjectKey;
  @Column() nameEn: string;
  @Column() nameEs: string;
  @OneToMany(() => PipelineStage, (s) => s.pipeline) stages: PipelineStage[];
}

@Entity('pipeline_stage')
@Index(['pipelineId', 'key'], { unique: true })
export class PipelineStage {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() pipelineId: string;
  @ManyToOne(() => Pipeline, (p) => p.stages, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'pipeline_id' }) pipeline: Pipeline;
  @Column() key: string;
  @Column() labelEn: string;
  @Column() labelEs: string;
  @Column({ default: 'gray' }) color: string;
  @Column({ type: 'varchar', default: 'open' }) kind: 'open' | 'won' | 'lost' | 'paused';
  @Column({ default: 0 }) position: number;
  @Column({ default: false }) requiresReason: boolean;
  @Column({ type: 'jsonb', default: [] }) requiredFields: string[];
  @Column({ type: 'jsonb', default: [] }) requiredDocuments: string[];
  /** Deal stages only: where the buyer, owner and property go. NULL means the built-in rule, {} means nothing moves. */
  @Column({ type: 'jsonb', nullable: true }) cascade: StageCascade | null;
  @Column({ default: true }) isActive: boolean;
}

export interface StageCascade {
  buyer?: string;
  owner?: string;
  property?: string;
}

@Entity('option_list')
export class OptionList {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() key: string;
  @Column() labelEn: string;
  @Column() labelEs: string;
  @Column({ default: false }) isSystem: boolean;
  @OneToMany(() => OptionListItem, (i) => i.list) items: OptionListItem[];
}

@Entity('option_list_item')
@Index(['listId', 'key'], { unique: true })
export class OptionListItem {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() listId: string;
  @ManyToOne(() => OptionList, (l) => l.items, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'list_id' }) list: OptionList;
  @Column() key: string;
  @Column() labelEn: string;
  @Column() labelEs: string;
  @Column({ default: 0 }) position: number;
  @Column({ default: true }) isActive: boolean;
  /** Id of the matching value in another system, e.g. the Sanity category of a property type. */
  @Column({ type: 'varchar', nullable: true }) externalRef: string | null;
}

@Entity('tag')
export class Tag {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() key: string;
  @Column() labelEn: string;
  @Column() labelEs: string;
  @Column({ default: 'gray' }) color: string;
  @Column({ default: 0 }) position: number;
  @Column({ default: true }) isActive: boolean;
}

@Entity('app_setting')
export class AppSetting {
  @PrimaryColumn() key: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb' }) value: any;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
  @Column({ type: 'uuid', nullable: true }) updatedById: string | null;
}

@Entity('record_share')
@Index(['objectKey', 'recordId', 'userId'], { unique: true })
export class RecordShare {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) objectKey: ObjectKey;
  @Index() @Column('uuid') recordId: string;
  @Index() @Column('uuid') userId: string;
  @Column({ type: 'varchar', default: 'view' }) access: 'view' | 'edit';
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** An uploaded file's bytes, when files are kept in the database (serverless hosting). Keyed by the file's path. */
@Entity('stored_blob')
export class StoredBlob {
  @PrimaryColumn({ type: 'varchar', length: 300 }) path: string;
  @Column({ type: 'bytea' }) data: Buffer;
  @Column({ type: 'int' }) size: number;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** A colleague asks to work on a buyer or owner they cannot open; the record's agent or a manager decides. */
@Entity('collaboration_request')
@Index(['objectKey', 'recordId', 'status'])
export class CollaborationRequest {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) objectKey: ObjectKey;
  @Column('uuid') recordId: string;
  @Index() @Column('uuid') requesterId: string;
  @Column({ type: 'text', default: '' }) message: string;
  @Column({ type: 'varchar', default: 'pending' }) status: 'pending' | 'approved' | 'declined' | 'cancelled';
  /** The access given when approved. */
  @Column({ type: 'varchar', nullable: true }) access: 'view' | 'edit' | null;
  @Column({ type: 'uuid', nullable: true }) decidedById: string | null;
  @Column({ type: 'timestamptz', nullable: true }) decidedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('audit_log')
export class AuditLog {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' }) id: string;
  @Index() @CreateDateColumn({ type: 'timestamptz' }) at: Date;
  @Index() @Column({ type: 'uuid', nullable: true }) userId: string | null;
  @Column() action: string;
  @Index() @Column({ type: 'varchar', nullable: true }) objectKey: string | null;
  @Index() @Column({ type: 'varchar', nullable: true }) recordId: string | null;
  @Column({ default: '' }) summary: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb', nullable: true }) before: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb', nullable: true }) after: any;
  @Column({ default: '' }) ip: string;
  @Column({ default: '' }) userAgent: string;
}

/** numeric columns come back from Postgres as strings; keep them as numbers in the app. */
const numeric = {
  to: (v: number | null | undefined) => v,
  from: (v: string | null) => (v === null || v === undefined ? null : Number(v)),
};

@Entity('property')
export class Property {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() reference: string;
  @Index() @Column({ default: 'draft' }) status: string;
  @Column({ type: 'timestamptz', nullable: true }) statusChangedAt: Date | null;
  @Index() @Column({ type: 'uuid', nullable: true }) responsibleUserId: string | null;
  @Column({ type: 'varchar', nullable: true }) operation: string | null;
  @Column({ type: 'varchar', nullable: true }) propertyType: string | null;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) price: number | null;
  @Column({ default: '' }) titleEn: string;
  @Column({ default: '' }) titleEs: string;
  @Column({ type: 'text', default: '' }) descriptionEn: string;
  @Column({ type: 'text', default: '' }) descriptionEs: string;
  @Column({ type: 'numeric', precision: 6, scale: 1, nullable: true, transformer: numeric }) bedrooms: number | null;
  @Column({ type: 'numeric', precision: 6, scale: 1, nullable: true, transformer: numeric }) bathrooms: number | null;
  @Column({ type: 'numeric', precision: 10, scale: 2, nullable: true, transformer: numeric }) builtArea: number | null;
  @Column({ type: 'numeric', precision: 10, scale: 2, nullable: true, transformer: numeric }) usableArea: number | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) plotArea: number | null;
  @Column({ type: 'varchar', nullable: true }) complexName: string | null;
  @Column({ type: 'varchar', nullable: true }) streetAddress: string | null;
  @Index() @Column({ type: 'varchar', nullable: true }) municipality: string | null;
  @Column({ type: 'varchar', nullable: true }) postalCode: string | null;
  @Column({ type: 'double precision', nullable: true }) latitude: number | null;
  @Column({ type: 'double precision', nullable: true }) longitude: number | null;
  @Column({ type: 'varchar', nullable: true }) cadastralReference: string | null;
  @Column({ type: 'varchar', nullable: true }) energyRating: string | null;
  @Column({ type: 'date', nullable: true }) energyCertificateExpiresAt: string | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) communityFeesMonthly: number | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) ibiYearly: number | null;
  @Column({ type: 'jsonb', default: [] }) attributes: PropertyAttributeValue[];
  @Column({ type: 'jsonb', default: { cover: null, groups: [] } }) media: PropertyMedia;
  /** Portals this listing is sent to through the listing feeds. */
  @Column({ type: 'jsonb', default: [] }) portals: string[];
  /** Values of custom fields, by field name. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb', default: {} }) custom: Record<string, any>;

  // Website (Sanity) link
  @Column({ type: 'varchar', default: 'none' }) websiteState: WebsiteState;
  /** A change waits in Sanity as a draft for a manager to publish. */
  @Column({ default: false }) websitePendingReview: boolean;
  @Index() @Column({ type: 'varchar', nullable: true }) sanityIdEn: string | null;
  @Index() @Column({ type: 'varchar', nullable: true }) sanityIdEs: string | null;
  @Column({ type: 'varchar', nullable: true }) sanityTranslationId: string | null;
  @Column({ type: 'varchar', nullable: true }) sanityRevEn: string | null;
  @Column({ type: 'varchar', nullable: true }) sanityRevEs: string | null;
  @Column({ type: 'varchar', default: 'never' }) syncStatus: SyncStatus;
  @Column({ type: 'text', nullable: true }) syncError: string | null;
  @Column({ type: 'timestamptz', nullable: true }) lastSyncedAt: Date | null;

  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('property_price_change')
export class PropertyPriceChange {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') propertyId: string;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) oldPrice: number | null;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) newPrice: number | null;
  @Column({ type: 'uuid', nullable: true }) changedById: string | null;
  /** crm, website (Studio) or import */
  @Column({ type: 'varchar', default: 'crm' }) source: string;
  @CreateDateColumn({ type: 'timestamptz' }) changedAt: Date;
}

/** A website attribute definition (Sanity "propertyMeta"), copied from Sanity. */
@Entity('website_attribute')
export class WebsiteAttribute {
  @PrimaryColumn() sanityId: string;
  @Column({ default: '' }) labelEn: string;
  @Column({ default: '' }) labelEs: string;
  @Column({ default: '' }) shortLabelEn: string;
  @Column({ default: '' }) shortLabelEs: string;
  /** number, boolean, select or string */
  @Column({ default: 'string' }) valueType: string;
  @Column({ type: 'jsonb', default: [] }) options: { en: string; es: string }[];
  @Column({ default: false }) isMultiSelect: boolean;
  @Column({ default: '' }) unit: string;
  @Column({ default: '' }) categoryEn: string;
  @Column({ default: '' }) categoryEs: string;
  @Column({ default: 0 }) displayOrder: number;
  @Column({ default: true }) isActive: boolean;
  @UpdateDateColumn({ type: 'timestamptz' }) syncedAt: Date;
}

/** A file uploaded to the CRM (property photos for now). Stored on disk, never at a public address. */
@Entity('media_file')
export class MediaFile {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() sha256: string;
  @Column() fileName: string;
  @Column() mimeType: string;
  @Column() size: number;
  /** Path under the storage folder. */
  @Column() path: string;
  @Column({ type: 'varchar', nullable: true }) sanityAssetId: string | null;
  @Column({ type: 'uuid', nullable: true }) uploadedById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}


/** Columns shared by buyers and owners. */
abstract class ContactBase {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() stage: string;
  @Column({ type: 'timestamptz', nullable: true }) stageChangedAt: Date | null;
  /** Loss or withdrawal reason (a "loss_reasons" list key) when the stage asks for one. */
  @Column({ type: 'varchar', nullable: true }) stageReason: string | null;
  @Column({ type: 'text', nullable: true }) stageNote: string | null;
  /** Null = waiting for a manager to assign it. */
  @Index() @Column({ type: 'uuid', nullable: true }) responsibleUserId: string | null;
  @Column({ type: 'jsonb', default: [] }) tags: string[];
  @Column() firstName: string;
  @Column({ default: '' }) lastName: string;
  @Column({ type: 'varchar', nullable: true }) phone: string | null;
  @Index() @Column({ type: 'varchar', nullable: true }) phoneNormalized: string | null;
  @Column({ type: 'varchar', nullable: true }) whatsapp: string | null;
  @Index() @Column({ type: 'varchar', nullable: true }) whatsappNormalized: string | null;
  @Column({ type: 'varchar', nullable: true }) email: string | null;
  @Index() @Column({ type: 'varchar', nullable: true }) emailNormalized: string | null;
  @Column({ type: 'varchar', nullable: true }) preferredLanguage: string | null;
  @Column({ type: 'varchar', nullable: true }) address: string | null;
  @Column({ type: 'varchar', nullable: true }) preferredChannel: string | null;
  @Column({ type: 'varchar', nullable: true }) leadSource: string | null;
  @Column({ type: 'text', default: '' }) notes: string;
  @Column({ type: 'timestamptz', nullable: true }) privacyAcceptedAt: Date | null;
  @Column({ type: 'varchar', nullable: true }) privacyChannel: ConsentChannel | null;
  @Column({ type: 'boolean', nullable: true }) marketingConsent: boolean | null;
  /** They asked, by replying on WhatsApp, to get no more automatic WhatsApp messages. */
  @Column({ type: 'timestamptz', nullable: true }) whatsappOptOutAt: Date | null;
  /** When someone first called, wrote to or met the lead. Drives the uncontacted-lead alert. */
  @Column({ type: 'timestamptz', nullable: true }) contactedAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) escalatedAt: Date | null;
  /** Same person registered by two agents and the rule says the admin decides. */
  @Column({ default: false }) ownershipReview: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb', default: {} }) custom: Record<string, any>;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @Index() @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('buyer')
export class Buyer extends ContactBase {
  @Column({ type: 'varchar', nullable: true }) nationality: string | null;
  @Column({ type: 'date', nullable: true }) firstContactAt: string | null;
  @Column({ type: 'varchar', nullable: true }) buyerType: string | null;
  @Column({ type: 'date', nullable: true }) targetMoveDate: string | null;
  @Column({ type: 'date', nullable: true }) onHoldUntil: string | null;
  @Column({ type: 'varchar', nullable: true }) urgency: string | null;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) savings: number | null;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) downPayment: number | null;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) maxBudget: number | null;
  @Column({ type: 'boolean', nullable: true }) needsFinancing: boolean | null;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) mortgageAmount: number | null;
  @Column({ type: 'jsonb', default: [] }) potentialBanks: string[];
  @Column({ type: 'varchar', nullable: true }) financingType: string | null;
  @Column({ type: 'varchar', nullable: true }) mortgageStatus: string | null;
  @Column({ type: 'date', nullable: true }) preApprovalExpiresAt: string | null;
  @Column({ type: 'text', default: '' }) financialNotes: string;
  @Column({ type: 'jsonb', nullable: true }) searchCriteria: BuyerSearchCriteria | null;
  @Column({ type: 'boolean', nullable: true }) advisorConsent: boolean | null;
  /** Flagged by the mortgage form or by an agent for the financial advisor. */
  @Column({ default: false }) needsFinancialAssessment: boolean;
  /** The financial advisor working on this buyer. */
  @Index() @Column({ type: 'uuid', nullable: true }) advisorUserId: string | null;
}

@Entity('owner')
export class Owner extends ContactBase {
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) estimatedValue: number | null;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) minimumPrice: number | null;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) outstandingMortgage: number | null;
  @Column({ type: 'varchar', nullable: true }) otherCharges: string | null;
  @Column({ type: 'varchar', nullable: true }) sellingReason: string | null;
  @Column({ type: 'varchar', nullable: true }) urgency: string | null;
  @Column({ type: 'varchar', nullable: true }) agreementType: string | null;
  @Column({ type: 'varchar', nullable: true }) feeType: string | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) feeValue: number | null;
  @Column({ type: 'boolean', nullable: true }) feeIncludesVat: boolean | null;
  @Column({ type: 'date', nullable: true }) agreementStart: string | null;
  @Index() @Column({ type: 'date', nullable: true }) exclusivityExpiresAt: string | null;
  @Column({ type: 'int', nullable: true }) noticePeriodDays: number | null;
  @Column({ type: 'varchar', nullable: true }) renewalStatus: string | null;
  @Column({ type: 'boolean', nullable: true }) publishConsent: boolean | null;
  @Column({ type: 'varchar', nullable: true }) valuationAddress: string | null;
  @Column({ type: 'varchar', nullable: true }) valuationMunicipality: string | null;
  @Column({ type: 'varchar', nullable: true }) valuationPropertyType: string | null;
  @Column({ type: 'double precision', nullable: true }) valuationLatitude: number | null;
  @Column({ type: 'double precision', nullable: true }) valuationLongitude: number | null;
}

/** An owner of a property. A property can have several owners, and an owner several properties. */
@Entity('owner_property')
@Index(['ownerId', 'propertyId'], { unique: true })
export class OwnerProperty {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') ownerId: string;
  @Index() @Column('uuid') propertyId: string;
  @Column({ type: 'varchar', default: 'owner' }) role: OwnerPropertyRole;
  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true, transformer: numeric }) sharePercent: number | null;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** One entry of a record's timeline: a call, a note, a form, a stage change... */
@Entity('activity')
@Index(['objectKey', 'recordId', 'occurredAt'])
export class Activity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) objectKey: ObjectKey;
  @Column('uuid') recordId: string;
  @Column({ type: 'varchar' }) type: ActivityType;
  @Column({ type: 'timestamptz' }) occurredAt: Date;
  @Column({ type: 'uuid', nullable: true }) userId: string | null;
  @Column({ type: 'text', default: '' }) body: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb', default: {} }) meta: Record<string, any>;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** Every consent given or withdrawn, with when and how (GDPR record). */
@Entity('consent_record')
@Index(['objectKey', 'recordId'])
export class ConsentRecord {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) objectKey: ContactObject;
  @Column('uuid') recordId: string;
  @Column({ type: 'varchar' }) kind: ConsentKind;
  @Column() granted: boolean;
  @Column({ type: 'varchar' }) channel: ConsentChannel;
  /** The wording the person agreed to, when known. */
  @Column({ type: 'text', default: '' }) wording: string;
  @Column({ type: 'uuid', nullable: true }) submissionId: string | null;
  @Column({ type: 'uuid', nullable: true }) recordedById: string | null;
  @Column({ type: 'timestamptz' }) at: Date;
}

@Entity('portal_collection')
export class PortalCollection {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') buyerId: string;
  @Column() name: string;
  @Column({ type: 'timestamptz', nullable: true }) sentAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** A listing on another portal saved for a buyer. Data is typed by the agent; nothing is scraped. */
@Entity('portal_link')
export class PortalLink {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') buyerId: string;
  @Index() @Column({ type: 'uuid', nullable: true }) collectionId: string | null;
  @Column() url: string;
  @Column() portal: string;
  @Column({ default: '' }) title: string;
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: numeric }) price: number | null;
  @Column({ default: '' }) location: string;
  @Column({ type: 'numeric', precision: 6, scale: 1, nullable: true, transformer: numeric }) bedrooms: number | null;
  @Column({ type: 'numeric', precision: 10, scale: 2, nullable: true, transformer: numeric }) area: number | null;
  @Column({ type: 'text', default: '' }) notes: string;
  @Column({ type: 'varchar', default: 'to_send' }) status: PortalLinkStatus;
  @Column({ type: 'timestamptz', nullable: true }) sentAt: Date | null;
  /** The agent marked the listing as gone from the portal. */
  @Column({ default: false }) unavailable: boolean;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** A website form as received, kept even if creating the lead failed, so no enquiry is lost. */
@Entity('website_submission')
export class WebsiteSubmission {
  @PrimaryGeneratedColumn('uuid') id: string;
  /** The website's own id for the submission; a resend is recognised and not stored twice. */
  @Index({ unique: true }) @Column() externalId: string;
  @Column({ type: 'varchar' }) form: WebsiteForm;
  @Index() @Column({ type: 'timestamptz' }) receivedAt: Date;
  /** created = new lead, matched = added to an existing person, spam, error */
  @Index() @Column({ type: 'varchar', default: 'created' }) status: 'created' | 'matched' | 'spam' | 'error';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb' }) payload: Record<string, any>;
  @Column({ type: 'varchar', nullable: true }) objectKey: ContactObject | null;
  @Index() @Column({ type: 'uuid', nullable: true }) recordId: string | null;
  @Column({ type: 'uuid', nullable: true }) propertyId: string | null;
  @Column({ type: 'uuid', nullable: true }) assignedUserId: string | null;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'jsonb', default: [] }) files: { fileId: string; kind: string; fileName: string }[];
}

/** Anonymous website events, such as a click on a WhatsApp button. */
@Entity('website_event')
export class WebsiteEvent {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() type: string;
  @Index() @Column({ type: 'uuid', nullable: true }) propertyId: string | null;
  @Column({ type: 'varchar', nullable: true }) propertyCode: string | null;
  @Column({ default: '' }) path: string;
  @Column({ type: 'varchar', nullable: true }) locale: string | null;
  @Index() @CreateDateColumn({ type: 'timestamptz' }) at: Date;
}

@Entity('notification')
export class Notification {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') userId: string;
  @Column() type: string;
  @Column() title: string;
  @Column({ type: 'text', default: '' }) body: string;
  @Column({ type: 'varchar', nullable: true }) objectKey: string | null;
  @Column({ type: 'uuid', nullable: true }) recordId: string | null;
  /** Stops the same reminder being sent twice. */
  @Index({ unique: true }) @Column({ type: 'varchar', nullable: true }) dedupeKey: string | null;
  @Column({ type: 'timestamptz', nullable: true }) readAt: Date | null;
  @Index() @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** A spreadsheet being imported: uploaded, mapped, checked, then run. */
@Entity('import_job')
export class ImportJob {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) objectKey: ContactObject;
  @Column() fileName: string;
  @Column({ type: 'jsonb' }) columns: string[];
  @Column({ type: 'jsonb' }) rows: string[][];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb', default: {} }) options: Record<string, any>;
  @Column({ type: 'varchar', default: 'uploaded' }) status: 'uploaded' | 'done';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb', nullable: true }) result: Record<string, any> | null;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}


/** An appointment in the calendar: a viewing, a valuation, a meeting, the notary... */
@Entity('calendar_event')
@Index(['startAt', 'endAt'])
export class CalendarEvent {
  @PrimaryGeneratedColumn('uuid') id: string;
  /** Key from the "event_types" list. "viewing" links a property and one or more buyers. */
  @Column() type: string;
  @Column({ default: '' }) title: string;
  @Column({ type: 'timestamptz' }) startAt: Date;
  @Column({ type: 'timestamptz' }) endAt: Date;
  @Column({ default: false }) allDay: boolean;
  @Column({ default: '' }) location: string;
  @Column({ type: 'text', default: '' }) notes: string;
  /** The agent whose calendar it is in. */
  @Index() @Column('uuid') userId: string;
  /** Colleagues who also attend; it shows in their calendars too. */
  @Column({ type: 'jsonb', default: [] }) attendeeUserIds: string[];
  @Index() @Column({ type: 'uuid', nullable: true }) propertyId: string | null;
  @Column({ type: 'jsonb', default: [] }) buyerIds: string[];
  @Index() @Column({ type: 'uuid', nullable: true }) ownerId: string | null;
  @Index() @Column({ type: 'varchar', default: 'scheduled' }) status: EventStatus;
  /** Viewing report: one line per buyer. */
  @Column({ type: 'jsonb', nullable: true }) report: ViewingReportEntry[] | null;
  @Column({ type: 'text', default: '' }) reportNotes: string;
  @Column({ type: 'timestamptz', nullable: true }) reportedAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** A to-do with a due date, an owner and usually a linked record. */
@Entity('task')
@Index(['objectKey', 'recordId'])
export class Task {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() title: string;
  @Column({ type: 'text', default: '' }) description: string;
  @Index() @Column({ type: 'timestamptz', nullable: true }) dueAt: Date | null;
  /** Due on the day, at no particular time. */
  @Column({ default: true }) dueAllDay: boolean;
  @Column({ type: 'varchar', default: 'normal' }) priority: TaskPriority;
  @Index() @Column({ type: 'varchar', default: 'open' }) status: TaskStatus;
  /** Who has to do it. */
  @Index() @Column('uuid') assigneeId: string;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @Column({ type: 'varchar', nullable: true }) objectKey: WorkLinkObject | null;
  @Column({ type: 'uuid', nullable: true }) recordId: string | null;
  @Column({ type: 'uuid', nullable: true }) eventId: string | null;
  @Column({ type: 'varchar', default: 'none' }) recurrence: TaskRecurrence;
  /** Set on tasks the follow-up rules create, so each is made once. */
  @Index({ unique: true }) @Column({ type: 'varchar', nullable: true }) automationKey: string | null;
  @Column({ type: 'timestamptz', nullable: true }) completedAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) completedById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** What happened between a buyer and one of our properties, so matches remember it. */
@Entity('buyer_property_match')
@Index(['buyerId', 'propertyId'], { unique: true })
export class BuyerPropertyMatch {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') buyerId: string;
  @Index() @Column('uuid') propertyId: string;
  @Column({ type: 'varchar' }) state: MatchState;
  @Column({ type: 'timestamptz', nullable: true }) sentAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) updatedById: string | null;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** One sale from first offer to deed: a buyer, a property and its owner (brief: "Deals"). */
@Entity('deal')
export class Deal {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ default: '' }) title: string;
  @Index() @Column() stage: string;
  @Column({ type: 'timestamptz' }) stageChangedAt: Date;
  @Column({ type: 'varchar', nullable: true }) stageReason: string | null;
  @Column({ type: 'text', nullable: true }) stageNote: string | null;
  @Index() @Column('uuid') buyerId: string;
  @Index() @Column('uuid') propertyId: string;
  @Index() @Column({ type: 'uuid', nullable: true }) ownerId: string | null;
  @Index() @Column({ type: 'uuid', nullable: true }) responsibleUserId: string | null;
  /** The agent who brought the buyer, when not the listing agent. */
  @Column({ type: 'uuid', nullable: true }) sellingAgentId: string | null;

  // offer
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) offerAmount: number | null;
  @Column({ type: 'timestamptz', nullable: true }) offerExpiresAt: Date | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) agreedPrice: number | null;
  @Column({ type: 'text', default: '' }) conditions: string;
  // reservation
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) reservationDeposit: number | null;
  @Column({ type: 'date', nullable: true }) reservationDate: string | null;
  @Column({ type: 'text', default: '' }) reservationRefundTerms: string;
  @Column({ type: 'timestamptz', nullable: true }) depositReceivedAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) depositReceivedById: string | null;
  // arras
  @Column({ type: 'varchar', nullable: true }) arrasType: string | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) arrasDeposit: number | null;
  @Column({ type: 'date', nullable: true }) arrasSignedAt: string | null;
  @Column({ type: 'date', nullable: true }) completionDeadline: string | null;
  // financing
  @Column({ type: 'varchar', nullable: true }) financingBank: string | null;
  @Column({ type: 'varchar', nullable: true }) mortgageStatus: string | null;
  @Column({ type: 'date', nullable: true }) appraisalDate: string | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) appraisalValue: number | null;
  @Column({ type: 'date', nullable: true }) financingDeadline: string | null;
  // notary and completion
  @Column({ type: 'varchar', nullable: true }) notaryName: string | null;
  @Column({ type: 'timestamptz', nullable: true }) notaryAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) notaryEventId: string | null;
  @Column({ type: 'date', nullable: true }) deedDate: string | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) finalPrice: number | null;
  @Column({ type: 'varchar', nullable: true }) depositOutcome: string | null;
  // commission
  @Column({ type: 'varchar', nullable: true }) sellerFeeType: string | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) sellerFeeValue: number | null;
  @Column({ type: 'varchar', nullable: true }) buyerFeeType: string | null;
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numeric }) buyerFeeValue: number | null;
  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true, transformer: numeric }) vatPercent: number | null;
  @Column({ type: 'varchar', nullable: true }) externalAgencyName: string | null;
  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true, transformer: numeric }) externalAgencyPercent: number | null;
  @Column({ type: 'jsonb', default: [] }) splits: CommissionSplit[];
  @Column({ type: 'varchar', default: 'expected' }) commissionStatus: string;
  @Column({ type: 'date', nullable: true }) invoicedAt: string | null;
  @Column({ type: 'date', nullable: true }) receivedAt: string | null;

  @Column({ type: 'varchar', default: 'manual' }) source: string;
  @Column({ type: 'uuid', nullable: true }) submissionId: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Column({ type: 'jsonb', default: {} }) custom: Record<string, any>;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** One round of negotiation on a deal: an offer or a counter-offer. */
@Entity('deal_offer')
export class DealOffer {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') dealId: string;
  @Column({ type: 'varchar' }) party: OfferParty;
  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numeric }) amount: number;
  @Column({ type: 'text', default: '' }) conditions: string;
  @Column({ type: 'timestamptz' }) offeredAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) expiresAt: Date | null;
  @Column({ type: 'varchar', default: 'open' }) status: OfferStatus;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** A document kept on a buyer, owner, property or deal. Its file versions are in DocumentVersion. */
@Entity('document')
@Index(['objectKey', 'recordId'])
export class RecordDocument {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) objectKey: DocumentObject;
  @Column('uuid') recordId: string;
  /** Key from the "document_categories" list. */
  @Index() @Column() category: string;
  @Column() title: string;
  @Column({ type: 'varchar', default: 'draft' }) status: DocumentStatus;
  @Column({ type: 'varchar', nullable: true }) signedBy: string | null;
  @Column({ type: 'date', nullable: true }) signedAt: string | null;
  @Index() @Column({ type: 'date', nullable: true }) expiresAt: string | null;
  @Column({ type: 'text', default: '' }) notes: string;
  @Column({ default: 1 }) currentVersion: number;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('document_version')
@Index(['documentId', 'version'], { unique: true })
export class DocumentVersion {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column('uuid') documentId: string;
  @Column() version: number;
  @Column('uuid') fileId: string;
  @Column() fileName: string;
  @Column() mimeType: string;
  @Column() size: number;
  @Column({ type: 'uuid', nullable: true }) uploadedById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** A marketing template: the agency's (made by the admin, used by all) or one person's. */
@Entity('marketing_template')
export class MarketingTemplate {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() name: string;
  @Index() @Column({ type: 'varchar' }) scope: TemplateScope;
  /** The person a personal template belongs to. */
  @Index() @Column({ type: 'uuid', nullable: true }) ownerUserId: string | null;
  @Column({ type: 'varchar' }) kind: TemplateKind;
  @Column({ type: 'varchar' }) theme: TemplateTheme;
  @Column({ type: 'varchar' }) layout: TemplateLayout;
  @Column({ type: 'jsonb', default: [] }) formats: MarketingFormat[];
  @Column({ type: 'jsonb', default: {} }) options: Partial<TemplateOptions>;
  @Column({ type: 'text', default: '' }) captionEn: string;
  @Column({ type: 'text', default: '' }) captionEs: string;
  @Column({ type: 'uuid', nullable: true }) copiedFromId: string | null;
  @Column({ default: false }) archived: boolean;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** One picture or PDF made in the studio, kept in the marketing library. */
@Entity('marketing_asset')
@Index(['propertyId', 'createdAt'])
export class MarketingAsset {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column('uuid') propertyId: string;
  @Column({ type: 'uuid', nullable: true }) templateId: string | null;
  @Column({ default: '' }) templateName: string;
  @Column({ type: 'varchar' }) kind: TemplateKind;
  @Column({ type: 'varchar' }) format: MarketingFormat;
  @Column({ type: 'varchar', default: 'es' }) locale: 'en' | 'es';
  /** Pictures made together (a carousel, or several sizes at once) share a set. */
  @Index() @Column('uuid') setId: string;
  /** Slide number within a carousel, from 1. */
  @Column({ default: 1 }) position: number;
  @Column({ default: '' }) title: string;
  @Column({ type: 'text', default: '' }) caption: string;
  @Index() @Column({ type: 'varchar', default: 'ready' }) status: AssetStatus;
  @Column({ type: 'text', nullable: true }) reviewNote: string | null;
  @Column({ type: 'uuid', nullable: true }) reviewedById: string | null;
  @Column({ type: 'timestamptz', nullable: true }) reviewedAt: Date | null;
  @Column('uuid') fileId: string;
  @Column() fileName: string;
  @Column() mimeType: string;
  @Column() size: number;
  @Column({ type: 'int', nullable: true }) width: number | null;
  @Column({ type: 'int', nullable: true }) height: number | null;
  @Column({ type: 'int', nullable: true }) pages: number | null;
  @Index() @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}



/** One integration's switch and settings. Keys and passwords are kept encrypted in secretsEnc. */
@Entity('integration')
export class Integration {
  @PrimaryColumn() key: string;
  @Column({ default: false }) enabled: boolean;
  @Column({ type: 'jsonb', default: {} }) config: Record<string, string | string[]>;
  @Column({ type: 'text', nullable: true }) secretsEnc: string | null;
  @Column({ type: 'timestamptz', nullable: true }) lastRunAt: Date | null;
  @Column({ type: 'text', nullable: true }) lastError: string | null;
  /** The last connection test; a failed one hides the integration's buttons until it passes. */
  @Column({ type: 'timestamptz', nullable: true }) testedAt: Date | null;
  @Column({ type: 'text', nullable: true }) testError: string | null;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
  @Column({ type: 'uuid', nullable: true }) updatedById: string | null;
}

/** A document filled from a record with merge fields, such as a listing agreement. */
@Entity('document_template')
export class DocumentTemplate {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() name: string;
  @Column({ type: 'varchar' }) kind: string;
  @Column({ type: 'varchar' }) context: string;
  @Column({ type: 'varchar', default: 'es' }) locale: string;
  @Column({ type: 'text', default: '' }) body: string;
  @Column({ default: true }) isActive: boolean;
  /** Starter wording that the agency's lawyer still has to replace. */
  @Column({ default: false }) isSample: boolean;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** A document sent for signature through the e-signature service. The service is asked for the status; webhooks only say when. */
@Entity('signature_request')
export class SignatureRequest {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') documentId: string;
  @Column() documentVersion: number;
  @Column({ type: 'varchar' }) provider: EsignProvider;
  @Column({ type: 'varchar' }) environment: string;
  @Index() @Column() externalId: string;
  @Index() @Column({ type: 'varchar', default: 'sent' }) status: SignatureStatus;
  @Column({ type: 'jsonb', default: [] }) signers: SignatureSigner[];
  @Column({ type: 'uuid', nullable: true }) sentById: string | null;
  @Column({ type: 'timestamptz' }) sentAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) completedAt: Date | null;
  @Column({ type: 'int', nullable: true }) signedVersion: number | null;
  @Column({ type: 'timestamptz', nullable: true }) lastCheckedAt: Date | null;
  @Column({ type: 'text', nullable: true }) lastError: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** A person's own Google or Outlook calendar, connected from their profile. The refresh token is encrypted. */
@Entity('calendar_connection')
@Index(['userId', 'provider'], { unique: true })
export class CalendarConnection {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') userId: string;
  @Column({ type: 'varchar' }) provider: CalendarProvider;
  @Column({ default: '' }) accountEmail: string;
  @Column({ type: 'text' }) refreshTokenEnc: string;
  /** Google's sync token or Microsoft's delta link: where the next read of changes starts. */
  @Column({ type: 'text', nullable: true }) cursor: string | null;
  @Column({ type: 'timestamptz', nullable: true }) cursorStartedAt: Date | null;
  @Column({ type: 'varchar', default: 'active' }) status: 'active' | 'error';
  @Column({ type: 'timestamptz', nullable: true }) lastSyncAt: Date | null;
  @Column({ type: 'text', nullable: true }) lastError: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/**
 * One CRM appointment and its copy in one connected calendar. origin says where it was made: a CRM appointment is
 * copied out; an event made in the person's own calendar is copied in as a busy block (with its title, unless private).
 */
@Entity('calendar_event_link')
@Index(['connectionId', 'externalId'], { unique: true })
@Index(['eventId', 'connectionId'], { unique: true })
export class CalendarEventLink {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') eventId: string;
  @Index() @Column('uuid') connectionId: string;
  @Column() externalId: string;
  @Column({ type: 'varchar' }) origin: 'crm' | 'external';
  /** The appointment's updatedAt when it was last copied either way; newer means it changed since. */
  @Column({ type: 'timestamptz' }) syncedAt: Date;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** A WhatsApp message sent through the Business API, with its delivery status. */
@Entity('whatsapp_message')
@Index(['purpose', 'relatedId', 'recordId'], { unique: true })
export class WhatsappMessage {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) purpose: WhatsappPurpose;
  /** The viewing or the property the message is about. */
  @Column('uuid') relatedId: string;
  @Column({ type: 'varchar' }) objectKey: 'buyer' | 'owner';
  @Column('uuid') recordId: string;
  @Column() to: string;
  @Column() template: string;
  @Index() @Column({ type: 'varchar', nullable: true }) externalId: string | null;
  /** sending, sent, delivered, read or failed. */
  @Column({ type: 'varchar', default: 'sending' }) status: string;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'uuid', nullable: true }) sentById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/**
 * One message of a WhatsApp conversation, in or out. Once a number works through the Business API the phone app
 * no longer shows its chats, so every message is kept here to be read and answered in the CRM.
 */
@Entity('whatsapp_chat_message')
@Index('IDX_whatsapp_chat_number_at', ['number', 'at'])
export class WhatsappChatMessage {
  @PrimaryGeneratedColumn('uuid') id: string;
  /** The other person's number, digits only. */
  @Column() number: string;
  @Column({ type: 'varchar' }) direction: 'in' | 'out';
  @Column({ type: 'varchar', default: 'text' }) kind: WhatsappChatKind;
  @Column({ type: 'text', default: '' }) body: string;
  @Column({ type: 'uuid', nullable: true }) mediaFileId: string | null;
  @Column({ type: 'varchar', nullable: true }) mimeType: string | null;
  @Column({ type: 'varchar', nullable: true }) fileName: string | null;
  /** WhatsApp's own message ID; a message WhatsApp sends twice is kept once. */
  @Index('IDX_whatsapp_chat_external', { unique: true, where: 'external_id IS NOT NULL' }) @Column({ type: 'varchar', nullable: true }) externalId: string | null;
  /** received for messages in; sending, sent, delivered, read or failed for messages out. */
  @Column({ type: 'varchar', default: 'received' }) status: string;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'varchar', nullable: true }) objectKey: 'buyer' | 'owner' | null;
  @Index('IDX_whatsapp_chat_record') @Column({ type: 'uuid', nullable: true }) recordId: string | null;
  @Column({ type: 'varchar', nullable: true }) profileName: string | null;
  @Column({ type: 'uuid', nullable: true }) sentById: string | null;
  /** When someone in the agency opened a message that came in. */
  @Column({ type: 'timestamptz', nullable: true }) readAt: Date | null;
  @Column({ type: 'timestamptz' }) at: Date;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** A marketing picture (or carousel) published, or to be published, on Instagram or Facebook. */
@Entity('social_post')
@Index(['status', 'scheduledAt'])
export class SocialPost {
  @PrimaryGeneratedColumn('uuid') id: string;
  /** The marketing set: one picture, or all slides of a carousel. */
  @Index() @Column('uuid') setId: string;
  @Index() @Column('uuid') propertyId: string;
  @Column({ type: 'varchar' }) network: SocialNetwork;
  @Column({ type: 'text', default: '' }) caption: string;
  @Column({ type: 'timestamptz' }) scheduledAt: Date;
  @Column({ type: 'varchar', default: 'scheduled' }) status: SocialPostStatus;
  @Column({ type: 'varchar', nullable: true }) externalId: string | null;
  @Column({ type: 'text', nullable: true }) permalink: string | null;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'timestamptz', nullable: true }) publishedAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** A colleague's comment on a record, with the people it @mentions (team conversation, not client history). */
@Entity('record_comment')
@Index(['objectKey', 'recordId', 'createdAt'])
export class RecordComment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) objectKey: string;
  @Column('uuid') recordId: string;
  @Column({ type: 'uuid', nullable: true }) authorId: string | null;
  @Column({ type: 'text' }) body: string;
  @Column({ type: 'jsonb', default: [] }) mentions: string[];
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) editedAt: Date | null;
}

export const ENTITIES = [
  RecordComment,
  SignatureRequest,
  WhatsappMessage,
  WhatsappChatMessage,
  Role,
  User,
  Session,
  AuthToken,
  ObjectMetadata,
  FieldGroup,
  FieldMetadata,
  Pipeline,
  PipelineStage,
  OptionList,
  OptionListItem,
  Tag,
  AppSetting,
  RecordShare,
  CollaborationRequest,
  StoredBlob,
  AuditLog,
  Property,
  PropertyPriceChange,
  WebsiteAttribute,
  MediaFile,
  Buyer,
  Owner,
  OwnerProperty,
  Activity,
  ConsentRecord,
  PortalCollection,
  PortalLink,
  WebsiteSubmission,
  WebsiteEvent,
  Notification,
  ImportJob,
  CalendarEvent,
  Task,
  BuyerPropertyMatch,
  Deal,
  DealOffer,
  RecordDocument,
  DocumentVersion,
  MarketingTemplate,
  MarketingAsset,
  Integration,
  DocumentTemplate,
  CalendarConnection,
  CalendarEventLink,
  SocialPost,
];
