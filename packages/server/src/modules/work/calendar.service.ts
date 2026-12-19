import { requireOwnerProperty } from '../contacts/owner-property';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  EventStatus,
  RecordOwnership,
  VIEWING_EVENT_TYPE,
  ViewingReportEntry,
  canDo,
  displayName,
  scopeOf,
} from '@realvilla/shared';
import { Brackets, DataSource, In } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { Buyer, CalendarEvent, OptionList, OptionListItem, Owner, Property, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { CalendarSyncService } from '../calendar-sync/calendar-sync.service';
import { ContactsService } from '../contacts/contacts.service';
import { MatchingService } from '../matching/matching.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { WorkLinksService } from './work-links.service';
import { listingUrl, noLinkReason } from '../../config/env';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface EventInput {
  type: string;
  title?: string;
  startAt: string;
  endAt: string;
  allDay?: boolean;
  location?: string;
  notes?: string;
  userId?: string;
  attendeeUserIds?: string[];
  propertyId?: string | null;
  buyerIds?: string[];
  ownerId?: string | null;
  /** Save even though it clashes with another appointment. */
  force?: boolean;
}

export interface EventQuery {
  from: string;
  to: string;
  /** Whose calendars to show; managers can overlay the team. Empty = the user's own. */
  userIds?: string[];
  objectKey?: 'buyer' | 'owner' | 'property';
  recordId?: string;
}

const MAX_RANGE_DAYS = 100;

/** Appointments and viewings (brief: "Calendar"). */
@Injectable()
export class CalendarService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly links: WorkLinksService,
    private readonly contacts: ContactsService,
    private readonly matching: MatchingService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly calendarSync: CalendarSyncService,
  ) {}

  /** Copies the change to the connected Google or Outlook calendars of everyone on it, in the background. */
  private synced(...events: Pick<CalendarEvent, 'userId' | 'attendeeUserIds'>[]) {
    this.calendarSync.touch(events.flatMap((e) => [e.userId, ...(e.attendeeUserIds ?? [])]));
  }

  ownership(e: Pick<CalendarEvent, 'userId' | 'attendeeUserIds'>): RecordOwnership {
    return { responsibleUserId: e.userId, assignedUserIds: e.attendeeUserIds ?? [] };
  }

  async findOrFail(id: string) {
    const e = await this.db.getRepository(CalendarEvent).findOne({ where: { id } });
    if (!e) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Appointment not found.' });
    return e;
  }

  async authorize(auth: AuthState, id: string, action: 'view' | 'edit' | 'delete') {
    const e = await this.findOrFail(id);
    if (!canDo(auth.access, 'event', action, this.ownership(e))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: action === 'view' ? 'You cannot open this appointment.' : 'You cannot change this appointment.' });
    }
    return e;
  }

  private async eventTypes() {
    const list = await this.db.getRepository(OptionList).findOne({ where: { key: 'event_types' } });
    if (!list) return [];
    return this.db.getRepository(OptionListItem).find({ where: { listId: list.id } as any });
  }

  // ---------- reading ----------

  async list(auth: AuthState, q: EventQuery) {
    const from = new Date(q.from);
    const to = new Date(q.to);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Give a valid date range.' });
    }
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) {
      throw new BadRequestException({ code: 'VALIDATION', message: `Ask for ${MAX_RANGE_DAYS} days at most.` });
    }
    const ctx = auth.access;
    const scope = scopeOf(ctx, 'event', 'view');
    if (scope === 'none') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot see the calendar.' });

    const qb = this.db.getRepository(CalendarEvent).createQueryBuilder('e').where('e.start_at < :to AND e.end_at > :from', { from, to });
    if (q.objectKey && q.recordId) {
      await this.links.check(auth, q.objectKey, q.recordId);
      if (q.objectKey === 'property') qb.andWhere('e.property_id = :rid', { rid: q.recordId });
      else if (q.objectKey === 'owner') qb.andWhere('e.owner_id = :rid', { rid: q.recordId });
      else qb.andWhere(`e.buyer_ids @> :rids::jsonb`, { rids: JSON.stringify([q.recordId]) });
    } else {
      const wanted = q.userIds?.length ? q.userIds : [auth.user.id];
      // Without "all", a user only sees their own calendar.
      const users = scope === 'all' ? wanted : [auth.user.id];
      qb.andWhere(
        new Brackets((w) => {
          w.where('e.user_id IN (:...users)', { users });
          for (const [i, u] of users.entries()) w.orWhere(`e.attendee_user_ids @> :att${i}::jsonb`, { [`att${i}`]: JSON.stringify([u]) });
        }),
      );
    }
    if (scope !== 'all') {
      qb.andWhere(scope === 'own' ? 'e.user_id = :me' : `(e.user_id = :me OR e.attendee_user_ids @> :meJson::jsonb)`, { me: auth.user.id, meJson: JSON.stringify([auth.user.id]) });
    }
    const rows = await qb.orderBy('e.start_at', 'ASC').take(2000).getMany();
    return this.present(rows);
  }

  async get(auth: AuthState, id: string) {
    const e = await this.authorize(auth, id, 'view');
    return (await this.present([e]))[0];
  }

  /** Adds names to the linked records. */
  async present(rows: CalendarEvent[]) {
    const labels = await this.links.labels({
      buyer: rows.flatMap((e) => e.buyerIds ?? []),
      owner: rows.map((e) => e.ownerId!).filter(Boolean),
      property: rows.map((e) => e.propertyId!).filter(Boolean),
    });
    return rows.map((e) => ({
      ...e,
      property: e.propertyId ? (labels.property.get(e.propertyId) ?? null) : null,
      buyers: (e.buyerIds ?? []).map((id) => labels.buyer.get(id) ?? { id, name: '' }),
      owner: e.ownerId ? (labels.owner.get(e.ownerId) ?? null) : null,
    }));
  }

  // ---------- writing ----------

  private async validate(auth: AuthState, input: EventInput, existing?: CalendarEvent) {
    const types = await this.eventTypes();
    if (types.length && !types.some((t) => t.key === input.type)) {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Choose an appointment type from the list.' });
    }
    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) throw new BadRequestException({ code: 'VALIDATION', message: 'Give a start and an end.' });
    if (endAt <= startAt) throw new BadRequestException({ code: 'VALIDATION', message: 'The appointment must end after it starts.' });
    if (endAt.getTime() - startAt.getTime() > 14 * 86_400_000) throw new BadRequestException({ code: 'VALIDATION', message: 'An appointment can last two weeks at most.' });

    const userId = input.userId ?? existing?.userId ?? auth.user.id;
    if (userId !== auth.user.id || (existing && existing.userId !== userId)) {
      // Putting an appointment in a colleague's calendar needs "create" on all calendars.
      if (scopeOf(auth.access, 'event', 'create') !== 'all') {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only add appointments to your own calendar.' });
      }
    }
    const people = [...new Set([userId, ...(input.attendeeUserIds ?? [])])];
    const users = await this.db.getRepository(User).find({ where: { id: In(people) } });
    if (users.length !== people.length || users.some((u) => u.status === 'deactivated')) {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Every person in the appointment must be an active user.' });
    }

    const buyerIds = [...new Set(input.buyerIds ?? [])];
    const changedLinks = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
    if (input.propertyId && (!existing || changedLinks(existing.propertyId, input.propertyId))) await this.links.check(auth, 'property', input.propertyId);
    if (input.ownerId && (!existing || changedLinks(existing.ownerId, input.ownerId))) await this.links.check(auth, 'owner', input.ownerId);
    // An old appointment can outlive the ownership link. Only validate new or changed pairs.
    if (input.propertyId && input.ownerId && (existing?.propertyId !== input.propertyId || existing.ownerId !== input.ownerId)) {
      await requireOwnerProperty(this.db.manager, input.ownerId, input.propertyId);
    }
    for (const b of buyerIds) if (!existing || !existing.buyerIds.includes(b)) await this.links.check(auth, 'buyer', b);
    if (input.type === VIEWING_EVENT_TYPE && (!input.propertyId || !buyerIds.length)) {
      throw new BadRequestException({ code: 'VIEWING_LINKS', message: 'A viewing needs a property and at least one buyer.' });
    }
    return {
      type: input.type,
      title: (input.title ?? '').trim().slice(0, 200),
      startAt,
      endAt,
      allDay: !!input.allDay,
      location: (input.location ?? '').trim().slice(0, 300),
      notes: (input.notes ?? '').slice(0, 5000),
      userId,
      attendeeUserIds: people.filter((p) => p !== userId),
      propertyId: input.propertyId ?? null,
      buyerIds,
      ownerId: input.ownerId ?? null,
    };
  }

  /** Other appointments at the same time for the same people or the same property. */
  async clashes(e: Pick<CalendarEvent, 'startAt' | 'endAt' | 'userId' | 'attendeeUserIds' | 'propertyId' | 'allDay'>, exceptId?: string) {
    if (e.allDay) return [];
    const people = [e.userId, ...(e.attendeeUserIds ?? [])];
    const qb = this.db
      .getRepository(CalendarEvent)
      .createQueryBuilder('e')
      .where(`e.status = 'scheduled' AND e.all_day = false`)
      .andWhere('e.start_at < :end AND e.end_at > :start', { start: e.startAt, end: e.endAt })
      .andWhere(
        new Brackets((w) => {
          w.where('e.user_id IN (:...people)', { people });
          for (const [i, u] of people.entries()) w.orWhere(`e.attendee_user_ids @> :p${i}::jsonb`, { [`p${i}`]: JSON.stringify([u]) });
          if (e.propertyId) w.orWhere('e.property_id = :pid', { pid: e.propertyId });
        }),
      );
    if (exceptId) qb.andWhere('e.id <> :id', { id: exceptId });
    const rows = await qb.getMany();
    const users = await this.db.getRepository(User).find({ where: { id: In([...new Set(rows.map((r) => r.userId))]) } });
    const nameOf = new Map(users.map((u) => [u.id, displayName(u)]));
    return rows.map((r) => {
      const sharedPeople = [r.userId, ...(r.attendeeUserIds ?? [])].filter((u) => people.includes(u));
      return {
        id: r.id,
        title: r.title,
        type: r.type,
        startAt: r.startAt,
        endAt: r.endAt,
        userName: nameOf.get(r.userId) ?? '',
        reason: sharedPeople.length ? 'person' : 'property',
      };
    });
  }

  private clashError(clashes: Awaited<ReturnType<CalendarService['clashes']>>) {
    return new ConflictException({
      code: 'CLASH',
      message: clashes[0].reason === 'property' ? 'The property already has an appointment at that time.' : 'Someone in this appointment is already booked at that time.',
      clashes,
    });
  }

  async create(auth: AuthState, input: EventInput, meta: RequestMeta) {
    const data = await this.validate(auth, input);
    if (!canDo(auth.access, 'event', 'create', { responsibleUserId: data.userId })) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot add appointments here.' });
    }
    if (!input.force) {
      const clashes = await this.clashes(data);
      if (clashes.length) throw this.clashError(clashes);
    }
    const saved = await this.db.transaction(async (tx) => {
      const row = await tx.getRepository(CalendarEvent).save(tx.getRepository(CalendarEvent).create({ ...data, status: 'scheduled', createdById: auth.user.id }));
      await this.logLinked(tx, row, 'scheduled', auth.user.id);
      return row;
    });
    await this.audit.log({ userId: auth.user.id, action: 'event.created', objectKey: 'event', recordId: saved.id, after: saved, meta });
    await this.tellPeople(auth, saved, 'created');
    this.synced(saved);
    return (await this.present([saved]))[0];
  }

  async update(auth: AuthState, id: string, input: Partial<EventInput>, meta: RequestMeta) {
    const before = await this.authorize(auth, id, 'edit');
    const merged: EventInput = {
      type: input.type ?? before.type,
      title: input.title ?? before.title,
      startAt: input.startAt ?? before.startAt.toISOString(),
      endAt: input.endAt ?? before.endAt.toISOString(),
      allDay: input.allDay ?? before.allDay,
      location: input.location ?? before.location,
      notes: input.notes ?? before.notes,
      userId: input.userId ?? before.userId,
      attendeeUserIds: input.attendeeUserIds ?? before.attendeeUserIds,
      propertyId: input.propertyId === undefined ? before.propertyId : input.propertyId,
      buyerIds: input.buyerIds ?? before.buyerIds,
      ownerId: input.ownerId === undefined ? before.ownerId : input.ownerId,
    };
    const data = await this.validate(auth, merged, before);
    const moved = data.startAt.getTime() !== before.startAt.getTime() || data.endAt.getTime() !== before.endAt.getTime();
    if (!input.force && before.status === 'scheduled') {
      const clashes = await this.clashes(data, id);
      if (clashes.length) throw this.clashError(clashes);
    }
    const saved = await this.db.getRepository(CalendarEvent).save({ ...before, ...data });
    await this.audit.log({ userId: auth.user.id, action: 'event.updated', objectKey: 'event', recordId: id, before, after: saved, meta });
    const participantsChanged = before.userId !== saved.userId || JSON.stringify(before.attendeeUserIds) !== JSON.stringify(saved.attendeeUserIds);
    const linksChanged = before.propertyId !== saved.propertyId || before.ownerId !== saved.ownerId || JSON.stringify(before.buyerIds) !== JSON.stringify(saved.buyerIds);
    if (moved || participantsChanged || linksChanged) await this.tellPeople(auth, saved, moved ? 'moved' : 'updated');
    this.synced(before, saved);
    return (await this.present([saved]))[0];
  }

  async setStatus(auth: AuthState, id: string, status: EventStatus, meta: RequestMeta) {
    const before = await this.authorize(auth, id, 'edit');
    if (before.status === status) return (await this.present([before]))[0];
    const saved = await this.db.transaction(async (tx) => {
      const row = await tx.getRepository(CalendarEvent).save({ ...before, status });
      if (status === 'cancelled') await this.logLinked(tx, row, 'cancelled', auth.user.id);
      return row;
    });
    await this.audit.log({ userId: auth.user.id, action: `event.${status}`, objectKey: 'event', recordId: id, meta });
    if (status === 'cancelled') await this.tellPeople(auth, saved, 'cancelled');
    this.synced(saved);
    return (await this.present([saved]))[0];
  }

  async remove(auth: AuthState, id: string, meta: RequestMeta) {
    const e = await this.authorize(auth, id, 'delete');
    await this.db.getRepository(CalendarEvent).delete({ id });
    await this.audit.log({ userId: auth.user.id, action: 'event.deleted', objectKey: 'event', recordId: id, before: e, meta });
    if (e.status === 'scheduled') await this.tellPeople(auth, e, 'cancelled');
    this.synced(e);
  }

  /**
   * The viewing report: what each buyer thought. Marks the viewing done, writes it on each buyer's timeline
   * and remembers it in the matches ("not interested" hides the property from that buyer's matches).
   */
  async report(auth: AuthState, id: string, input: { entries: ViewingReportEntry[]; notes?: string }, meta: RequestMeta) {
    const e = await this.authorize(auth, id, 'edit');
    if (e.type !== VIEWING_EVENT_TYPE) throw new BadRequestException({ code: 'VALIDATION', message: 'Only a viewing has a report.' });
    const entries = input.entries.filter((x) => e.buyerIds.includes(x.buyerId));
    if (!entries.length) throw new BadRequestException({ code: 'VALIDATION', message: 'Say how the viewing went for at least one buyer.' });
    const prop = e.propertyId ? await this.db.getRepository(Property).findOne({ where: { id: e.propertyId } }) : null;
    const saved = await this.db.transaction(async (tx) => {
      const row = await tx.getRepository(CalendarEvent).save({ ...e, report: entries, reportNotes: (input.notes ?? '').slice(0, 5000), reportedAt: new Date(), status: 'done' as const });
      for (const entry of entries) {
        await this.contacts.addActivity(tx, 'buyer', entry.buyerId, 'viewing_report', auth.user.id, entry.comment ?? '', {
          eventId: row.id,
          propertyId: e.propertyId,
          reference: prop?.reference ?? null,
          outcome: entry.outcome,
          rating: entry.rating ?? null,
        });
        if (e.propertyId && entry.outcome !== 'no_show') {
          const state = entry.outcome === 'not_interested' ? 'rejected' : entry.outcome === 'interested' || entry.outcome === 'offer' || entry.outcome === 'second_visit' ? 'interested' : 'viewed';
          await this.matching.setState(tx, entry.buyerId, e.propertyId, state, auth.user.id);
        }
      }
      if (e.propertyId) {
        const summary = entries.map((x) => x.outcome).join(', ');
        await this.contacts.addActivity(tx, 'property', e.propertyId, 'viewing_report', auth.user.id, input.notes ?? '', { eventId: row.id, outcomes: summary, buyerIds: entries.map((x) => x.buyerId) });
      }
      return row;
    });
    await this.audit.log({ userId: auth.user.id, action: 'event.reported', objectKey: 'event', recordId: id, after: { report: entries }, meta });
    return (await this.present([saved]))[0];
  }

  /** Viewings that have ended and still have no report, for the "to do" list. */
  async pendingReports(auth: AuthState) {
    const rows = await this.db
      .getRepository(CalendarEvent)
      .createQueryBuilder('e')
      .where(`e.type = :t AND e.status = 'scheduled' AND e.end_at < now() AND e.reported_at IS NULL`, { t: VIEWING_EVENT_TYPE })
      .andWhere('(e.user_id = :me OR e.attendee_user_ids @> :meJson::jsonb)', { me: auth.user.id, meJson: JSON.stringify([auth.user.id]) })
      .orderBy('e.end_at', 'DESC')
      .take(50)
      .getMany();
    return this.present(rows);
  }

  /** Confirmation text for one buyer of a viewing, in the buyer's language. The agent sends it. */
  async confirmation(auth: AuthState, id: string, buyerId: string) {
    const e = await this.authorize(auth, id, 'view');
    if (!e.buyerIds.includes(buyerId)) throw new BadRequestException({ code: 'VALIDATION', message: 'That buyer is not in this appointment.' });
    const buyer = (await this.contacts.authorize('buyer', auth, buyerId, 'view')).r as Buyer;
    const agency = await this.settings.getAgency();
    const prop = e.propertyId ? await this.db.getRepository(Property).findOne({ where: { id: e.propertyId } }) : null;
    const agent = await this.db.getRepository(User).findOne({ where: { id: e.userId } });
    const es = buyer.preferredLanguage !== 'en';
    const when = new Intl.DateTimeFormat(es ? 'es-ES' : 'en-GB', { timeZone: agency.timeZone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(e.startAt);
    const place = e.location || [prop?.streetAddress, prop?.municipality ? await this.municipalityLabel(prop.municipality) : null].filter(Boolean).join(', ');
    const what = prop ? `${prop.reference}${(es ? prop.titleEs : prop.titleEn) ? ` · ${es ? prop.titleEs : prop.titleEn}` : ''}` : e.title;
    const url = prop ? listingUrl(prop, es ? 'es' : 'en') : null;
    const link = url ? (es ? `\nFicha del inmueble: ${url}` : `\nThe property: ${url}`) : '';
    const text = es
      ? `Hola ${buyer.firstName}, te confirmo la visita${what ? ` a ${what}` : ''} el ${when}${place ? `, en ${place}` : ''}. Si necesitas cambiarla, dímelo.${link}\n${agent ? displayName(agent) : ''} · REALVILLA`
      : `Hello ${buyer.firstName}, this confirms the viewing${what ? ` of ${what}` : ''} on ${when}${place ? ` at ${place}` : ''}. If you need to change it, just let me know.${link}\n${agent ? displayName(agent) : ''} · REALVILLA`;
    const subject = es ? 'Confirmación de visita · REALVILLA' : 'Viewing confirmation · REALVILLA';
    const unlinked = prop && !url ? [{ reference: prop.reference, reason: noLinkReason(prop) }] : [];
    return { text: text.trim(), subject, phone: buyer.whatsapp || buyer.phone || null, email: buyer.email, unlinked };
  }

  private async municipalityLabel(key: string) {
    const list = await this.db.getRepository(OptionList).findOne({ where: { key: 'municipalities' } });
    const item = list ? await this.db.getRepository(OptionListItem).findOne({ where: { listId: list.id, key } as any }) : null;
    return (item as any)?.labelEs || (item as any)?.labelEn || key;
  }

  // ---------- side effects ----------

  /** Writes the appointment on the timelines of the linked buyers, owner and property. */
  private async logLinked(tx: any, e: CalendarEvent, what: 'scheduled' | 'cancelled', userId: string) {
    const type = e.type === VIEWING_EVENT_TYPE ? 'viewing' : 'appointment';
    const m = { eventId: e.id, eventType: e.type, startAt: e.startAt.toISOString(), status: what, title: e.title };
    for (const b of e.buyerIds) await this.contacts.addActivity(tx, 'buyer', b, type, userId, e.title, m);
    if (e.ownerId) await this.contacts.addActivity(tx, 'owner', e.ownerId, type, userId, e.title, m);
    if (e.propertyId) await this.contacts.addActivity(tx, 'property', e.propertyId, type, userId, e.title, m);
  }

  /** Lets colleagues know when someone else puts, moves or cancels an appointment in their calendar. */
  private async tellPeople(auth: AuthState, e: CalendarEvent, what: 'created' | 'updated' | 'moved' | 'cancelled') {
    const others = [e.userId, ...e.attendeeUserIds].filter((u) => u !== auth.user.id);
    const agency = await this.settings.getAgency();
    const fmt = (l: string) => new Intl.DateTimeFormat(l, { timeZone: agency.timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(e.startAt);
    // Related agents are observers, not attendees. Do not attach an event link, client,
    // address, notes or a user-supplied title to a notification outside the calendar.
    const prop = e.propertyId ? await this.db.getRepository(Property).findOneBy({ id: e.propertyId }) : null;
    const agents = prop ? await this.matching.listingAgents(prop, e.ownerId) : [];
    if (e.ownerId && !prop) {
      const owner = await this.db.getRepository(Owner).findOneBy({ id: e.ownerId });
      if (owner?.responsibleUserId) agents.push(owner.responsibleUserId);
    }
    if (e.buyerIds.length) {
      const buyers = await this.db.getRepository(Buyer).find({ where: { id: In(e.buyerIds) }, select: { responsibleUserId: true } });
      for (const buyer of buyers) if (buyer.responsibleUserId) agents.push(buyer.responsibleUserId);
    }
    const ref = prop ? prop.reference + ' · ' : '';
    const action = { created: ['New appointment', 'Nueva cita'], updated: ['Appointment updated', 'Cita actualizada'], moved: ['Appointment moved', 'Cita cambiada'], cancelled: ['Appointment cancelled', 'Cita cancelada'] }[what];
    const observers = agents.filter((uid) => uid !== auth.user.id && !others.includes(uid));
    const recipients = prop ? [...await this.matching.propertyViewers(prop, observers)] : observers;
    await this.notifications.notify(recipients, {
      type: 'event_' + what,
      title: { en: ref + action[0], es: ref + action[1] },
      body: { en: fmt('en-GB'), es: fmt('es-ES') },
    });
    if (!others.length) return;
    const label = e.title || (e.type === VIEWING_EVENT_TYPE ? 'Visita' : 'Cita');
    const title = {
      updated: { en: `Appointment updated: ${label}`, es: `Cita actualizada: ${label}` },
      created: { en: `New appointment: ${label}`, es: `Nueva cita: ${label}` },
      moved: { en: `Appointment moved: ${label}`, es: `Cita cambiada: ${label}` },
      cancelled: { en: `Appointment cancelled: ${label}`, es: `Cita cancelada: ${label}` },
    }[what];
    await this.notifications.notify(others, {
      type: `event_${what}`,
      title,
      body: { en: fmt('en-GB'), es: fmt('es-ES') },
      objectKey: 'event',
      recordId: e.id,
    });
  }

  // ---------- for the automations ----------

  async endedViewingsWithoutReport(since: Date, now: Date) {
    return this.db
      .getRepository(CalendarEvent)
      .createQueryBuilder('e')
      .where(`e.type = :t AND e.status = 'scheduled' AND e.reported_at IS NULL`, { t: VIEWING_EVENT_TYPE })
      .andWhere('e.end_at < :now AND e.end_at > :since', { now, since })
      .getMany();
  }

  async ownerOf(id: string) {
    return this.db.getRepository(Owner).findOne({ where: { id } });
  }
}
