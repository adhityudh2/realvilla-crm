import { checkAgentChange } from './owner-property';
import { requireActiveAttributes } from '../website/attribute-removal';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { orderByExpression, parseSort } from '../../common/sort';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  AccessContext,
  ActivityType,
  CONTACT_ACTIVITY_TYPES,
  ConsentChannel,
  ConsentKind,
  ContactObject,
  FieldAccess,
  RecordOwnership,
  RecordVisibility,
  STANDARD_FIELDS,
  DEAL_CASCADE,
  SUPER_ADMIN_ROLE_KEY,
  VISIBILITY_OBJECTS,
  canDo,
  canDoAny,
  displayName,
  effectiveVisibility,
  emptySearchCriteria,
  fieldGroupAccess,
  fieldGroupAccessOnCreate,
  hasFlag,
  isValidPhone,
  normalizeEmail,
  normalizePhone,
  recordVisibility,
  scopeOf,
  stageRequiredFields,
} from '@realvilla/shared';
import { Brackets, DataSource, EntityManager, In, Repository, SelectQueryBuilder } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import {
  Activity,
  AuditLog,
  Buyer,
  ConsentRecord,
  FieldGroup,
  FieldMetadata,
  Notification,
  OptionList,
  Owner,
  OwnerProperty,
  PipelineStage,
  PortalCollection,
  PortalLink,
  RecordShare,
  CollaborationRequest,
  Task,
  Role,
  User,
  WebsiteSubmission,
} from '../../entities';
import { AuditService } from '../audit/audit.service';
import { diff, stableJson } from '../properties/properties.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

export type ContactRecord = Buyer | Owner;
export const ENTITY_OF = { buyer: Buyer, owner: Owner } as const;

/** Columns users write through the generic update: every standard field except stage and agent. */
export const EDITABLE: Record<ContactObject, string[]> = {
  buyer: STANDARD_FIELDS.filter((f) => f.object === 'buyer' && !['stage', 'responsibleUserId'].includes(f.name)).map((f) => f.name),
  owner: STANDARD_FIELDS.filter((f) => f.object === 'owner' && !['stage', 'responsibleUserId'].includes(f.name)).map((f) => f.name),
};

/** Always returned for a record the user can see at all (name, stage and agent are the "limited" view). */
const LIMITED_FIELDS = ['id', 'firstName', 'lastName', 'stage', 'responsibleUserId', 'tags'] as const;
const SYSTEM_FIELDS = [
  'stageChangedAt',
  'stageReason',
  'stageNote',
  'contactedAt',
  'escalatedAt',
  'ownershipReview',
  'createdAt',
  'updatedAt',
] as const;

const CONTACT_SORT_COLUMNS = ['name', 'stage', 'budget', 'agent', 'created', 'updated'] as const;

export interface ContactInput {
  [field: string]: unknown;
  custom?: Record<string, unknown>;
  stage?: string;
  stageReason?: string | null;
  stageNote?: string | null;
  responsibleUserId?: string | null;
}

export interface ContactListQuery {
  q?: string;
  stage?: string[];
  /** A user id, or "none" for leads waiting for an agent. */
  responsibleUserId?: string;
  leadSource?: string;
  tag?: string;
  needsContact?: boolean;
  review?: boolean;
  advisorUserId?: string;
  /** updated, created, name, or a column and direction such as `budget:desc`. */
  sort?: string;
  page?: number;
  pageSize?: number;
}

/** Lower case, no accents, single spaces: how names are compared. */
const foldName = (v: unknown) =>
  typeof v === 'string'
    ? v
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
    : '';

export interface DuplicateMatch {
  objectKey: ContactObject;
  id: string;
  name: string | null;
  stage: string;
  responsibleUserId: string | null;
  /** name = same first and last name only: maybe the same person, maybe not. */
  matchedOn: ('phone' | 'email' | 'name')[];
  /** The user can open this record. */
  canOpen: boolean;
  createdAt: Date;
}

const isEmpty = (v: unknown) =>
  v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);

const isAdmin = (ctx: AccessContext) => ctx.role.key === SUPER_ADMIN_ROLE_KEY;

@Injectable()
export class ContactsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
  ) {}

  repo(object: ContactObject, manager: EntityManager = this.db.manager): Repository<ContactRecord> {
    return manager.getRepository(ENTITY_OF[object] as any) as Repository<ContactRecord>;
  }

  // ---------- metadata ----------

  async schema(object: ContactObject) {
    const [fields, groups] = await Promise.all([
      this.db.getRepository(FieldMetadata).find({ where: { objectKey: object } }),
      this.db.getRepository(FieldGroup).find({ where: { objectKey: object } }),
    ]);
    return { fields, groups, groupOf: new Map(fields.map((f) => [f.name, f.fieldGroupKey])) };
  }

  async stages(object: ContactObject) {
    return this.db
      .getRepository(PipelineStage)
      .createQueryBuilder('s')
      .innerJoin('s.pipeline', 'p')
      .where('p.objectKey = :o', { o: object })
      .orderBy('s.position', 'ASC')
      .getMany();
  }

  /** The first active stage: where new leads start. */
  async firstStage(object: ContactObject) {
    const stages = await this.stages(object);
    return stages.find((s) => s.isActive) ?? stages[0];
  }

  async ownership(object: ContactObject, r: ContactRecord): Promise<RecordOwnership> {
    const [shares, viewers] = await Promise.all([this.teamShares(object, r.id), this.dealViewers(object, r.id)]);
    const shared = new Set(shares.map((s) => s.userId));
    return {
      responsibleUserId: r.responsibleUserId,
      // Agents working on a deal with this client may read the client, even when it is a colleague's.
      shares: [...shares, ...viewers.filter((u) => u !== r.responsibleUserId && !shared.has(u)).map((userId) => ({ userId, access: 'view' as const }))],
      assignedUserIds: object === 'buyer' && (r as Buyer).advisorUserId ? [(r as Buyer).advisorUserId!] : [],
    };
  }

  /** The colleagues the record is explicitly shared with (what the Team tab shows and edits). */
  private async teamShares(object: ContactObject, id: string) {
    const rows = await this.db.getRepository(RecordShare).find({ where: { objectKey: object, recordId: id } });
    return rows.map((s) => ({ userId: s.userId, access: s.access }));
  }

  /** Users on a deal with this buyer or owner: its agent, the buyer's agent and the listing agent. */
  private async dealViewers(object: ContactObject, id: string): Promise<string[]> {
    const col = object === 'buyer' ? 'buyer_id' : 'owner_id';
    const rows: { u: string | null }[] = await this.db.query(
      `SELECT d.responsible_user_id AS u FROM deal d WHERE d.${col} = $1
       UNION SELECT d.selling_agent_id FROM deal d WHERE d.${col} = $1
       UNION SELECT p.responsible_user_id FROM deal d JOIN property p ON p.id = d.property_id WHERE d.${col} = $1`,
      [id],
    );
    return rows.map((x) => x.u).filter((u): u is string => !!u);
  }

  private groupAccess(ctx: AccessContext, object: ContactObject, groups: FieldGroup[], own: RecordOwnership) {
    return Object.fromEntries(groups.map((g) => [g.key, fieldGroupAccess(ctx, object, g, own)])) as Record<string, FieldAccess>;
  }

  /** Keeps only what the user may read. */
  shape(object: ContactObject, r: ContactRecord, access: Record<string, FieldAccess>, groupOf: Map<string, string>, visibility: RecordVisibility) {
    const out: Record<string, any> = {};
    for (const k of LIMITED_FIELDS) out[k] = (r as any)[k];
    out.name = displayName(r);
    out.visibility = visibility;
    if (visibility === 'limited') return out;
    for (const k of SYSTEM_FIELDS) out[k] = (r as any)[k];
    if (object === 'buyer') out.advisorUserId = (r as Buyer).advisorUserId;
    for (const col of EDITABLE[object]) {
      const g = groupOf.get(col);
      if (g && access[g] && access[g] !== 'none') out[col] = (r as any)[col];
    }
    const custom: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r.custom ?? {})) {
      const g = groupOf.get(k);
      if (g && access[g] && access[g] !== 'none') custom[k] = v;
    }
    out.custom = custom;
    return out;
  }

  async findOrFail(object: ContactObject, id: string, manager?: EntityManager): Promise<ContactRecord> {
    const r = await this.repo(object, manager).findOne({ where: { id } });
    if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: `${object === 'buyer' ? 'Buyer' : 'Owner'} not found.` });
    return r;
  }

  /** Loads a record and checks the user may do `action` on it. */
  async authorize(object: ContactObject, auth: AuthState, id: string, action: 'view' | 'edit' | 'delete' | 'assign') {
    const r = await this.findOrFail(object, id);
    const own = await this.ownership(object, r);
    if (!canDo(auth.access, object, action, own)) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: `You cannot ${action === 'view' ? 'open' : action} this record.` });
    }
    return { r, own };
  }

  // ---------- reading ----------

  /** SQL for "the user's own and shared records". */
  private inScopeSql(object: ContactObject, alias: string) {
    const advisor = object === 'buyer' ? ` OR ${alias}.advisor_user_id = :me` : '';
    return `(${alias}.responsible_user_id = :me${advisor} OR EXISTS (SELECT 1 FROM record_share s WHERE s.object_key = '${object}' AND s.record_id = ${alias}.id AND s.user_id = :me))`;
  }

  private seesColleagues(ctx: AccessContext, object: ContactObject) {
    return VISIBILITY_OBJECTS.includes(object) && canDoAny(ctx, object, 'view') && effectiveVisibility(ctx) !== 'private' && !isExternalRole(ctx);
  }

  async list(object: ContactObject, auth: AuthState, q: ContactListQuery) {
    const ctx = auth.access;
    const scope = scopeOf(ctx, object, 'view');
    if (scope === 'none') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot see these records.' });
    const qb = this.repo(object).createQueryBuilder('c').setParameter('me', ctx.userId);
    const scoped = scope !== 'all';
    const inScope = scope === 'own' ? 'c.responsible_user_id = :me' : this.inScopeSql(object, 'c');
    const colleagues = scoped && this.seesColleagues(ctx, object);
    if (scoped && !colleagues) qb.andWhere(inScope);

    // Filters on anything beyond name, stage and agent only look at records the user fully sees.
    const deepFilter = q.leadSource || q.tag || q.needsContact || q.advisorUserId;
    if (scoped && colleagues && deepFilter) qb.andWhere(inScope);

    if (q.q?.trim()) {
      const term = `%${q.q.trim().toLowerCase()}%`;
      const phone = normalizePhone(q.q)?.replace('+', '') ?? null;
      qb.andWhere(
        new Brackets((w) => {
          w.where(`LOWER(c.first_name || ' ' || c.last_name) LIKE :term`, { term });
          const contact = new Brackets((x) => {
            x.where('c.email_normalized LIKE :term', { term });
            if (phone && phone.length >= 6) {
              x.orWhere(`REPLACE(c.phone_normalized, '+', '') LIKE :phone`, { phone: `%${phone.slice(-9)}%` });
              x.orWhere(`REPLACE(c.whatsapp_normalized, '+', '') LIKE :phone`);
            }
          });
          if (scoped && colleagues) w.orWhere(new Brackets((x) => x.where(inScope).andWhere(contact)));
          else w.orWhere(contact);
        }),
      );
    }
    if (q.stage?.length) qb.andWhere('c.stage IN (:...stage)', { stage: q.stage });
    if (q.responsibleUserId === 'none') qb.andWhere('c.responsible_user_id IS NULL');
    else if (q.responsibleUserId === 'me') qb.andWhere('c.responsible_user_id = :me');
    else if (q.responsibleUserId) qb.andWhere('c.responsible_user_id = :rid', { rid: q.responsibleUserId });
    if (q.leadSource) qb.andWhere('c.lead_source = :src', { src: q.leadSource });
    if (q.tag) qb.andWhere(`c.tags @> :tag::jsonb`, { tag: JSON.stringify([q.tag]) });
    if (q.review) qb.andWhere('c.ownership_review = true');
    if (q.advisorUserId && object === 'buyer') qb.andWhere('c.advisor_user_id = :adv', { adv: q.advisorUserId });
    if (q.needsContact) {
      const first = await this.firstStage(object);
      qb.andWhere('c.stage = :first AND c.contacted_at IS NULL', { first: first?.key });
    }
    const column = parseSort(q.sort, CONTACT_SORT_COLUMNS);
    if (column) {
      const expr = {
        name: `LOWER(c.first_name || ' ' || c.last_name)`,
        stage: `(SELECT s.position FROM pipeline_stage s JOIN pipeline pl ON pl.id = s.pipeline_id WHERE pl.object_key = '${object}' AND s.key = c.stage)`,
        budget: object === 'buyer' ? 'c.max_budget' : 'NULL',
        agent: `(SELECT LOWER(u.first_name || ' ' || u.last_name) FROM "user" u WHERE u.id = c.responsible_user_id)`,
        created: 'c.created_at',
        updated: 'c.updated_at',
      }[column.key];
      orderByExpression(qb, expr, column.dir, 'c.id');
    } else
      switch (q.sort) {
        case 'created':
          qb.orderBy('c.created_at', 'DESC');
          break;
        case 'name':
          qb.orderBy('LOWER(c.first_name)', 'ASC').addOrderBy('LOWER(c.last_name)', 'ASC');
          break;
        default:
          qb.orderBy('c.updated_at', 'DESC');
      }
    const pageSize = Math.min(Math.max(q.pageSize ?? 50, 1), 500);
    const page = Math.max(q.page ?? 1, 1);
    qb.skip((page - 1) * pageSize).take(pageSize);
    const [rows, total] = await qb.getManyAndCount();
    const items = await this.shapeMany(object, ctx, rows);
    return { items, total, page, pageSize };
  }

  private async shapeMany(object: ContactObject, ctx: AccessContext, rows: ContactRecord[]) {
    if (!rows.length) return [];
    const { groups, groupOf } = await this.schema(object);
    const shares = await this.db.getRepository(RecordShare).find({ where: { objectKey: object, recordId: In(rows.map((r) => r.id)) } });
    // The next open task on each record, so a list shows what happens next and what is late.
    const next = new Map<string, { title: string; dueAt: Date | null; dueAllDay: boolean }>();
    const tasks = await this.db
      .getRepository(Task)
      .createQueryBuilder('t')
      .select(['t.recordId', 't.title', 't.dueAt', 't.dueAllDay'])
      .where('t.object_key = :object AND t.record_id IN (:...ids) AND t.status = :open', { object, ids: rows.map((r) => r.id), open: 'open' })
      .orderBy('t.due_at', 'ASC', 'NULLS LAST')
      .addOrderBy('t.created_at', 'ASC')
      .getMany();
    for (const t of tasks) if (t.recordId && !next.has(t.recordId)) next.set(t.recordId, { title: t.title, dueAt: t.dueAt, dueAllDay: t.dueAllDay });
    return rows.map((r) => {
      const own: RecordOwnership = {
        responsibleUserId: r.responsibleUserId,
        shares: shares.filter((s) => s.recordId === r.id).map((s) => ({ userId: s.userId, access: s.access })),
        assignedUserIds: object === 'buyer' && (r as Buyer).advisorUserId ? [(r as Buyer).advisorUserId!] : [],
      };
      const visibility = recordVisibility(ctx, object, own);
      const s = this.shape(object, r, this.groupAccess(ctx, object, groups, own), groupOf, visibility);
      // Lists stay light: long texts and structured fields are left for the record page.
      delete s.notes;
      delete s.financialNotes;
      delete s.searchCriteria;
      delete s.custom;
      if (visibility !== 'limited') s.nextStep = next.get(r.id) ?? null;
      return s;
    });
  }

  async get(object: ContactObject, auth: AuthState, id: string) {
    const ctx = auth.access;
    const r = await this.findOrFail(object, id);
    const own = await this.ownership(object, r);
    const visibility = recordVisibility(ctx, object, own);
    if (visibility === 'none') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot open this record.' });
    const { groups, groupOf } = await this.schema(object);
    const access = this.groupAccess(ctx, object, groups, own);
    const out = this.shape(object, r, access, groupOf, visibility);
    if (object === 'buyer' && out.searchCriteria !== undefined) out.searchCriteria = { ...emptySearchCriteria(), ...(out.searchCriteria ?? {}) };
    const full = visibility === 'full';
    const admin = isAdmin(ctx) || hasFlag(ctx, 'records.reassign');
    const agency = await this.settings.getAgency();
    const team = this.teamRights(ctx, object, r, own, agency);
    const requests = this.db.getRepository(CollaborationRequest);
    const pending = team.share
      ? await requests.find({ where: { objectKey: object, recordId: id, status: 'pending' }, order: { createdAt: 'ASC' } })
      : [];
    const mine = full ? null : await requests.findOne({ where: { objectKey: object, recordId: id, requesterId: ctx.userId, status: 'pending' } });
    return {
      ...out,
      access,
      shares: full ? await this.teamShares(object, id) : [],
      permissions: {
        edit: canDo(ctx, object, 'edit', own),
        delete: canDo(ctx, object, 'delete', own),
        assign: canDo(ctx, object, 'assign', own) || hasFlag(ctx, 'records.reassign'),
        share: team.share,
        handOver: team.handOver,
        requestCollaboration: !full && agency.collaborationRequests && r.responsibleUserId !== ctx.userId,
        merge: this.canMerge(ctx, object),
        resolveReview: admin,
      },
      collaborationRequests: pending.map((p) => ({ id: p.id, requesterId: p.requesterId, message: p.message, createdAt: p.createdAt })),
      myCollaborationRequest: mine ? { id: mine.id, createdAt: mine.createdAt } : null,
    };
  }

  /** What to send back after a change: the record as this user may see it (a user can lose sight of it by handing it on). */
  async view(object: ContactObject, auth: AuthState, id: string) {
    try {
      return await this.get(object, auth, id);
    } catch (e) {
      if (e instanceof ForbiddenException) return { id, visibility: 'none' as const };
      throw e;
    }
  }

  // ---------- duplicates ----------

  /** Phone (any of the person's numbers) or email shared with an existing buyer or owner. */
  async findDuplicates(
    ctx: AccessContext | null,
    input: Record<string, unknown> | { phone?: unknown; whatsapp?: unknown; email?: unknown },

    exclude?: { objectKey: ContactObject; id: string },
    manager: EntityManager = this.db.manager,
  ): Promise<DuplicateMatch[]> {
    const phones = [...new Set([normalizePhone((input as Record<string, unknown>).phone as string), normalizePhone((input as Record<string, unknown>).whatsapp as string)].filter(Boolean))] as string[];
    const email = normalizeEmail((input as Record<string, unknown>).email as string);
    if (!phones.length && !email) return [];
    const out: DuplicateMatch[] = [];
    for (const object of ['buyer', 'owner'] as ContactObject[]) {
      const qb = this.repo(object, manager).createQueryBuilder('c');
      qb.where(
        new Brackets((w) => {
          if (phones.length) {
            w.orWhere('c.phone_normalized IN (:...phones)', { phones });
            w.orWhere('c.whatsapp_normalized IN (:...phones)', { phones });
          }
          if (email) w.orWhere('c.email_normalized = :email', { email });
        }),
      );
      if (exclude?.objectKey === object) qb.andWhere('c.id <> :ex', { ex: exclude.id });
      const rows = await qb.orderBy('c.created_at', 'ASC').take(20).getMany();
      for (const r of rows) {
        const matchedOn: ('phone' | 'email')[] = [];
        if (phones.some((p) => p === r.phoneNormalized || p === r.whatsappNormalized)) matchedOn.push('phone');
        if (email && email === r.emailNormalized) matchedOn.push('email');
        let canOpen = true;
        let name: string | null = displayName(r);
        if (ctx) {
          const own = await this.ownership(object, r);
          const vis = recordVisibility(ctx, object, own);
          canOpen = vis !== 'none';
          // With private visibility the user only learns that the person is already registered.
          if (vis === 'none') name = null;
        }
        out.push({ objectKey: object, id: r.id, name, stage: r.stage, responsibleUserId: r.responsibleUserId, matchedOn, canOpen, createdAt: r.createdAt });
      }
    }
    return out;
  }

  /**
   * Buyers and owners with the same first and last name (case and accents ignored). A weaker hint than a
   * shared phone or email: two people can share a name, so it warns and never decides ownership by itself.
   */
  async findNameMatches(ctx: AccessContext | null, input: { firstName?: unknown; lastName?: unknown }, exclude?: { objectKey: ContactObject; id: string }): Promise<DuplicateMatch[]> {
    const first = foldName(input.firstName);
    const last = foldName(input.lastName);
    if (!first || !last) return [];
    const fold = (col: string) => `translate(lower(trim(${col})), 'áàâäéèêëíìîïóòôöúùûüñç', 'aaaaeeeeiiiioooouuuunc')`;
    const out: DuplicateMatch[] = [];
    for (const object of ['buyer', 'owner'] as ContactObject[]) {
      const qb = this.repo(object)
        .createQueryBuilder('c')
        .where(`${fold('c.first_name')} = :first`, { first })
        .andWhere(`${fold('c.last_name')} = :last`, { last });
      if (exclude?.objectKey === object) qb.andWhere('c.id <> :ex', { ex: exclude.id });
      const rows = await qb.orderBy('c.created_at', 'ASC').take(10).getMany();
      for (const r of rows) {
        let canOpen = true;
        let name: string | null = displayName(r);
        if (ctx) {
          const vis = recordVisibility(ctx, object, await this.ownership(object, r));
          canOpen = vis !== 'none';
          if (vis === 'none') name = null;
        }
        out.push({ objectKey: object, id: r.id, name, stage: r.stage, responsibleUserId: r.responsibleUserId, matchedOn: ['name'], canOpen, createdAt: r.createdAt });
      }
    }
    return out;
  }

  /** Phone or email matches first, then same-name matches that are not already among them. */
  async findPossibleDuplicates(ctx: AccessContext | null, input: Record<string, unknown>, exclude?: { objectKey: ContactObject; id: string }) {
    const strong = await this.findDuplicates(ctx, input, exclude);
    const named = await this.findNameMatches(ctx, input, exclude);
    for (const n of named) {
      const hit = strong.find((m) => m.objectKey === n.objectKey && m.id === n.id);
      if (hit) hit.matchedOn.push('name');
      else strong.push(n);
    }
    return strong;
  }

  // ---------- writing ----------

  async validate(object: ContactObject, input: ContactInput, fields: FieldMetadata[]) {
    if (object === 'buyer' && input.searchCriteria) {
      const criteria = input.searchCriteria as { attributes?: Record<string, unknown> };
      await requireActiveAttributes(this.db.manager, Object.keys(criteria.attributes ?? {}));
    }
    const lists = await this.db.getRepository(OptionList).find({ relations: { items: true } });
    const listKeys = (key: string) => new Set((lists.find((l) => l.key === key)?.items ?? []).map((i) => i.key));
    for (const f of fields) {
      const value = f.isCustom ? input.custom?.[f.name] : input[f.name];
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
      if (f.type === 'PHONE' && !isValidPhone(String(value))) {
        throw new BadRequestException({ code: 'INVALID_PHONE', message: `“${value}” is not a phone number. Use digits, with the country code if it is not Spanish.`, field: f.name });
      }
      if (f.type === 'EMAIL' && !normalizeEmail(String(value))) {
        throw new BadRequestException({ code: 'VALIDATION', message: `“${value}” is not a valid email address.`, field: f.name });
      }
    }
    if (input.tags !== undefined) {
      const tags = await this.db.query(`SELECT key FROM tag WHERE is_active = true`);
      const allowed = new Set(tags.map((t: { key: string }) => t.key));
      if (!Array.isArray(input.tags) || input.tags.some((t) => !allowed.has(String(t)))) {
        throw new BadRequestException({ code: 'VALIDATION', message: 'Unknown tag.', field: 'tags' });
      }
    }
    if (input.custom) {
      const custom = new Set(fields.filter((f) => f.isCustom).map((f) => f.name));
      const unknown = Object.keys(input.custom).filter((k) => !custom.has(k));
      if (unknown.length) throw new BadRequestException({ code: 'VALIDATION', message: `Unknown fields: ${unknown.join(', ')}` });
    }
    if (object === 'owner' && input.feeType === 'percentage' && typeof input.feeValue === 'number' && input.feeValue > 100) {
      throw new BadRequestException({ code: 'VALIDATION', message: 'A percentage fee cannot be above 100.', field: 'feeValue' });
    }
  }

  private checkWritable(object: ContactObject, input: ContactInput, groupOf: Map<string, string>, access: (group: string) => FieldAccess) {
    const touched = [...EDITABLE[object].filter((c) => input[c] !== undefined), ...Object.keys(input.custom ?? {})];
    if (input.stage !== undefined || input.stageReason !== undefined) touched.push('stage');
    const blocked = touched.filter((name) => {
      const g = groupOf.get(name);
      return !g || access(g) !== 'edit';
    });
    if (blocked.length) throw new ForbiddenException({ code: 'FIELD_FORBIDDEN', message: 'Your role cannot change some of these fields.', fields: blocked });
  }

  /** Buyer or owner stages that a deal stage moves records into: the built-in rules plus any saved in settings. */
  async dealDrivenStages(object: ContactObject): Promise<Set<string>> {
    const out = new Set<string>();
    for (const target of Object.values(DEAL_CASCADE)) if (target[object]) out.add(target[object]!);
    const rows: { cascade: Record<string, string> | null }[] = await this.db.query(
      `SELECT s.cascade FROM pipeline_stage s JOIN pipeline p ON p.id = s.pipeline_id WHERE p.object_key = 'deal' AND s.cascade IS NOT NULL`,
    );
    for (const r of rows) if (r.cascade?.[object]) out.add(r.cascade[object]!);
    return out;
  }

  /** Stage rules: required fields, a reason for lost or withdrawn, a date for on hold. */
  private async applyStage(object: ContactObject, r: ContactRecord, input: ContactInput, stages: PipelineStage[]) {
    const key = input.stage ?? r.stage;
    const stage = stages.find((s) => s.key === key);
    if (!stage || (!stage.isActive && key !== r.stage)) throw new BadRequestException({ code: 'VALIDATION', message: `Unknown stage “${key}”.` });
    const changing = key !== r.stage;
    // Stages that mean an offer or a sale (Negotiating, Reserved, Purchased; Offer received, Reserved, Sold) follow
    // the deal, as the brief defines them, so the buyer or owner and their deal never disagree.
    if (changing && (await this.dealDrivenStages(object)).has(key)) {
      throw new BadRequestException({
        code: 'STAGE_FOLLOWS_DEAL',
        message: `${stage.labelEn} follows the deal. Start a deal with an offer and this record moves with it.`,
      });
    }
    if (changing) {
      r.stage = key;
      r.stageChangedAt = new Date();
      if (input.stageReason === undefined) r.stageReason = null;
      if (input.stageNote === undefined) r.stageNote = null;
    }
    if (input.stageReason !== undefined) r.stageReason = input.stageReason || null;
    if (input.stageNote !== undefined) r.stageNote = (input.stageNote as string) || null;
    if (stage.requiresReason && changing) {
      if (!r.stageReason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason before moving to ${stage.labelEn}.` });
      const reasons = await this.db.query(
        `SELECT i.key FROM option_list_item i JOIN option_list l ON l.id = i.list_id WHERE l.key = 'loss_reasons'`,
      );
      if (!reasons.some((x: { key: string }) => x.key === r.stageReason)) {
        throw new BadRequestException({ code: 'VALIDATION', message: `“${r.stageReason}” is not a loss reason.` });
      }
    }
    if (stage.kind === 'paused' && object === 'buyer' && changing && !(r as Buyer).onHoldUntil) {
      throw new BadRequestException({ code: 'REQUIRED_FIELDS', message: 'Set the date to follow up before putting the buyer on hold.', fields: ['onHoldUntil'] });
    }
    // Checked when the stage changes, with the fields the stages before it ask for too, so a stage cannot be skipped
    // past its details. Editing a record that is already in a stage is never blocked by a rule added later.
    const missing = changing ? stageRequiredFields(stages, key).filter((f) => isEmpty((r as any)[f] ?? r.custom?.[f])) : [];
    if (missing.length) {
      throw new BadRequestException({ code: 'REQUIRED_FIELDS', message: `Fill in ${missing.join(', ')} before moving to ${stage.labelEn}.`, fields: missing });
    }
    // Moving a new lead forward means someone has dealt with it.
    const first = stages.find((s) => s.isActive) ?? stages[0];
    if (changing && first && key !== first.key && !r.contactedAt) r.contactedAt = new Date();
    return { stage, changing };
  }

  private normalize(r: ContactRecord) {
    r.phoneNormalized = normalizePhone(r.phone);
    r.whatsappNormalized = normalizePhone(r.whatsapp);
    r.emailNormalized = normalizeEmail(r.email);
    if (r.email) r.email = r.email.trim();
  }

  /**
   * Saves a new record without permission checks. Used by the CRM screens (after their checks),
   * website forms and spreadsheet imports.
   */
  async insert(object: ContactObject, data: Partial<ContactRecord> & { custom?: Record<string, unknown> }, actorId: string | null, manager: EntityManager) {
    const repo = this.repo(object, manager);
    const r = repo.create({
      ...data,
      tags: data.tags ?? [],
      custom: data.custom ?? {},
      stageChangedAt: new Date(),
      createdById: actorId,
    } as any) as unknown as ContactRecord;
    this.normalize(r);
    return repo.save(r);
  }

  async create(object: ContactObject, auth: AuthState, input: ContactInput, opts: { allowDuplicate?: boolean }, meta: RequestMeta) {
    const ctx = auth.access;
    if (!canDoAny(ctx, object, 'create')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot add these records.' });
    const { fields, groups, groupOf } = await this.schema(object);
    const onCreate = (key: string) => {
      const g = groups.find((x) => x.key === key);
      return g ? fieldGroupAccessOnCreate(ctx, object, g) : 'none';
    };
    this.checkWritable(object, input, groupOf, onCreate);
    await this.validate(object, input, fields);
    if (!String(input.firstName ?? '').trim()) throw new BadRequestException({ code: 'REQUIRED_FIELDS', message: 'Fill in the first name.', fields: ['firstName'] });

    let responsibleUserId: string | null = input.responsibleUserId === undefined ? ctx.userId : input.responsibleUserId;
    if (responsibleUserId !== ctx.userId) {
      if (scopeOf(ctx, object, 'create') !== 'all' && !hasFlag(ctx, 'records.reassign')) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only add records for yourself.' });
      }
      if (responsibleUserId) await this.activeUser(responsibleUserId);
    }

    // Duplicate check and the lead ownership rule (brief: "Duplicates and lead ownership").
    const matches = await this.findPossibleDuplicates(ctx, input as Record<string, unknown>);
    // Ownership rules follow a shared phone or email; a shared name alone only warns.
    const strong = matches.filter((m) => m.matchedOn.some((x) => x !== 'name'));
    const sameObjectOthers = strong.filter((m) => m.objectKey === object && m.responsibleUserId && m.responsibleUserId !== responsibleUserId);
    const agency = await this.settings.getAgency();
    let review = false;
    if (sameObjectOthers.length) {
      const override = isAdmin(ctx) || hasFlag(ctx, 'records.reassign');
      if (agency.duplicateOwnership === 'first_registered' && !override) {
        throw new ConflictException({
          code: 'DUPLICATE_OWNED',
          message: 'This person is already registered by another agent, who keeps them. Ask a manager if they should move to you.',
          matches,
        });
      }
      if (agency.duplicateOwnership === 'shared' && !override) {
        throw new ConflictException({ code: 'DUPLICATE_SHARED', message: 'This person is already registered. You can join as a collaborator.', matches });
      }
      if (agency.duplicateOwnership === 'admin_decides' && !override) review = true;
    }
    if (matches.length && !opts.allowDuplicate) {
      throw new ConflictException({
        code: 'DUPLICATE',
        message: strong.length ? 'Someone with this phone or email is already in the CRM.' : 'Someone with this name is already in the CRM.',
        matches,
      });
    }
    // Added anyway while a colleague has a client with the same name: list it under "Registered twice" so a
    // manager can check whether it is the same person.
    if (!review && matches.some((m) => m.objectKey === object && m.matchedOn.includes('name') && m.responsibleUserId && m.responsibleUserId !== responsibleUserId)) {
      review = true;
    }

    const stages = await this.stages(object);
    const first = stages.find((s) => s.isActive) ?? stages[0];
    const saved = await this.db.transaction(async (tx) => {
      const draft = this.repo(object, tx).create({ stage: first.key } as any) as unknown as ContactRecord;
      Object.assign(draft, pick(input, EDITABLE[object]));
      await this.applyStage(object, draft, { ...input, stage: input.stage ?? first.key }, stages);
      const row = await this.insert(
        object,
        { ...draft, custom: input.custom ?? {}, responsibleUserId, ownershipReview: review, contactedAt: draft.contactedAt } as any,
        ctx.userId,
        tx,
      );
      await this.addActivity(tx, object, row.id, 'created', ctx.userId, '', { leadSource: row.leadSource });
      await this.recordConsentFromFields(tx, object, row, null, ctx.userId, 'in_person');
      return row;
    });
    await this.audit.log({ userId: ctx.userId, action: `${object}.created`, objectKey: object, recordId: saved.id, summary: displayName(saved), after: saved, meta });
    if (review) {
      await this.notifications.notify(await this.notifications.usersWithRoles([SUPER_ADMIN_ROLE_KEY]), {
        type: 'ownership_review',
        title: { en: `Same client registered twice: ${displayName(saved)}`, es: `Mismo cliente registrado dos veces: ${displayName(saved)}` },
        body: { en: 'Decide which agent keeps this client.', es: 'Decide qué agente se queda este cliente.' },
        objectKey: object,
        recordId: saved.id,
      });
    }
    return saved;
  }

  async update(object: ContactObject, auth: AuthState, id: string, input: ContactInput, meta: RequestMeta) {
    const ctx = auth.access;
    const r = await this.findOrFail(object, id);
    const own = await this.ownership(object, r);
    if (!canDo(ctx, object, 'edit', own)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot edit this record.' });
    const { fields, groups, groupOf } = await this.schema(object);
    const access = this.groupAccess(ctx, object, groups, own);
    this.checkWritable(object, input, groupOf, (g) => access[g] ?? 'none');
    await this.validate(object, input, fields);
    if (input.responsibleUserId !== undefined && input.responsibleUserId !== r.responsibleUserId) {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Use reassign to change the responsible agent.' });
    }
    const before = { ...r, custom: { ...r.custom } };
    Object.assign(r, pick(input, EDITABLE[object]));
    // Consent withdrawn: the advisor loses the buyer at once.
    const advisorRemoved = object === 'buyer' && (r as Buyer).advisorConsent !== true && !!(r as Buyer).advisorUserId ? (r as Buyer).advisorUserId : null;
    if (advisorRemoved) (r as Buyer).advisorUserId = null;
    if (input.custom) r.custom = { ...r.custom, ...input.custom };
    const stages = await this.stages(object);
    const { changing } = await this.applyStage(object, r, input, stages);
    this.normalize(r);

    // A changed phone or email may now match someone else: say so, but the edit stands.
    const contactChanged = ['phone', 'whatsapp', 'email'].some((k) => input[k] !== undefined && input[k] !== (before as any)[k]);
    const saved = await this.db.transaction(async (tx) => {
      const row = await this.repo(object, tx).save(r);
      if (changing) {
        await this.addActivity(tx, object, id, 'stage_changed', ctx.userId, r.stageNote ?? '', { from: before.stage, to: r.stage, reason: r.stageReason });
      }
      await this.recordConsentChanges(tx, object, before as ContactRecord, row, ctx.userId);
      return row;
    });
    const changed = diff(before, saved);
    delete changed.after.phoneNormalized;
    delete changed.after.whatsappNormalized;
    delete changed.after.emailNormalized;
    if (Object.keys(changed.after).length) {
      await this.audit.log({
        userId: ctx.userId,
        action: changing ? `${object}.stage_changed` : `${object}.updated`,
        objectKey: object,
        recordId: id,
        summary: changing ? `${displayName(saved)}: ${before.stage} → ${saved.stage}` : displayName(saved),
        before: changed.before,
        after: changed.after,
        meta,
      });
    }
    if (object === 'buyer') await this.afterBuyerUpdate(auth, before as Buyer, saved as Buyer, advisorRemoved, meta);
    const duplicates = contactChanged ? await this.findDuplicates(ctx, saved, { objectKey: object, id }) : [];
    return { record: saved, changed: Object.keys(changed.after), duplicates };
  }

  /**
   * Who may change the team on a record. Managers do it through the assign permission; the client's own
   * agent may share it and hand it on when the agency allows it (Settings > Agency).
   */
  teamRights(ctx: AccessContext, object: ContactObject, r: ContactRecord, own: RecordOwnership, agency: { agentsShareOwnClients: boolean }) {
    const manage = canDo(ctx, object, 'assign', own) || hasFlag(ctx, 'records.reassign');
    const isOwner = !!r.responsibleUserId && r.responsibleUserId === ctx.userId && canDo(ctx, object, 'edit', own);
    return { share: manage || (isOwner && agency.agentsShareOwnClients), handOver: manage || (isOwner && agency.agentsShareOwnClients) };
  }

  async reassign(object: ContactObject, auth: AuthState, id: string, userId: string, meta: RequestMeta, confirmDifferent = false) {
    const ctx = auth.access;
    const r = await this.findOrFail(object, id);
    const own = await this.ownership(object, r);
    if (!this.teamRights(ctx, object, r, own, await this.settings.getAgency()).handOver) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot reassign this record.' });
    }
    await this.activeUser(userId);
    const before = r.responsibleUserId;
    if (before === userId) return r;
    r.responsibleUserId = userId;
    // An agent handing on their own client stays on it as a collaborator, so the history and notes they wrote stay theirs to see.
    const keepAsCollaborator = before === ctx.userId && !canDo(ctx, object, 'assign', own) && !hasFlag(ctx, 'records.reassign');
    await this.db.transaction(async (tx) => {
      if (object === 'owner') {
        await tx.getRepository(Owner).findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
        await checkAgentChange(tx, auth, 'owner', id, userId, confirmDifferent);
      }
      await this.repo(object, tx).update(id, { responsibleUserId: userId });
      await tx.getRepository(RecordShare).delete({ objectKey: object, recordId: id, userId });
      if (keepAsCollaborator) {
        await tx
          .getRepository(RecordShare)
          .createQueryBuilder()
          .insert()
          .values({ objectKey: object, recordId: id, userId: ctx.userId, access: 'edit', createdById: ctx.userId })
          .orUpdate(['access'], ['object_key', 'record_id', 'user_id'])
          .execute();
      }
      await this.addActivity(tx, object, id, 'assigned', ctx.userId, '', { from: before, to: userId });
    });
    await this.audit.log({ userId: ctx.userId, action: `${object}.reassigned`, objectKey: object, recordId: id, summary: displayName(r), before: { responsibleUserId: before }, after: { responsibleUserId: userId }, meta });
    if (userId !== ctx.userId) {
      await this.notifications.notify([userId], { type: 'assigned', title: { en: `${displayName(r)} is now yours`, es: `${displayName(r)} ahora es tuyo` }, objectKey: object, recordId: id });
    }
    return r;
  }

  async setShares(object: ContactObject, auth: AuthState, id: string, input: { userId: string; access: 'view' | 'edit' }[], meta: RequestMeta) {
    const ctx = auth.access;
    const r = await this.findOrFail(object, id);
    const own = await this.ownership(object, r);
    if (!this.teamRights(ctx, object, r, own, await this.settings.getAgency()).share) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot change who works on this record.' });
    }
    const unique = [...new Map(input.filter((s) => s.userId !== r.responsibleUserId).map((s) => [s.userId, s])).values()];
    const previous = await this.teamShares(object, id);
    for (const s of unique) await this.activeUser(s.userId);
    await this.db.transaction(async (tx) => {
      const repo = tx.getRepository(RecordShare);
      await repo.delete({ objectKey: object, recordId: id });
      if (unique.length) await repo.insert(unique.map((s) => ({ objectKey: object, recordId: id, userId: s.userId, access: s.access, createdById: ctx.userId })));
    });
    await this.audit.log({ userId: ctx.userId, action: `${object}.team_changed`, objectKey: object, recordId: id, summary: displayName(r), before: previous, after: unique, meta });
    const added = unique.filter((s) => s.userId !== ctx.userId && !previous.some((o) => o.userId === s.userId));
    if (added.length) {
      await this.notifications.notify(
        added.map((s) => s.userId),
        { type: 'record_shared', title: { en: `${displayName(r)} was shared with you`, es: `Te han compartido ${displayName(r)}` }, objectKey: object, recordId: id },
      );
    }
    return unique;
  }

  /**
   * A colleague asks to work on a client. With the "shared" duplicate rule they join at once; otherwise the
   * request waits for the client's agent (or a manager when nobody looks after the client) to answer.
   */
  async joinAsCollaborator(object: ContactObject, auth: AuthState, id: string, meta: RequestMeta, message = '', requireApproval = false) {
    const ctx = auth.access;
    const agency = await this.settings.getAgency();
    const r = await this.findOrFail(object, id);
    if (r.responsibleUserId === auth.user.id) return { status: 'member' as const };
    const own = await this.ownership(object, r);
    if (recordVisibility(ctx, object, own) === 'full') return { status: 'member' as const };
    if (!requireApproval && agency.duplicateOwnership === 'shared' && canDoAny(ctx, object, 'create')) {
      await this.db
        .getRepository(RecordShare)
        .createQueryBuilder()
        .insert()
        .values({ objectKey: object, recordId: id, userId: auth.user.id, access: 'edit', createdById: auth.user.id })
        .orIgnore()
        .execute();
      await this.audit.log({ userId: auth.user.id, action: `${object}.collaborator_joined`, objectKey: object, recordId: id, summary: displayName(r), meta });
      if (r.responsibleUserId) {
        await this.notifications.notify([r.responsibleUserId], {
          type: 'collaborator_joined',
          title: { en: `${auth.user.firstName} also works with ${displayName(r)}`, es: `${auth.user.firstName} también trabaja con ${displayName(r)}` },
          objectKey: object,
          recordId: id,
        });
      }
      return { status: 'member' as const };
    }
    if (!agency.collaborationRequests) {
      throw new ForbiddenException({ code: 'COLLABORATION_OFF', message: 'This agency does not take collaboration requests. Ask a manager.' });
    }
    if (!canDoAny(ctx, object, 'view') && !canDoAny(ctx, object, 'create')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot work with these records.' });
    }
    const repo = this.db.getRepository(CollaborationRequest);
    const existing = await repo.findOne({ where: { objectKey: object, recordId: id, requesterId: auth.user.id, status: 'pending' } });
    if (existing) return { status: 'pending' as const, requestId: existing.id };
    const saved = await repo.save(repo.create({ objectKey: object, recordId: id, requesterId: auth.user.id, message: message.slice(0, 500) }));
    await this.audit.log({ userId: auth.user.id, action: `${object}.collaboration_requested`, objectKey: object, recordId: id, summary: displayName(r), meta });
    const deciders = r.responsibleUserId
      ? [r.responsibleUserId]
      : await this.notifications.usersWithRoles(['manager', SUPER_ADMIN_ROLE_KEY]);
    const who = `${auth.user.firstName} ${auth.user.lastName ?? ''}`.trim();
    await this.notifications.notify(deciders, {
      type: 'collaboration_requested',
      title: { en: `${who} asks to work with ${displayName(r)}`, es: `${who} pide colaborar con ${displayName(r)}` },
      body: { en: 'Open the Team tab to accept or decline.', es: 'Abre la pestaña Equipo para aceptar o rechazar.' },
      objectKey: object,
      recordId: id,
    });
    return { status: 'pending' as const, requestId: saved.id };
  }

  /** The client's agent or a manager accepts (with view or edit access) or declines a request. */
  async decideCollaboration(object: ContactObject, auth: AuthState, id: string, requestId: string, approve: boolean, access: 'view' | 'edit', meta: RequestMeta) {
    const ctx = auth.access;
    const repo = this.db.getRepository(CollaborationRequest);
    const req = await repo.findOne({ where: { id: requestId, objectKey: object, recordId: id } });
    if (!req) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This request no longer exists.' });
    if (req.status !== 'pending') throw new ConflictException({ code: 'ALREADY_DECIDED', message: 'Someone has already answered this request.' });
    const r = await this.findOrFail(object, id);
    const own = await this.ownership(object, r);
    if (!this.teamRights(ctx, object, r, own, await this.settings.getAgency()).share) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the client’s agent or a manager can answer.' });
    }
    await this.db.transaction(async (tx) => {
      await tx.getRepository(CollaborationRequest).update(req.id, { status: approve ? 'approved' : 'declined', access: approve ? access : null, decidedById: ctx.userId, decidedAt: new Date() });
      if (approve) {
        await tx
          .getRepository(RecordShare)
          .createQueryBuilder()
          .insert()
          .values({ objectKey: object, recordId: id, userId: req.requesterId, access, createdById: ctx.userId })
          .orUpdate(['access'], ['object_key', 'record_id', 'user_id'])
          .execute();
        await this.addActivity(tx, object, id, 'shared', ctx.userId, '', { userId: req.requesterId, access });
      }
    });
    await this.audit.log({
      userId: ctx.userId,
      action: `${object}.collaboration_${approve ? 'approved' : 'declined'}`,
      objectKey: object,
      recordId: id,
      summary: displayName(r),
      after: { requesterId: req.requesterId, access: approve ? access : null },
      meta,
    });
    await this.notifications.notify([req.requesterId], approve
      ? { type: 'collaboration_approved', title: { en: `You can now work with ${displayName(r)}`, es: `Ya puedes colaborar con ${displayName(r)}` }, objectKey: object, recordId: id }
      : { type: 'collaboration_declined', title: { en: 'Your collaboration request was declined', es: 'Se ha rechazado tu solicitud de colaboración' } });
    return { status: approve ? 'approved' : 'declined' };
  }

  async setAdvisor(auth: AuthState, id: string, userId: string | null, meta: RequestMeta) {
    const ctx = auth.access;
    const r = (await this.findOrFail('buyer', id)) as Buyer;
    const own = await this.ownership('buyer', r);
    if (!canDo(ctx, 'buyer', 'assign', own) && !canDo(ctx, 'buyer', 'edit', own) && !hasFlag(ctx, 'records.reassign')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot assign an advisor to this buyer.' });
    }
    if (userId) {
      const advisor = await this.activeUser(userId);
      const role = await this.db.getRepository(Role).findOne({ where: { id: advisor.roleId } });
      if (!role?.isExternal) throw new BadRequestException({ code: 'VALIDATION', message: 'Pick someone with an outside partner role, such as the financial advisor.' });
      // The advisor is an outside party: the buyer must have agreed to share their data first.
      if (r.advisorConsent !== true) {
        throw new BadRequestException({ code: 'ADVISOR_CONSENT', message: 'Record the buyer\'s consent to share their data with the advisor first.' });
      }
    }
    const before = r.advisorUserId;
    r.advisorUserId = userId;
    await this.repo('buyer').save(r);
    await this.audit.log({ userId: ctx.userId, action: 'buyer.advisor_changed', objectKey: 'buyer', recordId: id, summary: displayName(r), before: { advisorUserId: before }, after: { advisorUserId: userId }, meta });
    if (userId && userId !== before) {
      await this.notifications.notify([userId], { type: 'advisor_assigned', title: { en: `New buyer for a financial assessment: ${displayName(r)}`, es: `Nuevo comprador para estudio financiero: ${displayName(r)}` }, objectKey: 'buyer', recordId: id });
    }
    return r;
  }

  /** The advisor's side of a buyer edit: consent withdrawn, or a new mortgage status for the agent. */
  private async afterBuyerUpdate(auth: AuthState, before: Buyer, after: Buyer, advisorRemoved: string | null, meta: RequestMeta) {
    if (advisorRemoved) {
      await this.audit.log({ userId: auth.user.id, action: 'buyer.advisor_changed', objectKey: 'buyer', recordId: after.id, summary: `${displayName(after)}: consent withdrawn`, before: { advisorUserId: advisorRemoved }, after: { advisorUserId: null }, meta });
    }
    if (auth.role.isExternal && before.mortgageStatus !== after.mortgageStatus && after.responsibleUserId) {
      const label = await this.optionLabel('mortgage_statuses', after.mortgageStatus);
      await this.notifications.notify([after.responsibleUserId], {
        type: 'advisor_update',
        title: {
          en: `${auth.user.firstName} set ${displayName(after)}'s mortgage to ${label?.en ?? after.mortgageStatus ?? 'none'}`,
          es: `${auth.user.firstName} ha puesto la hipoteca de ${displayName(after)} en ${label?.es ?? after.mortgageStatus ?? 'ninguna'}`,
        },
        objectKey: 'buyer',
        recordId: after.id,
      });
    }
  }

  private async optionLabel(_list: string, key: string | null): Promise<{ en: string; es: string } | null> {
    return key ? MORTGAGE_LABELS[key] ?? null : null;
  }

  /** An outside partner opened a client: kept in the audit log. */
  async logExternalView(object: ContactObject, auth: AuthState, id: string, meta: RequestMeta) {
    const r = await this.findOrFail(object, id);
    await this.audit.log({ userId: auth.user.id, action: `${object}.viewed`, objectKey: object, recordId: id, summary: displayName(r), meta });
  }

  /** The admin settles a client registered by two agents. */
  async resolveReview(object: ContactObject, auth: AuthState, id: string, keepUserId: string | null, meta: RequestMeta) {
    const ctx = auth.access;
    if (!isAdmin(ctx) && !hasFlag(ctx, 'records.reassign')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only a manager or the Super Admin decides this.' });
    const r = await this.findOrFail(object, id);
    if (keepUserId && keepUserId !== r.responsibleUserId) await this.reassign(object, auth, id, keepUserId, meta);
    await this.repo(object).update({ id }, { ownershipReview: false } as any);
    await this.audit.log({ userId: ctx.userId, action: `${object}.ownership_resolved`, objectKey: object, recordId: id, summary: displayName(r), after: { keepUserId }, meta });
    return this.findOrFail(object, id);
  }

  async remove(object: ContactObject, auth: AuthState, id: string, meta: RequestMeta) {
    const { r } = await this.authorize(object, auth, id, 'delete');
    await this.db.transaction(async (tx) => {
      await this.deleteChildren(tx, object, id);
      await this.repo(object, tx).delete({ id });
    });
    await this.audit.log({ userId: auth.user.id, action: `${object}.deleted`, objectKey: object, recordId: id, summary: displayName(r), before: r, meta });
  }

  private async deleteChildren(tx: EntityManager, object: ContactObject, id: string) {
    await tx.getRepository(RecordShare).delete({ objectKey: object, recordId: id });
    await tx.getRepository(Activity).delete({ objectKey: object, recordId: id });
    await tx.getRepository(ConsentRecord).delete({ objectKey: object, recordId: id });
    await tx.getRepository(Notification).delete({ objectKey: object, recordId: id });
    await tx.getRepository(WebsiteSubmission).update({ objectKey: object, recordId: id }, { recordId: null });
    if (object === 'buyer') {
      await tx.getRepository(PortalLink).delete({ buyerId: id });
      await tx.getRepository(PortalCollection).delete({ buyerId: id });
    } else {
      await tx.getRepository(OwnerProperty).delete({ ownerId: id });
    }
  }

  canMerge(ctx: AccessContext, object: ContactObject) {
    return isAdmin(ctx) || (scopeOf(ctx, object, 'delete') === 'all' && scopeOf(ctx, object, 'edit') === 'all');
  }

  /**
   * Merges `sourceId` into `targetId` and deletes the source. Empty fields of the target are filled
   * from the source; the whole history (timeline, consent, links, properties, team) moves across.
   */
  async merge(object: ContactObject, auth: AuthState, targetId: string, sourceId: string, meta: RequestMeta) {
    const ctx = auth.access;
    if (!this.canMerge(ctx, object)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only an admin can merge records.' });
    if (targetId === sourceId) throw new BadRequestException({ code: 'VALIDATION', message: 'Pick two different records.' });
    const target = await this.findOrFail(object, targetId);
    const source = await this.findOrFail(object, sourceId);
    const before = { target: { ...target }, source: { ...source } };
    const filled: string[] = [];
    for (const col of [...EDITABLE[object], 'advisorUserId', 'contactedAt']) {
      if (col === 'tags') continue;
      if (isEmpty((target as any)[col]) && !isEmpty((source as any)[col])) {
        (target as any)[col] = (source as any)[col];
        filled.push(col);
      }
    }
    target.tags = [...new Set([...(target.tags ?? []), ...(source.tags ?? [])])];
    target.custom = { ...(source.custom ?? {}), ...(target.custom ?? {}) };
    if (source.notes?.trim() && target.notes?.trim() && !target.notes.includes(source.notes.trim())) {
      target.notes = `${target.notes.trim()}\n\n${source.notes.trim()}`;
    }
    if (!target.responsibleUserId) target.responsibleUserId = source.responsibleUserId;
    target.ownershipReview = false;
    // The earliest registration counts as the client's start.
    if (source.createdAt < target.createdAt) target.createdAt = source.createdAt;
    this.normalize(target);

    await this.db.transaction(async (tx) => {
      if (object === 'owner') {
        await checkAgentChange(tx, auth, 'owner', sourceId, target.responsibleUserId);
        if (!before.target.responsibleUserId) await checkAgentChange(tx, auth, 'owner', targetId, target.responsibleUserId);
      }
      const move = async (entity: any, where: Record<string, unknown>, set: Record<string, unknown>) => tx.getRepository(entity).update(where, set);
      await move(Activity, { objectKey: object, recordId: sourceId }, { recordId: targetId });
      await move(ConsentRecord, { objectKey: object, recordId: sourceId }, { recordId: targetId });
      await move(Notification, { objectKey: object, recordId: sourceId }, { recordId: targetId });
      await move(WebsiteSubmission, { objectKey: object, recordId: sourceId }, { recordId: targetId });
      // Shares and owner links: move those the target does not have yet.
      await tx.query(
        `UPDATE record_share s SET record_id = $1 WHERE s.object_key = $3 AND s.record_id = $2
           AND s.user_id <> COALESCE($4::uuid, '00000000-0000-0000-0000-000000000000')
           AND NOT EXISTS (SELECT 1 FROM record_share t WHERE t.object_key = $3 AND t.record_id = $1 AND t.user_id = s.user_id)`,
        [targetId, sourceId, object, target.responsibleUserId],
      );
      if (source.responsibleUserId && source.responsibleUserId !== target.responsibleUserId) {
        // The other agent keeps working with the client as a collaborator.
        await tx
          .getRepository(RecordShare)
          .createQueryBuilder()
          .insert()
          .values({ objectKey: object, recordId: targetId, userId: source.responsibleUserId, access: 'edit', createdById: ctx.userId })
          .orIgnore()
          .execute();
      }
      await tx.getRepository(RecordShare).delete({ objectKey: object, recordId: sourceId });
      if (object === 'buyer') {
        await move(PortalLink, { buyerId: sourceId }, { buyerId: targetId });
        await move(PortalCollection, { buyerId: sourceId }, { buyerId: targetId });
      } else {
        await tx.query(
          `UPDATE owner_property o SET owner_id = $1 WHERE o.owner_id = $2
             AND NOT EXISTS (SELECT 1 FROM owner_property t WHERE t.owner_id = $1 AND t.property_id = o.property_id)`,
          [targetId, sourceId],
        );
        await tx.getRepository(OwnerProperty).delete({ ownerId: sourceId });
      }
      await this.repo(object, tx).save(target);
      await this.repo(object, tx).delete({ id: sourceId });
      await this.addActivity(tx, object, targetId, 'merged', ctx.userId, displayName(source), { mergedId: sourceId, filled });
    });
    await this.audit.log({ userId: ctx.userId, action: `${object}.merged`, objectKey: object, recordId: targetId, summary: `${displayName(source)} → ${displayName(target)}`, before, after: { filled }, meta });
    await this.audit.log({ userId: ctx.userId, action: `${object}.merged_away`, objectKey: object, recordId: sourceId, summary: `Merged into ${displayName(target)}`, before: before.source, meta });
    return this.findOrFail(object, targetId);
  }

  // ---------- timeline ----------

  async addActivity(
    manager: EntityManager,
    object: ContactObject | 'property' | 'deal',
    recordId: string,
    type: ActivityType,
    userId: string | null,
    body = '',
    metaData: Record<string, unknown> = {},
    occurredAt = new Date(),
  ) {
    return manager.getRepository(Activity).save(
      manager.getRepository(Activity).create({ objectKey: object, recordId, type, userId, body, meta: metaData, occurredAt }),
    );
  }

  async timeline(object: ContactObject, auth: AuthState, id: string, type?: string) {
    const { r } = await this.authorize(object, auth, id, 'view');
    const where: Record<string, unknown> = { objectKey: object, recordId: r.id };
    if (type) where.type = In(type.split(','));
    const rows = await this.db.getRepository(Activity).find({ where, order: { occurredAt: 'DESC' }, take: 300 });
    return rows;
  }

  async logActivity(object: ContactObject, auth: AuthState, id: string, input: { type: ActivityType; body: string; occurredAt?: string }, meta: RequestMeta) {
    const { r } = await this.authorize(object, auth, id, 'edit');
    const at = input.occurredAt ? new Date(input.occurredAt) : new Date();
    if (at.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException({ code: 'VALIDATION', message: 'Log what has happened; plan future work as a task.' });
    const row = await this.db.transaction(async (tx) => {
      const a = await this.addActivity(tx, object, id, input.type, auth.user.id, input.body, {}, at);
      if (CONTACT_ACTIVITY_TYPES.includes(input.type) && !r.contactedAt) {
        await this.repo(object, tx).update({ id }, { contactedAt: at } as any);
      }
      return a;
    });
    await this.audit.log({ userId: auth.user.id, action: `${object}.activity_logged`, objectKey: object, recordId: id, summary: input.type, meta });
    return row;
  }

  async deleteActivity(object: ContactObject, auth: AuthState, id: string, activityId: string, meta: RequestMeta) {
    await this.authorize(object, auth, id, 'edit');
    const a = await this.db.getRepository(Activity).findOne({ where: { id: activityId, objectKey: object, recordId: id } });
    if (!a) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Entry not found.' });
    // Only entries people typed can go, and only by their author (or an admin). System entries are history.
    const manual = ['call', 'whatsapp', 'email', 'meeting', 'note'].includes(a.type);
    if (!manual || (a.userId !== auth.user.id && !isAdmin(auth.access))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'This entry cannot be removed.' });
    }
    await this.db.getRepository(Activity).delete({ id: activityId });
    await this.audit.log({ userId: auth.user.id, action: `${object}.activity_deleted`, objectKey: object, recordId: id, summary: a.type, before: a, meta });
  }

  async markContacted(object: ContactObject, auth: AuthState, id: string, meta: RequestMeta) {
    const { r } = await this.authorize(object, auth, id, 'edit');
    if (r.contactedAt) return r;
    r.contactedAt = new Date();
    await this.repo(object).update({ id }, { contactedAt: r.contactedAt } as any);
    await this.audit.log({ userId: auth.user.id, action: `${object}.contacted`, objectKey: object, recordId: id, summary: displayName(r), meta });
    return r;
  }

  // ---------- consent ----------

  async consents(object: ContactObject, auth: AuthState, id: string) {
    const { r, own } = await this.authorize(object, auth, id, 'view');
    const { groups } = await this.schema(object);
    const g = groups.find((x) => x.key === 'consent');
    if (!g || fieldGroupAccess(auth.access, object, g, own) === 'none') return [];
    return this.db.getRepository(ConsentRecord).find({ where: { objectKey: object, recordId: r.id }, order: { at: 'DESC' } });
  }

  /** Records a consent given or withdrawn, and keeps the record's consent fields current. */
  async addConsent(
    object: ContactObject,
    auth: AuthState,
    id: string,
    input: { kind: ConsentKind; granted: boolean; channel: ConsentChannel; wording?: string; at?: string },
    meta: RequestMeta,
  ) {
    const { r, own } = await this.authorize(object, auth, id, 'edit');
    const { groups } = await this.schema(object);
    const g = groups.find((x) => x.key === 'consent');
    if (!g || fieldGroupAccess(auth.access, object, g, own) !== 'edit') throw new ForbiddenException({ code: 'FIELD_FORBIDDEN', message: 'Your role cannot change consent.' });
    if (input.kind === 'advisor' && object !== 'buyer') throw new BadRequestException({ code: 'VALIDATION', message: 'Only buyers have advisor consent.' });
    if (input.kind === 'publish' && object !== 'owner') throw new BadRequestException({ code: 'VALIDATION', message: 'Only owners have publishing consent.' });
    const at = input.at ? new Date(input.at) : new Date();
    const saved = await this.db.transaction(async (tx) => {
      const row = await tx.getRepository(ConsentRecord).save(
        tx.getRepository(ConsentRecord).create({ objectKey: object, recordId: id, kind: input.kind, granted: input.granted, channel: input.channel, wording: input.wording ?? '', recordedById: auth.user.id, at }),
      );
      await this.repo(object, tx).update({ id }, consentFields(object, input.kind, input.granted, input.channel, at) as any);
      await this.addActivity(tx, object, id, 'consent', auth.user.id, '', { kind: input.kind, granted: input.granted, channel: input.channel });
      return row;
    });
    await this.audit.log({ userId: auth.user.id, action: `${object}.consent_recorded`, objectKey: object, recordId: id, summary: `${input.kind}: ${input.granted ? 'granted' : 'withdrawn'}`, after: saved, meta });
    return saved;
  }

  /** When consent fields are filled on a new record, keep a consent record too. */
  async recordConsentFromFields(tx: EntityManager, object: ContactObject, r: ContactRecord, submissionId: string | null, userId: string | null, fallbackChannel: ConsentChannel) {
    const rows: Partial<ConsentRecord>[] = [];
    const channel = (r.privacyChannel ?? fallbackChannel) as ConsentChannel;
    if (r.privacyAcceptedAt) rows.push({ kind: 'privacy', granted: true, at: r.privacyAcceptedAt, channel });
    if (r.marketingConsent !== null && r.marketingConsent !== undefined) rows.push({ kind: 'marketing', granted: r.marketingConsent, at: new Date(), channel });
    if (object === 'buyer' && (r as Buyer).advisorConsent !== null && (r as Buyer).advisorConsent !== undefined) rows.push({ kind: 'advisor', granted: !!(r as Buyer).advisorConsent, at: new Date(), channel });
    if (object === 'owner' && (r as Owner).publishConsent !== null && (r as Owner).publishConsent !== undefined) rows.push({ kind: 'publish', granted: !!(r as Owner).publishConsent, at: new Date(), channel });
    if (rows.length) {
      await tx.getRepository(ConsentRecord).insert(rows.map((x) => ({ ...x, objectKey: object, recordId: r.id, submissionId, recordedById: userId, wording: '' })) as any);
    }
  }

  /** A consent field edited on the record also leaves a consent record. */
  private async recordConsentChanges(tx: EntityManager, object: ContactObject, before: ContactRecord, after: ContactRecord, userId: string) {
    const channel = (after.privacyChannel ?? 'in_person') as ConsentChannel;
    const rows: Partial<ConsentRecord>[] = [];
    if (!before.privacyAcceptedAt && after.privacyAcceptedAt) rows.push({ kind: 'privacy', granted: true, at: after.privacyAcceptedAt });
    if (before.marketingConsent !== after.marketingConsent && after.marketingConsent !== null) rows.push({ kind: 'marketing', granted: !!after.marketingConsent, at: new Date() });
    if (object === 'buyer') {
      const b = before as Buyer;
      const a = after as Buyer;
      if (b.advisorConsent !== a.advisorConsent && a.advisorConsent !== null) rows.push({ kind: 'advisor', granted: !!a.advisorConsent, at: new Date() });
    } else {
      const b = before as Owner;
      const a = after as Owner;
      if (b.publishConsent !== a.publishConsent && a.publishConsent !== null) rows.push({ kind: 'publish', granted: !!a.publishConsent, at: new Date() });
    }
    if (rows.length) {
      await tx.getRepository(ConsentRecord).insert(rows.map((x) => ({ ...x, channel, objectKey: object, recordId: after.id, recordedById: userId, wording: '', submissionId: null })) as any);
    }
  }

  // ---------- helpers ----------

  async activeUser(id: string) {
    const u = await this.db.getRepository(User).findOne({ where: { id } });
    if (!u || u.status === 'deactivated') throw new BadRequestException({ code: 'VALIDATION', message: 'That user is not active.' });
    return u;
  }

  async auditTrail(object: ContactObject, auth: AuthState, id: string) {
    await this.authorize(object, auth, id, 'view');
    const rows = await this.db.getRepository(AuditLog).find({ where: { objectKey: object, recordId: id }, order: { at: 'DESC' }, take: 100 });
    return rows.map((r) => ({ id: r.id, at: r.at, userId: r.userId, action: r.action, summary: r.summary }));
  }

  /** For tests and the merge screen: two records' values side by side. */
  compare(a: unknown, b: unknown) {
    return stableJson(a) === stableJson(b);
  }

  applyScope(qb: SelectQueryBuilder<any>, object: ContactObject, ctx: AccessContext, alias: string) {
    const scope = scopeOf(ctx, object, 'view');
    if (scope === 'all') return qb;
    return qb.andWhere(scope === 'own' ? `${alias}.responsible_user_id = :me` : this.inScopeSql(object, alias), { me: ctx.userId });
  }
}

const isExternalRole = (ctx: AccessContext) => ctx.role.key === 'financial_advisor';

/** The buyer's mortgage approval statuses, for the agent's notice. */
const MORTGAGE_LABELS: Record<string, { en: string; es: string }> = {
  not_started: { en: 'not started', es: 'sin empezar' },
  in_study: { en: 'in study', es: 'en estudio' },
  pre_approved: { en: 'pre-approved', es: 'preaprobada' },
  approved: { en: 'approved', es: 'aprobada' },
  refused: { en: 'refused', es: 'denegada' },
};

const pick = (input: Record<string, unknown>, keys: string[]) => {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (input[k] !== undefined) out[k] = input[k];
  return out;
};

export function consentFields(object: ContactObject, kind: ConsentKind, granted: boolean, channel: ConsentChannel, at: Date) {
  switch (kind) {
    case 'privacy':
      return granted ? { privacyAcceptedAt: at, privacyChannel: channel } : { privacyAcceptedAt: null, privacyChannel: null };
    case 'marketing':
      return { marketingConsent: granted };
    case 'advisor':
      return object === 'buyer' ? { advisorConsent: granted } : {};
    case 'publish':
      return object === 'owner' ? { publishConsent: granted } : {};
    default:
      return {};
  }
}
