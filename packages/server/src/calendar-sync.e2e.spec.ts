import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { SettingsService } from './modules/settings/settings.service';
import { CalendarConnection, CalendarEvent, CalendarEventLink, Notification, Role, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { CalendarSyncService } from './modules/calendar-sync/calendar-sync.service';
import { AccessRevoked, CalendarClient, CursorExpired, ExternalEvent, OutEvent, Tokens } from './modules/calendar-sync/providers';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
const HOUR = 3_600_000;

/** Stands in for Google Calendar: keeps the copies in memory and hands out queued changes. */
class FakeCalendar implements CalendarClient {
  email = 'agent@gmail.example';
  copies = new Map<string, OutEvent>();
  removed: string[] = [];
  queue: ExternalEvent[] = [];
  revoked = false;
  expireCursor = false;
  cursors: (string | null)[] = [];
  private n = 0;
  authUrl(state: string, redirectUri: string) {
    return `https://accounts.example/auth?state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`;
  }
  async exchange(code: string): Promise<Tokens & { refreshToken: string; email: string }> {
    if (code !== 'good-code') throw new Error('bad code');
    return { accessToken: 'at-1', expiresIn: 3600, refreshToken: 'rt-1', email: this.email };
  }
  async refresh(): Promise<Tokens> {
    if (this.revoked) throw new AccessRevoked('revoked');
    return { accessToken: 'at-2', expiresIn: 3600 };
  }
  private check(token: string) {
    if (this.revoked) throw new AccessRevoked('revoked');
    if (!token) throw new Error('no token');
  }
  async create(token: string, ev: OutEvent) {
    this.check(token);
    const id = `g-${++this.n}`;
    this.copies.set(id, ev);
    return id;
  }
  async update(token: string, id: string, ev: OutEvent) {
    this.check(token);
    this.copies.set(id, ev);
  }
  async remove(token: string, id: string) {
    this.check(token);
    this.copies.delete(id);
    this.removed.push(id);
  }
  async changes(token: string, cursor: string | null) {
    this.check(token);
    this.cursors.push(cursor);
    if (cursor && this.expireCursor) {
      this.expireCursor = false;
      throw new CursorExpired('gone');
    }
    const events = this.queue;
    this.queue = [];
    return { events, cursor: `c-${this.cursors.length}` };
  }
}

const ext = (x: Partial<ExternalEvent> & { id: string }): ExternalEvent => ({ deleted: false, title: '', location: '', start: null, end: null, allDay: false, private: false, ...x });

describe('Phase 7: Google and Outlook calendar sync', () => {
  let app: INestApplication;
  let db: DataSource;
  let sync: CalendarSyncService;
  const cookie: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const fake = new FakeCalendar();

  const signIn = async (key: string, roleKey: string) => {
    const role = await db.getRepository(Role).findOneByOrFail({ key: roleKey });
    const user = await db.getRepository(User).save(db.getRepository(User).create({ email: `${key}@example.com`, firstName: key, lastName: 'Test', roleId: role.id, status: 'active' } as any) as any);
    userId[key] = (user as any).id;
    const session = await app.get(AuthService).createSession(user as any, { ip: '', userAgent: 'test' });
    cookie[key] = `rv_session=${(session as { sessionToken: string }).sessionToken}`;
  };
  const as = (who: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie[who]),
    post: (url: string, body?: object) => http().post(url).set(H).set('Cookie', cookie[who]).send(body),
    put: (url: string, body: object) => http().put(url).set(H).set('Cookie', cookie[who]).send(body),
    patch: (url: string, body: object) => http().patch(url).set(H).set('Cookie', cookie[who]).send(body),
    del: (url: string) => http().delete(url).set(H).set('Cookie', cookie[who]),
  });
  const inHours = (h: number) => new Date(Date.now() + h * HOUR);
  const linkFor = (eventId: string) => db.getRepository(CalendarEventLink).findOneBy({ eventId });
  /** Connects through the same steps as the browser: the address, then the answer with code and state. */
  const connect = async (who: string) => {
    const r = await as(who).post('/api/calendar-sync/google/connect').expect(200);
    const state = new URL(r.body.url).searchParams.get('state')!;
    return as(who).get(`/api/calendar-sync/google/callback?code=good-code&state=${encodeURIComponent(state)}`);
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(SANITY_API).useValue(new FakeSanity()).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    await app.init();
    db = app.get<DataSource>(getDataSourceToken());
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.runMigrations();
    await seedDefaults(db);
    // The app may have read settings from the old schema while starting up.
    app.get(SettingsService).forget();
    sync = app.get(CalendarSyncService);
    sync.clientFactory = () => fake;
    await signIn('admin', 'super_admin');
    await signIn('agent', 'agent');
    await signIn('agent2', 'agent');
  });

  afterAll(async () => {
    await sync?.idle();
    await app?.close();
  });

  it('connects only when switched on, and only with a state made for this person', async () => {
    expect((await as('agent').get('/api/integrations/available').expect(200)).body.calendars).toEqual([]);
    await as('agent').post('/api/calendar-sync/google/connect').expect(400);
    await as('agent').post('/api/calendar-sync/teams/connect').expect(404);

    await as('admin').put('/api/integrations/google_calendar', { enabled: true, config: { clientId: 'cid.apps.example' }, secrets: { clientSecret: 'shh' } }).expect(200);
    const info = await as('admin').get('/api/integrations').expect(200);
    expect(info.body.find((i: any) => i.key === 'google_calendar').info.redirectUrl).toMatch(/\/api\/calendar-sync\/google\/callback$/);
    expect((await as('agent').get('/api/integrations/available').expect(200)).body.calendars).toEqual(['google']);

    const r = await as('agent').post('/api/calendar-sync/google/connect').expect(200);
    const url = new URL(r.body.url);
    expect(url.searchParams.get('redirect_uri')).toMatch(/\/api\/calendar-sync\/google\/callback$/);
    const state = url.searchParams.get('state')!;

    // Someone else's state, a made-up one, or a refusal: nothing is connected.
    const other = await as('agent2').get(`/api/calendar-sync/google/callback?code=good-code&state=${encodeURIComponent(state)}`).expect(302);
    expect(other.headers.location).toMatch(/\/settings\/connections\?calendar=expired$/);
    expect((await as('agent').get('/api/calendar-sync/google/callback?code=good-code&state=abc').expect(302)).headers.location).toMatch(/calendar=expired$/);
    expect((await as('agent').get(`/api/calendar-sync/google/callback?error=access_denied&state=${encodeURIComponent(state)}`).expect(302)).headers.location).toMatch(/calendar=declined$/);
    expect((await as('agent').get(`/api/calendar-sync/google/callback?code=bad&state=${encodeURIComponent(state)}`).expect(302)).headers.location).toMatch(/calendar=error$/);
    // Not signed in: no connection.
    expect((await http().get(`/api/calendar-sync/google/callback?code=good-code&state=${encodeURIComponent(state)}`)).status).toBe(401);
    expect(await db.getRepository(CalendarConnection).count()).toBe(0);

    const ok = await as('agent').get(`/api/calendar-sync/google/callback?code=good-code&state=${encodeURIComponent(state)}`).expect(302);
    expect(ok.headers.location).toMatch(/calendar=connected$/);
    const conn = await db.getRepository(CalendarConnection).findOneByOrFail({ userId: userId.agent });
    expect(conn).toMatchObject({ provider: 'google', accountEmail: fake.email, status: 'active' });
    // Only the encrypted token is kept.
    expect(conn.refreshTokenEnc).not.toContain('rt-1');
    const mine = await as('agent').get('/api/calendar-sync').expect(200);
    expect(mine.body.connections).toEqual([expect.objectContaining({ provider: 'google', accountEmail: fake.email, status: 'active' })]);
    expect((await as('agent2').get('/api/calendar-sync').expect(200)).body.connections).toEqual([]);
    // The agency's settings show how many people have connected through each app.
    const apps = (await as('admin').get('/api/integrations').expect(200)).body as { key: string; info: { connectedUsers?: number } }[];
    expect(apps.find((v) => v.key === 'google_calendar')?.info.connectedUsers).toBe(1);
    expect(apps.find((v) => v.key === 'outlook_calendar')?.info.connectedUsers).toBe(0);
  });

  it('copies CRM appointments out and keeps the copies up to date', async () => {
    const created = await as('agent').post('/api/calendar/events', { type: 'call', startAt: inHours(24).toISOString(), endAt: inHours(25).toISOString(), location: 'Calle Mayor 1', notes: 'Bring keys' }).expect(201);
    await sync.idle();
    const link = await linkFor(created.body.id);
    expect(link).toMatchObject({ origin: 'crm' });
    const copy = fake.copies.get(link!.externalId)!;
    expect(copy.title).toBeTruthy();
    expect(copy.location).toBe('Calle Mayor 1');
    expect(copy.description).toContain('Bring keys');
    expect(copy.description).toMatch(/REALVILLA CRM: .*\/calendar/);

    // A change goes out; an attendee's appointment is copied to their calendar too.
    await as('agent').patch(`/api/calendar/events/${created.body.id}`, { title: 'Visita villa', force: true }).expect(200);
    await sync.idle();
    expect(fake.copies.get(link!.externalId)!.title).toBe('Visita villa');

    const shared = await as('agent2').post('/api/calendar/events', { type: 'call', title: 'Llamada', startAt: inHours(30).toISOString(), endAt: inHours(31).toISOString(), attendeeUserIds: [userId.agent] }).expect(201);
    await sync.idle();
    expect(await linkFor(shared.body.id)).toBeTruthy();

    // Cancelled or deleted in the CRM: the copy goes.
    const cancelMe = await as('agent').post('/api/calendar/events', { type: 'call', title: 'Cancel me', startAt: inHours(48).toISOString(), endAt: inHours(49).toISOString() }).expect(201);
    await sync.idle();
    const cancelLink = (await linkFor(cancelMe.body.id))!;
    await as('agent').put(`/api/calendar/events/${cancelMe.body.id}/status`, { status: 'cancelled' }).expect(200);
    await sync.idle();
    expect(fake.copies.has(cancelLink.externalId)).toBe(false);

    const deleteMe = await as('agent').post('/api/calendar/events', { type: 'call', title: 'Delete me', startAt: inHours(50).toISOString(), endAt: inHours(51).toISOString() }).expect(201);
    await sync.idle();
    const deleteLink = (await linkFor(deleteMe.body.id))!;
    await as('agent').del(`/api/calendar/events/${deleteMe.body.id}`).expect(204);
    await sync.idle();
    expect(fake.copies.has(deleteLink.externalId)).toBe(false);
    expect(await linkFor(deleteMe.body.id)).toBeNull();
  });

  it('brings changes, deletions and new events back from the calendar', async () => {
    const ev = await as('agent').post('/api/calendar/events', { type: 'owner_meeting', title: 'Reunión', startAt: inHours(72).toISOString(), endAt: inHours(73).toISOString() }).expect(201);
    await sync.idle();
    const link = (await linkFor(ev.body.id))!;
    const updatesBefore = fake.copies.get(link.externalId);

    // Moved in Google: the CRM follows, and does not send the same change straight back.
    const newStart = inHours(74);
    fake.queue = [
      ext({ id: link.externalId, title: 'Reunión', start: newStart, end: new Date(newStart.getTime() + HOUR), crm: true }),
      ext({ id: 'own-1', title: 'Dentist', location: 'Clinic', start: inHours(80), end: inHours(81) }),
      ext({ id: 'own-2', title: 'Doctor', location: 'Hospital', start: inHours(82), end: inHours(83), private: true }),
      ext({ id: 'own-3', allDay: true, startDate: new Date(Date.now() + 5 * 24 * HOUR).toISOString().slice(0, 10), endDate: new Date(Date.now() + 6 * 24 * HOUR).toISOString().slice(0, 10), title: 'Holiday' }),
      ext({ id: 'own-far', title: 'Next year', start: inHours(24 * 400), end: inHours(24 * 400 + 1) }),
      ext({ id: 'stray-copy', title: 'Old copy', start: inHours(90), end: inHours(91), crm: true }),
    ];
    await as('agent').post('/api/calendar-sync/google/sync').expect(200);
    const moved = await db.getRepository(CalendarEvent).findOneByOrFail({ id: ev.body.id });
    expect(moved.startAt.getTime()).toBe(newStart.getTime());
    expect(fake.copies.get(link.externalId)).toBe(updatesBefore);

    const imported = await db.getRepository(CalendarEventLink).find({ where: { origin: 'external' } });
    expect(imported.map((l) => l.externalId).sort()).toEqual(['own-1', 'own-2', 'own-3']);
    const dentist = await db.getRepository(CalendarEvent).findOneByOrFail({ id: imported.find((l) => l.externalId === 'own-1')!.eventId });
    expect(dentist).toMatchObject({ title: 'Dentist', location: 'Clinic', userId: userId.agent, type: 'other', status: 'scheduled' });
    // A private event shows only as busy.
    const doctor = await db.getRepository(CalendarEvent).findOneByOrFail({ id: imported.find((l) => l.externalId === 'own-2')!.eventId });
    expect(doctor).toMatchObject({ title: 'Ocupado', location: '' });
    const holiday = await db.getRepository(CalendarEvent).findOneByOrFail({ id: imported.find((l) => l.externalId === 'own-3')!.eventId });
    expect(holiday.allDay).toBe(true);
    // Events made outside are not copied back out.
    expect([...fake.copies.values()].some((c) => c.title === 'Dentist')).toBe(false);
    // They show in the CRM calendar.
    const from = new Date(Date.now() + 70 * HOUR).toISOString();
    const to = new Date(Date.now() + 90 * HOUR).toISOString();
    const list = await as('agent').get(`/api/calendar/events?from=${from}&to=${to}&userIds=${userId.agent}`).expect(200);
    expect(JSON.stringify(list.body)).toContain('Dentist');

    // Deleted there: an imported one goes; a CRM appointment is cancelled and its owner told.
    fake.queue = [ext({ id: 'own-1', deleted: true }), ext({ id: link.externalId, deleted: true })];
    await as('agent').post('/api/calendar-sync/google/sync').expect(200);
    expect(await db.getRepository(CalendarEvent).findOneBy({ id: dentist.id })).toBeNull();
    expect((await db.getRepository(CalendarEvent).findOneByOrFail({ id: ev.body.id })).status).toBe('cancelled');
    const notes = await db.getRepository(Notification).find({ where: { userId: userId.agent } });
    expect(notes.some((n: any) => JSON.stringify(n).match(/(Cancelada desde|Cancelled from) Google Calendar/))).toBe(true);

    // When the cursor is too old the read starts again, and what is no longer there is removed.
    fake.expireCursor = true;
    fake.queue = [ext({ id: 'own-2', title: 'Doctor', start: inHours(82), end: inHours(83), private: true })];
    await as('agent').post('/api/calendar-sync/google/sync').expect(200);
    expect(fake.cursors.slice(-2)[1]).toBeNull();
    const left = await db.getRepository(CalendarEventLink).find({ where: { origin: 'external' } });
    expect(left.map((l) => l.externalId)).toEqual(['own-2']);
  });

  it('marks the calendar for reconnecting when access is withdrawn', async () => {
    fake.revoked = true;
    (sync as any).tokens.clear();
    await as('agent').post('/api/calendar-sync/google/sync').expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
    const conn = await db.getRepository(CalendarConnection).findOneByOrFail({ userId: userId.agent });
    expect(conn.status).toBe('error');
    expect(conn.lastError).toMatch(/Connect it again/);
    const notes = await db.getRepository(Notification).find({ where: { userId: userId.agent } });
    expect(notes.some((n: any) => JSON.stringify(n).match(/(vuelve a conectarlo|connect it again)/))).toBe(true);
    // Connecting again puts it right.
    fake.revoked = false;
    expect((await connect('agent')).headers.location).toMatch(/calendar=connected$/);
    expect((await db.getRepository(CalendarConnection).findOneByOrFail({ userId: userId.agent })).status).toBe('active');
  });

  it('disconnecting stops the sync and removes the imported events', async () => {
    fake.queue = [ext({ id: 'own-9', title: 'Gym', start: inHours(95), end: inHours(96) })];
    await as('agent').post('/api/calendar-sync/google/sync').expect(200);
    const before = await db.getRepository(CalendarEventLink).count({ where: { origin: 'external' } });
    expect(before).toBeGreaterThan(0);
    await as('agent').del('/api/calendar-sync/google').expect(204);
    expect(await db.getRepository(CalendarConnection).count({ where: { userId: userId.agent } })).toBe(0);
    expect(await db.getRepository(CalendarEventLink).count()).toBe(0);
    expect(await db.getRepository(CalendarEvent).count({ where: { title: 'Gym' } })).toBe(0);
    // A new appointment is no longer copied.
    const size = fake.copies.size;
    await as('agent').post('/api/calendar/events', { type: 'call', title: 'After', startAt: inHours(100).toISOString(), endAt: inHours(101).toISOString() }).expect(201);
    await sync.idle();
    expect(fake.copies.size).toBe(size);
  });
});
