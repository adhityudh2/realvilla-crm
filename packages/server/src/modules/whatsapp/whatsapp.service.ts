import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { WhatsappAlertResult, WhatsappPurpose, municipalityName, websitePath } from '@realvilla/shared';
import { createHmac } from 'node:crypto';
import { Between, DataSource, Not } from 'typeorm';
import { safeEqual } from '../../common/crypto';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { env, websiteBase } from '../../config/env';
import { Buyer, CalendarEvent, Owner, Property, WhatsappMessage } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { PropertiesService } from '../properties/properties.service';
import { SettingsService } from '../settings/settings.service';

const GRAPH = 'https://graph.facebook.com/v21.0';
/** Replies that stop automatic WhatsApp messages. */
const STOP_WORDS = ['stop', 'baja', 'parar', 'unsubscribe', 'darse de baja', 'no más mensajes', 'no mas mensajes'];

type Config = { phoneNumberId: string; accessToken: string; appSecret: string; language: string; reminderTemplate: string; reminderHours: number; listingTemplate: string };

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
    if (!cfg?.listingTemplate) throw new BadRequestException({ code: 'INTEGRATION_OFF', message: 'New listing alerts are not set up in Settings, Integrations, WhatsApp Business.' });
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

  /** Delivery updates and replies. The body must be signed with the app secret. */
  async webhook(raw: Buffer | undefined, signature: string | undefined, body: unknown): Promise<void> {
    const cfg = await this.config();
    if (!cfg?.appSecret || !raw) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    const expected = `sha256=${createHmac('sha256', cfg.appSecret).update(raw).digest('hex')}`;
    if (!signature || !safeEqual(signature, expected)) throw new UnauthorizedException({ code: 'BAD_SIGNATURE', message: 'Bad signature.' });
    type Value = {
      statuses?: { id: string; status: string; errors?: { title?: string; message?: string }[] }[];
      messages?: { from: string; type: string; text?: { body?: string }; button?: { text?: string }; interactive?: unknown }[];
    };
    const entries = ((body as { entry?: { changes?: { value?: Value }[] }[] })?.entry ?? []).flatMap((e) => e.changes ?? []).map((c) => c.value ?? {});
    const repo = this.db.getRepository(WhatsappMessage);
    for (const v of entries) {
      for (const s of v.statuses ?? []) {
        if (!['sent', 'delivered', 'read', 'failed'].includes(s.status)) continue;
        const err = s.errors?.map((e) => e.message ?? e.title).filter(Boolean).join('; ') || null;
        await repo.update({ externalId: s.id }, { status: s.status, ...(err ? { error: err.slice(0, 1000) } : {}) });
      }
      for (const m of v.messages ?? []) await this.inbound(m.from, (m.text?.body ?? m.button?.text ?? `[${m.type}]`).slice(0, 2000));
    }
  }

  /** A reply goes on the timeline of whoever has that number; "STOP" or "BAJA" ends automatic messages. */
  private async inbound(from: string, text: string) {
    const number = `+${String(from).replace(/\D/g, '')}`;
    const stop = STOP_WORDS.includes(text.trim().toLowerCase().replace(/[.!¡]/g, ''));
    for (const [objectKey, entity] of [
      ['buyer', Buyer],
      ['owner', Owner],
    ] as const) {
      const repo = this.db.getRepository<Buyer | Owner>(entity);
      const rows = await repo.find({ where: [{ whatsappNormalized: number }, { phoneNormalized: number }], take: 5 });
      for (const r of rows) {
        await this.contacts.addActivity(this.db.manager, objectKey, r.id, 'whatsapp', null, `WhatsApp reply: ${text}`, { inbound: true });
        if (stop && !r.whatsappOptOutAt) {
          await repo.update({ id: r.id }, { whatsappOptOutAt: new Date() });
          await this.contacts.addActivity(this.db.manager, objectKey, r.id, 'note', null, 'Asked on WhatsApp to get no more automatic WhatsApp messages.', { whatsappOptOut: true });
        }
      }
    }
  }
}
