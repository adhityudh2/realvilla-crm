import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  WHATSAPP_WINDOW_HOURS,
  WhatsappAlertResult,
  WhatsappChatKind,
  WhatsappChatMessageView,
  WhatsappConversationView,
  WhatsappPurpose,
  WhatsappThreadView,
  municipalityName,
  scopeOf,
  websitePath,
} from '@realvilla/shared';
import { createHmac } from 'node:crypto';
import { Between, DataSource, IsNull, Not } from 'typeorm';
import { safeEqual } from '../../common/crypto';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { env, websiteBase } from '../../config/env';
import { Buyer, CalendarEvent, Owner, Property, WhatsappChatMessage, WhatsappMessage } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { LeadsService } from '../leads/leads.service';
import { MediaService } from '../media/media.controller';
import { NotificationsService } from '../notifications/notifications.service';
import { PropertiesService } from '../properties/properties.service';
import { SettingsService } from '../settings/settings.service';

const GRAPH = 'https://graph.facebook.com/v21.0';
/** Replies that stop automatic WhatsApp messages. */
const STOP_WORDS = ['stop', 'baja', 'parar', 'unsubscribe', 'darse de baja', 'no más mensajes', 'no mas mensajes'];

type Config = { phoneNumberId: string; accessToken: string; appSecret: string; language: string; reminderTemplate: string; reminderHours: number; listingTemplate: string; followUpTemplate: string };

/** Digits only, as WhatsApp wants them. */
const waNumber = (c: Pick<Buyer, 'whatsappNormalized' | 'phoneNormalized'>): string | null => {
  const n = (c.whatsappNormalized || c.phoneNormalized || '').replace(/\D/g, '');
  return n.length >= 8 ? n : null;
};

/**
 * WhatsApp Business Cloud API (brief: "WhatsApp Business API: automatic messages, viewing reminders, new
 * listing alerts"). Messages outside a conversation must use templates Meta has approved, so the CRM only
 * fills in their parameters.
 */
@Injectable()
export class WhatsappService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('WhatsApp');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly integrations: IntegrationsService,
    private readonly contacts: ContactsService,
    private readonly properties: PropertiesService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly leads: LeadsService,
    private readonly media: MediaService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    if (env.NODE_ENV === 'test' || !env.BACKGROUND_JOBS) return;
    this.timer = setInterval(() => void this.sendViewingReminders().catch((e) => this.log.warn(`Reminders failed: ${(e as Error).message}`)), 10 * 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async config(): Promise<Config | null> {
    const a = await this.integrations.active('whatsapp');
    if (!a) return null;
    const hours = Number(String(a.config.reminderHours ?? '').trim() || 24);
    return {
      phoneNumberId: String(a.config.phoneNumberId),
      accessToken: a.secrets.accessToken,
      appSecret: a.secrets.appSecret,
      language: String(a.config.templateLanguage || 'es'),
      reminderTemplate: String(a.config.viewingReminderTemplate ?? '').trim(),
      reminderHours: Number.isFinite(hours) && hours > 0 && hours <= 72 ? hours : 24,
      listingTemplate: String(a.config.newListingTemplate ?? '').trim(),
      followUpTemplate: String(a.config.followUpTemplate ?? '').trim(),
    };
  }

  /** Sends one approved template. Returns the message ID WhatsApp gives. */
  private async sendTemplate(cfg: Config, to: string, template: string, params: string[]): Promise<string> {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(cfg.phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: template,
          language: { code: cfg.language },
          components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: text.slice(0, 900) || '-' })) }],
        },
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
    if (!res.ok || !data.messages?.[0]?.id) throw new Error(data.error?.message ?? `WhatsApp answered ${res.status}`);
    return data.messages[0].id;
  }

  /**
   * One message per purpose, subject and person, ever: the row is written first, so a second run (or a
   * second click) finds it and sends nothing.
   */
  private async deliver(
    cfg: Config,
    purpose: WhatsappPurpose,
    relatedId: string,
    who: { objectKey: 'buyer' | 'owner'; id: string },
    to: string,
    template: string,
    params: string[],
    userId: string | null,
    timelineText: string,
  ): Promise<'sent' | 'already_sent' | 'failed'> {
    const repo = this.db.getRepository(WhatsappMessage);
    const inserted = await repo
      .createQueryBuilder()
      .insert()
      .values({ purpose, relatedId, objectKey: who.objectKey, recordId: who.id, to, template, status: 'sending', sentById: userId })
      .orIgnore()
      .returning(['id'])
      .execute();
    const id = (inserted.raw as { id: string }[])[0]?.id;
    if (!id) return 'already_sent';
    try {
      const wamid = await this.sendTemplate(cfg, to, template, params);
      await repo.update({ id }, { status: 'sent', externalId: wamid });
      await this.contacts.addActivity(this.db.manager, who.objectKey, who.id, 'whatsapp', userId, timelineText, { whatsappMessageId: id, purpose, relatedId });
      // The conversation shows it too, so the inbox has the whole exchange.
      await this.chat().insert({ number: to, direction: 'out', kind: 'template', body: timelineText, externalId: wamid, status: 'sent', objectKey: who.objectKey, recordId: who.id, sentById: userId, at: new Date() });
      return 'sent';
    } catch (e) {
      const msg = (e as Error).message.slice(0, 1000);
      await repo.update({ id }, { status: 'failed', error: msg });
      await this.integrations.markRun('whatsapp', msg);
      return 'failed';
    }
  }

  private when(d: Date, lang: string, timeZone: string): string {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone }).format(d);
  }

  /** Reminds each buyer of a viewing coming up within the hours set. Runs every 10 minutes. */
  async sendViewingReminders(now = new Date()): Promise<number> {
    const cfg = await this.config();
    if (!cfg?.reminderTemplate) return 0;
    const agency = await this.settings.getAgency();
    const events = await this.db.getRepository(CalendarEvent).find({
      where: { type: 'viewing', status: Not('cancelled'), startAt: Between(now, new Date(now.getTime() + cfg.reminderHours * 3600_000)) },
    });
    let sent = 0;
    for (const ev of events) {
      if (ev.status !== 'scheduled' || !ev.buyerIds.length) continue;
      const property = ev.propertyId ? await this.db.getRepository(Property).findOneBy({ id: ev.propertyId }) : null;
      const place = ev.location || [property?.streetAddress, municipalityName(property?.municipality)].filter(Boolean).join(', ') || property?.reference || '';
      for (const buyerId of ev.buyerIds) {
        const b = await this.db.getRepository(Buyer).findOneBy({ id: buyerId });
        // A service message about an appointment they made: needs the privacy policy accepted and no opt-out.
        if (!b || !b.privacyAcceptedAt || b.whatsappOptOutAt) continue;
        const to = waNumber(b);
        if (!to) continue;
        const lang = b.preferredLanguage === 'en' ? 'en' : 'es';
        const r = await this.deliver(cfg, 'viewing_reminder', ev.id, { objectKey: 'buyer', id: b.id }, to, cfg.reminderTemplate, [b.firstName, this.when(ev.startAt, lang, agency.timeZone), place], null, 'Viewing reminder sent by WhatsApp');
        if (r === 'sent') sent++;
      }
    }
    if (sent) await this.integrations.markRun('whatsapp', null);
    return sent;
  }

  /** An agent sends a new listing to buyers they chose (from the property's matches). Needs marketing consent. */
  async sendListingAlerts(auth: AuthState, propertyId: string, buyerIds: string[], meta: RequestMeta): Promise<WhatsappAlertResult[]> {
    const cfg = await this.config();
    if (!cfg?.listingTemplate) throw new BadRequestException({ code: 'INTEGRATION_OFF', message: 'New listing alerts are not set up in Settings, Agency integrations, WhatsApp Business.' });
    const p = (await this.properties.get(auth, propertyId)) as unknown as Record<string, unknown>;
    const price = typeof p.price === 'number' ? new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean }).format(p.price) : '';
    const out: WhatsappAlertResult[] = [];
    for (const id of [...new Set(buyerIds)]) {
      try {
        await this.contacts.get('buyer', auth, id);
      } catch {
        out.push({ buyerId: id, name: '', result: 'no_access' });
        continue;
      }
      const row = await this.db.getRepository(Buyer).findOneByOrFail({ id });
      const name = `${row.firstName} ${row.lastName}`.trim();
      if (row.marketingConsent !== true) {
        out.push({ buyerId: id, name, result: 'no_consent' });
        continue;
      }
      if (row.whatsappOptOutAt) {
        out.push({ buyerId: id, name, result: 'opted_out' });
        continue;
      }
      const to = waNumber(row);
      if (!to) {
        out.push({ buyerId: id, name, result: 'no_number' });
        continue;
      }
      const lang = row.preferredLanguage === 'en' ? 'en' : 'es';
      const title = String((lang === 'en' ? p.titleEn || p.titleEs : p.titleEs || p.titleEn) || p.reference);
      // A template parameter can't be empty, so without a site for this environment the home page stands in.
      const site = websiteBase();
      const link = site && p.websiteState === 'published' ? `${site}${websitePath(String(p.reference), lang)}` : (site ?? env.WEBSITE_URL);
      const r = await this.deliver(cfg, 'new_listing', propertyId, { objectKey: 'buyer', id }, to, cfg.listingTemplate, [row.firstName, title, price, link], auth.user.id, `New listing ${p.reference} sent by WhatsApp`);
      out.push({ buyerId: id, name, result: r });
    }
    const sent = out.filter((x) => x.result === 'sent').length;
    if (sent) await this.integrations.markRun('whatsapp', null);
    await this.audit.log({ userId: auth.user.id, action: 'property.whatsapp_alert', objectKey: 'property', recordId: propertyId, summary: `${p.reference}: ${sent} of ${out.length} sent`, meta });
    return out;
  }

  /** Meta's check when the webhook address is saved in the app settings. */
  async verify(mode: string | undefined, token: string | undefined, challenge: string | undefined): Promise<string> {
    const verifyToken = (await this.integrations.secrets('whatsapp')).verifyToken;
    if (mode !== 'subscribe' || !verifyToken || !token || !safeEqual(token, verifyToken) || !challenge) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    return challenge.slice(0, 200);
  }

  /** Delivery updates and messages that come in. The body must be signed with the app secret. */
  async webhook(raw: Buffer | undefined, signature: string | undefined, body: unknown): Promise<void> {
    const cfg = await this.config();
    if (!cfg?.appSecret || !raw) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    const expected = `sha256=${createHmac('sha256', cfg.appSecret).update(raw).digest('hex')}`;
    if (!signature || !safeEqual(signature, expected)) throw new UnauthorizedException({ code: 'BAD_SIGNATURE', message: 'Bad signature.' });
    const entries = ((body as { entry?: { changes?: { value?: WebhookValue }[] }[] })?.entry ?? []).flatMap((e) => e.changes ?? []).map((c) => c.value ?? {});
    const repo = this.db.getRepository(WhatsappMessage);
    for (const v of entries) {
      for (const s of v.statuses ?? []) {
        if (!['sent', 'delivered', 'read', 'failed'].includes(s.status)) continue;
        const err = s.errors?.map((e) => e.message ?? e.title).filter(Boolean).join('; ') || null;
        const set = { status: s.status, ...(err ? { error: err.slice(0, 1000) } : {}) };
        await repo.update({ externalId: s.id }, set);
        await this.chat().update({ externalId: s.id, direction: 'out' }, set);
      }
      const names = new Map((v.contacts ?? []).map((c) => [String(c.wa_id ?? ''), c.profile?.name ?? null] as const));
      for (const m of v.messages ?? []) await this.inbound(cfg, m, names.get(String(m.from)) ?? null);
    }
  }

  private chat() {
    return this.db.getRepository(WhatsappChatMessage);
  }

  /** Buyers and owners with this number (digits only). */
  private async contactsFor(number: string) {
    const plus = `+${number}`;
    const out: { objectKey: 'buyer' | 'owner'; row: Buyer | Owner }[] = [];
    for (const [objectKey, entity] of [
      ['buyer', Buyer],
      ['owner', Owner],
    ] as const) {
      const rows = await this.db.getRepository<Buyer | Owner>(entity).find({ where: [{ whatsappNormalized: plus }, { phoneNormalized: plus }], order: { updatedAt: 'DESC' }, take: 5 });
      for (const row of rows) out.push({ objectKey, row });
    }
    return out;
  }

  /**
   * A message someone sent. It is kept in the conversation (with its photo, voice note or file), goes on the
   * timeline of whoever has that number, and a number nobody has becomes a new lead. "STOP" or "BAJA" ends
   * automatic messages.
   */
  private async inbound(cfg: Config, m: WebhookMessage, profileName: string | null) {
    const number = String(m.from ?? '').replace(/\D/g, '');
    if (number.length < 6) return;
    if (m.id && (await this.chat().exist({ where: { externalId: m.id } }))) return;
    const { kind, body, media } = readMessage(m);
    const at = m.timestamp && Number(m.timestamp) > 0 ? new Date(Number(m.timestamp) * 1000) : new Date();

    let people = await this.contactsFor(number);
    if (!people.length) {
      const lead = await this.leads.whatsappLead(number, profileName);
      const row = await this.db.getRepository(Buyer).findOneByOrFail({ id: lead.id });
      people = [{ objectKey: 'buyer', row }];
    }
    const main = people[0]!;
    // Someone already waiting for an answer gets no second notice for every message.
    const waiting = await this.chat().exist({ where: { number, direction: 'in', readAt: IsNull() } });

    let file: { id: string; mimeType: string; fileName: string } | null = null;
    if (media) {
      try {
        file = await this.download(cfg, media.id, media.mimeType, media.fileName ?? `${kind}`);
      } catch (e) {
        this.log.warn(`WhatsApp file could not be kept: ${(e as Error).message}`);
      }
    }
    try {
      await this.chat().insert({
        number,
        direction: 'in',
        kind,
        body,
        mediaFileId: file?.id ?? null,
        mimeType: file?.mimeType ?? media?.mimeType ?? null,
        fileName: file?.fileName ?? media?.fileName ?? null,
        externalId: m.id ?? null,
        status: 'received',
        objectKey: main.objectKey,
        recordId: main.row.id,
        profileName,
        at,
      });
    } catch (e) {
      // WhatsApp sent the same message twice at the same moment.
      if ((e as { code?: string }).code === '23505') return;
      throw e;
    }

    const stop = kind === 'text' && STOP_WORDS.includes(body.trim().toLowerCase().replace(/[.!¡]/g, ''));
    const shown = body || `[${kind}]`;
    for (const { objectKey, row } of people) {
      await this.contacts.addActivity(this.db.manager, objectKey, row.id, 'whatsapp', null, `WhatsApp: ${shown}`.slice(0, 2000), { inbound: true });
      if (stop && !row.whatsappOptOutAt) {
        await this.db.getRepository<Buyer | Owner>(objectKey === 'buyer' ? Buyer : Owner).update({ id: row.id }, { whatsappOptOutAt: new Date() });
        await this.contacts.addActivity(this.db.manager, objectKey, row.id, 'note', null, 'Asked on WhatsApp to get no more automatic WhatsApp messages.', { whatsappOptOut: true });
      }
    }
    if (!waiting) {
      const who = main.row.responsibleUserId ? [main.row.responsibleUserId] : await this.notifications.managers();
      const name = `${main.row.firstName} ${main.row.lastName}`.trim() || `+${number}`;
      await this.notifications.notify(who, {
        type: 'whatsapp_message',
        title: { en: `WhatsApp from ${name}`, es: `WhatsApp de ${name}` },
        body: shown.slice(0, 200),
        objectKey: main.objectKey,
        recordId: main.row.id,
      });
    }
  }

  /** Fetches a photo, voice note, video or file from WhatsApp and keeps it, since WhatsApp deletes it after some days. */
  private async download(cfg: Config, mediaId: string, mimeType: string, fileName: string) {
    const meta = await fetch(`${GRAPH}/${encodeURIComponent(mediaId)}`, { headers: { Authorization: `Bearer ${cfg.accessToken}` } });
    const info = (await meta.json().catch(() => ({}))) as { url?: string; mime_type?: string; file_size?: number };
    if (!meta.ok || !info.url) throw new Error(`WhatsApp answered ${meta.status} for the file`);
    if (info.file_size && info.file_size > 25 * 1024 * 1024) throw new Error('The file is larger than 25 MB');
    const res = await fetch(info.url, { headers: { Authorization: `Bearer ${cfg.accessToken}` } });
    if (!res.ok) throw new Error(`WhatsApp answered ${res.status} for the file`);
    const buffer = Buffer.from(await res.arrayBuffer());
    const saved = await this.media.saveChatFile(buffer, info.mime_type || mimeType || 'application/octet-stream', fileName);
    return { id: saved.id, mimeType: saved.mimeType, fileName: saved.fileName };
  }

  // ---------- inbox ----------

  /** SQL that keeps the conversations of clients the user may read. Conversations with no client only for those who see every buyer. */
  private scopeSql(auth: AuthState) {
    const parts: string[] = [];
    for (const object of ['buyer', 'owner'] as const) {
      const scope = scopeOf(auth.access, object, 'view');
      if (scope === 'none') continue;
      const table = object === 'buyer' ? 'buyer' : 'owner';
      if (scope === 'all') {
        parts.push(`(m.object_key = '${object}')`);
        continue;
      }
      const advisor = object === 'buyer' && scope !== 'own' ? ' OR c.advisor_user_id = :me' : '';
      const shared = scope !== 'own' ? ` OR EXISTS (SELECT 1 FROM record_share s WHERE s.object_key = '${object}' AND s.record_id = c.id AND s.user_id = :me)` : '';
      parts.push(`(m.object_key = '${object}' AND EXISTS (SELECT 1 FROM "${table}" c WHERE c.id = m.record_id AND (c.responsible_user_id = :me${advisor}${shared})))`);
    }
    if (scopeOf(auth.access, 'buyer', 'view') === 'all') parts.push('(m.record_id IS NULL)');
    return parts.length ? `(${parts.join(' OR ')})` : 'false';
  }

  /** The conversations the user may read, newest first. */
  async conversations(auth: AuthState, q: { q?: string; unread?: boolean }): Promise<WhatsappConversationView[]> {
    const params: Record<string, unknown> = { me: auth.user.id };
    let filter = '';
    if (q.q?.trim()) {
      const term = q.q.trim().toLowerCase();
      const digits = term.replace(/\D/g, '');
      params.term = `%${term}%`;
      params.digits = `%${digits}%`;
      filter = ` AND (LOWER(COALESCE(last.profile_name, '')) LIKE :term OR LOWER(COALESCE(b.first_name || ' ' || b.last_name, o.first_name || ' ' || o.last_name, '')) LIKE :term${digits.length >= 3 ? ' OR last.number LIKE :digits' : ''})`;
    }
    const rows: any[] = await this.db
      .createQueryBuilder()
      .select('last.*')
      .addSelect(`(SELECT COUNT(*) FROM whatsapp_chat_message u WHERE u.number = last.number AND u.direction = 'in' AND u.read_at IS NULL)`, 'unread')
      .addSelect(`(SELECT MAX(i.at) FROM whatsapp_chat_message i WHERE i.number = last.number AND i.direction = 'in')`, 'last_in')
      .addSelect(`(SELECT p.profile_name FROM whatsapp_chat_message p WHERE p.number = last.number AND p.profile_name IS NOT NULL ORDER BY p.at DESC LIMIT 1)`, 'known_name')
      .addSelect(`COALESCE(b.first_name || ' ' || b.last_name, o.first_name || ' ' || o.last_name)`, 'contact_name')
      .addSelect('COALESCE(b.responsible_user_id, o.responsible_user_id)', 'contact_agent')
      .from((sub) => {
        const s = sub
          .select('DISTINCT ON (m.number) m.*')
          .from(WhatsappChatMessage, 'm')
          .where(this.scopeSql(auth), { me: auth.user.id })
          .orderBy('m.number')
          .addOrderBy('m.at', 'DESC');
        return s;
      }, 'last')
      .leftJoin(Buyer, 'b', `last.object_key = 'buyer' AND b.id = last.record_id`)
      .leftJoin(Owner, 'o', `last.object_key = 'owner' AND o.id = last.record_id`)
      .where(`true${filter}`)
      .setParameters(params)
      .orderBy('last.at', 'DESC')
      .limit(300)
      .getRawMany();
    const out = rows.map((r) => this.conversationView(r));
    return q.unread ? out.filter((c) => c.unread > 0) : out;
  }

  private conversationView(r: any): WhatsappConversationView {
    const lastIn = r.last_in ? new Date(r.last_in) : null;
    const until = lastIn ? new Date(lastIn.getTime() + WHATSAPP_WINDOW_HOURS * 3600_000) : null;
    return {
      number: r.number,
      profileName: r.known_name ?? r.profile_name ?? null,
      contact: r.object_key && r.record_id && r.contact_name ? { objectKey: r.object_key, id: r.record_id, name: String(r.contact_name).trim(), responsibleUserId: r.contact_agent ?? null } : null,
      lastMessage: { direction: r.direction, kind: r.kind, body: String(r.body ?? '').slice(0, 160), at: new Date(r.at).toISOString() },
      unread: Number(r.unread ?? 0),
      replyUntil: until && until.getTime() > Date.now() ? until.toISOString() : null,
    };
  }

  /** One conversation, if the user may read it; the messages that came in count as read once opened. */
  private async openConversation(auth: AuthState, number: string, action: 'view' | 'edit') {
    const digits = number.replace(/\D/g, '');
    const list = await this.conversations(auth, {});
    const conv = list.find((c) => c.number === digits);
    if (!conv) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Conversation not found.' });
    if (action === 'edit') {
      if (conv.contact) await this.contacts.authorize(conv.contact.objectKey, auth, conv.contact.id, 'edit');
      else if (scopeOf(auth.access, 'buyer', 'edit') !== 'all') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot answer this conversation.' });
    }
    return conv;
  }

  async thread(auth: AuthState, number: string): Promise<WhatsappThreadView> {
    const conv = await this.openConversation(auth, number, 'view');
    await this.chat().update({ number: conv.number, direction: 'in', readAt: IsNull() }, { readAt: new Date() });
    const rows = await this.chat().find({ where: { number: conv.number }, order: { at: 'DESC' }, take: 500 });
    const cfg = await this.config();
    return {
      conversation: { ...conv, unread: 0 },
      messages: rows.reverse().map((m) => this.messageView(m)),
      canFollowUp: !!cfg?.followUpTemplate,
    };
  }

  private messageView(m: WhatsappChatMessage): WhatsappChatMessageView {
    return {
      id: m.id,
      direction: m.direction,
      kind: m.kind,
      body: m.body,
      hasFile: !!m.mediaFileId,
      mimeType: m.mimeType,
      fileName: m.fileName,
      status: m.status,
      error: m.error,
      sentById: m.sentById,
      at: m.at.toISOString(),
    };
  }

  /** How many conversations wait for an answer, for the menu. */
  async unreadCount(auth: AuthState): Promise<number> {
    const r = await this.db
      .createQueryBuilder()
      .select('COUNT(DISTINCT m.number)', 'n')
      .from(WhatsappChatMessage, 'm')
      .where(`m.direction = 'in' AND m.read_at IS NULL AND ${this.scopeSql(auth)}`, { me: auth.user.id })
      .getRawOne<{ n: string }>();
    return Number(r?.n ?? 0);
  }

  private async sendPayload(cfg: Config, payload: Record<string, unknown>): Promise<string> {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(cfg.phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
    });
    const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
    if (!res.ok || !data.messages?.[0]?.id) throw new BadRequestException({ code: 'WHATSAPP_FAILED', message: data.error?.message ?? `WhatsApp answered ${res.status}` });
    return data.messages[0].id;
  }

  private async keepSent(auth: AuthState, conv: WhatsappConversationView, kind: WhatsappChatKind, body: string, wamid: string, meta: RequestMeta) {
    const row = await this.chat().save(
      this.chat().create({
        number: conv.number,
        direction: 'out',
        kind,
        body,
        externalId: wamid,
        status: 'sent',
        objectKey: conv.contact?.objectKey ?? null,
        recordId: conv.contact?.id ?? null,
        sentById: auth.user.id,
        at: new Date(),
      }),
    );
    if (conv.contact) await this.contacts.addActivity(this.db.manager, conv.contact.objectKey, conv.contact.id, 'whatsapp', auth.user.id, `WhatsApp sent: ${body}`.slice(0, 2000), { outbound: true, chatMessageId: row.id });
    await this.audit.log({ userId: auth.user.id, action: 'whatsapp.reply', objectKey: conv.contact?.objectKey ?? null, recordId: conv.contact?.id ?? null, summary: `To +${conv.number}`, meta });
    return this.messageView(row);
  }

  /** A free reply, allowed by WhatsApp only within 24 hours of the person's last message. */
  async reply(auth: AuthState, number: string, text: string, meta: RequestMeta): Promise<WhatsappChatMessageView> {
    const cfg = await this.config();
    if (!cfg) throw new BadRequestException({ code: 'INTEGRATION_OFF', message: 'WhatsApp Business is not switched on in Settings, Agency integrations.' });
    const conv = await this.openConversation(auth, number, 'edit');
    if (!conv.replyUntil) {
      throw new BadRequestException({ code: 'WHATSAPP_WINDOW_CLOSED', message: 'More than 24 hours have passed since their last message, so WhatsApp only allows an approved template.' });
    }
    const body = text.trim();
    const wamid = await this.sendPayload(cfg, { to: conv.number, type: 'text', text: { body, preview_url: true } });
    return this.keepSent(auth, conv, 'text', body, wamid, meta);
  }

  /** After 24 hours of silence, the approved template set in Settings opens the conversation again. */
  async followUp(auth: AuthState, number: string, meta: RequestMeta): Promise<WhatsappChatMessageView> {
    const cfg = await this.config();
    if (!cfg?.followUpTemplate) throw new BadRequestException({ code: 'INTEGRATION_OFF', message: 'No template to write again is set in Settings, Agency integrations, WhatsApp Business.' });
    const conv = await this.openConversation(auth, number, 'edit');
    const people = await this.contactsFor(conv.number);
    if (people.some((p) => p.row.whatsappOptOutAt)) throw new BadRequestException({ code: 'OPTED_OUT', message: 'This person asked for no more WhatsApp messages from the agency.' });
    const name = (conv.contact?.name ?? conv.profileName ?? '').split(' ')[0] || '-';
    const wamid = await this.sendPayload(cfg, {
      to: conv.number,
      type: 'template',
      template: { name: cfg.followUpTemplate, language: { code: cfg.language }, components: [{ type: 'body', parameters: [{ type: 'text', text: name }] }] },
    });
    return this.keepSent(auth, conv, 'template', `Template ${cfg.followUpTemplate}`, wamid, meta);
  }

  /** A photo, voice note, video or file from a conversation the user may read. */
  async file(auth: AuthState, messageId: string) {
    const m = await this.chat().findOne({ where: { id: messageId } });
    if (!m?.mediaFileId) throw new NotFoundException({ code: 'NOT_FOUND', message: 'File not found.' });
    await this.openConversation(auth, m.number, 'view');
    const f = await this.media.find(m.mediaFileId);
    return { file: f, data: await this.media.read(f) };
  }
}

type WebhookMedia = { id?: string; mime_type?: string; caption?: string; filename?: string };
type WebhookMessage = {
  id?: string;
  from: string;
  timestamp?: string;
  type: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: WebhookMedia;
  audio?: WebhookMedia;
  voice?: WebhookMedia;
  video?: WebhookMedia;
  document?: WebhookMedia;
  sticker?: WebhookMedia;
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[];
  reaction?: { emoji?: string };
};
type WebhookValue = {
  statuses?: { id: string; status: string; errors?: { title?: string; message?: string }[] }[];
  messages?: WebhookMessage[];
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
};

/** What a message says, in the CRM's terms: its kind, its text and the file it carries. */
function readMessage(m: WebhookMessage): { kind: WhatsappChatKind; body: string; media: { id: string; mimeType: string; fileName: string | null } | null } {
  const mediaOf = (x: WebhookMedia | undefined, fallbackMime: string) => (x?.id ? { id: x.id, mimeType: x.mime_type || fallbackMime, fileName: x.filename ?? null } : null);
  const clip = (t: string | undefined) => (t ?? '').slice(0, 4000);
  switch (m.type) {
    case 'text':
      return { kind: 'text', body: clip(m.text?.body), media: null };
    case 'button':
      return { kind: 'text', body: clip(m.button?.text), media: null };
    case 'interactive':
      return { kind: 'text', body: clip(m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title), media: null };
    case 'image':
      return { kind: 'image', body: clip(m.image?.caption), media: mediaOf(m.image, 'image/jpeg') };
    case 'audio':
    case 'voice':
      return { kind: 'audio', body: '', media: mediaOf(m.audio ?? m.voice, 'audio/ogg') };
    case 'video':
      return { kind: 'video', body: clip(m.video?.caption), media: mediaOf(m.video, 'video/mp4') };
    case 'document':
      return { kind: 'document', body: clip(m.document?.caption ?? m.document?.filename), media: mediaOf(m.document, 'application/octet-stream') };
    case 'sticker':
      return { kind: 'sticker', body: '', media: mediaOf(m.sticker, 'image/webp') };
    case 'location': {
      const l = m.location ?? {};
      const where = [l.name, l.address].filter(Boolean).join(', ');
      const map = typeof l.latitude === 'number' && typeof l.longitude === 'number' ? `https://maps.google.com/?q=${l.latitude},${l.longitude}` : '';
      return { kind: 'location', body: [where, map].filter(Boolean).join('\n'), media: null };
    }
    case 'contacts':
      return { kind: 'contacts', body: (m.contacts ?? []).map((c) => [c.name?.formatted_name, ...(c.phones ?? []).map((p) => p.phone)].filter(Boolean).join(' ')).join('\n'), media: null };
    case 'reaction':
      return { kind: 'reaction', body: m.reaction?.emoji ?? '', media: null };
    default:
      return { kind: 'other', body: '', media: null };
  }
}
