import { checkAgentChange } from '../contacts/owner-property';
import { ContactsService } from '../contacts/contacts.service';
import { Owner, OwnerProperty } from '../../entities';
import {
  BadRequestException,
  Inject, forwardRef,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { orderByExpression, parseSort } from '../../common/sort';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  PORTAL_KEYS,
  AccessContext,
  FieldAccess,
  PropertyAttributeValue,
  PropertyMedia,
  RecordOwnership,
  SUPER_ADMIN_ROLE_KEY,
  WEBSITE_PLACEMENT,
  canDo,
  canDoAny,
  emptyMedia,
  fieldGroupAccess,
  fieldGroupAccessOnCreate,
  formatReference,
  hasFlag,
  scopeOf,
} from '@realvilla/shared';
import { Brackets, DataSource, In, Repository } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import {
  AuditLog,
  FieldGroup,
  FieldMetadata,
  OptionList,
  PipelineStage,
  Property,
  PropertyPriceChange,
  RecordShare,
  User,
} from '../../entities';
import { requireActiveAttributes } from '../website/attribute-removal';
import { AuditService } from '../audit/audit.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Columns the app may write through the generic update. Status and responsible agent have their own rules. */
export const EDITABLE_COLUMNS = [
  'operation',
  'propertyType',
  'price',
  'titleEn',
  'titleEs',
  'descriptionEn',
  'descriptionEs',
  'bedrooms',
  'bathrooms',
  'builtArea',
  'usableArea',
  'plotArea',
  'attributes',
  'complexName',
  'streetAddress',
  'municipality',
  'postalCode',
  'latitude',
  'longitude',
  'media',
  'cadastralReference',
  'energyRating',
  'energyCertificateExpiresAt',
  'communityFeesMonthly',
  'ibiYearly',
] as const;
export type EditableColumn = (typeof EDITABLE_COLUMNS)[number];

export type PropertyInput = Partial<Pick<Property, EditableColumn>> & {
  status?: string;
  responsibleUserId?: string | null;
  custom?: Record<string, unknown>;
};

const PROPERTY_SORT_COLUMNS = ['title', 'details', 'status', 'price', 'agent', 'updated'] as const;

export interface ListQuery {
  q?: string;
  status?: string[];
  responsibleUserId?: string;
  municipality?: string;
  propertyType?: string;
  operation?: string;
  minPrice?: number;
  maxPrice?: number;
  website?: 'published' | 'not_published' | 'error' | 'unsent';
  /** updated, reference, price_asc, price_desc, or a column and direction such as `price:asc`. */
  sort?: string;
  page?: number;
  pageSize?: number;
}

/** Fields that are always shown and never written by users. */
const SYSTEM_FIELDS = [
  'id',
  'reference',
  'status',
  'statusChangedAt',
  'responsibleUserId',
  'websiteState',
  'websitePendingReview',
  'syncStatus',
  'syncError',
  'lastSyncedAt',
  'sanityIdEn',
  'sanityIdEs',
  'portals',
  'createdAt',
  'updatedAt',
] as const;

const isEmpty = (v: unknown) =>
  v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);

@Injectable()
export class PropertiesService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(Property) private readonly repo: Repository<Property>,
    @InjectRepository(PropertyPriceChange) private readonly prices: Repository<PropertyPriceChange>,
    @InjectRepository(RecordShare) private readonly shares: Repository<RecordShare>,
    @InjectRepository(FieldMetadata) private readonly fields: Repository<FieldMetadata>,
    @InjectRepository(FieldGroup) private readonly groups: Repository<FieldGroup>,
    @InjectRepository(PipelineStage) private readonly stages: Repository<PipelineStage>,
    @InjectRepository(OptionList) private readonly lists: Repository<OptionList>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(AuditLog) private readonly auditLog: Repository<AuditLog>,
    private readonly audit: AuditService,
    @Inject(forwardRef(() => ContactsService)) private readonly contacts: ContactsService,
  ) {}

  // ---------- metadata helpers ----------

  private async schema() {
    const [fields, groups] = await Promise.all([
      this.fields.find({ where: { objectKey: 'property' } }),
      this.groups.find({ where: { objectKey: 'property' } }),
    ]);
    const groupOf = new Map(fields.map((f) => [f.name, f.fieldGroupKey]));
    return { fields, groups, groupOf };
  }

  async stagesFor() {
    return this.stages
      .createQueryBuilder('s')
      .innerJoin('s.pipeline', 'p')
      .where('p.objectKey = :o', { o: 'property' })
      .orderBy('s.position', 'ASC')
      .getMany();
  }

  async ownership(p: Pick<Property, 'id' | 'responsibleUserId'>): Promise<RecordOwnership> {
    const shares = await this.shares.find({ where: { objectKey: 'property', recordId: p.id } });
    return { responsibleUserId: p.responsibleUserId, shares: shares.map((s) => ({ userId: s.userId, access: s.access })) };
  }

  private groupAccess(ctx: AccessContext, groups: FieldGroup[], own: RecordOwnership): Record<string, FieldAccess> {
    return Object.fromEntries(groups.map((g) => [g.key, fieldGroupAccess(ctx, 'property', g, own)]));
  }

  /** Removes fields of groups the user cannot read. */
  private shape(p: Property, access: Record<string, FieldAccess>, groupOf: Map<string, string>) {
    const out: Record<string, any> = {};
    for (const k of SYSTEM_FIELDS) out[k] = (p as any)[k];
    for (const col of EDITABLE_COLUMNS) {
      const group = groupOf.get(col);
      if (group && access[group] && access[group] !== 'none') out[col] = (p as any)[col];
    }
    const custom: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(p.custom ?? {})) {
      const group = groupOf.get(k);
      if (group && access[group] && access[group] !== 'none') custom[k] = v;
    }
    out.custom = custom;
    return out;
  }

  // ---------- reading ----------

  async list(auth: AuthState, q: ListQuery) {
    const ctx = auth.access;
    const scope = scopeOf(ctx, 'property', 'view');
    if (scope === 'none') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot see properties.' });

    const qb = this.repo.createQueryBuilder('p');
    if (scope !== 'all') {
      qb.andWhere(
        new Brackets((w) => {
          w.where('p.responsibleUserId = :me', { me: ctx.userId });
          if (scope === 'assigned') {
            w.orWhere(
              `EXISTS (SELECT 1 FROM record_share s WHERE s.object_key = 'property' AND s.record_id = p.id AND s.user_id = :me)`,
            );
          }
        }),
      );
    }
    if (q.q?.trim()) {
      const term = `%${q.q.trim().toLowerCase()}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('LOWER(p.reference) LIKE :term', { term })
            .orWhere('LOWER(p.titleEn) LIKE :term')
            .orWhere('LOWER(p.titleEs) LIKE :term')
            .orWhere('LOWER(p.complexName) LIKE :term')
            .orWhere('LOWER(p.streetAddress) LIKE :term'),
        ),
      );
    }
    if (q.status?.length) qb.andWhere('p.status IN (:...status)', { status: q.status });
    if (q.responsibleUserId) qb.andWhere('p.responsibleUserId = :rid', { rid: q.responsibleUserId });
    if (q.municipality) qb.andWhere('p.municipality = :mun', { mun: q.municipality });
    if (q.propertyType) qb.andWhere('p.propertyType = :pt', { pt: q.propertyType });
    if (q.operation) qb.andWhere('p.operation = :op', { op: q.operation });
    if (q.minPrice !== undefined) qb.andWhere('p.price >= :minp', { minp: q.minPrice });
    if (q.maxPrice !== undefined) qb.andWhere('p.price <= :maxp', { maxp: q.maxPrice });
    if (q.website === 'published') qb.andWhere(`p.websiteState = 'published'`);
    if (q.website === 'not_published') qb.andWhere(`p.websiteState <> 'published'`);
    if (q.website === 'error') qb.andWhere(`p.syncStatus = 'error'`);
    if (q.website === 'unsent') qb.andWhere(`p.syncStatus = 'unsent'`);

    const column = parseSort(q.sort, PROPERTY_SORT_COLUMNS);
    if (column) {
      const expr = {
        title: 'p.reference',
        details: 'p.bedrooms',
        status: 'p.status',
        price: 'p.price',
        agent: `(SELECT LOWER(u.first_name || ' ' || u.last_name) FROM "user" u WHERE u.id = p.responsible_user_id)`,
        updated: 'p.updated_at',
      }[column.key];
      orderByExpression(qb, expr, column.dir, 'p.id');
    } else
      switch (q.sort) {
        case 'reference':
          qb.orderBy('p.reference', 'DESC');
          break;
        case 'price_asc':
          qb.orderBy('p.price', 'ASC', 'NULLS LAST');
          break;
        case 'price_desc':
          qb.orderBy('p.price', 'DESC', 'NULLS LAST');
          break;
        default:
          qb.orderBy('p.updatedAt', 'DESC');
      }
    const pageSize = Math.min(Math.max(q.pageSize ?? 50, 1), 200);
    const page = Math.max(q.page ?? 1, 1);
    qb.skip((page - 1) * pageSize).take(pageSize);
    const [rows, total] = await qb.getManyAndCount();

    const { groups, groupOf } = await this.schema();
    const shareRows = rows.length
      ? await this.shares.find({ where: { objectKey: 'property', recordId: In(rows.map((r) => r.id)) } })
      : [];
    const items = rows.map((p) => {
      const own: RecordOwnership = {
        responsibleUserId: p.responsibleUserId,
        shares: shareRows.filter((s) => s.recordId === p.id).map((s) => ({ userId: s.userId, access: s.access })),
      };
      const access = this.groupAccess(ctx, groups, own);
      const full = this.shape(p, access, groupOf);
      return {
        id: p.id,
        reference: p.reference,
        status: p.status,
        responsibleUserId: p.responsibleUserId,
        titleEn: full.titleEn ?? null,
        titleEs: full.titleEs ?? null,
        price: full.price ?? null,
        operation: full.operation ?? null,
        propertyType: full.propertyType ?? null,
        municipality: full.municipality ?? null,
        complexName: full.complexName ?? null,
        bedrooms: full.bedrooms ?? null,
        bathrooms: full.bathrooms ?? null,
        builtArea: full.builtArea ?? null,
        cover: (full.media as PropertyMedia | undefined)?.cover ?? null,
        websiteState: p.websiteState,
        websitePendingReview: p.websitePendingReview,
        syncStatus: p.syncStatus,
        updatedAt: p.updatedAt,
      };
    });
    return { items, total, page, pageSize };
  }

  async findOrFail(id: string) {
    const p = await this.repo.findOne({ where: { id } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Property not found.' });
    return p;
  }

  async get(auth: AuthState, id: string) {
    const ctx = auth.access;
    const p = await this.findOrFail(id);
    const own = await this.ownership(p);
    if (!canDo(ctx, 'property', 'view', own)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot see this property.' });
    const { groups, groupOf } = await this.schema();
    const access = this.groupAccess(ctx, groups, own);
    const priceVisible = access[groupOf.get('price') ?? 'listing'] !== 'none';
    const history = priceVisible ? await this.prices.find({ where: { propertyId: id }, order: { changedAt: 'DESC' }, take: 50 }) : [];
    return {
      ...this.shape(p, access, groupOf),
      access,
      shares: own.shares ?? [],
      priceHistory: history,
      permissions: {
        edit: canDo(ctx, 'property', 'edit', own),
        delete: canDo(ctx, 'property', 'delete', own) && p.websiteState === 'none' && !p.sanityIdEn && !p.sanityIdEs,
        assign: canDo(ctx, 'property', 'assign', own) || hasFlag(ctx, 'records.reassign'),
        publish: canPublishLive(auth),
        sendForReview: canSendForReview(auth),
      },
    };
  }

  async activity(auth: AuthState, id: string) {
    const p = await this.findOrFail(id);
    if (!canDo(auth.access, 'property', 'view', await this.ownership(p))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot see this property.' });
    }
    const rows = await this.auditLog.find({ where: { objectKey: 'property', recordId: id }, order: { at: 'DESC', id: 'DESC' }, take: 100 });
    const { groups, groupOf } = await this.schema();
    const access = this.groupAccess(auth.access, groups, await this.ownership(p));
    const readable = (field: string) => field === 'status' || (!!groupOf.get(field) && !!access[groupOf.get(field)!] && access[groupOf.get(field)!] !== 'none');
    return rows.map((r) => {
      const changes = versionChanges(r.before, r.after).filter((c) => readable(c.field));
      return {
        id: r.id,
        at: r.at,
        userId: r.userId,
        action: r.action,
        summary: r.summary,
        changes,
        // A saved edit can be undone by putting back the values it replaced (version history).
        restorable: RESTORABLE_ACTIONS.has(r.action) && changes.some((c) => c.field !== 'status'),
      };
    });
  }

  /** The values one past change replaced, as an edit, for putting them back. */
  async restoreInput(auth: AuthState, id: string, auditId: string): Promise<PropertyInput> {
    await this.findOrFail(id);
    const row = await this.auditLog.findOne({ where: { id: auditId, objectKey: 'property', recordId: id } });
    if (!row || !RESTORABLE_ACTIONS.has(row.action) || !row.before) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'That version is not in this property’s history.' });
    }
    const input: Record<string, any> = {};
    for (const c of EDITABLE_COLUMNS) if (c in row.before) input[c] = row.before[c];
    if (row.before.custom && typeof row.before.custom === 'object') {
      const after = (row.after?.custom ?? {}) as Record<string, unknown>;
      const custom: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row.before.custom as Record<string, unknown>)) if (stableJson(v) !== stableJson(after[k])) custom[k] = v ?? null;
      for (const k of Object.keys(after)) if (!(k in (row.before.custom as object))) custom[k] = null;
      if (Object.keys(custom).length) input.custom = custom;
    }
    if (!Object.keys(input).length) throw new BadRequestException({ code: 'VALIDATION', message: 'Nothing in that version can be put back.' });
    return input as PropertyInput;
  }

  // ---------- writing ----------

  /** Checks values against lists and field types. Throws on the first problem. */
  private async validate(input: PropertyInput, fields: FieldMetadata[]) {
    if (input.attributes) await requireActiveAttributes(this.db.manager, input.attributes.map((a) => a.metaId));
    if (input.plotArea != null && !fields.some((f) => f.name === 'plotArea' && f.isActive)) {
      throw new ConflictException('An attribute was removed. Reload the property before saving.');
    }
    const lists = await this.lists.find({ relations: { items: true } });
    const listKeys = (key: string) => new Set((lists.find((l) => l.key === key)?.items ?? []).map((i) => i.key));
    for (const f of fields) {
      const value = f.isCustom ? input.custom?.[f.name] : (input as any)[f.name];
      if (value === undefined || value === null || value === '') continue;
      const listKey = f.settings?.listKey as string | undefined;
      const options = f.settings?.options as string[] | undefined;
      if (f.type === 'SELECT' && (listKey || options)) {
        const allowed = listKey ? listKeys(listKey) : new Set(options);
        if (!allowed.has(String(value))) {
          throw new BadRequestException({ code: 'VALIDATION', message: `“${value}” is not a valid choice for ${f.labelEn}.`, field: f.name });
        }
      }
      if (f.type === 'MULTI_SELECT' && listKey) {
        const allowed = listKeys(listKey);
        if (!Array.isArray(value) || value.some((v) => !allowed.has(String(v)))) {
          throw new BadRequestException({ code: 'VALIDATION', message: `Invalid choices for ${f.labelEn}.`, field: f.name });
        }
      }
    }
    if (input.custom) {
      const custom = new Set(fields.filter((f) => f.isCustom).map((f) => f.name));
      const unknown = Object.keys(input.custom).filter((k) => !custom.has(k));
      if (unknown.length) throw new BadRequestException({ code: 'VALIDATION', message: `Unknown fields: ${unknown.join(', ')}` });
    }
  }

  /** Every field the input touches must be in a group the user can edit. */
  private checkWritable(input: PropertyInput, groupOf: Map<string, string>, access: (group: string) => FieldAccess) {
    const touched = [
      ...EDITABLE_COLUMNS.filter((c) => (input as any)[c] !== undefined),
      ...Object.keys(input.custom ?? {}),
    ];
    const blocked = touched.filter((name) => {
      const group = groupOf.get(name);
      return !group || access(group) !== 'edit';
    });
    if (blocked.length) {
      throw new ForbiddenException({ code: 'FIELD_FORBIDDEN', message: 'Your role cannot change some of these fields.', fields: blocked });
    }
  }

  private async checkRequired(p: Property, status: string, stages: PipelineStage[]) {
    const stage = stages.find((s) => s.key === status && s.isActive);
    if (!stage) throw new BadRequestException({ code: 'VALIDATION', message: `Unknown status “${status}”.` });
    const missing = stage.requiredFields.filter((f) => isEmpty((p as any)[f] ?? p.custom?.[f]));
    if (missing.length) {
      throw new BadRequestException({
        code: 'REQUIRED_FIELDS',
        message: `Fill in ${missing.join(', ')} before moving to ${stage.labelEn}.`,
        fields: missing,
      });
    }
    return stage;
  }

  /**
   * Agents whose role publishes "for approval" cannot put a listing live themselves:
   * asking for a live status becomes Pending approval.
   */
  resolveStatus(auth: AuthState, requested: string): string {
    const placement = WEBSITE_PLACEMENT[requested];
    const goesLive = placement?.mode === 'publish' || placement?.mode === 'hidden';
    if (!goesLive || canPublishLive(auth)) return requested;
    if (canSendForReview(auth) && placement?.mode === 'publish') return 'pending_approval';
    throw new ForbiddenException({ code: 'PUBLISH_FORBIDDEN', message: 'Your role cannot change what shows on the website.' });
  }

  async nextReference(manager = this.db.manager): Promise<string> {
    const [{ n }] = await manager.query(`SELECT nextval('property_reference_seq')::int AS n`);
    return formatReference(n);
  }

  /** Moves the reference sequence past a code that came from the website, so it is never issued again. */
  async reserveReference(n: number, manager = this.db.manager) {
    await manager.query(
      `SELECT setval('property_reference_seq', GREATEST($1::bigint, (SELECT last_value FROM property_reference_seq)), true)`,
      [n],
    );
  }

  async create(auth: AuthState, input: PropertyInput, meta: RequestMeta, ownerId?: string) {
    const ctx = auth.access;
    if (!canDoAny(ctx, 'property', 'create')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot add properties.' });
    const { fields, groups, groupOf } = await this.schema();
    const groupAccess = (key: string) => {
      const g = groups.find((x) => x.key === key);
      return g ? fieldGroupAccessOnCreate(ctx, 'property', g) : 'none';
    };
    this.checkWritable(input, groupOf, groupAccess);
    await this.validate(input, fields);

    const owner = ownerId ? (await this.contacts.authorize('owner', auth, ownerId, 'edit')).r : null;
    if (owner && !owner.responsibleUserId) throw new BadRequestException({ code: 'OWNER_AGENT_REQUIRED', message: 'Assign an agent to this owner first.' });
    const responsibleUserId = owner?.responsibleUserId ?? input.responsibleUserId ?? ctx.userId;
    if (responsibleUserId !== ctx.userId) {
      if (scopeOf(ctx, 'property', 'create') !== 'all' && !hasFlag(ctx, 'records.reassign')) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only add properties for yourself.' });
      }
      await this.activeUser(responsibleUserId);
    }


    const stages = await this.stagesFor();
    const requested = input.status ?? stages.find((s) => s.isActive)?.key ?? 'draft';
    const status = this.resolveStatus(auth, requested);

    const saved = await this.db.transaction(async (tx) => {
      const p = tx.getRepository(Property).create({
        ...pickEditable(input),
        attributes: input.attributes ?? [],
        media: input.media ?? emptyMedia(),
        custom: input.custom ?? {},
        status,
        statusChangedAt: new Date(),
        responsibleUserId,
        createdById: ctx.userId,
        reference: await this.nextReference(tx),
      });
      await this.checkRequired(p, status, stages);
      // A request for approval must already be complete enough to go live.
      if (status !== requested) await this.checkRequired(p, requested, stages);
      if (ownerId) {
        const locked = await tx.getRepository(Owner).findOneOrFail({ where: { id: ownerId }, lock: { mode: 'pessimistic_write' } });
        if (locked.responsibleUserId !== responsibleUserId) throw new ConflictException({ code: 'CONFLICT', message: 'Owner changed. Reload and try again.' });
      }
      const row = await tx.getRepository(Property).save(p);
      if (ownerId) {
        await tx.getRepository(OwnerProperty).insert({ ownerId, propertyId: row.id, role: 'owner', createdById: ctx.userId });
        await this.contacts.addActivity(tx, 'owner', ownerId, 'property_linked', ctx.userId, row.reference, { propertyId: row.id, role: 'owner' });
      }
      if (row.price !== null) {
        await tx.getRepository(PropertyPriceChange).insert({ propertyId: row.id, oldPrice: null, newPrice: row.price, changedById: ctx.userId, source: 'crm' });
      }
      return row;
    });
    await this.audit.log({ userId: ctx.userId, action: 'property.created', objectKey: 'property', recordId: saved.id, summary: saved.reference, after: saved, meta });
    return saved;
  }

  async update(auth: AuthState, id: string, input: PropertyInput, meta: RequestMeta, restoredFrom?: string) {
    const ctx = auth.access;
    const p = await this.findOrFail(id);
    const own = await this.ownership(p);
    if (!canDo(ctx, 'property', 'edit', own)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot edit this property.' });
    const { fields, groups, groupOf } = await this.schema();
    const access = this.groupAccess(ctx, groups, own);
    this.checkWritable(input, groupOf, (g) => access[g] ?? 'none');
    await this.validate(input, fields);
    if (input.responsibleUserId !== undefined && input.responsibleUserId !== p.responsibleUserId) {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Use reassign to change the responsible agent.' });
    }

    const before = { ...p, custom: { ...p.custom } };
    Object.assign(p, pickEditable(input));
    if (input.custom) p.custom = { ...p.custom, ...input.custom };

    let statusChanged = false;
    if (input.status && input.status !== p.status) {
      const status = this.resolveStatus(auth, input.status);
      if (status !== input.status) await this.checkRequired(p, input.status, await this.stagesFor());
      statusChanged = status !== p.status;
      p.status = status;
      p.statusChangedAt = new Date();
    }
    // A required field cannot be cleared while the property is in a stage that needs it.
    await this.checkRequired(p, p.status, await this.stagesFor());

    const saved = await this.db.transaction(async (tx) => {
      const row = await tx.getRepository(Property).save(p);
      if (before.price !== row.price) {
        await tx.getRepository(PropertyPriceChange).insert({ propertyId: row.id, oldPrice: before.price, newPrice: row.price, changedById: ctx.userId, source: 'crm' });
      }
      return row;
    });
    const changed = diff(before, saved);
    if (Object.keys(changed.after).length) {
      await this.audit.log({
        userId: ctx.userId,
        action: statusChanged ? 'property.status_changed' : restoredFrom ? 'property.restored' : 'property.updated',
        objectKey: 'property',
        recordId: id,
        summary: statusChanged ? `${saved.reference}: ${before.status} → ${saved.status}` : restoredFrom ? `${saved.reference}: ${restoredFrom}` : saved.reference,
        before: changed.before,
        after: changed.after,
        meta,
      });
    }
    return { property: saved, changed: Object.keys(changed.after) };
  }

  async reassign(auth: AuthState, id: string, userId: string, meta: RequestMeta, confirmDifferent = false) {
    const ctx = auth.access;
    const p = await this.findOrFail(id);
    const own = await this.ownership(p);
    if (!canDo(ctx, 'property', 'assign', own) && !hasFlag(ctx, 'records.reassign')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot reassign this property.' });
    }
    await this.activeUser(userId);
    const before = p.responsibleUserId;
    if (before === userId) return;
    await this.db.transaction(async (tx) => {
      await tx.getRepository(Property).findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
      await checkAgentChange(tx, auth, 'property', id, userId, confirmDifferent);
      await tx.getRepository(Property).update(id, { responsibleUserId: userId });
      await tx.getRepository(RecordShare).delete({ objectKey: 'property', recordId: id, userId });
    });
    await this.audit.log({ userId: ctx.userId, action: 'property.reassigned', objectKey: 'property', recordId: id, summary: p.reference, before: { responsibleUserId: before }, after: { responsibleUserId: userId }, meta });
    return p;
  }

  /** The portals a listing goes to through the feeds. Anyone who can edit the property may choose them. */
  async setPortals(auth: AuthState, id: string, portals: string[], meta: RequestMeta) {
    const ctx = auth.access;
    const p = await this.findOrFail(id);
    const own = await this.ownership(p);
    if (!canDo(ctx, 'property', 'edit', own)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot change this property.' });
    const before = p.portals;
    const next = [...new Set(portals.filter((x) => (PORTAL_KEYS as string[]).includes(x)))];
    // Portals reject a listing that says neither sale nor rent, so ask for it before one is added.
    if (next.some((x) => !(before ?? []).includes(x)) && !p.operation) {
      throw new BadRequestException({ code: 'OPERATION_REQUIRED', message: 'Choose the operation (sale or rent) before sending the property to portals.' });
    }
    p.portals = next;
    await this.repo.save(p);
    await this.audit.log({ userId: ctx.userId, action: 'property.portals_changed', objectKey: 'property', recordId: id, summary: p.reference, before: { portals: before }, after: { portals: p.portals }, meta });
  }

  async setShares(auth: AuthState, id: string, input: { userId: string; access: 'view' | 'edit' }[], meta: RequestMeta) {
    const ctx = auth.access;
    const p = await this.findOrFail(id);
    const own = await this.ownership(p);
    if (!canDo(ctx, 'property', 'assign', own) && !canDo(ctx, 'property', 'edit', own) && !hasFlag(ctx, 'records.reassign')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot change who works on this property.' });
    }
    const unique = [...new Map(input.filter((s) => s.userId !== p.responsibleUserId).map((s) => [s.userId, s])).values()];
    for (const s of unique) await this.activeUser(s.userId);
    await this.db.transaction(async (tx) => {
      const repo = tx.getRepository(RecordShare);
      await repo.delete({ objectKey: 'property', recordId: id });
      if (unique.length) await repo.insert(unique.map((s) => ({ objectKey: 'property' as const, recordId: id, userId: s.userId, access: s.access, createdById: ctx.userId })));
    });
    await this.audit.log({ userId: ctx.userId, action: 'property.team_changed', objectKey: 'property', recordId: id, summary: p.reference, before: own.shares, after: unique, meta });
    return unique;
  }

  async remove(auth: AuthState, id: string, meta: RequestMeta) {
    const ctx = auth.access;
    const p = await this.findOrFail(id);
    if (!canDo(ctx, 'property', 'delete', await this.ownership(p))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot delete this property.' });
    }
    // Listings that reached the website are never deleted: links and history stay. Withdraw them instead.
    if (p.websiteState !== 'none' || p.sanityIdEn || p.sanityIdEs) {
      throw new ConflictException({ code: 'PROPERTY_ON_WEBSITE', message: 'This property has been on the website. Mark it withdrawn instead.' });
    }
    await this.db.transaction(async (tx) => {
      await tx.getRepository(RecordShare).delete({ objectKey: 'property', recordId: id });
      await tx.getRepository(PropertyPriceChange).delete({ propertyId: id });
      await tx.getRepository(Property).delete({ id });
    });
    await this.audit.log({ userId: ctx.userId, action: 'property.deleted', objectKey: 'property', recordId: id, summary: p.reference, before: p, meta });
  }

  private async activeUser(id: string) {
    const u = await this.users.findOne({ where: { id } });
    if (!u || u.status === 'deactivated') throw new BadRequestException({ code: 'VALIDATION', message: 'That user is not active.' });
    return u;
  }
}

export const canPublishLive = (auth: AuthState) =>
  auth.role.key === SUPER_ADMIN_ROLE_KEY || (auth.role.publishMode === 'direct' && auth.role.flags.includes('website.publish'));

export const canSendForReview = (auth: AuthState) => canPublishLive(auth) || auth.role.publishMode === 'approval';

const pickEditable = (input: PropertyInput): Partial<Property> => {
  const out: Record<string, unknown> = {};
  for (const c of EDITABLE_COLUMNS) if ((input as any)[c] !== undefined) out[c] = (input as any)[c];
  if (out.attributes) out.attributes = dedupeAttributes(out.attributes as PropertyAttributeValue[]);
  return out as Partial<Property>;
};

const dedupeAttributes = (a: PropertyAttributeValue[]) => [...new Map(a.map((x) => [x.metaId, x])).values()];

/** Only the fields that changed, for the audit log. */
export function diff(before: Record<string, any>, after: Record<string, any>) {
  const out = { before: {} as Record<string, unknown>, after: {} as Record<string, unknown> };
  const skip = new Set(['updatedAt', 'createdAt']);
  for (const k of Object.keys(after)) {
    if (skip.has(k)) continue;
    if (stableJson(before[k]) !== stableJson(after[k])) {
      out.before[k] = before[k];
      out.after[k] = after[k];
    }
  }
  return out;
}

/** Edits whose earlier values can be put back from the property's history. */
const RESTORABLE_ACTIONS = new Set(['property.updated', 'property.restored', 'property.website_changed', 'property.import_updated']);
const NOT_A_VERSION_FIELD = new Set(['id', 'updatedAt', 'createdAt', 'statusChangedAt', 'responsibleUserId', 'reference', 'createdById']);
const shortValue = (v: unknown): unknown => {
  if (typeof v === 'string' && v.length > 400) return `${v.slice(0, 400)}…`;
  return v;
};

/** One saved change, field by field. Photos and characteristics are summed up, not listed whole. */
export function versionChanges(before: Record<string, any> | null, after: Record<string, any> | null) {
  const out: { field: string; custom?: boolean; before: unknown; after: unknown }[] = [];
  if (!before || !after) return out;
  for (const k of Object.keys(after)) {
    if (NOT_A_VERSION_FIELD.has(k) || !(k in before)) continue;
    if (k === 'custom') {
      const b = (before.custom ?? {}) as Record<string, unknown>;
      const a = (after.custom ?? {}) as Record<string, unknown>;
      for (const ck of new Set([...Object.keys(b), ...Object.keys(a)])) {
        if (stableJson(b[ck]) !== stableJson(a[ck])) out.push({ field: ck, custom: true, before: shortValue(b[ck] ?? null), after: shortValue(a[ck] ?? null) });
      }
      continue;
    }
    if (stableJson(before[k]) === stableJson(after[k])) continue;
    if (k === 'media') {
      const n = (m: any) => (m?.cover ? 1 : 0) + (m?.gallery?.length ?? 0);
      out.push({ field: k, before: { photos: n(before[k]) }, after: { photos: n(after[k]) } });
    } else if (k === 'attributes') {
      out.push({ field: k, before: { count: (before[k] ?? []).length }, after: { count: (after[k] ?? []).length } });
    } else out.push({ field: k, before: shortValue(before[k]), after: shortValue(after[k]) });
  }
  return out;
}

/** JSON with object keys sorted, so jsonb values read back from Postgres compare equal. */
export function stableJson(v: unknown): string {
  return JSON.stringify(v, (_k, val) =>
    val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date)
      ? Object.fromEntries(Object.keys(val).sort().map((k) => [k, (val as Record<string, unknown>)[k]]))
      : val,
  );
}
