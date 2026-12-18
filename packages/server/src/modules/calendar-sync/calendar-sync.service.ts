import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CALENDAR_PROVIDERS, CALENDAR_PROVIDER_INTEGRATION, CalendarConnectionView, CalendarProvider, addDaysYmd, startOfDayInZone, ymdInZone } from '@realvilla/shared';
import { createHmac } from 'crypto';
import { DataSource, In } from 'typeorm';
import { env } from '../../config/env';
import { decrypt, encrypt, randomToken, safeEqual } from '../../common/crypto';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { CalendarConnection, CalendarEvent, CalendarEventLink, OptionList, OptionListItem } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { apiBase, IntegrationsService } from '../integrations/integrations.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { AccessRevoked, CalendarClient, CursorExpired, ExternalEvent, OutEvent, makeCalendarClient } from './providers';

const STATE_MINUTES = 15;
const WINDOW_PAST_DAYS = 1;
const WINDOW_FUTURE_DAYS = 120;
/** Microsoft's delta keeps its first window, so the read starts afresh once a week. */
const CURSOR_MAX_AGE_DAYS = 7;
const DAY = 86_400_000;
const isProvider = (p: string): p is CalendarProvider => (CALENDAR_PROVIDERS as readonly string[]).includes(p);

/**
 * Two-way sync between the CRM calendar and each person's own Google or Outlook calendar (brief: "Calendars:
 * Google Calendar and Outlook, two-way, connected by each user"). CRM appointments are copied out and kept up to
 * date; a time, title or place changed there comes back, and one deleted there is cancelled here. Events made
 * in the person's calendar come in as their own appointments, so clashes show; a private one comes in as "Busy".
 */
@Injectable()
export class CalendarSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('CalendarSync');
  private timer: NodeJS.Timeout | null = null;
  private readonly tokens = new Map<string, { value: string; expires: number }>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly pending = new Set<Promise<unknown>>();
  /** Swapped in tests. */
  clientFactory = makeCalendarClient;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly integrations: IntegrationsService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    if (env.NODE_ENV === 'test' || !env.BACKGROUND_JOBS) return;
    this.timer = setInterval(() => void this.syncAll().catch((e) => this.log.warn(`Calendar sync failed: ${(e as Error).message}`)), 5 * 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- connecting ----------

  redirectUri(provider: CalendarProvider) {
    return `${apiBase()}/calendar-sync/${provider}/callback`;
  }

  async available(): Promise<CalendarProvider[]> {
    const out: CalendarProvider[] = [];
    for (const p of CALENDAR_PROVIDERS) if (await this.integrations.active(CALENDAR_PROVIDER_INTEGRATION[p])) out.push(p);
    return out;
  }

  private async client(provider: CalendarProvider): Promise<CalendarClient | null> {
    const a = await this.integrations.active(CALENDAR_PROVIDER_INTEGRATION[provider]);
    return a ? this.clientFactory(provider, a.config, a.secrets) : null;
  }

  private sign(payload: string) {
    return createHmac('sha256', `calendar-state:${env.APP_SECRET}`).update(payload).digest('base64url');
  }

  /** The state ties the answer to this person and service, for 15 minutes. */
  private makeState(userId: string, provider: CalendarProvider) {
    const payload = `${userId}.${provider}.${Date.now() + STATE_MINUTES * 60_000}.${randomToken(12)}`;
    return Buffer.from(`${payload}.${this.sign(payload)}`).toString('base64url');
  }

  private checkState(state: string | undefined, userId: string, provider: CalendarProvider) {
    if (!state || state.length > 600) return false;
    const raw = Buffer.from(state, 'base64url').toString();
    const parts = raw.split('.');
    if (parts.length !== 5) return false;
    const payload = parts.slice(0, 4).join('.');
    return safeEqual(parts[4], this.sign(payload)) && parts[0] === userId && parts[1] === provider && Number(parts[2]) > Date.now();
  }

  async connectUrl(auth: AuthState, provider: string) {
    if (!isProvider(provider)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    const c = await this.client(provider);
    if (!c) throw new BadRequestException({ code: 'INTEGRATION_OFF', message: 'An admin has to switch this calendar on in Settings, Agency integrations first.' });
    return { url: c.authUrl(this.makeState(auth.user.id, provider), this.redirectUri(provider)) };
  }

  /** Where Google or Microsoft sends the person back. Answers with the page to show them. */
  async callback(auth: AuthState, provider: string, q: { code?: string; state?: string; error?: string }, meta: RequestMeta): Promise<string> {
    const back = (result: string) => `${env.FRONT_URL.replace(/\/$/, '')}/settings/connections?calendar=${result}`;
    if (!isProvider(provider)) return back('error');
    if (!this.checkState(q.state, auth.user.id, provider)) return back('expired');
    if (q.error || !q.code) return back('declined');
    const c = await this.client(provider);
    if (!c) return back('off');
    let got: Awaited<ReturnType<CalendarClient['exchange']>>;
    try {
      got = await c.exchange(q.code.slice(0, 2000), this.redirectUri(provider));
    } catch (e) {
      this.log.warn(`Connecting ${provider} failed: ${(e as Error).message}`);
      return back('error');
    }
    const repo = this.db.getRepository(CalendarConnection);
    let conn = await repo.findOneBy({ userId: auth.user.id, provider });
    if (conn && conn.accountEmail && got.email && conn.accountEmail.toLowerCase() !== got.email.toLowerCase()) {
      // Another account: the old copies belong to the old calendar, so start clean.
      await this.forget(conn);
      conn = null;
    }
    conn = await repo.save({
      ...(conn ?? repo.create({ userId: auth.user.id, provider })),
      accountEmail: got.email,
      refreshTokenEnc: encrypt(got.refreshToken),
      cursor: null,
      cursorStartedAt: null,
      status: 'active',
      lastError: null,
    });
    this.tokens.set(conn.id, { value: got.accessToken, expires: Date.now() + (got.expiresIn - 60) * 1000 });
    await this.audit.log({ userId: auth.user.id, action: 'calendar.connected', objectKey: 'user', recordId: auth.user.id, summary: `${provider} ${got.email}`, meta });
    await this.syncConnection(conn).catch((e) => this.log.warn(`First sync failed: ${(e as Error).message}`));
    return back('connected');
  }

  private view(c: CalendarConnection): CalendarConnectionView {
    return { provider: c.provider, accountEmail: c.accountEmail, status: c.status, lastSyncAt: c.lastSyncAt?.toISOString() ?? null, lastError: c.lastError, connectedAt: c.createdAt.toISOString() };
  }

  async mine(auth: AuthState) {
    const rows = await this.db.getRepository(CalendarConnection).find({ where: { userId: auth.user.id }, order: { createdAt: 'ASC' } });
    return { available: await this.available(), connections: rows.map((r) => this.view(r)), redirectUris: Object.fromEntries(CALENDAR_PROVIDERS.map((p) => [p, this.redirectUri(p)])) };
  }

  async syncNow(auth: AuthState, provider: string) {
    const conn = isProvider(provider) ? await this.db.getRepository(CalendarConnection).findOneBy({ userId: auth.user.id, provider }) : null;
    if (!conn) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This calendar is not connected.' });
    await this.syncConnection(conn);
    return this.view(await this.db.getRepository(CalendarConnection).findOneByOrFail({ id: conn.id }));
  }

  /** Stops the sync. The copies of CRM appointments stay in the person's calendar; events copied in are removed here. */
  async disconnect(auth: AuthState, provider: string, meta: RequestMeta) {
    const conn = isProvider(provider) ? await this.db.getRepository(CalendarConnection).findOneBy({ userId: auth.user.id, provider }) : null;
    if (!conn) return;
    await this.forget(conn);
    await this.audit.log({ userId: auth.user.id, action: 'calendar.disconnected', objectKey: 'user', recordId: auth.user.id, summary: `${provider} ${conn.accountEmail}`, meta });
  }

  private async forget(conn: CalendarConnection) {
    await this.db.transaction(async (tx) => {
      const links = await tx.getRepository(CalendarEventLink).find({ where: { connectionId: conn.id, origin: 'external' } });
      if (links.length) await tx.getRepository(CalendarEvent).delete({ id: In(links.map((l) => l.eventId)) });
      await tx.getRepository(CalendarEventLink).delete({ connectionId: conn.id });
      await tx.getRepository(CalendarConnection).delete({ id: conn.id });
    });
    this.tokens.delete(conn.id);
  }

  // ---------- after a change in the CRM ----------

  /** An appointment was added, changed, cancelled or deleted: copy it out for these people, in the background. */
  touch(userIds: (string | null | undefined)[]) {
    const ids = [...new Set(userIds.filter((x): x is string => !!x))];
    if (!ids.length) return;
    const p = (async () => {
      const conns = await this.db.getRepository(CalendarConnection).find({ where: { userId: In(ids), status: 'active' } });
      for (const c of conns) await this.run(c, () => this.push(c));
    })().catch((e) => this.log.warn(`Copying out failed: ${(e as Error).message}`));
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  }

  /** For tests: waits for the background copies. */
  async idle() {
    while (this.pending.size || this.running.size) await Promise.all([...this.pending, ...this.running.values()]);
  }

  // ---------- the sync ----------

  async syncAll() {
    const conns = await this.db.getRepository(CalendarConnection).find({ where: { status: 'active' } });
    for (const c of conns) await this.syncConnection(c).catch((e) => this.log.warn(`Sync of ${c.provider} for ${c.userId} failed: ${(e as Error).message}`));
  }

  /** One sync at a time per connection. */
  private run(conn: CalendarConnection, job: () => Promise<void>): Promise<void> {
    const before = this.running.get(conn.id) ?? Promise.resolve();
    const next = before.catch(() => undefined).then(job);
    this.running.set(conn.id, next);
    return next.finally(() => {
      if (this.running.get(conn.id) === next) this.running.delete(conn.id);
    });
  }

  async syncConnection(conn: CalendarConnection) {
    await this.run(conn, async () => {
      try {
        await this.pull(conn);
        await this.push(conn);
        await this.db.getRepository(CalendarConnection).update({ id: conn.id }, { lastSyncAt: new Date(), lastError: null, status: 'active' });
      } catch (e) {
        const revoked = e instanceof AccessRevoked;
        const msg = revoked ? 'Access to the calendar was withdrawn or has expired. Connect it again in your profile.' : (e as Error).message.slice(0, 1000);
        await this.db.getRepository(CalendarConnection).update({ id: conn.id }, { lastError: msg, ...(revoked ? { status: 'error' as const } : {}) });
        if (revoked) {
          this.tokens.delete(conn.id);
          await this.notifications.notify([conn.userId], {
            type: 'calendar',
            title: { en: 'Your calendar stopped syncing: connect it again in your profile', es: 'Tu calendario dejó de sincronizarse: vuelve a conectarlo en tu perfil' },
            dedupeKey: `calendar-revoked:${conn.id}:${Date.now() - (Date.now() % DAY)}`,
          });
        }
        throw e;
      }
    });
  }

  private async token(conn: CalendarConnection, c: CalendarClient) {
    const t = this.tokens.get(conn.id);
    if (t && t.expires > Date.now()) return t.value;
    const fresh = await c.refresh(decrypt(conn.refreshTokenEnc));
    if (fresh.refreshToken) await this.db.getRepository(CalendarConnection).update({ id: conn.id }, { refreshTokenEnc: encrypt(fresh.refreshToken) });
    this.tokens.set(conn.id, { value: fresh.accessToken, expires: Date.now() + (fresh.expiresIn - 60) * 1000 });
    return fresh.accessToken;
  }

  private window() {
    const now = Date.now();
    return { from: new Date(now - WINDOW_PAST_DAYS * DAY), to: new Date(now + WINDOW_FUTURE_DAYS * DAY) };
  }

  private async timeZone() {
    return (await this.settings.getAgency()).timeZone || 'Europe/Madrid';
  }

  /** The times of an event from outside, or null when it has none the CRM can show. */
  private times(e: ExternalEvent, tz: string): { startAt: Date; endAt: Date; allDay: boolean } | null {
    if (e.allDay && e.startDate && e.endDate) {
      const startAt = startOfDayInZone(e.startDate, tz);
      const endAt = startOfDayInZone(e.endDate > e.startDate ? e.endDate : addDaysYmd(e.startDate, 1), tz);
      return { startAt, endAt, allDay: true };
    }
    if (!e.start || !e.end || isNaN(e.start.getTime()) || isNaN(e.end.getTime())) return null;
    return { startAt: e.start, endAt: e.end > e.start ? e.end : new Date(e.start.getTime() + 30 * 60_000), allDay: false };
  }

  private async pull(conn: CalendarConnection) {
    const c = await this.client(conn.provider);
    if (!c) return;
    const token = await this.token(conn, c);
    const fresh = !conn.cursor || !conn.cursorStartedAt || Date.now() - conn.cursorStartedAt.getTime() > CURSOR_MAX_AGE_DAYS * DAY;
    let res: { events: ExternalEvent[]; cursor: string };
    let full = fresh;
    try {
      res = await c.changes(token, fresh ? null : conn.cursor, this.window());
    } catch (e) {
      if (!(e instanceof CursorExpired)) throw e;
      res = await c.changes(token, null, this.window());
      full = true;
    }
    const tz = await this.timeZone();
    const links = this.db.getRepository(CalendarEventLink);
    const events = this.db.getRepository(CalendarEvent);
    const seen = new Set<string>();
    const { from, to } = this.window();
    for (const x of res.events.slice(0, 2000)) {
      seen.add(x.id);
      const link = await links.findOneBy({ connectionId: conn.id, externalId: x.id });
      const ev = link ? await events.findOneBy({ id: link.eventId }) : null;
      if (link && !ev) {
        await links.delete({ id: link.id });
        continue;
      }
      if (x.deleted) {
        if (!link || !ev) continue;
        if (link.origin === 'external') {
          await events.delete({ id: ev.id });
        } else if (ev.status === 'scheduled') {
          // Deleted in the person's own calendar: cancelled here, and they are told.
          await events.update({ id: ev.id }, { status: 'cancelled' });
          await this.audit.log({ userId: conn.userId, action: 'event.cancelled', objectKey: 'event', recordId: ev.id, summary: `Deleted in ${conn.provider === 'google' ? 'Google Calendar' : 'Outlook'}` });
          await this.notifications.notify([ev.userId, conn.userId], {
            type: 'event',
            title: { en: `Cancelled from ${conn.provider === 'google' ? 'Google Calendar' : 'Outlook'}: ${ev.title || 'appointment'}`, es: `Cancelada desde ${conn.provider === 'google' ? 'Google Calendar' : 'Outlook'}: ${ev.title || 'cita'}` },
            objectKey: 'event',
            recordId: ev.id,
          });
        }
        await links.delete({ id: link.id });
        continue;
      }
      const t = this.times(x, tz);
      if (!t) continue;
      if (link && ev) {
        const title = link.origin === 'external' && x.private ? 'Ocupado' : x.title.slice(0, 200);
        const changed: Partial<CalendarEvent> = {};
        if (ev.startAt.getTime() !== t.startAt.getTime()) changed.startAt = t.startAt;
        if (ev.endAt.getTime() !== t.endAt.getTime()) changed.endAt = t.endAt;
        if (ev.allDay !== t.allDay) changed.allDay = t.allDay;
        if (title && title !== (await this.outTitle(ev))) changed.title = title;
        const location = link.origin === 'external' && x.private ? '' : x.location.slice(0, 300);
        if (location !== ev.location) changed.location = location;
        if (Object.keys(changed).length) {
          const saved = await events.save({ ...ev, ...changed });
          await links.update({ id: link.id }, { syncedAt: saved.updatedAt });
        }
        continue;
      }
      if (x.crm) continue; // A copy of a CRM appointment whose link is gone: not brought back as a new one.
      if (t.endAt < from || t.startAt > to) continue;
      const saved = await events.save(
        events.create({
          type: 'other',
          title: x.private ? 'Ocupado' : x.title.slice(0, 200) || 'Ocupado',
          startAt: t.startAt,
          endAt: t.endAt,
          allDay: t.allDay,
          location: x.private ? '' : x.location.slice(0, 300),
          notes: '',
          userId: conn.userId,
          attendeeUserIds: [],
          buyerIds: [],
          propertyId: null,
          ownerId: null,
          status: 'scheduled',
          createdById: null,
        }),
      );
      await links.save(links.create({ eventId: saved.id, connectionId: conn.id, externalId: x.id, origin: 'external', syncedAt: saved.updatedAt }));
    }
    if (full) {
      // A full read lists everything in the window: what came in before and is gone now was deleted there.
      const old = await links.find({ where: { connectionId: conn.id, origin: 'external' } });
      const gone = old.filter((l) => !seen.has(l.externalId));
      if (gone.length) {
        await events.delete({ id: In(gone.map((l) => l.eventId)) });
        await links.delete({ id: In(gone.map((l) => l.id)) });
      }
    }
    await this.db.getRepository(CalendarConnection).update({ id: conn.id }, { cursor: res.cursor || null, ...(full ? { cursorStartedAt: new Date() } : {}) });
    conn.cursor = res.cursor || null;
    if (full) conn.cursorStartedAt = new Date();
  }

  private typeLabels: { at: number; map: Map<string, string> } | null = null;

  /** The title the person sees in their calendar: the appointment's own, or its type. */
  private async outTitle(ev: CalendarEvent) {
    if (ev.title) return ev.title;
    if (!this.typeLabels || this.typeLabels.at < Date.now() - 60_000) {
      const list = await this.db.getRepository(OptionList).findOne({ where: { key: 'event_types' } });
      const items = list ? await this.db.getRepository(OptionListItem).find({ where: { listId: list.id } }) : [];
      this.typeLabels = { at: Date.now(), map: new Map(items.map((i) => [i.key, i.labelEs || i.labelEn])) };
    }
    return this.typeLabels.map.get(ev.type) ?? ev.type;
  }

  private async outEvent(ev: CalendarEvent, tz: string): Promise<OutEvent> {
    const link = `${env.FRONT_URL.replace(/\/$/, '')}/calendar`;
    const startDate = ymdInZone(ev.startAt, tz);
    const lastDay = ymdInZone(new Date(Math.max(ev.startAt.getTime(), ev.endAt.getTime() - 1)), tz);
    return {
      title: await this.outTitle(ev),
      description: [ev.notes, `REALVILLA CRM: ${link}`].filter(Boolean).join('\n\n'),
      location: ev.location,
      start: ev.startAt,
      end: ev.endAt,
      allDay: ev.allDay,
      startDate,
      endDate: addDaysYmd(lastDay, 1),
    };
  }

  /** Copies the person's CRM appointments out, and removes copies that no longer belong. */
  private async push(conn: CalendarConnection) {
    const c = await this.client(conn.provider);
    if (!c) return;
    const { from, to } = this.window();
    const links = this.db.getRepository(CalendarEventLink);
    const mine = await this.db
      .getRepository(CalendarEvent)
      .createQueryBuilder('e')
      .where('(e.user_id = :u OR e.attendee_user_ids @> :ua::jsonb)', { u: conn.userId, ua: JSON.stringify([conn.userId]) })
      .andWhere('e.end_at >= :from AND e.start_at <= :to', { from, to })
      .andWhere(`NOT EXISTS (SELECT 1 FROM calendar_event_link l WHERE l.event_id = e.id AND l.origin = 'external')`)
      .getMany();
    const byEvent = new Map((await links.find({ where: { connectionId: conn.id, origin: 'crm' } })).map((l) => [l.eventId, l]));
    const keep = new Set(mine.map((e) => e.id));
    let token: string | null = null;
    const tok = async () => (token ??= await this.token(conn, c));
    const tz = await this.timeZone();
    for (const ev of mine) {
      const link = byEvent.get(ev.id);
      if (ev.status === 'cancelled') {
        if (link) {
          await c.remove(await tok(), link.externalId);
          await links.delete({ id: link.id });
        }
        continue;
      }
      if (!link) {
        const id = await c.create(await tok(), await this.outEvent(ev, tz));
        await links.save(links.create({ eventId: ev.id, connectionId: conn.id, externalId: id, origin: 'crm', syncedAt: ev.updatedAt }));
      } else if (ev.updatedAt.getTime() > link.syncedAt.getTime()) {
        await c.update(await tok(), link.externalId, await this.outEvent(ev, tz));
        await links.update({ id: link.id }, { syncedAt: ev.updatedAt });
      }
    }
    // Deleted in the CRM, or no longer this person's: the copy goes too. Copies of past appointments stay.
    for (const [eventId, link] of byEvent) {
      if (keep.has(eventId)) continue;
      const ev = await this.db.getRepository(CalendarEvent).findOneBy({ id: eventId });
      const stillTheirs = ev && (ev.userId === conn.userId || (ev.attendeeUserIds ?? []).includes(conn.userId));
      if (ev && stillTheirs) continue; // outside the window
      await c.remove(await tok(), link.externalId);
      await links.delete({ id: link.id });
    }
  }
}
