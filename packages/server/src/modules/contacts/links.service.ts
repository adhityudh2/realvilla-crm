import { confirmDifferentAgents, checkAgentChange, type AgentDecision } from './owner-property';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  OwnerPropertyRole,
  PortalLinkStatus,
  canDo,
  hasFlag,
  detectPortal,
  displayName,
  recordVisibility,
} from '@realvilla/shared';
import { DataSource, In } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { Owner, OwnerProperty, PortalCollection, PortalLink, Property, RecordShare } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from './contacts.service';

export interface PortalLinkInput {
  url?: string;
  title?: string;
  price?: number | null;
  location?: string;
  bedrooms?: number | null;
  area?: number | null;
  notes?: string;
  status?: PortalLinkStatus;
  collectionId?: string | null;
  unavailable?: boolean;
}

/** Owner ↔ property links, and the portal links saved per buyer. */
@Injectable()
export class LinksService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly contacts: ContactsService,
    private readonly audit: AuditService,
  ) {}

  // ---------- owners and properties ----------

  private async propertyVisible(auth: AuthState, p: Property) {
    const shares = await this.db.getRepository(RecordShare).find({ where: { objectKey: 'property', recordId: p.id } });
    return canDo(auth.access, 'property', 'view', { responsibleUserId: p.responsibleUserId, shares: shares.map((s) => ({ userId: s.userId, access: s.access })) });
  }

  async ownerProperties(auth: AuthState, ownerId: string) {
    await this.contacts.authorize('owner', auth, ownerId, 'view');
    const links = await this.db.getRepository(OwnerProperty).find({ where: { ownerId }, order: { createdAt: 'ASC' } });
    const props = links.length ? await this.db.getRepository(Property).find({ where: { id: In(links.map((l) => l.propertyId)) } }) : [];
    const out = [];
    for (const l of links) {
      const p = props.find((x) => x.id === l.propertyId);
      if (!p) continue;
      const visible = await this.propertyVisible(auth, p);
      out.push({
        id: l.id,
        propertyId: p.id,
        role: l.role,
        sharePercent: l.sharePercent,
        reference: p.reference,
        canOpen: visible,
        ...(visible ? { agentId: p.responsibleUserId, title: p.titleEs || p.titleEn, status: p.status, price: p.price, municipality: p.municipality } : {}),
      });
    }
    return out;
  }

  async propertyOwners(auth: AuthState, propertyId: string) {
    const p = await this.db.getRepository(Property).findOne({ where: { id: propertyId } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Property not found.' });
    if (!(await this.propertyVisible(auth, p))) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot see this property.' });
    const links = await this.db.getRepository(OwnerProperty).find({ where: { propertyId }, order: { createdAt: 'ASC' } });
    const owners = links.length ? await this.db.getRepository(Owner).find({ where: { id: In(links.map((l) => l.ownerId)) } }) : [];
    const out = [];
    for (const l of links) {
      const o = owners.find((x) => x.id === l.ownerId);
      if (!o) continue;
      const vis = recordVisibility(auth.access, 'owner', await this.contacts.ownership('owner', o));
      out.push({
        id: l.id,
        ownerId: o.id,
        role: l.role,
        sharePercent: l.sharePercent,
        name: vis === 'none' ? null : displayName(o),
        stage: vis === 'none' ? null : o.stage,
        canOpen: vis !== 'none',
        canLink: vis === 'full',
        agentId: auth.role.isExternal ? null : o.responsibleUserId,
      });
    }
    return out;
  }

  async linkProperty(auth: AuthState, ownerId: string, input: { decision?: AgentDecision; propertyId: string; role: OwnerPropertyRole; sharePercent: number | null }, meta: RequestMeta) {
    const { r } = await this.contacts.authorize('owner', auth, ownerId, 'edit');
    const p = await this.db.getRepository(Property).findOne({ where: { id: input.propertyId } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Property not found.' });
    if (!(await this.propertyVisible(auth, p))) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot see this property.' });
    const repo = this.db.getRepository(OwnerProperty);
    if (await repo.exist({ where: { ownerId, propertyId: p.id } })) throw new ConflictException({ code: 'ALREADY_LINKED', message: 'This owner is already linked to the property.' });
    await this.checkShares(p.id, input.sharePercent, null);
    const row = await this.db.transaction(async (tx) => {
      const owner = await tx.getRepository(Owner).findOneOrFail({ where: { id: ownerId }, lock: { mode: 'pessimistic_write' } });
      const property = await tx.getRepository(Property).findOneOrFail({ where: { id: p.id }, lock: { mode: 'pessimistic_write' } });
      if (owner.responsibleUserId !== property.responsibleUserId) {
        const canAlign = !!owner.responsibleUserId && (hasFlag(auth.access, 'records.reassign') || canDo(auth.access, 'property', 'assign', property));
        confirmDifferentAgents(auth, !!input.decision, canAlign);
        if (input.decision === 'align') {
          if (!canAlign || !owner.responsibleUserId) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot reassign this property.' });
          await this.contacts.activeUser(owner.responsibleUserId);
          await checkAgentChange(tx, auth, 'property', property.id, owner.responsibleUserId);
          await tx.getRepository(Property).update(property.id, { responsibleUserId: owner.responsibleUserId });
          await tx.getRepository(RecordShare).delete({ objectKey: 'property', recordId: property.id, userId: owner.responsibleUserId });
        }
      }
      const saved = await tx.getRepository(OwnerProperty).save(tx.getRepository(OwnerProperty).create({ ownerId, propertyId: p.id, role: input.role, sharePercent: input.sharePercent, createdById: auth.user.id }));
      await this.contacts.addActivity(tx, 'owner', ownerId, 'property_linked', auth.user.id, p.reference, { propertyId: p.id, role: input.role });
      return saved;
    });
    await this.audit.log({ userId: auth.user.id, action: 'owner.property_linked', objectKey: 'owner', recordId: ownerId, summary: `${displayName(r)} ↔ ${p.reference}`, after: { ...row, decision: input.decision, propertyAgent: p.responsibleUserId, ownerAgent: r.responsibleUserId }, meta });
    return row;
  }

  async updateLink(auth: AuthState, ownerId: string, linkId: string, input: { role?: OwnerPropertyRole; sharePercent?: number | null }, meta: RequestMeta) {
    await this.contacts.authorize('owner', auth, ownerId, 'edit');
    const repo = this.db.getRepository(OwnerProperty);
    const link = await repo.findOne({ where: { id: linkId, ownerId } });
    if (!link) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Link not found.' });
    const before = { ...link };
    if (input.sharePercent !== undefined) {
      await this.checkShares(link.propertyId, input.sharePercent, link.id);
      link.sharePercent = input.sharePercent;
    }
    if (input.role) link.role = input.role;
    await repo.save(link);
    await this.audit.log({ userId: auth.user.id, action: 'owner.property_link_changed', objectKey: 'owner', recordId: ownerId, before, after: link, meta });
    return link;
  }

  async unlinkProperty(auth: AuthState, ownerId: string, linkId: string, meta: RequestMeta) {
    await this.contacts.authorize('owner', auth, ownerId, 'edit');
    const repo = this.db.getRepository(OwnerProperty);
    const link = await repo.findOne({ where: { id: linkId, ownerId } });
    if (!link) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Link not found.' });
    await repo.delete({ id: linkId });
    await this.audit.log({ userId: auth.user.id, action: 'owner.property_unlinked', objectKey: 'owner', recordId: ownerId, before: link, meta });
  }

  /** The shares of a property's owners cannot add up to more than 100%. */
  private async checkShares(propertyId: string, share: number | null, excludeLinkId: string | null) {
    if (share === null || share === undefined) return;
    const links = await this.db.getRepository(OwnerProperty).find({ where: { propertyId } });
    const total = links.filter((l) => l.id !== excludeLinkId).reduce((s, l) => s + (l.sharePercent ?? 0), 0) + share;
    if (total > 100.001) throw new BadRequestException({ code: 'VALIDATION', message: `The owners' shares would add up to ${total}%.` });
  }

  // ---------- portal links ----------

  async portalLinks(auth: AuthState, buyerId: string) {
    await this.contacts.authorize('buyer', auth, buyerId, 'view');
    const [links, collections] = await Promise.all([
      this.db.getRepository(PortalLink).find({ where: { buyerId }, order: { createdAt: 'DESC' } }),
      this.db.getRepository(PortalCollection).find({ where: { buyerId }, order: { createdAt: 'DESC' } }),
    ]);
    return { links, collections };
  }

  private cleanUrl(raw: string) {
    let u: URL;
    try {
      u = new URL(raw.trim());
    } catch {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Paste the full address of the listing.' });
    }
    if (!/^https?:$/.test(u.protocol)) throw new BadRequestException({ code: 'VALIDATION', message: 'Use an http or https address.' });
    // Tracking parameters add nothing and can identify the agent; keep the listing address only.
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|xtor)/i.test(k)) u.searchParams.delete(k);
    u.hash = '';
    return u.toString();
  }

  private async checkCollection(buyerId: string, collectionId: string | null | undefined) {
    if (!collectionId) return;
    const ok = await this.db.getRepository(PortalCollection).exist({ where: { id: collectionId, buyerId } });
    if (!ok) throw new BadRequestException({ code: 'VALIDATION', message: 'Unknown collection.' });
  }

  async addPortalLink(auth: AuthState, buyerId: string, input: PortalLinkInput, meta: RequestMeta) {
    await this.contacts.authorize('buyer', auth, buyerId, 'edit');
    if (!input.url) throw new BadRequestException({ code: 'VALIDATION', message: 'Paste the address of the listing.' });
    const url = this.cleanUrl(input.url);
    await this.checkCollection(buyerId, input.collectionId);
    const repo = this.db.getRepository(PortalLink);
    if (await repo.exist({ where: { buyerId, url } })) throw new ConflictException({ code: 'ALREADY_SAVED', message: 'This listing is already saved for the buyer.' });
    const portal = detectPortal(url);
    const row = await repo.save(
      repo.create({
        buyerId,
        url,
        portal: portal.key,
        title: input.title?.trim() || '',
        price: input.price ?? null,
        location: input.location?.trim() || '',
        bedrooms: input.bedrooms ?? null,
        area: input.area ?? null,
        notes: input.notes ?? '',
        status: input.status ?? 'to_send',
        collectionId: input.collectionId ?? null,
        createdById: auth.user.id,
      }),
    );
    await this.audit.log({ userId: auth.user.id, action: 'buyer.portal_link_added', objectKey: 'buyer', recordId: buyerId, summary: portal.name, meta });
    return row;
  }

  async updatePortalLink(auth: AuthState, buyerId: string, linkId: string, input: PortalLinkInput, meta: RequestMeta) {
    await this.contacts.authorize('buyer', auth, buyerId, 'edit');
    const repo = this.db.getRepository(PortalLink);
    const link = await repo.findOne({ where: { id: linkId, buyerId } });
    if (!link) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Link not found.' });
    await this.checkCollection(buyerId, input.collectionId);
    const before = { ...link };
    if (input.url !== undefined) {
      link.url = this.cleanUrl(input.url);
      link.portal = detectPortal(link.url).key;
    }
    for (const k of ['title', 'price', 'location', 'bedrooms', 'area', 'notes', 'collectionId', 'unavailable'] as const) {
      if (input[k] !== undefined) (link as unknown as Record<string, unknown>)[k] = input[k];
    }
    if (input.status && input.status !== link.status) {
      link.status = input.status;
      if (input.status === 'sent' && !link.sentAt) link.sentAt = new Date();
    }
    await repo.save(link);
    await this.audit.log({ userId: auth.user.id, action: 'buyer.portal_link_changed', objectKey: 'buyer', recordId: buyerId, before, after: link, meta });
    return link;
  }

  async deletePortalLink(auth: AuthState, buyerId: string, linkId: string, meta: RequestMeta) {
    await this.contacts.authorize('buyer', auth, buyerId, 'edit');
    const repo = this.db.getRepository(PortalLink);
    const link = await repo.findOne({ where: { id: linkId, buyerId } });
    if (!link) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Link not found.' });
    await repo.delete({ id: linkId });
    await this.audit.log({ userId: auth.user.id, action: 'buyer.portal_link_deleted', objectKey: 'buyer', recordId: buyerId, before: link, meta });
  }

  async addCollection(auth: AuthState, buyerId: string, name: string, linkIds: string[], meta: RequestMeta) {
    await this.contacts.authorize('buyer', auth, buyerId, 'edit');
    const row = await this.db.transaction(async (tx) => {
      const c = await tx.getRepository(PortalCollection).save(tx.getRepository(PortalCollection).create({ buyerId, name: name.trim(), createdById: auth.user.id }));
      if (linkIds.length) await tx.getRepository(PortalLink).update({ buyerId, id: In(linkIds) }, { collectionId: c.id });
      return c;
    });
    await this.audit.log({ userId: auth.user.id, action: 'buyer.portal_collection_added', objectKey: 'buyer', recordId: buyerId, summary: row.name, meta });
    return row;
  }

  async renameCollection(auth: AuthState, buyerId: string, collectionId: string, name: string) {
    await this.contacts.authorize('buyer', auth, buyerId, 'edit');
    const repo = this.db.getRepository(PortalCollection);
    const c = await repo.findOne({ where: { id: collectionId, buyerId } });
    if (!c) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Collection not found.' });
    c.name = name.trim();
    return repo.save(c);
  }

  /** Deleting a collection keeps its links, ungrouped. */
  async deleteCollection(auth: AuthState, buyerId: string, collectionId: string, meta: RequestMeta) {
    await this.contacts.authorize('buyer', auth, buyerId, 'edit');
    await this.db.transaction(async (tx) => {
      await tx.getRepository(PortalLink).update({ buyerId, collectionId }, { collectionId: null });
      await tx.getRepository(PortalCollection).delete({ id: collectionId, buyerId });
    });
    await this.audit.log({ userId: auth.user.id, action: 'buyer.portal_collection_deleted', objectKey: 'buyer', recordId: buyerId, meta });
  }

  /**
   * Prepares one message with the chosen links (a collection, or single links), marks them sent and
   * logs it on the timeline. The agent sends the text from WhatsApp or email.
   */
  async sendLinks(auth: AuthState, buyerId: string, input: { collectionId?: string; linkIds?: string[]; channel: 'whatsapp' | 'email'; locale: 'en' | 'es' }, meta: RequestMeta) {
    const { r } = await this.contacts.authorize('buyer', auth, buyerId, 'edit');
    const repo = this.db.getRepository(PortalLink);
    const links = input.collectionId
      ? await repo.find({ where: { buyerId, collectionId: input.collectionId }, order: { createdAt: 'ASC' } })
      : await repo.find({ where: { buyerId, id: In(input.linkIds ?? []) }, order: { createdAt: 'ASC' } });
    const usable = links.filter((l) => !l.unavailable);
    if (!usable.length) throw new BadRequestException({ code: 'VALIDATION', message: 'Pick at least one listing that is still available.' });
    const collection = input.collectionId ? await this.db.getRepository(PortalCollection).findOne({ where: { id: input.collectionId, buyerId } }) : null;
    const es = input.locale === 'es';
    const money = (n: number | null) => (n === null ? '' : ` · ${new Intl.NumberFormat(es ? 'es-ES' : 'en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean }).format(n)}`);
    const lines = usable.map((l, i) => `${i + 1}. ${l.title || detectPortal(l.url).name}${l.location ? ` (${l.location})` : ''}${money(l.price)}\n${l.url}`);
    const greeting = es ? `Hola ${r.firstName}, te paso estas opciones` : `Hi ${r.firstName}, here are some options`;
    const text = `${greeting}${collection ? ` (${collection.name})` : ''}:\n\n${lines.join('\n\n')}`;
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx.getRepository(PortalLink).update({ id: In(usable.map((l) => l.id)), status: 'to_send' }, { status: 'sent', sentAt: now });
      await tx.getRepository(PortalLink).update({ id: In(usable.map((l) => l.id)), sentAt: null as unknown as Date }, { sentAt: now });
      if (collection) await tx.getRepository(PortalCollection).update({ id: collection.id }, { sentAt: now });
      await this.contacts.addActivity(tx, 'buyer', buyerId, 'portal_links_sent', auth.user.id, text, { channel: input.channel, count: usable.length, collectionId: collection?.id ?? null });
    });
    await this.audit.log({ userId: auth.user.id, action: 'buyer.portal_links_sent', objectKey: 'buyer', recordId: buyerId, summary: `${usable.length} links`, meta });
    const phone = (r.whatsappNormalized ?? r.phoneNormalized ?? '').replace('+', '');
    return {
      text,
      count: usable.length,
      whatsappUrl: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null,
      mailto: r.email ? `mailto:${r.email}?subject=${encodeURIComponent(es ? 'Opciones de inmuebles' : 'Property options')}&body=${encodeURIComponent(text)}` : null,
    };
  }
}
