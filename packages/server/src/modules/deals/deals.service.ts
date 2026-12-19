import { MatchingService } from '../matching/matching.service';
import { requireOwnerProperty } from '../contacts/owner-property';
import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  AccessContext,
  CommissionSplit,
  DEAL_CASCADE,
  DEAL_DEADLINES,
  DEAL_FALLBACK,
  FieldAccess,
  OfferParty,
  RecordOwnership,
  WEBSITE_PLACEMENT,
  canDo,
  canDoAny,
  commissionBreakdown,
  displayName,
  fieldGroupAccess,
  fieldGroupAccessOnCreate,
  scopeOf,
  splitProblem,
  startOfDayInZone,
  formatEur,
} from '@realvilla/shared';
import { DataSource, EntityManager, In, SelectQueryBuilder } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import {
  Buyer,
  CalendarEvent,
  Deal,
  DealOffer,
  FieldGroup,
  FieldMetadata,
  Owner,
  OwnerProperty,
  RecordShare,
  PipelineStage,
  Property,
  Task,
  User,
} from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { NotificationsService } from '../notifications/notifications.service';
import { canPublishLive, canSendForReview } from '../properties/properties.service';
import { SettingsService } from '../settings/settings.service';
import { TasksService } from '../work/tasks.service';
import { WebsiteSyncService } from '../website/website-sync.service';
import { DealAccessService } from './deal-access.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Columns users write, by field group. Commission columns need the commission group. */
export const DEAL_COLUMNS: Record<'general' | 'offer' | 'commission', string[]> = {
  general: ['title', 'sellingAgentId', 'financingBank', 'mortgageStatus', 'appraisalDate', 'appraisalValue', 'financingDeadline', 'notaryName', 'notaryAt'],
  offer: [
    'offerAmount',
    'offerExpiresAt',
    'agreedPrice',
    'conditions',
    'reservationDeposit',
    'reservationDate',
    'reservationRefundTerms',
    'depositReceivedAt',
    'arrasType',
    'arrasDeposit',
    'arrasSignedAt',
    'completionDeadline',
    'deedDate',
    'finalPrice',
    'depositOutcome',
  ],
  commission: ['sellerFeeType', 'sellerFeeValue', 'buyerFeeType', 'buyerFeeValue', 'vatPercent', 'externalAgencyName', 'externalAgencyPercent', 'splits', 'commissionStatus', 'invoicedAt', 'receivedAt'],
};
const GROUP_OF = new Map(Object.entries(DEAL_COLUMNS).flatMap(([g, cols]) => cols.map((c) => [c, g] as const)));
const DATE_TIME_COLUMNS = ['offerExpiresAt', 'notaryAt', 'depositReceivedAt'];
const SYSTEM = ['id', 'stage', 'stageChangedAt', 'stageReason', 'stageNote', 'buyerId', 'propertyId', 'ownerId', 'responsibleUserId', 'depositReceivedById', 'source', 'submissionId', 'createdById', 'createdAt', 'updatedAt'];

export interface DealInput {
  [field: string]: unknown;
  stage?: string;
  stageReason?: string | null;
  stageNote?: string | null;
  responsibleUserId?: string | null;
  splits?: CommissionSplit[];
  custom?: Record<string, unknown>;
}

export interface NewDealInput extends DealInput {
  buyerId: string;
  propertyId: string;
  ownerId?: string | null;
  offerAmount: number;
}

export interface DealQuery {
  q?: string;
  stage?: string[];
  buyerId?: string;
  ownerId?: string;
  propertyId?: string;
  responsibleUserId?: string;
  /** Only deals still in progress. */
  open?: boolean;
}

const isEmpty = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && !v.trim());

/** Deals from first offer to deed, with their offers, deadlines and commission (brief: "Deals", "Commissions"). */
@Injectable()
export class DealsService {
  private readonly log = new Logger('Deals');

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: DealAccessService,
    private readonly matching: MatchingService,
    private readonly contacts: ContactsService,
    private readonly tasks: TasksService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly website: WebsiteSyncService,
    private readonly audit: AuditService,
  ) {}

  // ---------- metadata ----------

  async stages(manager: EntityManager = this.db.manager) {
    return manager
      .getRepository(PipelineStage)
      .createQueryBuilder('s')
      .innerJoin('s.pipeline', 'p')
      .where('p.objectKey = :o', { o: 'deal' })
      .orderBy('s.position', 'ASC')
      .getMany();
  }

  private async groups() {
    const [groups, fields] = await Promise.all([
      this.db.getRepository(FieldGroup).find({ where: { objectKey: 'deal' } }),
      this.db.getRepository(FieldMetadata).find({ where: { objectKey: 'deal', isCustom: true } }),
    ]);
    return { groups, customGroupOf: new Map(fields.map((f) => [f.name, f.fieldGroupKey])) };
  }

  /**
   * True for someone who only takes part in the deal (buyer's agent, listing agent, advisor): not its agent,
   * not a collaborator with edit rights, and without edit rights on every deal.
   */
  private participantOnly(ctx: AccessContext, own: RecordOwnership) {
    if (own.responsibleUserId === ctx.userId) return false;
    if (scopeOf(ctx, 'deal', 'edit') === 'all') return false;
    if (own.shares?.some((s) => s.userId === ctx.userId && s.access === 'edit')) return false;
    return !!own.assignedUserIds?.includes(ctx.userId);
  }

  private async groupAccessFor(ctx: AccessContext, groups: FieldGroup[], own: RecordOwnership) {
    const access = Object.fromEntries(groups.map((g) => [g.key, fieldGroupAccess(ctx, 'deal', g, own)])) as Record<string, FieldAccess>;
    if (!this.participantOnly(ctx, own)) return { access, stage: canDo(ctx, 'deal', 'edit', own) };
    const allowed = new Set((await this.settings.getAgency()).dealParticipantEdits ?? []);
    for (const k of Object.keys(access)) if (access[k] === 'edit' && !allowed.has(k)) access[k] = 'read';
    return { access, stage: allowed.has('stage') && canDo(ctx, 'deal', 'edit', own) };
  }

  // ---------- shaping ----------

  /** Keeps what the user may read. With read-only commission access an agent sees only their own share. */
  private shape(ctx: AccessContext, d: Deal, access: Record<string, FieldAccess>, customGroupOf: Map<string, string>) {
    const out: Record<string, any> = {};
    for (const k of SYSTEM) out[k] = (d as any)[k];
    for (const [col, group] of GROUP_OF) if (access[group] && access[group] !== 'none') out[col] = (d as any)[col];
    out.custom = Object.fromEntries(Object.entries(d.custom ?? {}).filter(([k]) => {
      const g = customGroupOf.get(k);
      return g && access[g] && access[g] !== 'none';
    }));
    out.fieldAccess = access;
    if (access.commission && access.commission !== 'none') {
      const b = commissionBreakdown({ ...d, price: d.finalPrice ?? d.agreedPrice ?? d.offerAmount });
      if (access.commission === 'edit') out.commission = b;
      else {
        // Agents see the fee and their own share, not their colleagues'.
        out.splits = d.splits.filter((s) => s.userId === ctx.userId);
        out.commission = { ...b, lines: b.lines.filter((l) => l.userId === ctx.userId) };
      }
    }
    return out;
  }

  // ---------- reading ----------

  applyScope(qb: SelectQueryBuilder<Deal>, ctx: AccessContext) {
    const scope = scopeOf(ctx, 'deal', 'view');
    if (scope === 'all') return qb;
    if (scope === 'own') return qb.andWhere('d.responsible_user_id = :me', { me: ctx.userId });
    return qb.andWhere(this.access.inScopeSql('d'), { me: ctx.userId });
  }

  async list(auth: AuthState, q: DealQuery) {
    const ctx = auth.access;
    if (scopeOf(ctx, 'deal', 'view') === 'none') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot see deals.' });
    const qb = this.db.getRepository(Deal).createQueryBuilder('d');
    this.applyScope(qb, ctx);
    if (q.stage?.length) qb.andWhere('d.stage IN (:...stages)', { stages: q.stage });
    if (q.buyerId) qb.andWhere('d.buyer_id = :b', { b: q.buyerId });
    if (q.ownerId) qb.andWhere('d.owner_id = :o', { o: q.ownerId });
    if (q.propertyId) qb.andWhere('d.property_id = :p', { p: q.propertyId });
    if (q.responsibleUserId) qb.andWhere('d.responsible_user_id = :r', { r: q.responsibleUserId });
    if (q.open) qb.andWhere(`d.stage NOT IN (SELECT s.key FROM pipeline_stage s JOIN pipeline p ON p.id = s.pipeline_id WHERE p.object_key = 'deal' AND s.kind IN ('won', 'lost'))`);
    if (q.q?.trim()) {
      qb.andWhere(
        `(d.title ILIKE :q OR EXISTS (SELECT 1 FROM property p WHERE p.id = d.property_id AND p.reference ILIKE :q)
          OR EXISTS (SELECT 1 FROM buyer b WHERE b.id = d.buyer_id AND (b.first_name || ' ' || b.last_name) ILIKE :q))`,
        { q: `%${q.q.trim()}%` },
      );
    }
    const rows = await qb.orderBy('d.updated_at', 'DESC').take(500).getMany();
    return { items: await this.present(auth, rows) };
  }

  private async present(auth: AuthState, rows: Deal[]) {
    const ctx = auth.access;
    const { groups, customGroupOf } = await this.groups();
    const parties = await this.parties(rows);
    const out: Record<string, any>[] = [];
    for (const d of rows) {
      const own = await this.access.ownership(d);
      const { access, stage } = await this.groupAccessFor(ctx, groups, own);
      out.push({ ...this.shape(ctx, d, access, customGroupOf), ...parties(d), canChangeStage: stage });
    }
    return out;
  }

  /** Names of the buyer, owner, property and agents on many deals at once. */
  private async parties(rows: Deal[]) {
    const ids = (pick: (d: Deal) => string | null) => [...new Set(rows.map(pick).filter((x): x is string => !!x))];
    const [buyers, owners, props, users] = await Promise.all([
      ids((d) => d.buyerId).length ? this.db.getRepository(Buyer).find({ where: { id: In(ids((d) => d.buyerId)) }, select: { id: true, firstName: true, lastName: true, responsibleUserId: true, advisorUserId: true } }) : [],
      ids((d) => d.ownerId).length ? this.db.getRepository(Owner).find({ where: { id: In(ids((d) => d.ownerId)) }, select: { id: true, firstName: true, lastName: true, responsibleUserId: true } }) : [],
      ids((d) => d.propertyId).length
        ? this.db.getRepository(Property).find({ where: { id: In(ids((d) => d.propertyId)) }, select: { id: true, reference: true, titleEs: true, titleEn: true, price: true, status: true, responsibleUserId: true } })
        : [],
      this.db.getRepository(User).find({ select: { id: true, firstName: true, lastName: true } }),
    ]);
    const buyerById = new Map(buyers.map((b) => [b.id, b]));
    const ownerAgents = new Map(owners.map((o) => [o.id, o.responsibleUserId]));
    const b = new Map(buyers.map((x) => [x.id, displayName(x)]));
    const o = new Map(owners.map((x) => [x.id, displayName(x)]));
    const p = new Map(props.map((x) => [x.id, x]));
    const u = new Map(users.map((x) => [x.id, displayName(x)]));
    return (d: Deal) => {
      const prop = p.get(d.propertyId);
      const advisorId = buyerById.get(d.buyerId)?.advisorUserId ?? null;
      return {
        buyerName: b.get(d.buyerId) ?? '',
        ownerName: d.ownerId ? (o.get(d.ownerId) ?? '') : '',
        property: prop ? { id: prop.id, reference: prop.reference, title: prop.titleEs || prop.titleEn || '', price: prop.price, status: prop.status } : null,
        responsibleName: d.responsibleUserId ? (u.get(d.responsibleUserId) ?? '') : '',
        sellingAgentName: d.sellingAgentId ? (u.get(d.sellingAgentId) ?? '') : '',
        listingAgentId: prop?.responsibleUserId ?? null,
        ownerAgentId: d.ownerId ? ownerAgents.get(d.ownerId) ?? null : null,
        buyerAgentId: buyerById.get(d.buyerId)?.responsibleUserId ?? null,
        advisorId,
        advisorName: advisorId ? u.get(advisorId) : undefined,
        listingAgentName: prop?.responsibleUserId ? (u.get(prop.responsibleUserId) ?? '') : '',
      };
    };
  }

  async get(auth: AuthState, id: string) {
    const { d, own } = await this.access.authorize(auth, id, 'view');
    const ctx = auth.access;
    const { groups, customGroupOf } = await this.groups();
    const { access, stage: canStage } = await this.groupAccessFor(ctx, groups, own);
    const [offers, stages, docs] = await Promise.all([
      access.offer !== 'none' ? this.db.getRepository(DealOffer).find({ where: { dealId: id }, order: { offeredAt: 'ASC' } }) : [],
      this.stages(),
      this.db.query(`SELECT DISTINCT category FROM document WHERE (object_key = 'deal' AND record_id = $1) OR (object_key = 'buyer' AND record_id = $2) OR (object_key = 'property' AND record_id = $3) OR (object_key = 'owner' AND record_id = $4)`, [
        d.id,
        d.buyerId,
        d.propertyId,
        d.ownerId,
      ]) as Promise<{ category: string }[]>,
    ]);
    const have = new Set(docs.map((x) => x.category));
    // Checklist: the documents each stage up to the next one expects.
    const position = stages.findIndex((s) => s.key === d.stage);
    const checklist = stages
      .filter((s, i) => s.kind !== 'lost' && i <= position + 1 && s.requiredDocuments.length)
      .map((s) => ({ stage: s.key, documents: s.requiredDocuments.map((category) => ({ category, present: have.has(category) })) }));
    return {
      ...this.shape(ctx, d, access, customGroupOf),
      ...(await this.parties([d]))(d),
      collaborators: (await this.db.getRepository(RecordShare).findBy({ objectKey: 'deal', recordId: id })).map((r) => r.userId),
      canManageTeam: canDo(ctx, 'deal', 'assign', own) && !auth.role.isExternal,
      offers,
      checklist,
      can: {
        edit: canDo(ctx, 'deal', 'edit', own),
        delete: canDo(ctx, 'deal', 'delete', own),
        assign: canDo(ctx, 'deal', 'assign', own),
        editCommission: access.commission === 'edit',
        stage: canStage,
        offers: access.offer === 'edit',
      },
    };
  }

  // ---------- writing ----------

  /** Default commission: the seller's fee from the owner agreement, the buyer's fee and splits from settings. */
  private async commissionDefaults(owner: Owner | null, listingAgentId: string | null, sellingAgentId: string | null) {
    const { commissions } = await this.settings.getAgency();
    const template = commissions.splitTemplates.find((t) => t.key === commissions.defaultTemplateKey) ?? commissions.splitTemplates[0];
    const sellerFeeType = owner?.feeType === 'fixed' ? 'fixed' : 'percentage';
    // An agreement fee with tax included is stored without the tax, because tax is added on top.
    const vat = commissions.vatPercent;
    const sellerFeeValue =
      owner?.feeValue === null || owner?.feeValue === undefined ? null : owner.feeIncludesVat && sellerFeeType === 'fixed' ? Math.round((owner.feeValue / (1 + vat / 100)) * 100) / 100 : owner.feeValue;
    const splits: CommissionSplit[] = (template?.lines ?? []).map((l) => ({
      role: l.role,
      percent: l.percent,
      userId: l.role === 'listing' ? listingAgentId : l.role === 'owner' ? owner?.responsibleUserId ?? null : l.role === 'selling' ? (sellingAgentId ?? listingAgentId) : null,
    }));
    return {
      sellerFeeType,
      sellerFeeValue,
      buyerFeeType: commissions.defaultBuyerFeePercent ? 'percentage' : null,
      buyerFeeValue: commissions.defaultBuyerFeePercent || null,
      vatPercent: vat,
      splits,
      commissionStatus: 'expected',
    };
  }

  /** The owner of a property, as linked on the property (main owner first). */
  async ownerOf(propertyId: string, manager: EntityManager = this.db.manager) {
    const links = await manager.getRepository(OwnerProperty).find({ where: { propertyId }, order: { createdAt: 'ASC' } });
    const main = links.find((l) => l.role === 'owner') ?? links[0];
    return main ? manager.getRepository(Owner).findOne({ where: { id: main.ownerId } }) : null;
  }

  /**
   * Saves a new deal at "Offer made" with its first offer, moves the linked records along and sets the
   * deadlines. No permission checks: the CRM screen checks first, and the website offer form has none.
   */
  async insert(
    tx: EntityManager,
    input: { buyerId: string; propertyId: string; ownerId?: string | null; offerAmount: number; offerExpiresAt?: Date | null; conditions?: string; responsibleUserId?: string | null; sellingAgentId?: string | null; source: 'manual' | 'website'; submissionId?: string | null; title?: string },
    actorId: string | null,
  ) {
    const [buyer, property] = await Promise.all([tx.getRepository(Buyer).findOneOrFail({ where: { id: input.buyerId } }), tx.getRepository(Property).findOneOrFail({ where: { id: input.propertyId } })]);
    if (input.ownerId) await requireOwnerProperty(tx, input.ownerId, property.id);
    const owner = input.ownerId ? await tx.getRepository(Owner).findOne({ where: { id: input.ownerId } }) : await this.ownerOf(property.id, tx);
    const stages = await this.stages(tx);
    const first = stages.find((s) => s.isActive) ?? stages[0];
    const responsibleUserId = input.responsibleUserId ?? property.responsibleUserId ?? buyer.responsibleUserId ?? null;
    const sellingAgentId = input.sellingAgentId ?? (buyer.responsibleUserId && buyer.responsibleUserId !== property.responsibleUserId ? buyer.responsibleUserId : null);
    const deal = await tx.getRepository(Deal).save(
      tx.getRepository(Deal).create({
        title: input.title?.trim() || `${property.reference} · ${displayName(buyer)}`,
        stage: first?.key ?? 'offer_made',
        stageChangedAt: new Date(),
        buyerId: buyer.id,
        propertyId: property.id,
        ownerId: owner?.id ?? null,
        responsibleUserId,
        sellingAgentId,
        offerAmount: input.offerAmount,
        offerExpiresAt: input.offerExpiresAt ?? null,
        conditions: input.conditions ?? '',
        source: input.source,
        submissionId: input.submissionId ?? null,
        createdById: actorId,
        custom: {},
        ...(await this.commissionDefaults(owner, property.responsibleUserId, sellingAgentId)),
      } as Partial<Deal>),
    );
    await tx.getRepository(DealOffer).insert({ dealId: deal.id, party: 'buyer', amount: input.offerAmount, conditions: input.conditions ?? '', offeredAt: new Date(), expiresAt: input.offerExpiresAt ?? null, status: 'open', createdById: actorId });
    const body = `${property.reference}: ${formatEur(input.offerAmount)}`;
    await this.contacts.addActivity(tx, 'deal', deal.id, 'created', actorId, '', { source: input.source });
    for (const [object, id] of [['buyer', buyer.id], ['property', property.id], ...(owner ? [['owner', owner.id]] : [])] as ['buyer' | 'owner' | 'property', string][]) {
      await this.contacts.addActivity(tx, object, id, 'offer', actorId, body, { dealId: deal.id, amount: input.offerAmount });
    }
    const moved = await this.cascade(tx, deal, deal.stage, actorId);
    return { deal, moved };
  }

  private async checkAgents(ids: (string | null | undefined)[]) {
    const selected = [...new Set(ids.filter((id): id is string => !!id))];
    if (!selected.length) return;
    const users = await this.db.getRepository(User).find({ where: { id: In(selected), status: 'active' }, relations: { role: true } });
    if (users.length !== selected.length || users.some((u) => u.role.isExternal || !['assigned', 'all'].includes(u.role.objects.deal?.view ?? 'none'))) {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Choose active colleagues with deal access.' });
    }
  }

  async create(auth: AuthState, input: NewDealInput, meta: RequestMeta) {
    const ctx = auth.access;
    if (!canDoAny(ctx, 'deal', 'create')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot start deals.' });
    // The user must be able to open the buyer and the property.
    await this.contacts.authorize('buyer', auth, input.buyerId, 'view');
    const property = await this.db.getRepository(Property).findOne({ where: { id: input.propertyId } });
    if (!property) throw new BadRequestException({ code: 'VALIDATION', message: 'Choose a property.' });
    const shares = await this.db.getRepository(RecordShare).findBy({ objectKey: 'property', recordId: property.id });
    if (!canDo(ctx, 'property', 'view', { responsibleUserId: property.responsibleUserId, shares })) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Property access required.' });
    if (input.ownerId) await this.contacts.authorize('owner', auth, input.ownerId, 'view');
    if (!(Number(input.offerAmount) > 0)) throw new BadRequestException({ code: 'REQUIRED_FIELDS', message: 'Give the offer amount.', fields: ['offerAmount'] });
    const { groups } = await this.groups();
    const offerGroup = groups.find((g) => g.key === 'offer');
    if (offerGroup && fieldGroupAccessOnCreate(ctx, 'deal', offerGroup) !== 'edit') throw new ForbiddenException({ code: 'FIELD_FORBIDDEN', message: 'Your role cannot record offers.' });
    let responsibleUserId = input.responsibleUserId ?? null;
    if (scopeOf(ctx, 'deal', 'assign') === 'none' || auth.role.isExternal) {
      if (input.sellingAgentId || (responsibleUserId && responsibleUserId !== auth.user.id)) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot assign deal agents.' });
      }
      responsibleUserId = auth.user.id;
    } else {
      await this.checkAgents([responsibleUserId, input.sellingAgentId as string | undefined]);
    }
    const { deal, moved } = await this.db.transaction((tx) =>
      this.insert(
        tx,
        {
          buyerId: input.buyerId,
          propertyId: input.propertyId,
          ownerId: input.ownerId ?? null,
          offerAmount: Number(input.offerAmount),
          offerExpiresAt: input.offerExpiresAt ? new Date(String(input.offerExpiresAt)) : null,
          conditions: typeof input.conditions === 'string' ? input.conditions : '',
          responsibleUserId,
          sellingAgentId: (input.sellingAgentId as string | null | undefined) ?? null,
          source: 'manual',
          title: typeof input.title === 'string' ? input.title : undefined,
        },
        auth.user.id,
      ),
    );
    await this.afterChange(auth, deal, moved);
    await this.notifyTeam(deal, auth.user.id);
    await this.audit.log({ userId: auth.user.id, action: 'deal.created', objectKey: 'deal', recordId: deal.id, summary: deal.title, after: deal, meta });
    return this.get(auth, deal.id);
  }

  private async teamIds(deal: Deal) {
    const own = await this.access.ownership(deal);
    const ids = [own.responsibleUserId, ...(own.assignedUserIds ?? []), ...(own.shares ?? []).map((s) => s.userId)].filter((id): id is string => !!id);
    if (!ids.length) return [];
    const [people, agency] = await Promise.all([
      this.db.getRepository(User).find({ where: { id: In(ids), status: 'active' }, relations: { role: true } }),
      this.settings.getAgency(),
    ]);
    return people.filter((u) => canDo({
      userId: u.id, role: u.role, agencyVisibility: agency.colleagueVisibility,
    }, 'deal', 'view', own)).map((u) => u.id);
  }

  private async notifyTeam(deal: Deal, actorId: string | null) {
    const stage = (await this.stages()).find((s) => s.key === deal.stage);
    const property = await this.db.getRepository(Property).findOneBy({ id: deal.propertyId });
    const ref = property?.reference ?? '';
    await this.notifications.notify((await this.teamIds(deal)).filter((id) => id !== actorId), {
      type: 'deal_stage', objectKey: 'deal', recordId: deal.id,
      title: { en: ref + ' · ' + (stage?.labelEn ?? deal.stage), es: ref + ' · ' + (stage?.labelEs ?? deal.stage) },
    });
  }

  async setCollaborators(auth: AuthState, id: string, ids: string[], meta: RequestMeta) {
    const { own } = await this.access.authorize(auth, id, 'view');
    if (auth.role.isExternal || !canDo(auth.access, 'deal', 'assign', own)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot manage this team.' });
    const next = [...new Set(ids)];
    await this.checkAgents(next);
    const before = await this.db.transaction(async (tx) => {
      await tx.getRepository(Deal).findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
      const repo = tx.getRepository(RecordShare);
      const previous = await repo.findBy({ objectKey: 'deal', recordId: id });
      for (const s of previous) if (!next.includes(s.userId)) await repo.delete(s.id);
      for (const userId of next) if (!previous.some((s) => s.userId === userId)) {
        await repo.insert({ objectKey: 'deal', recordId: id, userId, access: 'view', createdById: auth.user.id });
      }
      return previous.map((s) => s.userId);
    });
    await this.audit.log({ userId: auth.user.id, action: 'deal.team_changed', objectKey: 'deal', recordId: id, before: { collaborators: before }, after: { collaborators: next }, meta });
    await this.notifications.notify(next.filter((u) => !before.includes(u)), { type: 'record_shared', title: { en: 'A deal was shared with you', es: 'Han compartido una operación contigo' }, objectKey: 'deal', recordId: id });
    return this.get(auth, id);
  }

  /** After a deal changes: deadline tasks, the notary appointment and the website for moved properties. */
  async afterChange(auth: AuthState | null, deal: Deal, movedProperties: string[]) {
    try {
      await this.syncDeadlines(deal);
    } catch (e) {
      this.log.warn(`Deadlines for deal ${deal.id}: ${(e as Error).message}`);
    }
    if (!auth) await this.notifyTeam(deal, null);
    for (const id of movedProperties) {
      const p = await this.db.getRepository(Property).findOne({ where: { id } });
      if (!p) continue;
      await this.matching.propertyStatusChanged(id, await this.teamIds(deal));
      const onWebsite = p.websiteState !== 'none' || WEBSITE_PLACEMENT[p.status]?.mode === 'publish';
      // Same rule as editing the property: live for roles that publish, for review otherwise.
      if (onWebsite && auth && canSendForReview(auth)) await this.website.sendAfterSave(id, canPublishLive(auth) ? 'live' : 'review', auth.user.id);
    }
  }

  async update(auth: AuthState, id: string, input: DealInput, meta: RequestMeta) {
    const ctx = auth.access;
    const { d, own } = await this.access.authorize(auth, id, 'edit');
    const { groups, customGroupOf } = await this.groups();
    const { access, stage: canStage } = await this.groupAccessFor(ctx, groups, own);
    const blocked: string[] = [];
    if (input.stage !== undefined && input.stage !== d.stage && !canStage) blocked.push('stage');
    for (const [k, v] of Object.entries(input)) {
      if (v === undefined) continue;
      const g = GROUP_OF.get(k);
      if (g && access[g] !== 'edit') blocked.push(k);
    }
    for (const k of Object.keys(input.custom ?? {})) {
      const g = customGroupOf.get(k);
      if (!g || access[g] !== 'edit') blocked.push(k);
    }
    if (blocked.length) throw new ForbiddenException({ code: 'FIELD_FORBIDDEN', message: 'Your role cannot change some of these fields.', fields: blocked });
    const changedAgents = (['responsibleUserId', 'sellingAgentId'] as const).filter((key) => input[key] !== undefined && input[key] !== d[key]);
    if (changedAgents.length && (auth.role.isExternal || !canDo(ctx, 'deal', 'assign', own))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot assign deal agents.' });
    }
    await this.checkAgents(changedAgents.map((key) => input[key] as string | null));
    if (input.splits) {
      const problem = splitProblem(input.splits);
      if (problem) throw new BadRequestException({ code: 'VALIDATION', message: problem, fields: ['splits'] });
    }
    const before = { ...d };
    for (const [col] of GROUP_OF) {
      if (input[col] === undefined) continue;
      let v = input[col];
      if (DATE_TIME_COLUMNS.includes(col) && v) v = new Date(String(v));
      if (v === '') v = col === 'conditions' || col === 'reservationRefundTerms' ? '' : null;
      (d as any)[col] = v;
    }
    if (input.custom) d.custom = { ...d.custom, ...input.custom };
    if (input.responsibleUserId !== undefined) d.responsibleUserId = input.responsibleUserId;
    if (input.commissionStatus === 'invoiced' && !d.invoicedAt) d.invoicedAt = new Date().toISOString().slice(0, 10);
    if (input.commissionStatus === 'received' && !d.receivedAt) d.receivedAt = new Date().toISOString().slice(0, 10);

    const stages = await this.stages();
    const result = await this.db.transaction(async (tx) => {
      const { changing } = await this.applyStage(d, input, stages);
      const saved = await tx.getRepository(Deal).save(d);
      let moved: string[] = [];
      if (changing) {
        await this.contacts.addActivity(tx, 'deal', d.id, 'stage_changed', auth.user.id, d.stageNote ?? '', { from: before.stage, to: d.stage, reason: d.stageReason });
        moved = await this.cascade(tx, saved, saved.stage, auth.user.id);
        if (saved.stage === 'fallen_through') moved = await this.releaseRecords(tx, saved, auth.user.id);
      }
      return { saved, moved, changing };
    });
    const changes = this.fieldChanges(before, result.saved);
    if (changes.length) {
      await this.db.transaction((tx) => this.contacts.addActivity(tx, 'deal', id, 'updated', auth.user.id, '', { changes }));
    }
    if (d.responsibleUserId && d.responsibleUserId !== auth.user.id && (changes.length || result.changing)) {
      const who = `${auth.user.firstName} ${auth.user.lastName ?? ''}`.trim();
      if (changes.length) {
        await this.notifications.notify([d.responsibleUserId], {
          type: 'deal_updated',
          title: { en: `${who} changed ${d.title}`, es: `${who} ha cambiado ${d.title}` },
          body: { en: `${changes.length} field(s) changed. See the timeline.`, es: `${changes.length} campo(s) cambiados. Míralo en la cronología.` },
          objectKey: 'deal',
          recordId: d.id,
        });
      }
    }
    await this.afterChange(auth, result.saved, result.moved);
    await this.audit.log({ userId: auth.user.id, action: result.changing ? 'deal.stage_changed' : 'deal.updated', objectKey: 'deal', recordId: id, summary: result.changing ? `${before.stage} → ${d.stage}` : '', before, after: result.saved, meta });
    if (result.changing) await this.notifyTeam(result.saved, auth.user.id);
    return this.get(auth, id);
  }

  /**
   * Which fields an edit changed, for the timeline. Values are kept for the general fields; for offer and
   * commission fields only the field is named, because the timeline is read by people who may not see amounts.
   */
  private fieldChanges(before: Deal, after: Deal) {
    const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : v === undefined || v === '' ? null : typeof v === 'object' ? JSON.stringify(v) : v);
    const out: { field: string; group: string; from?: unknown; to?: unknown }[] = [];
    for (const [col, group] of GROUP_OF) {
      const a = norm((before as any)[col]);
      const b = norm((after as any)[col]);
      if (String(a) === String(b)) continue;
      out.push(group === 'general' ? { field: col, group, from: a, to: b } : { field: col, group });
    }
    const bc = before.custom ?? {};
    const ac = after.custom ?? {};
    for (const k of new Set([...Object.keys(bc), ...Object.keys(ac)])) {
      if (JSON.stringify(bc[k] ?? null) !== JSON.stringify(ac[k] ?? null)) out.push({ field: `custom.${k}`, group: 'custom' });
    }
    if (before.responsibleUserId !== after.responsibleUserId) out.push({ field: 'responsibleUserId', group: 'general', from: before.responsibleUserId, to: after.responsibleUserId });
    return out;
  }

  /** Stage rules: the stage's required fields, and a reason (and what happens to the deposit) when it falls through. */
  private async applyStage(d: Deal, input: DealInput, stages: PipelineStage[]) {
    const key = input.stage ?? d.stage;
    const stage = stages.find((s) => s.key === key);
    if (!stage || (!stage.isActive && key !== d.stage)) throw new BadRequestException({ code: 'VALIDATION', message: `Unknown stage “${key}”.` });
    const changing = key !== d.stage;
    if (changing) {
      d.stage = key;
      d.stageChangedAt = new Date();
      if (input.stageReason === undefined) d.stageReason = null;
      if (input.stageNote === undefined) d.stageNote = null;
    }
    if (input.stageReason !== undefined) d.stageReason = input.stageReason || null;
    if (input.stageNote !== undefined) d.stageNote = input.stageNote || null;
    if (stage.requiresReason && changing) {
      if (!d.stageReason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason before moving to ${stage.labelEn}.` });
      const reasons = await this.db.query(`SELECT i.key FROM option_list_item i JOIN option_list l ON l.id = i.list_id WHERE l.key = 'loss_reasons'`);
      if (!reasons.some((x: { key: string }) => x.key === d.stageReason)) throw new BadRequestException({ code: 'VALIDATION', message: `“${d.stageReason}” is not a loss reason.` });
      if ((d.reservationDeposit || d.arrasDeposit) && !d.depositOutcome) {
        throw new BadRequestException({ code: 'REQUIRED_FIELDS', message: 'Say what happens to the deposit.', fields: ['depositOutcome'] });
      }
    }
    const missing = stage.requiredFields.filter((f) => isEmpty((d as any)[f] ?? d.custom?.[f]));
    if (missing.length) throw new BadRequestException({ code: 'REQUIRED_FIELDS', message: `Fill in ${missing.join(', ')} before moving to ${stage.labelEn}.`, fields: missing });
    if (changing && stage.kind === 'won' && !d.finalPrice) d.finalPrice = d.agreedPrice;
    return { stage, changing };
  }

  /**
   * Moves the buyer, owner and property along with the deal (brief: "Deals"). Only forward:
   * a record already further along, won or lost stays where it is. Returns properties that moved.
   */
  private async cascade(tx: EntityManager, d: Deal, stageKey: string, userId: string | null) {
    // Settings can override the built-in rule per stage; a stage with no saved rule uses DEAL_CASCADE.
    const row = await tx
      .getRepository(PipelineStage)
      .createQueryBuilder('s')
      .innerJoin('s.pipeline', 'p')
      .where('p.objectKey = :o AND s.key = :k', { o: 'deal', k: stageKey })
      .getOne();
    const target = row?.cascade ?? DEAL_CASCADE[stageKey];
    if (!target) return [];
    const moved: string[] = [];
    for (const object of ['buyer', 'owner'] as const) {
      const to = target[object];
      const id = object === 'buyer' ? d.buyerId : d.ownerId;
      if (!to || !id) continue;
      const r = await this.contacts.repo(object, tx).findOne({ where: { id } });
      if (r && (await this.isForward(tx, object, r.stage, to))) {
        await this.contacts.repo(object, tx).update({ id }, { stage: to, stageChangedAt: new Date(), stageReason: null, stageNote: null } as any);
        await this.contacts.addActivity(tx, object, id, 'stage_changed', userId, d.title, { from: r.stage, to, dealId: d.id });
      }
    }
    if (target.property) {
      const p = await tx.getRepository(Property).findOne({ where: { id: d.propertyId } });
      if (p && (await this.isForward(tx, 'property', p.status, target.property))) {
        await this.setPropertyStatus(tx, p, target.property, userId, d);
        moved.push(p.id);
      }
    }
    return moved;
  }

  private async setPropertyStatus(tx: EntityManager, p: Property, status: string, userId: string | null, d: Deal) {
    await tx.getRepository(Property).update({ id: p.id }, { status, statusChangedAt: new Date() } as any);
    await this.contacts.addActivity(tx, 'property', p.id, 'stage_changed', userId, d.title, { from: p.status, to: status, dealId: d.id });
    await this.audit.log({ userId, action: 'property.status_changed', objectKey: 'property', recordId: p.id, summary: `${p.status} → ${status} (deal)`, before: { status: p.status }, after: { status } });
  }

  /** Stage order check: is `to` further along than `from` in the pipeline, and is `from` still open? */
  private async isForward(tx: EntityManager, object: 'buyer' | 'owner' | 'property', from: string, to: string) {
    if (from === to) return false;
    const stages = await tx
      .getRepository(PipelineStage)
      .createQueryBuilder('s')
      .innerJoin('s.pipeline', 'p')
      .where('p.objectKey = :o', { o: object })
      .orderBy('s.position', 'ASC')
      .getMany();
    const a = stages.findIndex((s) => s.key === from);
    const b = stages.findIndex((s) => s.key === to);
    if (b < 0) return false;
    const fromStage = stages[a];
    if (fromStage && (fromStage.kind === 'won' || fromStage.kind === 'lost')) return false;
    // A paused buyer (on hold) who makes an offer is active again.
    if (fromStage?.kind === 'paused') return true;
    return a < b;
  }

  /** When a deal falls through, linked records it was holding go back, unless another open deal holds them. */
  private async releaseRecords(tx: EntityManager, d: Deal, userId: string | null) {
    const openKeys = (await this.stages(tx)).filter((s) => s.kind !== 'won' && s.kind !== 'lost').map((s) => s.key);
    const otherOpen = async (where: Record<string, string>) =>
      tx
        .getRepository(Deal)
        .createQueryBuilder('d')
        .where('d.id != :id AND d.stage IN (:...openKeys)', { id: d.id, openKeys })
        .andWhere(Object.keys(where).map((k) => `d.${k === 'buyerId' ? 'buyer_id' : k === 'ownerId' ? 'owner_id' : 'property_id'} = :${k}`).join(' AND '), where)
        .getCount();
    const moved: string[] = [];
    const p = await tx.getRepository(Property).findOne({ where: { id: d.propertyId } });
    if (p && p.status === 'reserved' && !(await otherOpen({ propertyId: d.propertyId }))) {
      await this.setPropertyStatus(tx, p, DEAL_FALLBACK.property, userId, d);
      moved.push(p.id);
    }
    if (d.ownerId) {
      const o = await tx.getRepository(Owner).findOne({ where: { id: d.ownerId } });
      if (o && ['reserved', 'offer_received'].includes(o.stage) && !(await otherOpen({ ownerId: d.ownerId }))) {
        await tx.getRepository(Owner).update({ id: o.id }, { stage: DEAL_FALLBACK.owner, stageChangedAt: new Date() });
        await this.contacts.addActivity(tx, 'owner', o.id, 'stage_changed', userId, d.title, { from: o.stage, to: DEAL_FALLBACK.owner, dealId: d.id });
      }
    }
    const b = await tx.getRepository(Buyer).findOne({ where: { id: d.buyerId } });
    if (b && ['reserved', 'negotiating'].includes(b.stage) && !(await otherOpen({ buyerId: d.buyerId }))) {
      await tx.getRepository(Buyer).update({ id: b.id }, { stage: DEAL_FALLBACK.buyer, stageChangedAt: new Date() });
      await this.contacts.addActivity(tx, 'buyer', b.id, 'stage_changed', userId, d.title, { from: b.stage, to: DEAL_FALLBACK.buyer, dealId: d.id });
    }
    // Open deadline tasks on the deal are no longer needed.
    await tx.getRepository(Task).createQueryBuilder().update().set({ status: 'cancelled' }).where(`object_key = 'deal' AND record_id = :id AND status = 'open' AND automation_key IS NOT NULL`, { id: d.id }).execute();
    return moved;
  }

  /** One task per deadline date for the responsible agent, and the notary appointment in their calendar. */
  private async syncDeadlines(d: Deal) {
    const stage = (await this.stages()).find((s) => s.key === d.stage);
    if (!d.responsibleUserId || !stage || stage.kind === 'won' || stage.kind === 'lost') return;
    const { timeZone } = await this.settings.getAgency();
    for (const { field, label } of DEAL_DEADLINES) {
      const v = (d as any)[field] as string | Date | null;
      if (!v) continue;
      const allDay = typeof v === 'string';
      const dueAt = allDay ? startOfDayInZone(v, timeZone) : v;
      const day = allDay ? v : (v as Date).toISOString().slice(0, 16);
      // Offers that were answered and dates already behind us need no reminder.
      if (field === 'offerExpiresAt' && d.stage !== 'offer_made' && d.stage !== 'counter_offer') continue;
      const key = `deal:${d.id}:${field}:${day}`;
      // A moved date replaces the reminder for the old one.
      await this.db
        .getRepository(Task)
        .createQueryBuilder()
        .update()
        .set({ status: 'cancelled' })
        .where(`status = 'open' AND automation_key LIKE :prefix AND automation_key != :key`, { prefix: `deal:${d.id}:${field}:%`, key })
        .execute();
      if (dueAt.getTime() < Date.now() - 86_400_000) continue;
      await this.tasks.createAuto({
        automationKey: key,
        title: `${label.es}: ${d.title}`,
        description: label.en,
        assigneeId: d.responsibleUserId,
        dueAt,
        dueAllDay: allDay,
        priority: 'high',
        objectKey: 'deal',
        recordId: d.id,
      });
    }
    if (d.notaryAt) await this.syncNotaryEvent(d);
  }

  private async syncNotaryEvent(d: Deal) {
    const repo = this.db.getRepository(CalendarEvent);
    const start = d.notaryAt!;
    const end = new Date(start.getTime() + 90 * 60_000);
    const existing = d.notaryEventId ? await repo.findOne({ where: { id: d.notaryEventId } }) : null;
    if (existing) {
      if (existing.startAt.getTime() !== start.getTime() || existing.location !== (d.notaryName ?? '')) {
        await repo.update({ id: existing.id }, { startAt: start, endAt: end, location: d.notaryName ?? '' });
      }
      return;
    }
    const e = await repo.save(
      repo.create({
        type: 'notary',
        title: `Notaría: ${d.title}`,
        startAt: start,
        endAt: end,
        location: d.notaryName ?? '',
        userId: d.responsibleUserId!,
        attendeeUserIds: d.sellingAgentId && d.sellingAgentId !== d.responsibleUserId ? [d.sellingAgentId] : [],
        propertyId: d.propertyId,
        buyerIds: [d.buyerId],
        ownerId: d.ownerId,
        createdById: d.responsibleUserId,
      }),
    );
    await this.db.getRepository(Deal).update({ id: d.id }, { notaryEventId: e.id });
  }

  // ---------- offers ----------

  /** A new round: an offer from the buyer or a counter-offer from the seller. Earlier open rounds are superseded. */
  async addOffer(auth: AuthState, id: string, input: { party: OfferParty; amount: number; conditions?: string; expiresAt?: string | null }, meta: RequestMeta) {
    const { d, own } = await this.access.authorize(auth, id, 'edit');
    await this.needOffer(auth, own);
    const stages = await this.stages();
    const stage = stages.find((s) => s.key === d.stage);
    if (stage && (stage.kind === 'won' || stage.kind === 'lost')) throw new BadRequestException({ code: 'VALIDATION', message: 'This deal is closed.' });
    await this.db.transaction(async (tx) => {
      await tx.getRepository(DealOffer).update({ dealId: id, status: 'open' }, { status: 'superseded' });
      await tx.getRepository(DealOffer).insert({
        dealId: id,
        party: input.party,
        amount: input.amount,
        conditions: input.conditions ?? '',
        offeredAt: new Date(),
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        status: 'open',
        createdById: auth.user.id,
      });
      const patch: Partial<Deal> = { offerExpiresAt: input.expiresAt ? new Date(input.expiresAt) : null };
      if (input.party === 'buyer') patch.offerAmount = input.amount;
      // Negotiation before acceptance is the counter-offer stage.
      if (['offer_made', 'counter_offer'].includes(d.stage) && d.stage !== 'counter_offer') {
        Object.assign(patch, { stage: 'counter_offer', stageChangedAt: new Date(), stageReason: null, stageNote: null });
        await this.contacts.addActivity(tx, 'deal', id, 'stage_changed', auth.user.id, '', { from: d.stage, to: 'counter_offer' });
      }
      await tx.getRepository(Deal).update({ id }, patch);
      await this.contacts.addActivity(tx, 'deal', id, 'offer', auth.user.id, `${input.party === 'buyer' ? 'Comprador' : 'Vendedor'}: ${formatEur(input.amount)}`, { party: input.party, amount: input.amount });
    });
    await this.audit.log({ userId: auth.user.id, action: 'deal.offer_added', objectKey: 'deal', recordId: id, summary: `${input.party} ${input.amount}`, meta });
    const saved = await this.access.findOrFail(id);
    await this.afterChange(auth, saved, []);
    if (saved.stage !== d.stage) await this.notifyTeam(saved, auth.user.id);
    return this.get(auth, id);
  }

  /** The other side accepts or rejects the open round. Accepting sets the agreed price and moves the deal to Accepted. */
  async answerOffer(auth: AuthState, id: string, offerId: string, answer: 'accepted' | 'rejected', meta: RequestMeta) {
    const { d, own } = await this.access.authorize(auth, id, 'edit');
    await this.needOffer(auth, own);
    const offer = await this.db.getRepository(DealOffer).findOne({ where: { id: offerId, dealId: id } });
    if (!offer || offer.status !== 'open') throw new BadRequestException({ code: 'VALIDATION', message: 'Only the open offer can be answered.' });
    await this.db.getRepository(DealOffer).update({ id: offerId }, { status: answer });
    await this.audit.log({ userId: auth.user.id, action: `deal.offer_${answer}`, objectKey: 'deal', recordId: id, summary: `${offer.party} ${offer.amount}`, meta });
    if (answer === 'accepted') return this.update(auth, id, { agreedPrice: offer.amount, stage: d.stage === 'offer_made' || d.stage === 'counter_offer' ? 'accepted' : d.stage }, meta);
    await this.db.transaction((tx) => this.contacts.addActivity(tx, 'deal', id, 'offer', auth.user.id, `Rechazada: ${formatEur(Number(offer.amount))}`, { offerId, answer }));
    return this.get(auth, id);
  }

  private async needOffer(auth: AuthState, own: RecordOwnership) {
    const { groups } = await this.groups();
    const { access } = await this.groupAccessFor(auth.access, groups, own);
    if (access.offer && access.offer !== 'edit') throw new ForbiddenException({ code: 'FIELD_FORBIDDEN', message: 'Your role cannot record offers.' });
  }

  /** The agent confirms the deposit has arrived (brief: the 500 EUR deposit from the website offer). */
  async depositReceived(auth: AuthState, id: string, meta: RequestMeta) {
    const { own } = await this.access.authorize(auth, id, 'edit');
    await this.needOffer(auth, own);
    await this.db.getRepository(Deal).update({ id }, { depositReceivedAt: new Date(), depositReceivedById: auth.user.id });
    await this.db.transaction((tx) => this.contacts.addActivity(tx, 'deal', id, 'note', auth.user.id, 'Señal recibida', { depositReceived: true }));
    await this.audit.log({ userId: auth.user.id, action: 'deal.deposit_received', objectKey: 'deal', recordId: id, meta });
    return this.get(auth, id);
  }

  async remove(auth: AuthState, id: string, meta: RequestMeta) {
    const { d } = await this.access.authorize(auth, id, 'delete');
    await this.db.transaction(async (tx) => {
      await tx.getRepository(DealOffer).delete({ dealId: id });
      await tx.getRepository(Task).createQueryBuilder().update().set({ status: 'cancelled' }).where(`object_key = 'deal' AND record_id = :id AND status = 'open'`, { id }).execute();
      await tx.getRepository(Deal).delete({ id });
    });
    await this.audit.log({ userId: auth.user.id, action: 'deal.deleted', objectKey: 'deal', recordId: id, summary: d.title, before: d, meta });
  }

  async timeline(auth: AuthState, id: string) {
    const { own } = await this.access.authorize(auth, id, 'view');
    const { access } = await this.groupAccessFor(auth.access, (await this.groups()).groups, own);
    return this.db.query(`SELECT * FROM activity WHERE object_key = 'deal' AND record_id = $1 ORDER BY occurred_at DESC LIMIT 300`, [id]).then((rows: any[]) =>
      rows.filter((r) => r.type !== 'offer' || access.offer !== 'none').map((r) => {
        const meta = r.meta?.changes ? { ...r.meta, changes: r.meta.changes.filter((c: { group: string }) => access[c.group] !== 'none') } : r.meta;
        return { id: r.id, objectKey: r.object_key, recordId: r.record_id, type: r.type, occurredAt: r.occurred_at, userId: r.user_id, body: r.body, meta };
      }),
    );
  }

  /** Commission figures per deal for a period, for the agent's own earnings or the agency's (Manager, Super Admin). */
  async commissions(auth: AuthState, q: { from?: string; to?: string }) {
    const ctx = auth.access;
    if (scopeOf(ctx, 'deal', 'view') === 'none') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot see deals.' });
    const qb = this.db.getRepository(Deal).createQueryBuilder('d');
    const scope = scopeOf(ctx, 'deal', 'view');
    if (scope !== 'all') {
      // Agents' earnings: their deals, and deals where they hold a share.
      const mine = scope === 'own' ? 'd.responsible_user_id = :me' : this.access.inScopeSql('d');
      qb.andWhere(`(${mine} OR d.splits @> CAST(:share AS jsonb))`, { me: ctx.userId, share: JSON.stringify([{ userId: ctx.userId }]) });
    }
    if (q.from) qb.andWhere('COALESCE(d.deed_date, d.updated_at::date) >= :from', { from: q.from });
    if (q.to) qb.andWhere('COALESCE(d.deed_date, d.updated_at::date) <= :to', { to: q.to });
    const rows = await qb.andWhere(`d.stage != 'fallen_through'`).getMany();
    const items = await this.present(auth, rows);
    const totals = { net: 0, mine: 0 };
    for (const it of items) {
      if (!it.commission) continue;
      totals.net += it.commission.net;
      totals.mine += it.commission.lines.filter((l: { userId: string | null }) => l.userId === ctx.userId).reduce((s: number, l: { amount: number }) => s + l.amount, 0);
    }
    return { items: items.filter((i) => i.commission), totals };
  }
}
