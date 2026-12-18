import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { SOCIAL_CAPTION_MAX, SOCIAL_NETWORK_NAMES, SOCIAL_SCHEDULE_MAX_DAYS, SocialNetwork, SocialPostView, canDo, socialNetworksFor } from '@realvilla/shared';
import { createHmac } from 'crypto';
import { DataSource, In, LessThan, LessThanOrEqual } from 'typeorm';
import { env } from '../../config/env';
import { safeEqual } from '../../common/crypto';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { MarketingAsset, Property, SocialPost, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { apiBase, IntegrationsService } from '../integrations/integrations.service';
import { MarketingService } from '../marketing/marketing.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PropertiesService } from '../properties/properties.service';
import { makeMetaClient, MetaClient } from './meta.client';

const DAY = 86_400_000;
/** How long Meta may fetch a picture from its public address. */
const MEDIA_LINK_HOURS = 24;
/** A publish that was under way when the server stopped is not tried again by itself: it may have gone out. */
const STUCK_MINUTES = 15;

export interface PublishRequest {
  networks: SocialNetwork[];
  caption: string;
  scheduledAt?: string | null;
}

/**
 * Publishing and scheduling from the marketing library to the agency's Instagram and Facebook page (brief:
 * "Direct publishing and scheduling to Instagram and Facebook"). Only approved pictures can go out, and only
 * people who may approve marketing can publish, since a post speaks for the agency.
 */
@Injectable()
export class SocialService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Social');
  private timer: NodeJS.Timeout | null = null;
  private readonly pending = new Set<Promise<unknown>>();
  /** Swapped in tests. */
  clientFactory = makeMetaClient;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly integrations: IntegrationsService,
    private readonly marketing: MarketingService,
    private readonly properties: PropertiesService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    if (env.NODE_ENV === 'test' || !env.BACKGROUND_JOBS) return;
    this.timer = setInterval(() => this.kick(), 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Runs what is due, in the background. */
  kick() {
    const p = this.processDue().catch((e) => this.log.warn(`Publishing failed: ${(e as Error).message}`));
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  }

  /** For tests: waits for the background publishing. */
  async idle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  // ---------- the public picture address ----------

  private sign(payload: string) {
    return createHmac('sha256', `social-media:${env.APP_SECRET}`).update(payload).digest('base64url');
  }

  mediaUrl(assetId: string) {
    const payload = `${assetId}.${Date.now() + MEDIA_LINK_HOURS * 3_600_000}`;
    return `${apiBase()}/public/social-media/${Buffer.from(payload).toString('base64url')}.${this.sign(payload)}.jpg`;
  }

  /** The picture behind a signed, unexpired address, while it is still approved. */
  async media(token: string) {
    const m = /^([A-Za-z0-9_-]{10,200})\.([A-Za-z0-9_-]{20,100})\.jpg$/.exec(token);
    const notFound = new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    if (!m) throw notFound;
    const payload = Buffer.from(m[1], 'base64url').toString();
    if (!safeEqual(m[2], this.sign(payload))) throw notFound;
    const [id, expires] = payload.split('.');
    if (!/^[0-9a-f-]{36}$/.test(id) || !(Number(expires) > Date.now())) throw notFound;
    const a = await this.db.getRepository(MarketingAsset).findOneBy({ id });
    if (!a || a.status !== 'ready' || a.mimeType !== 'image/jpeg') throw notFound;
    return this.marketing.assetData(a);
  }

  // ---------- asking ----------

  private canPublish(auth: AuthState) {
    return this.marketing.canEditBrand(auth);
  }

  private async client(): Promise<MetaClient | null> {
    const a = await this.integrations.active('meta');
    return a ? this.clientFactory(a.config, a.secrets) : null;
  }

  async publish(auth: AuthState, assetId: string, input: PublishRequest, meta: RequestMeta) {
    if (!this.canPublish(auth)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only people who approve marketing can publish to the agency’s accounts.' });
    if (!(await this.integrations.active('meta'))) throw new BadRequestException({ code: 'INTEGRATION_OFF', message: 'An admin has to switch on Instagram and Facebook in Settings, Agency integrations first.' });
    const a = await this.marketing.asset(auth, assetId);
    if (a.status !== 'ready') throw new BadRequestException({ code: 'APPROVAL_PENDING', message: 'Only approved material can be published.' });
    const allowed = socialNetworksFor(a.format);
    const networks = [...new Set(input.networks)];
    if (!networks.length) throw new BadRequestException({ code: 'VALIDATION', message: 'Choose Instagram, Facebook or both.' });
    const wrong = networks.find((n) => !allowed.includes(n));
    if (wrong) throw new BadRequestException({ code: 'VALIDATION', message: `This format cannot go to ${SOCIAL_NETWORK_NAMES[wrong]}.` });
    const caption = input.caption.trim();
    if (caption.length > SOCIAL_CAPTION_MAX) throw new BadRequestException({ code: 'VALIDATION', message: `The caption can have at most ${SOCIAL_CAPTION_MAX} characters.` });
    let when = new Date();
    if (input.scheduledAt) {
      when = new Date(input.scheduledAt);
      if (isNaN(when.getTime()) || when.getTime() < Date.now() - 60_000) throw new BadRequestException({ code: 'VALIDATION', message: 'Choose a time in the future.' });
      if (when.getTime() > Date.now() + SOCIAL_SCHEDULE_MAX_DAYS * DAY) throw new BadRequestException({ code: 'VALIDATION', message: `Posts can be scheduled up to ${SOCIAL_SCHEDULE_MAX_DAYS} days ahead.` });
    }
    const repo = this.db.getRepository(SocialPost);
    const open = await repo.count({ where: { setId: a.setId, network: In(networks), status: In(['scheduled', 'publishing']) } });
    if (open) throw new ConflictException({ code: 'ALREADY_SCHEDULED', message: 'This is already scheduled there. Cancel that one first.' });
    const saved = await repo.save(networks.map((network) => repo.create({ setId: a.setId, propertyId: a.propertyId, network, caption, scheduledAt: when, status: 'scheduled', createdById: auth.user.id })));
    await this.audit.log({
      userId: auth.user.id,
      action: input.scheduledAt ? 'marketing.scheduled' : 'marketing.published',
      objectKey: 'property',
      recordId: a.propertyId,
      after: { setId: a.setId, networks, scheduledAt: when.toISOString() },
      meta,
    });
    if (when.getTime() <= Date.now()) this.kick();
    return this.present(saved);
  }

  async list(auth: AuthState, q: { propertyId?: string; setId?: string }) {
    const where: Record<string, unknown> = {};
    if (q.propertyId) where.propertyId = q.propertyId;
    if (q.setId) where.setId = q.setId;
    const rows = await this.db.getRepository(SocialPost).find({ where, order: { scheduledAt: 'DESC' }, take: 200 });
    const propIds = [...new Set(rows.map((r) => r.propertyId))];
    const props = propIds.length ? await this.db.getRepository(Property).find({ where: { id: In(propIds) } }) : [];
    const visible = new Set<string>();
    for (const p of props) if (canDo(auth.access, 'property', 'view', await this.properties.ownership(p))) visible.add(p.id);
    return this.present(rows.filter((r) => visible.has(r.propertyId)));
  }

  private async own(auth: AuthState, id: string) {
    if (!this.canPublish(auth)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only people who approve marketing can do this.' });
    const post = await this.db.getRepository(SocialPost).findOneBy({ id });
    if (!post) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Post not found.' });
    const p = await this.db.getRepository(Property).findOneBy({ id: post.propertyId });
    if (!p || !canDo(auth.access, 'property', 'view', await this.properties.ownership(p))) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Post not found.' });
    return post;
  }

  async cancel(auth: AuthState, id: string, meta: RequestMeta) {
    const post = await this.own(auth, id);
    const r = await this.db.getRepository(SocialPost).update({ id, status: 'scheduled' }, { status: 'cancelled' });
    if (!r.affected) throw new ConflictException({ code: 'NOT_SCHEDULED', message: 'Only a scheduled post can be cancelled.' });
    await this.audit.log({ userId: auth.user.id, action: 'marketing.unscheduled', objectKey: 'property', recordId: post.propertyId, after: { setId: post.setId, network: post.network }, meta });
    return (await this.present([{ ...post, status: 'cancelled' }]))[0];
  }

  /** A failed post is tried again now. */
  async retry(auth: AuthState, id: string, meta: RequestMeta) {
    const post = await this.own(auth, id);
    const r = await this.db.getRepository(SocialPost).update({ id, status: 'failed' }, { status: 'scheduled', scheduledAt: new Date(), error: null });
    if (!r.affected) throw new ConflictException({ code: 'NOT_FAILED', message: 'Only a failed post can be tried again.' });
    await this.audit.log({ userId: auth.user.id, action: 'marketing.retried', objectKey: 'property', recordId: post.propertyId, after: { setId: post.setId, network: post.network }, meta });
    this.kick();
    return (await this.present([{ ...post, status: 'scheduled', error: null }]))[0];
  }

  private async present(rows: SocialPost[]): Promise<SocialPostView[]> {
    if (!rows.length) return [];
    const assets = await this.db.getRepository(MarketingAsset).find({ where: { setId: In([...new Set(rows.map((r) => r.setId))]), position: 1 } });
    const bySet = new Map(assets.map((a) => [a.setId, a]));
    const props = await this.db.getRepository(Property).find({ where: { id: In([...new Set(rows.map((r) => r.propertyId))]) }, select: { id: true, reference: true } });
    const refs = new Map(props.map((p) => [p.id, p.reference]));
    const userIds = [...new Set(rows.map((r) => r.createdById).filter((x): x is string => !!x))];
    const users = userIds.length ? await this.db.getRepository(User).find({ where: { id: In(userIds) }, select: { id: true, firstName: true, lastName: true } }) : [];
    const names = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
    return rows.map((r) => ({
      id: r.id,
      setId: r.setId,
      propertyId: r.propertyId,
      propertyReference: refs.get(r.propertyId) ?? '',
      title: bySet.get(r.setId)?.title ?? '',
      format: bySet.get(r.setId)?.format ?? '',
      network: r.network,
      caption: r.caption,
      scheduledAt: r.scheduledAt.toISOString(),
      status: r.status,
      permalink: r.permalink,
      error: r.error,
      publishedAt: r.publishedAt?.toISOString() ?? null,
      createdByName: r.createdById ? (names.get(r.createdById) ?? '') : '',
      createdAt: r.createdAt.toISOString(),
    }));
  }

  // ---------- the publishing ----------

  async processDue() {
    const repo = this.db.getRepository(SocialPost);
    // Left half done by a stop: it may have gone out, so a person checks the page and tries again.
    await repo.update(
      { status: 'publishing', updatedAt: LessThan(new Date(Date.now() - STUCK_MINUTES * 60_000)) },
      { status: 'failed', error: 'Stopped while publishing. Check the page before trying again, it may already be there.' },
    );
    const due = await repo.find({ where: { status: 'scheduled', scheduledAt: LessThanOrEqual(new Date()) }, order: { scheduledAt: 'ASC' }, take: 20 });
    for (const post of due) {
      // Taken by one run only.
      const taken = await repo.update({ id: post.id, status: 'scheduled' }, { status: 'publishing' });
      if (!taken.affected) continue;
      await this.send(post);
    }
  }

  private async send(post: SocialPost) {
    const repo = this.db.getRepository(SocialPost);
    try {
      const client = await this.client();
      if (!client) throw new Error('Instagram and Facebook are switched off in Settings, Agency integrations.');
      const slides = await this.db.getRepository(MarketingAsset).find({ where: { setId: post.setId }, order: { position: 'ASC' } });
      if (!slides.length) throw new Error('The picture was deleted from the marketing library.');
      if (slides.some((s) => s.status !== 'ready')) throw new Error('The picture is no longer approved.');
      if (slides.some((s) => s.mimeType !== 'image/jpeg')) throw new Error('Only pictures can be published.');
      const input = { imageUrls: slides.map((s) => this.mediaUrl(s.id)), caption: post.caption, story: slides[0].format === 'story' };
      const done = post.network === 'instagram' ? await client.publishInstagram(input) : await client.publishFacebook(input);
      await repo.update({ id: post.id }, { status: 'published', externalId: done.id.slice(0, 200), permalink: done.permalink?.startsWith('https://') ? done.permalink.slice(0, 1000) : null, publishedAt: new Date(), error: null });
      await this.audit.log({ userId: post.createdById, action: 'marketing.posted', objectKey: 'property', recordId: post.propertyId, after: { setId: post.setId, network: post.network, id: done.id } });
    } catch (e) {
      const message = (e as Error).message.slice(0, 1000);
      await repo.update({ id: post.id }, { status: 'failed', error: message });
      const ref = (await this.db.getRepository(Property).findOneBy({ id: post.propertyId }))?.reference ?? '';
      await this.notifications.notify([post.createdById], {
        type: 'marketing',
        title: { en: `${SOCIAL_NETWORK_NAMES[post.network]} post for ${ref} failed`, es: `Falló la publicación en ${SOCIAL_NETWORK_NAMES[post.network]} de ${ref}` },
        body: { en: message, es: message },
        objectKey: 'property',
        recordId: post.propertyId,
      });
    }
  }
}
