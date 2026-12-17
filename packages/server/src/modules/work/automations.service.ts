import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { VIEWING_EVENT_TYPE, addDaysYmd, startOfDayInZone, ymdInZone } from '@realvilla/shared';
import { DataSource } from 'typeorm';
import { env } from '../../config/env';
import { Buyer, CalendarEvent, Property, PropertyPriceChange, RecordDocument } from '../../entities';
import { ContactsService } from '../contacts/contacts.service';
import { MatchingService } from '../matching/matching.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { WorkLinksService } from './work-links.service';
import { TasksService } from './tasks.service';

/** Activity that counts as being in touch with a buyer. */
const TOUCH_TYPES = ['call', 'whatsapp', 'email', 'meeting', 'viewing', 'viewing_report', 'matches_sent', 'portal_links_sent'];
const DAY = 86_400_000;

export interface AutomationRun {
  buyerNoContact: number;
  viewingReport: number;
  viewingFeedback: number;
  documentExpiry: number;
  onHoldReturn: number;
  propertyNoViewing: number;
  newListingAlert: number;
}

/**
 * The automatic follow-ups (brief: "Automatic follow-ups"). Each one can be switched off and tuned in
 * Settings > Automations. Every reminder has a key, so running twice never makes it twice.
 * The lead and exclusivity alerts live in LeadsService.
 */
@Injectable()
export class AutomationsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Automations');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly tasks: TasksService,
    private readonly matching: MatchingService,
    private readonly notifications: NotificationsService,
    private readonly contacts: ContactsService,
    private readonly links: WorkLinksService,
    private readonly settings: SettingsService,
  ) {}

  onApplicationBootstrap() {
    if (env.NODE_ENV === 'test' || !env.BACKGROUND_JOBS) return;
    const tick = () => void this.runAll().catch((e) => this.log.warn(`Automations failed: ${(e as Error).message}`));
    this.timer = setInterval(tick, 10 * 60_000);
    this.timer.unref();
    setTimeout(tick, 30_000).unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async runAll(now = new Date()): Promise<AutomationRun> {
    const out: AutomationRun = { buyerNoContact: 0, viewingReport: 0, viewingFeedback: 0, documentExpiry: 0, onHoldReturn: 0, propertyNoViewing: 0, newListingAlert: 0 };
    if (this.running) return out;
    this.running = true;
    try {
      const agency = await this.settings.getAgency();
      const a = agency.automations;
      const tz = agency.timeZone;
      const step = async (key: keyof AutomationRun, enabled: boolean, fn: () => Promise<number>) => {
        if (!enabled) return;
        try {
          out[key] = await fn();
        } catch (e) {
          this.log.warn(`${key} failed: ${(e as Error).message}`);
        }
      };
      await step('buyerNoContact', a.buyerNoContact.enabled, () => this.buyerNoContact(now, tz, a.buyerNoContact.days, a.buyerNoContact.stageDays));
      await step('viewingReport', a.viewingReport.enabled, () => this.viewingReport(now));
      await step('viewingFeedback', a.viewingFeedback.enabled, () => this.viewingFeedback(now, tz, a.viewingFeedback.days));
      await step('documentExpiry', a.documentExpiry.enabled, () => this.documentExpiry(now, tz, a.documentExpiry.days));
      await step('onHoldReturn', a.onHoldReturn.enabled, () => this.onHoldReturn(now, tz));
      await step('propertyNoViewing', a.propertyNoViewing.enabled, () => this.propertyNoViewing(now, a.propertyNoViewing.days));
      await step('newListingAlert', a.newListingAlert.enabled, () => this.newListingAlert(now));
      const made = Object.values(out).reduce((s, n) => s + n, 0);
      if (made) this.log.log(`Follow-ups made: ${JSON.stringify(out)}`);
      return out;
    } finally {
      this.running = false;
    }
  }

  /** A follow-up task when a buyer has had no contact for the stage's number of days. */
  private async buyerNoContact(now: Date, tz: string, defaultDays: number, stageDays: Record<string, number>) {
    const open = (await this.contacts.stages('buyer')).filter((s) => s.kind === 'open' && s.key !== 'new_lead');
    let made = 0;
    for (const stage of open) {
      const days = Number(stageDays[stage.key] ?? defaultDays);
      if (!days || days < 1) continue;
      const cutoff = new Date(now.getTime() - days * DAY);
      const rows = await this.db
        .getRepository(Buyer)
        .createQueryBuilder('b')
        .select(['b.id AS id', 'b.first_name AS "firstName"', 'b.last_name AS "lastName"', 'b.responsible_user_id AS "responsibleUserId"'])
        .addSelect(
          `GREATEST(b.created_at, b.contacted_at, b.stage_changed_at, (SELECT max(a.occurred_at) FROM activity a WHERE a.object_key = 'buyer' AND a.record_id = b.id AND a.type IN (:...touch)))`,
          'last',
        )
        .where('b.stage = :stage AND b.responsible_user_id IS NOT NULL', { stage: stage.key, touch: TOUCH_TYPES })
        .getRawMany<{ id: string; firstName: string; lastName: string; responsibleUserId: string; last: Date }>();
      for (const b of rows) {
        const last = new Date(b.last);
        if (last >= cutoff) continue;
        const name = `${b.firstName} ${b.lastName}`.trim();
        const t = await this.tasks.createAuto({
          automationKey: `buyer_no_contact:${b.id}:${last.toISOString().slice(0, 10)}`,
          title: `Seguimiento: ${name} (${days} días sin contacto)`,
          description: `No contact with ${name} since ${ymdInZone(last, tz)}. Sin contacto desde ${ymdInZone(last, tz)}.`,
          assigneeId: b.responsibleUserId,
          dueAt: startOfDayInZone(ymdInZone(now, tz), tz),
          objectKey: 'buyer',
          recordId: b.id,
        });
        if (t) made++;
      }
    }
    return made;
  }

  /** Once a viewing has ended, the agent is asked for the report. */
  private async viewingReport(now: Date) {
    const rows = await this.db
      .getRepository(CalendarEvent)
      .createQueryBuilder('e')
      .where(`e.type = :t AND e.status = 'scheduled' AND e.reported_at IS NULL`, { t: VIEWING_EVENT_TYPE })
      .andWhere('e.end_at <= :now AND e.end_at > :since', { now, since: new Date(now.getTime() - 7 * DAY) })
      .getMany();
    let made = 0;
    for (const e of rows) {
      const labels = await this.links.labels({ property: e.propertyId ? [e.propertyId] : [] });
      const ref = e.propertyId ? (labels.property.get(e.propertyId)?.reference ?? '') : '';
      const got = await this.notifications.notify([e.userId], {
        type: 'viewing_report_due',
        title: { en: `How did the viewing${ref ? ` of ${ref}` : ''} go?`, es: `¿Qué tal la visita${ref ? ` a ${ref}` : ''}?` },
        body: { en: 'Fill in the viewing report.', es: 'Rellena el informe de la visita.' },
        objectKey: 'event',
        recordId: e.id,
        dedupeKey: `viewing_report:${e.id}`,
      });
      made += got.length;
    }
    return made;
  }

  /** A task to ask the buyers for their feedback, a number of days after the viewing. */
  private async viewingFeedback(now: Date, tz: string, days: number) {
    const rows = await this.db
      .getRepository(CalendarEvent)
      .createQueryBuilder('e')
      .where(`e.type = :t AND e.status <> 'cancelled'`, { t: VIEWING_EVENT_TYPE })
      .andWhere('e.end_at <= :now AND e.end_at > :since', { now, since: new Date(now.getTime() - 14 * DAY) })
      .getMany();
    let made = 0;
    for (const e of rows) {
      if (!e.buyerIds.length) continue;
      // No feedback to ask from buyers who did not come.
      const noShow = new Set((e.report ?? []).filter((r) => r.outcome === 'no_show').map((r) => r.buyerId));
      const buyers = e.buyerIds.filter((b) => !noShow.has(b));
      if (!buyers.length) continue;
      const labels = await this.links.labels({ buyer: buyers, property: e.propertyId ? [e.propertyId] : [] });
      const ref = e.propertyId ? (labels.property.get(e.propertyId)?.reference ?? '') : '';
      for (const b of buyers) {
        const name = labels.buyer.get(b)?.name ?? '';
        const t = await this.tasks.createAuto({
          automationKey: `viewing_feedback:${e.id}:${b}`,
          title: `Pedir opinión a ${name}${ref ? ` sobre ${ref}` : ''}`,
          description: `Ask ${name} what they thought of the viewing${ref ? ` of ${ref}` : ''}.`,
          assigneeId: e.userId,
          dueAt: startOfDayInZone(addDaysYmd(ymdInZone(e.endAt, tz), days), tz),
          objectKey: 'buyer',
          recordId: b,
          eventId: e.id,
        });
        if (t) made++;
      }
    }
    return made;
  }

  /** Energy certificates and mortgage pre-approvals that expire soon. */
  private async documentExpiry(now: Date, tz: string, days: number) {
    const today = ymdInZone(now, tz);
    const limit = addDaysYmd(today, days);
    let made = 0;
    const props = await this.db
      .getRepository(Property)
      .createQueryBuilder('p')
      .where(`p.energy_certificate_expires_at IS NOT NULL AND p.energy_certificate_expires_at <= :limit AND p.energy_certificate_expires_at >= :from`, { limit, from: addDaysYmd(today, -1) })
      .andWhere(`p.status NOT IN ('sold', 'withdrawn')`)
      .getMany();
    const managers = await this.notifications.managers();
    for (const p of props) {
      const to = p.responsibleUserId ? [p.responsibleUserId] : managers;
      const got = await this.notifications.notify(to, {
        type: 'document_expiring',
        title: { en: `${p.reference}: energy certificate expires on ${p.energyCertificateExpiresAt}`, es: `${p.reference}: el certificado energético caduca el ${p.energyCertificateExpiresAt}` },
        objectKey: 'property',
        recordId: p.id,
        dedupeKey: `doc_expiry:energy:${p.id}:${p.energyCertificateExpiresAt}`,
      });
      made += got.length;
    }
    const openStages = (await this.contacts.stages('buyer')).filter((s) => s.kind !== 'won' && s.kind !== 'lost').map((s) => s.key);
    if (openStages.length) {
      const buyers = await this.db
        .getRepository(Buyer)
        .createQueryBuilder('b')
        .where('b.pre_approval_expires_at IS NOT NULL AND b.pre_approval_expires_at <= :limit AND b.pre_approval_expires_at >= :from', { limit, from: addDaysYmd(today, -1) })
        .andWhere('b.stage IN (:...openStages) AND b.responsible_user_id IS NOT NULL', { openStages })
        .getMany();
      for (const b of buyers) {
        const name = `${b.firstName} ${b.lastName}`.trim();
        const to = [b.responsibleUserId, b.advisorUserId];
        const got = await this.notifications.notify(to, {
          type: 'document_expiring',
          title: { en: `${name}: mortgage pre-approval expires on ${b.preApprovalExpiresAt}`, es: `${name}: la preaprobación hipotecaria caduca el ${b.preApprovalExpiresAt}` },
          objectKey: 'buyer',
          recordId: b.id,
          dedupeKey: `doc_expiry:preapproval:${b.id}:${b.preApprovalExpiresAt}`,
        });
        made += got.length;
      }
    }
    // Uploaded documents with an expiry date (ID, pre-approval, certificates and so on).
    const docs = await this.db
      .getRepository(RecordDocument)
      .createQueryBuilder('d')
      .where('d.expires_at IS NOT NULL AND d.expires_at <= :limit AND d.expires_at >= :from', { limit, from: addDaysYmd(today, -1) })
      .andWhere(`d.status <> 'expired'`)
      .getMany();
    for (const d of docs) {
      const table = { buyer: 'buyer', owner: 'owner', property: 'property', deal: 'deal' }[d.objectKey];
      const [parent] = table ? await this.db.query(`SELECT responsible_user_id AS "userId" FROM "${table}" WHERE id = $1`, [d.recordId]) : [];
      const to = [...new Set([parent?.userId, d.createdById].filter((x): x is string => !!x))];
      const got = await this.notifications.notify(to.length ? to : managers, {
        type: 'document_expiring',
        title: { en: `${d.title}: expires on ${d.expiresAt}`, es: `${d.title}: caduca el ${d.expiresAt}` },
        objectKey: d.objectKey,
        recordId: d.recordId,
        dedupeKey: `doc_expiry:document:${d.id}:${d.expiresAt}`,
      });
      made += got.length;
    }
    return made;
  }

  /** A task on the date a buyer was put on hold until. */
  private async onHoldReturn(now: Date, tz: string) {
    const today = ymdInZone(now, tz);
    const paused = (await this.contacts.stages('buyer')).filter((s) => s.kind === 'paused').map((s) => s.key);
    if (!paused.length) return 0;
    const rows = await this.db
      .getRepository(Buyer)
      .createQueryBuilder('b')
      .where('b.stage IN (:...paused) AND b.on_hold_until IS NOT NULL AND b.on_hold_until <= :today AND b.responsible_user_id IS NOT NULL', { paused, today })
      .getMany();
    let made = 0;
    for (const b of rows) {
      const name = `${b.firstName} ${b.lastName}`.trim();
      const t = await this.tasks.createAuto({
        automationKey: `on_hold_return:${b.id}:${b.onHoldUntil}`,
        title: `Retomar contacto con ${name} (en espera hasta ${b.onHoldUntil})`,
        description: `${name} was on hold until ${b.onHoldUntil}. Get back in touch and move them to the right stage.`,
        assigneeId: b.responsibleUserId!,
        dueAt: startOfDayInZone(b.onHoldUntil!, tz),
        objectKey: 'buyer',
        recordId: b.id,
        priority: 'high',
      });
      if (t) made++;
    }
    return made;
  }

  /** Available properties with no viewing for a number of days. Repeats once per period. */
  private async propertyNoViewing(now: Date, days: number) {
    if (!days || days < 1) return 0;
    const cutoff = new Date(now.getTime() - days * DAY);
    const rows = await this.db
      .getRepository(Property)
      .createQueryBuilder('p')
      .where(`p.status = 'available' AND p.status_changed_at IS NOT NULL AND p.status_changed_at < :cutoff`, { cutoff })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM calendar_event e WHERE e.property_id = p.id AND e.type = :t AND e.status <> 'cancelled' AND e.start_at >= :cutoff AND e.start_at <= :now)`,
        { t: VIEWING_EVENT_TYPE, now },
      )
      .getMany();
    const period = Math.floor(now.getTime() / (days * DAY));
    const managers = await this.notifications.managers();
    let made = 0;
    for (const p of rows) {
      const got = await this.notifications.notify(p.responsibleUserId ? [p.responsibleUserId] : managers, {
        type: 'property_no_viewing',
        title: { en: `${p.reference} has had no viewing in ${days} days`, es: `${p.reference} lleva ${days} días sin visitas` },
        body: { en: 'Worth reviewing the price, photos or description.', es: 'Conviene revisar el precio, las fotos o la descripción.' },
        objectKey: 'property',
        recordId: p.id,
        dedupeKey: `no_viewing:${p.id}:${period}`,
      });
      made += got.length;
    }
    return made;
  }

  /** Properties that became available, or dropped their price, in the last day. */
  private async newListingAlert(now: Date) {
    const since = new Date(now.getTime() - DAY);
    let made = 0;
    const fresh = await this.db
      .getRepository(Property)
      .createQueryBuilder('p')
      .where(`p.status = 'available' AND p.status_changed_at > :since AND p.status_changed_at <= :now`, { since, now })
      .getMany();
    for (const p of fresh) made += await this.matching.alertNewListing(p.id, 'available', p.statusChangedAt!.toISOString());
    const drops = await this.db
      .getRepository(PropertyPriceChange)
      .createQueryBuilder('c')
      .innerJoin(Property, 'p', 'p.id = c.property_id')
      .where(`p.status = 'available' AND c.changed_at > :since AND c.changed_at <= :now AND c.new_price < c.old_price`, { since, now })
      .getMany();
    const seen = new Set(fresh.map((p) => p.id));
    for (const c of drops) {
      if (seen.has(c.propertyId)) continue;
      seen.add(c.propertyId);
      made += await this.matching.alertNewListing(c.propertyId, 'price_drop', c.id);
    }
    return made;
  }
}
