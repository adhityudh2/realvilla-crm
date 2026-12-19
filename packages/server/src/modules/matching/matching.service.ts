import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  BuyerSearchCriteria,
  FEATURE_WORDS,
  MatchState,
  attributeMeets,
  SEARCH_FEATURES,
  SearchFeature,
  canDo,
  canDoAny,
  scopeOf,
  displayName,
  emptySearchCriteria,
} from '@realvilla/shared';
import { DataSource, EntityManager, In } from 'typeorm';
import { listingUrl, noLinkReason } from '../../config/env';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { Buyer, BuyerPropertyMatch, Owner, OwnerProperty, Property, User, WebsiteAttribute } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PropertiesService } from '../properties/properties.service';
import { SettingsService } from '../settings/settings.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface MatchResult {
  /** Share of the buyer's criteria the property meets; null when the buyer set none to compare (audit B11). */
  score: number | null;
  /** Over the buyer's budget, within the stretch percentage. */
  stretch: boolean;
  matched: string[];
  missed: string[];
  /** The preferred criteria that matched, out of all preferred: "3 of 4 extras". */
  extras: { matched: string[]; total: number };
}



/** The property facts matching needs. */
type Candidate = Pick<Property, 'id' | 'reference' | 'status' | 'operation' | 'propertyType' | 'price' | 'bedrooms' | 'bathrooms' | 'builtArea' | 'municipality' | 'attributes' | 'responsibleUserId'>;

/**
 * Checks a property against a buyer's search (brief: "Matching").
 * Required criteria exclude; preferred ones add points. A price up to `stretchPercent` over budget is a "stretch" match.
 * Returns null when the property does not fit.
 */
export function scoreMatch(
  c: BuyerSearchCriteria,
  p: Candidate,
  features: Set<SearchFeature>,
  stretchPercent: number,
  fallbackMaxPrice: number | null = null,
  attributeTypes: Map<string, string> = new Map(),
): MatchResult | null {
  const matched: string[] = [];
  const missed: string[] = [];
  const extrasMatched: string[] = [];
  let extrasTotal = 0;
  let stretch = false;
  let requiredTotal = 0;
  let requiredMet = 0;

  const check = (key: string, applies: boolean, ok: boolean, importance: 'required' | 'preferred') => {
    if (!applies) return true;
    if (importance === 'required') {
      requiredTotal++;
      if (!ok) return false;
      requiredMet++;
      matched.push(key);
      return true;
    }
    extrasTotal++;
    if (ok) {
      extrasMatched.push(key);
      matched.push(key);
    } else missed.push(key);
    return true;
  };

  if (c.operation && (p.operation ?? 'sale') !== c.operation) return null;

  if (!check('location', c.locations?.length > 0, !!p.municipality && c.locations.includes(p.municipality), c.locationsImportance)) return null;
  if (!check('type', c.propertyTypes?.length > 0, !!p.propertyType && c.propertyTypes.includes(p.propertyType), c.propertyTypesImportance)) return null;
  if (!check('bedrooms', c.minBedrooms != null, p.bedrooms != null && p.bedrooms >= c.minBedrooms!, c.minBedroomsImportance)) return null;
  if (!check('bathrooms', c.minBathrooms != null, p.bathrooms != null && p.bathrooms >= c.minBathrooms!, c.minBathroomsImportance)) return null;
  const areaOk = p.builtArea != null && (c.minArea == null || p.builtArea >= c.minArea) && (c.maxArea == null || p.builtArea <= c.maxArea);
  if (!check('area', c.minArea != null || c.maxArea != null, areaOk, c.areaImportance)) return null;

  // Price: the search's range, or the buyer's maximum budget when the search has none.
  const maxPrice = c.maxPrice ?? fallbackMaxPrice;
  const priceImportance = c.maxPrice == null && c.minPrice == null && fallbackMaxPrice != null ? 'required' : c.priceImportance;
  if (maxPrice != null || c.minPrice != null) {
    const price = p.price;
    const inRange = price != null && (c.minPrice == null || price >= c.minPrice) && (maxPrice == null || price <= maxPrice);
    const withinStretch =
      !inRange && price != null && maxPrice != null && (c.minPrice == null || price >= c.minPrice) && price <= maxPrice * (1 + stretchPercent / 100);
    if (priceImportance === 'required') {
      requiredTotal++;
      if (inRange) {
        requiredMet++;
        matched.push('price');
      } else if (withinStretch) {
        stretch = true;
        missed.push('price');
      } else return null;
    } else {
      extrasTotal++;
      if (inRange) {
        extrasMatched.push('price');
        matched.push('price');
      } else {
        if (withinStretch) stretch = true;
        missed.push('price');
      }
    }
  }

  for (const f of SEARCH_FEATURES) {
    const importance = c.features?.[f];
    if (!importance) continue;
    if (!check(f, true, features.has(f), importance)) return null;
  }

  // Website attributes: every attribute on the website can be a criterion (brief: "Matching").
  for (const [id, want] of Object.entries(c.attributes ?? {})) {
    const type = attributeTypes.get(id);
    // An attribute the website no longer has can't be checked, so it neither excludes nor scores.
    if (!type || !want?.importance) continue;
    const value = (p.attributes ?? []).find((v) => v.metaId === id);
    if (!check(`attr:${id}`, true, attributeMeets(want, type, value), want.importance)) return null;
  }

  const total = requiredTotal + extrasTotal;
  const score = total === 0 ? null : Math.round(((requiredMet + extrasMatched.length) / total) * 100);
  return { score, stretch, matched, missed, extras: { matched: extrasMatched, total: extrasTotal } };
}

/** A buyer whose search can be matched: open stage and some criteria or a budget. */
const hasSearch = (b: Pick<Buyer, 'searchCriteria' | 'maxBudget'>) => !!b.searchCriteria || b.maxBudget != null;

@Injectable()
export class MatchingService {
  private readonly log = new Logger('Matching');
  private featureCache: { at: number; ids: Record<SearchFeature, string[]>; types: Map<string, string> } | null = null;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly contacts: ContactsService,
    private readonly properties: PropertiesService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  // ---------- helpers ----------

  /** Website attribute ids that stand for each search feature, found by their names. */
  private async featureIds() {
    return (await this.attributeCatalog()).ids;
  }

  /** The website attributes matching knows, cached for a few minutes: which stand for the old features, and each one's type. */
  private async attributeCatalog() {
    if (this.featureCache && Date.now() - this.featureCache.at < 5 * 60_000) return this.featureCache;
    const attrs = await this.db.getRepository(WebsiteAttribute).find();
    const types = new Map(attrs.filter((a) => a.isActive).map((a) => [a.sanityId, a.valueType]));
    const ids = Object.fromEntries(SEARCH_FEATURES.map((f) => [f, [] as string[]])) as Record<SearchFeature, string[]>;
    for (const a of attrs) {
      const text = `${a.labelEn} ${a.labelEs} ${a.shortLabelEn} ${a.shortLabelEs}`;
      for (const f of SEARCH_FEATURES) {
        // "Balcony and terrace" is a terrace; "Garage Spaces" counts as a garage when above zero.
        if (FEATURE_WORDS[f].test(text)) ids[f].push(a.sanityId);
      }
    }
    this.featureCache = { at: Date.now(), ids, types };
    return this.featureCache;
  }

  private async featuresOf(p: Pick<Property, 'attributes'>): Promise<Set<SearchFeature>> {
    const ids = await this.featureIds();
    const out = new Set<SearchFeature>();
    for (const f of SEARCH_FEATURES) {
      const has = (p.attributes ?? []).some((v) => {
        if (!ids[f].includes(v.metaId)) return false;
        if (v.boolean === true) return true;
        if (typeof v.number === 'number' && v.number > 0) return true;
        if (typeof v.select === 'string' && /^(s[ií]|yes|true)$/i.test(v.select)) return true;
        return false;
      });
      if (has) out.add(f);
    }
    return out;
  }

  private async openBuyerStages() {
    return (await this.contacts.stages('buyer')).filter((s) => s.kind === 'open').map((s) => s.key);
  }

  async states(buyerIds: string[], propertyIds?: string[]) {
    if (!buyerIds.length) return new Map<string, BuyerPropertyMatch>();
    const where: any = { buyerId: In(buyerIds) };
    if (propertyIds?.length) where.propertyId = In(propertyIds);
    const rows = await this.db.getRepository(BuyerPropertyMatch).find({ where });
    return new Map(rows.map((r) => [`${r.buyerId}:${r.propertyId}`, r]));
  }

  /**
   * Records what happened between a buyer and a property. A later step never goes back:
   * "sent" does not undo "viewed", but "rejected" and "interested" always apply.
   */
  async setState(manager: EntityManager, buyerId: string, propertyId: string, state: MatchState, userId: string | null) {
    const repo = manager.getRepository(BuyerPropertyMatch);
    const row = await repo.findOne({ where: { buyerId, propertyId } });
    const rank: Record<MatchState, number> = { sent: 1, viewed: 2, interested: 3, rejected: 3 };
    if (row) {
      if (state === 'sent') {
        row.sentAt = new Date();
        if (rank[row.state] > rank.sent) return repo.save(row);
      }
      if (state === 'viewed' && rank[row.state] > rank.viewed) return row;
      row.state = state;
      row.updatedById = userId;
      return repo.save(row);
    }
    return repo.save(repo.create({ buyerId, propertyId, state, updatedById: userId, sentAt: state === 'sent' ? new Date() : null }));
  }

  // ---------- buyer -> properties ----------

  async forBuyer(auth: AuthState, buyerId: string, opts: { includeRejected?: boolean } = {}) {
    const { r } = await this.contacts.authorize('buyer', auth, buyerId, 'view');
    const buyer = r as Buyer;
    const agency = await this.settings.getAgency();
    if (!hasSearch(buyer)) return { hasSearch: false, items: [] };
    const criteria = { ...(buyer.searchCriteria ?? this.emptyCriteria()) };
    const props = await this.db.getRepository(Property).find({ where: { status: 'available' } });
    const states = await this.states([buyer.id]);
    const items: any[] = [];
    for (const p of props) {
      if (scopeOf(auth.access, 'property', 'view') !== 'all' && !canDo(auth.access, 'property', 'view', await this.properties.ownership(p))) continue;
      const res = scoreMatch(criteria, p, await this.featuresOf(p), agency.stretchPricePercent, buyer.maxBudget, (await this.attributeCatalog()).types);
      if (!res) continue;
      const state = states.get(`${buyer.id}:${p.id}`);
      if (state?.state === 'rejected' && !opts.includeRejected) continue;
      items.push({
        ...res,
        state: state?.state ?? null,
        sentAt: state?.sentAt ?? null,
        property: this.propertyCard(p),
      });
    }
    items.sort((a, b) => Number(a.stretch) - Number(b.stretch) || (b.score ?? -1) - (a.score ?? -1) || (a.property.price ?? 0) - (b.property.price ?? 0));
    return { hasSearch: true, items };
  }

  private propertyCard(p: Property) {
    return {
      id: p.id,
      reference: p.reference,
      title: p.titleEs || p.titleEn || p.reference,
      titleEn: p.titleEn,
      titleEs: p.titleEs,
      price: p.price,
      bedrooms: p.bedrooms,
      bathrooms: p.bathrooms,
      builtArea: p.builtArea,
      municipality: p.municipality,
      propertyType: p.propertyType,
      responsibleUserId: p.responsibleUserId,
      websiteState: p.websiteState,
    };
  }

  private emptyCriteria(): BuyerSearchCriteria {
    // A buyer with only a budget: no zone or type limits, so every sale under the budget fits.
    return { ...emptySearchCriteria(), locations: [], propertyTypes: [] };
  }

  // ---------- property -> buyers ----------

  /** Buyers whose search fits the property. Agents see their own buyers; managers see all. */
  async forProperty(auth: AuthState | null, propertyId: string) {
    const p = await this.db.getRepository(Property).findOne({ where: { id: propertyId } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Property not found.' });
    if (auth && !canDo(auth.access, 'property', 'view', await this.properties.ownership(p))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot open this property.' });
    }
    const agency = await this.settings.getAgency();
    const open = await this.openBuyerStages();
    const qb = this.db
      .getRepository(Buyer)
      .createQueryBuilder('b')
      .where('b.stage IN (:...open)', { open: open.length ? open : ['__none__'] })
      .andWhere('(b.search_criteria IS NOT NULL OR b.max_budget IS NOT NULL)');
    if (auth && !canDoAny(auth.access, 'buyer', 'view')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Buyer access required.' });
    const team = auth && !auth.role.isExternal ? await this.listingAgents(p) : [];
    const coordinate = !!auth && team.includes(auth.user.id);
    // Only the listing team gets an aggregate of matches outside its normal buyer scope.
    const inScope = coordinate && auth
      ? new Set((await this.contacts.applyScope(qb.clone(), 'buyer', auth.access, 'b').select('b.id').getMany()).map((b: Buyer) => b.id))
      : null;
    if (auth && !coordinate) this.contacts.applyScope(qb, 'buyer', auth.access, 'b');
    const others = new Map<string, number>();
    const buyers = await qb.getMany();
    const features = await this.featuresOf(p);
    const { types } = await this.attributeCatalog();
    const states = await this.states(buyers.map((b) => b.id), [p.id]);
    const items: any[] = [];
    for (const b of buyers) {
      const res = scoreMatch(b.searchCriteria ?? this.emptyCriteria(), p, features, agency.stretchPricePercent, b.maxBudget, types);
      if (!res) continue;
      const state = states.get(`${b.id}:${p.id}`);
      if (state?.state === 'rejected') continue;
      if (inScope && !inScope.has(b.id)) {
        if (b.responsibleUserId) others.set(b.responsibleUserId, (others.get(b.responsibleUserId) ?? 0) + 1);
        continue;
      }
      items.push({
        ...res,
        state: state?.state ?? null,
        sentAt: state?.sentAt ?? null,
        buyer: { id: b.id, name: displayName(b), stage: b.stage, responsibleUserId: b.responsibleUserId, maxBudget: b.maxBudget },
      });
    }
    items.sort((a, b) => Number(a.stretch) - Number(b.stretch) || (b.score ?? -1) - (a.score ?? -1));
    return {
      property: this.propertyCard(p), items,
      otherAgents: [...others].map(([agentId, count]) => ({ agentId, count })),
      canRequest: coordinate && p.status === 'available' && agency.collaborationRequests,
    };
  }

  async listingAgents(p: Pick<Property, 'id' | 'responsibleUserId'>, ownerId?: string | null): Promise<string[]> {
    const links = await this.db.getRepository(OwnerProperty).findBy({ propertyId: p.id, ...(ownerId ? { ownerId } : {}) });
    const owners = links.length ? await this.db.getRepository(Owner).find({ where: { id: In(links.map((l) => l.ownerId)) }, select: { responsibleUserId: true } }) : [];
    return [...new Set([p.responsibleUserId, ...owners.map((o) => o.responsibleUserId)].filter((id): id is string => !!id))];
  }

  async requestMatches(auth: AuthState, propertyId: string, agentId: string, meta: RequestMeta) {
    const visible = await this.forProperty(auth, propertyId);
    if (!visible.canRequest || !visible.otherAgents.some((g) => g.agentId === agentId)) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'No collaboration available.' });
    }
    const known = new Set(visible.items.map((m) => m.buyer.id));
    const all = await this.forProperty(null, propertyId);
    // The requester never receives a restricted buyer id, name, budget or request id.
    for (const { buyer } of all.items) {
      if (buyer.responsibleUserId !== agentId || known.has(buyer.id)) continue;
      await this.contacts.joinAsCollaborator('buyer', auth, buyer.id, meta, all.property.reference, true);
    }
    return { requested: true };
  }

  async buyerChanged(auth: AuthState, id: string) {
    // A failed alert must not turn a committed buyer save into a retry.
    try {
      if ((await this.settings.getAgency()).automations.newListingAlert.enabled) await this.alertBuyerMatches(auth, id);
    } catch (e) {
      this.log.warn(`Buyer match alerts for ${id}: ${(e as Error).message}`);
    }
  }

  private async alertBuyerMatches(auth: AuthState, id: string) {
    const buyer = await this.db.getRepository(Buyer).findOneBy({ id });
    if (!buyer?.responsibleUserId || !hasSearch(buyer) || !(await this.openBuyerStages()).includes(buyer.stage)) return;
    const result = await this.forBuyer(auth, id);
    for (const { property: p, score } of result.items) {
      if (score == null) continue;
      const listing = await this.listingAgents(p);
      const viewers = await this.propertyViewers(p, [...listing, buyer.responsibleUserId]);
      await this.notifyListing(p, listing.filter((u) => viewers.has(u) && u !== buyer.responsibleUserId), buyer.responsibleUserId, 1, 'buyer-' + id);
      if (!viewers.has(buyer.responsibleUserId)) continue;
      await this.notifications.notify([buyer.responsibleUserId], {
        type: 'match_new_listing', objectKey: 'property', recordId: p.id,
        title: { en: p.reference + ' matches your buyer', es: p.reference + ' coincide con tu comprador' },
        dedupeKey: 'buyer-match:' + id + ':' + p.id,
      });
    }
  }

  async propertyViewers(p: Pick<Property, 'id' | 'responsibleUserId'>, ids: string[]) {
    if (!ids.length) return new Set<string>();
    const [users, own, settings] = await Promise.all([
      this.db.getRepository(User).find({ where: { id: In([...new Set(ids)]), status: 'active' }, relations: { role: true } }),
      this.properties.ownership(p),
      this.settings.getAgency(),
    ]);
    return new Set(users.filter((u) => !u.role.isExternal && canDo({
      userId: u.id, role: u.role, agencyVisibility: settings.colleagueVisibility,
    }, 'property', 'view', own)).map((u) => u.id));
  }

  private async notifyListing(p: Pick<Property, 'id' | 'reference'>, agents: string[], buyerAgent: string, count: number, key: string) {
    if (!agents.length) return;
    const agent = await this.db.getRepository(User).findOneBy({ id: buyerAgent });
    if (!agent) return;
    const name = [agent.firstName, agent.lastName].filter(Boolean).join(' ');
    await this.notifications.notify(agents, {
      type: 'match_new_listing', objectKey: 'property', recordId: p.id,
      title: { en: p.reference + ' · Matching buyers: ' + count, es: p.reference + ' · Compradores compatibles: ' + count },
      body: { en: 'Buyer agent: ' + name, es: 'Agente del comprador: ' + name },
      dedupeKey: 'listing-team:' + p.id + ':' + buyerAgent + ':' + key,
    });
  }

  async propertyStatusChanged(id: string, exclude: string[] = []) {
    try {
      await this.alertStatus(id, exclude);
    } catch (e) {
      this.log.warn(`Property match alerts for ${id}: ${(e as Error).message}`);
    }
  }

  private async alertStatus(id: string, exclude: string[]) {
    const p = await this.db.getRepository(Property).findOneBy({ id });
    if (!p) return;
    if (p.status === 'available') {
      if ((await this.settings.getAgency()).automations.newListingAlert.enabled) await this.alertNewListing(id, 'available', p.statusChangedAt!.toISOString());
      return;
    }
    if (!['reserved', 'withdrawn', 'sold'].includes(p.status)) return;
    const listing = await this.listingAgents(p);
    const related = (await this.forProperty(null, id)).items.filter((m) => m.score != null).map((m) => m.buyer.responsibleUserId);
    const recipients = await this.propertyViewers(p, [...listing, ...related].filter((u) => u && !exclude.includes(u)));
    await this.notifications.notify([...recipients], {
      type: 'match_new_listing', objectKey: 'property', recordId: id,
      title: { en: p.reference + ' is no longer available', es: p.reference + ' ya no está disponible' },
      dedupeKey: 'unavailable:' + id + ':' + p.statusChangedAt?.toISOString(),
    });
  }

  // ---------- marking ----------

  private async visibleProperties(auth: AuthState, ids: string[]) {
    const props = await this.db.getRepository(Property).findBy({ id: In(ids) });
    if (props.length !== new Set(ids).size) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Property not found.' });
    for (const p of props) {
      if (!canDo(auth.access, 'property', 'view', await this.properties.ownership(p))) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Property access required.' });
      }
    }
    return props;
  }

  async mark(auth: AuthState, buyerId: string, propertyId: string, state: MatchState | null, meta: RequestMeta) {
    await this.contacts.authorize('buyer', auth, buyerId, 'edit');
    await this.visibleProperties(auth, [propertyId]);
    if (state === null) {
      await this.db.getRepository(BuyerPropertyMatch).delete({ buyerId, propertyId });
    } else {
      const row = await this.db.getRepository(BuyerPropertyMatch).findOne({ where: { buyerId, propertyId } });
      if (row) {
        row.state = state;
        row.updatedById = auth.user.id;
        await this.db.getRepository(BuyerPropertyMatch).save(row);
      } else await this.setState(this.db.manager, buyerId, propertyId, state, auth.user.id);
    }
    await this.audit.log({ userId: auth.user.id, action: 'match.marked', objectKey: 'buyer', recordId: buyerId, summary: `${propertyId}: ${state ?? 'cleared'}`, meta });
    return { ok: true };
  }

  // ---------- sending ----------

  /** The text sent to the buyer: one line per property with its price and website link. */
  async composeMessage(buyer: Buyer, props: Property[], agent: User | null, locale: 'en' | 'es') {
    const es = locale === 'es';
    const money = (n: number | null) => (n == null ? '' : new Intl.NumberFormat(es ? 'es-ES' : 'en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean }).format(n));
    const lines = props.map((p) => {
      const title = (es ? p.titleEs || p.titleEn : p.titleEn || p.titleEs) || p.reference;
      const url = listingUrl(p, locale) ?? '';
      return `• ${p.reference} · ${title}${p.price != null ? ` · ${money(p.price)}` : ''}${url ? `\n  ${url}` : ''}`;
    });
    const hello = es ? `Hola ${buyer.firstName},` : `Hello ${buyer.firstName},`;
    const intro = es
      ? `te envío ${props.length === 1 ? 'un inmueble que encaja' : 'unos inmuebles que encajan'} con lo que buscas:`
      : `here ${props.length === 1 ? 'is a property that matches' : 'are some properties that match'} what you are looking for:`;
    const outro = es ? '¿Te gustaría visitar alguno? Dime qué día te viene bien.' : 'Would you like to see any of them? Let me know which day suits you.';
    const sign = agent ? `\n${displayName(agent)}\nREALVILLA` : '\nREALVILLA';
    const text = `${hello}\n\n${intro}\n\n${lines.join('\n')}\n\n${outro}\n${sign}`;
    const subject = es ? `Inmuebles para ti · REALVILLA` : `Properties for you · REALVILLA`;
    // Listings that go without a link, so the agent knows before sending.
    const unlinked = props.filter((p) => !listingUrl(p, locale)).map((p) => ({ reference: p.reference, reason: noLinkReason(p) }));
    return { subject, text, unlinked };
  }

  /** The message as it would go to the buyer, for the agent to read and edit first. */
  async preview(auth: AuthState, buyerId: string, propertyIds: string[], locale?: 'en' | 'es') {
    const { r } = await this.contacts.authorize('buyer', auth, buyerId, 'view');
    const buyer = r as Buyer;
    const props = await this.visibleProperties(auth, propertyIds);
    if (!props.length) throw new BadRequestException({ code: 'VALIDATION', message: 'Choose at least one property.' });
    const order = new Map(propertyIds.map((id, i) => [id, i]));
    props.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const lang = locale ?? (buyer.preferredLanguage === 'en' ? 'en' : 'es');
    const agent = await this.db.getRepository(User).findOne({ where: { id: auth.user.id } });
    const composed = await this.composeMessage(buyer, props, agent, lang);
    return { ...composed, locale: lang, phone: buyer.whatsapp || buyer.phone || null, email: buyer.email };
  }

  /**
   * Sends matches to the buyer. Email goes out from the CRM; for WhatsApp the CRM returns the text and
   * the agent sends it from their phone. Either way the send is logged on the buyer's timeline.
   */
  async send(auth: AuthState, buyerId: string, input: { propertyIds: string[]; channel: 'email' | 'whatsapp'; locale?: 'en' | 'es'; text?: string }, meta: RequestMeta) {
    const { r } = await this.contacts.authorize('buyer', auth, buyerId, 'edit');
    const buyer = r as Buyer;
    const props = await this.visibleProperties(auth, input.propertyIds);
    if (!props.length) throw new BadRequestException({ code: 'VALIDATION', message: 'Choose at least one property.' });
    const order = new Map(input.propertyIds.map((id, i) => [id, i]));
    props.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const locale = input.locale ?? (buyer.preferredLanguage === 'en' ? 'en' : 'es');
    const agent = await this.db.getRepository(User).findOne({ where: { id: auth.user.id } });
    const composed = await this.composeMessage(buyer, props, agent, locale);
    const text = input.text?.trim() ? input.text.trim() : composed.text;

    if (input.channel === 'email') {
      if (!buyer.email) throw new BadRequestException({ code: 'NO_EMAIL', message: 'This buyer has no email address.' });
      const res = await this.mail.send({ to: buyer.email, subject: composed.subject, text, replyTo: agent?.email });
      if (!res.ok) throw new BadRequestException({ code: 'MAIL_FAILED', message: `The email could not be sent: ${res.error ?? 'unknown error'}` });
    }

    await this.db.transaction(async (tx) => {
      for (const p of props) await this.setState(tx, buyer.id, p.id, 'sent', auth.user.id);
      await this.contacts.addActivity(tx, 'buyer', buyer.id, 'matches_sent', auth.user.id, props.map((p) => p.reference).join(', '), {
        channel: input.channel,
        propertyIds: props.map((p) => p.id),
        references: props.map((p) => p.reference),
      });
    });
    await this.audit.log({ userId: auth.user.id, action: 'matches.sent', objectKey: 'buyer', recordId: buyer.id, summary: `${input.channel}: ${props.map((p) => p.reference).join(', ')}`, meta });
    return { channel: input.channel, text, subject: composed.subject, phone: buyer.whatsapp || buyer.phone || null, email: buyer.email };
  }

  // ---------- new listing alert ----------

  /**
   * Tells the agents of matching buyers that a property became available or its price dropped.
   * One notification per agent per change; `changeKey` names the change (status date or price change id).
   */
  async alertNewListing(propertyId: string, reason: 'available' | 'price_drop', changeKey: string) {
    const res = await this.forProperty(null, propertyId);
    if (!res.items.length) return 0;
    const byAgent = new Map<string, string[]>();
    for (const m of res.items) {
      const agent = m.buyer.responsibleUserId;
      if (!agent) continue;
      byAgent.set(agent, [...(byAgent.get(agent) ?? []), m.buyer.name]);
    }
    let sent = 0;
    const ref = res.property.reference;
    const listing = await this.listingAgents(res.property);
    const viewers = await this.propertyViewers(res.property, [...listing, ...byAgent.keys()]);
    const listingAgent = res.property.responsibleUserId ? await this.db.getRepository(User).findOneBy({ id: res.property.responsibleUserId }) : null;
    for (const [agent, names] of byAgent) {
      await this.notifyListing(res.property, listing.filter((u) => viewers.has(u) && u !== agent), agent, names.length, changeKey);
      if (!viewers.has(agent)) continue;
      const list = names.slice(0, 5).join(', ') + (names.length > 5 ? '…' : '');
      const got = await this.notifications.notify([agent], {
        type: 'match_new_listing',
        title:
          reason === 'available'
            ? { en: `${ref} is available and matches ${names.length} of your buyers`, es: `${ref} está disponible y encaja con ${names.length} de tus compradores` }
            : { en: `${ref} dropped its price and matches ${names.length} of your buyers`, es: `${ref} ha bajado de precio y encaja con ${names.length} de tus compradores` },
        body: listingAgent ? { en: list + ' · Listing agent: ' + displayName(listingAgent), es: list + ' · Captador: ' + displayName(listingAgent) } : { en: list, es: list },
        objectKey: 'property',
        recordId: propertyId,
        dedupeKey: `newlisting:${propertyId}:${reason}:${changeKey}`,
      });
      sent += got.length;
    }
    if (sent) this.log.log(`${ref}: told ${sent} agent(s) about matching buyers (${reason})`);
    return sent;
  }

}
