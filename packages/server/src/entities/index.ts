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
  FieldAccess,
  ObjectKey,
  ObjectPermissions,
  PermissionFlag,
  PublishMode,
  VisibilityMode,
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
  @Column({ default: false }) requireTwoFactor: boolean;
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
  @Column({ type: 'jsonb', default: [] }) recoveryCodeHashes: string[];
  @Column({ default: 0 }) failedLoginCount: number;
  @Column({ type: 'timestamptz', nullable: true }) lockedUntil: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) lastLoginAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) deactivatedAt: Date | null;
  @Column({ default: 'gold' }) avatarColor: string;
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
  @Column({ default: true }) isActive: boolean;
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

export const ENTITIES = [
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
  AuditLog,
];
