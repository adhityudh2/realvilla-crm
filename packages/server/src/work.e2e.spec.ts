import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { emptySearchCriteria, ymdInZone } from '@realvilla/shared';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { SettingsService } from './modules/settings/settings.service';
import { Activity, Buyer, CalendarEvent, Notification, Property, PropertyPriceChange, Role, Task, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';
import { WebsiteSyncService } from './modules/website/website-sync.service';
import { AutomationsService } from './modules/work/automations.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
const DAY = 86_400_000;

describe('Phase 3: calendar, tasks, follow-ups and matching', () => {
  let app: INestApplication;
  let db: DataSource;
  const cookie: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const http = () => request(app.getHttpServer());

  const signIn = async (key: string, roleKey: string) => {
    const role = await db.getRepository(Role).findOneByOrFail({ key: roleKey });
    const user = await db.getRepository(User).save(db.getRepository(User).create({ email: `${key}@example.com`, firstName: key, roleId: role.id, status: 'active' }));
    userId[key] = user.id;
    const session = await app.get(AuthService).createSession(user, { ip: '', userAgent: 'test' });
    cookie[key] = `rv_session=${(session as { sessionToken: string }).sessionToken}`;
  };
  const as = (who: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie[who]),
    post: (url: string, body?: object) => http().post(url).set(H).set('Cookie', cookie[who]).send(body),
    patch: (url: string, body: object) => http().patch(url).set(H).set('Cookie', cookie[who]).send(body),
    put: (url: string, body: object) => http().put(url).set(H).set('Cookie', cookie[who]).send(body),
    del: (url: string) => http().delete(url).set(H).set('Cookie', cookie[who]),
  });
  const notes = (who: string, type: string) => db.getRepository(Notification).find({ where: { userId: userId[who], type } as any });

  let villa: Property;
  let flat: Property;
  let ana: Buyer;
  const at = (hoursFromNow: number) => new Date(Date.now() + hoursFromNow * 3_600_000).toISOString();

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
    await signIn('admin', 'super_admin');
    await signIn('manager', 'manager');
    await signIn('agent', 'agent');
    await signIn('agent2', 'agent');
    const props = db.getRepository(Property);
    const old = new Date(Date.now() - 60 * DAY);
    villa = await props.save(props.create({ reference: 'RV0601', titleEs: 'Villa de prueba', responsibleUserId: userId.agent, status: 'available', statusChangedAt: old, municipality: 'adeje', propertyType: 'villa', price: 450_000, bedrooms: 3 } as any) as any);
    flat = await props.save(props.create({ reference: 'RV0602', titleEs: 'Piso de prueba', responsibleUserId: userId.agent2, status: 'available', statusChangedAt: old, municipality: 'arona', propertyType: 'apartment', price: 300_000, bedrooms: 2 } as any) as any);
    ana = await db.getRepository(Buyer).save(
      db.getRepository(Buyer).create({
        firstName: 'Ana',
        lastName: 'López',
        email: 'ana@example.com',
        phone: '+34612345678',
        preferredLanguage: 'es',
        stage: 'actively_searching',
        stageChangedAt: new Date(),
        responsibleUserId: userId.agent,
        maxBudget: 500_000,
        searchCriteria: { ...emptySearchCriteria(), locations: ['adeje'], propertyTypes: [] },
      }),
    );
  });

  afterAll(async () => {
    await app.get(WebsiteSyncService).drain();
    await app.close();
  });

  // ---------- matching ----------

  it('matches a buyer to the available properties that fit their search', async () => {
    const res = await as('agent').get(`/api/matching/buyers/${ana.id}`).expect(200);
    expect(res.body.hasSearch).toBe(true);
    expect(res.body.items.map((m: any) => m.property.reference)).toEqual(['RV0601']);
    const back = await as('agent').get(`/api/matching/properties/${villa.id}`).expect(200);
    expect(back.body.items.map((m: any) => m.buyer.id)).toEqual([ana.id]);
    // A colleague's buyers do not show in their property's matches.
    const other = await as('agent2').get(`/api/matching/properties/${villa.id}`).expect(200);
    expect(other.body.items).toHaveLength(0);
  });

  it('writes the matches message in the buyer’s language and logs the send', async () => {
    const pre = await as('agent').post(`/api/matching/buyers/${ana.id}/preview`, { propertyIds: [villa.id] }).expect(201);
    expect(pre.body.locale).toBe('es');
    expect(pre.body.text).toContain('RV0601');
    const sent = await as('agent').post(`/api/matching/buyers/${ana.id}/send`, { propertyIds: [villa.id], channel: 'whatsapp' }).expect(201);
    expect(sent.body.phone).toBe('+34612345678');
    const m = await as('agent').get(`/api/matching/buyers/${ana.id}`).expect(200);
    expect(m.body.items[0].state).toBe('sent');
    const act = await db.getRepository(Activity).findOne({ where: { recordId: ana.id, type: 'matches_sent' } });
    expect(act?.body).toBe('RV0601');
    await as('agent2').post(`/api/matching/buyers/${ana.id}/send`, { propertyIds: [villa.id], channel: 'whatsapp' }).expect(403);
  });

  // ---------- calendar ----------

  let viewingId: string;

  it('requires a property and a buyer for a viewing, and logs it on both', async () => {
    const bad = await as('agent').post('/api/calendar/events', { type: 'viewing', startAt: at(24), endAt: at(25), propertyId: villa.id }).expect(400);
    expect(bad.body.code).toBe('VIEWING_LINKS');
    const res = await as('agent').post('/api/calendar/events', { type: 'viewing', title: 'Visita RV0601', startAt: at(24), endAt: at(25), propertyId: villa.id, buyerIds: [ana.id] }).expect(201);
    viewingId = res.body.id;
    expect(res.body.property.reference).toBe('RV0601');
    expect(res.body.buyers[0].id).toBe(ana.id);
    const kinds = await db.getRepository(Activity).find({ where: { type: 'viewing' } });
    expect(kinds.map((a) => a.objectKey).sort()).toEqual(['buyer', 'property']);
  });

  it('warns about a clash for the same agent or the same property, unless forced', async () => {
    const clash = await as('agent').post('/api/calendar/events', { type: 'call', title: 'Llamada', startAt: at(24.5), endAt: at(26) }).expect(409);
    expect(clash.body.code).toBe('CLASH');
    expect(clash.body.clashes[0]).toMatchObject({ id: viewingId, reason: 'person' });
    const prop = await as('agent2').post('/api/calendar/events', { type: 'valuation', startAt: at(24.5), endAt: at(26), propertyId: villa.id }).expect(409);
    expect(prop.body.clashes[0].reason).toBe('property');
    await as('agent').post('/api/calendar/events', { type: 'call', title: 'Llamada', startAt: at(24.5), endAt: at(26), force: true }).expect(201);
  });

  it('keeps each agent’s calendar private and lets a manager see the team', async () => {
    await as('agent2').get(`/api/calendar/events/${viewingId}`).expect(403);
    const from = at(0);
    const to = at(72);
    const mine = await as('agent2').get(`/api/calendar/events?from=${from}&to=${to}&userIds=${userId.agent}`).expect(200);
    expect(mine.body.find((e: any) => e.id === viewingId)).toBeUndefined();
    const team = await as('manager').get(`/api/calendar/events?from=${from}&to=${to}&userIds=${userId.agent},${userId.agent2}`).expect(200);
    expect(team.body.map((e: any) => e.id)).toContain(viewingId);
    // Putting an appointment in a colleague's calendar: managers yes, agents no.
    await as('agent2').post('/api/calendar/events', { type: 'call', startAt: at(48), endAt: at(49), userId: userId.agent }).expect(403);
    await as('manager').post('/api/calendar/events', { type: 'call', startAt: at(50), endAt: at(51), userId: userId.agent2 }).expect(201);
    expect(await notes('agent2', 'event_created')).toHaveLength(1);
  });

  it('writes the viewing confirmation in the buyer’s language', async () => {
    const res = await as('agent').get(`/api/calendar/events/${viewingId}/confirmation/${ana.id}`).expect(200);
    expect(res.body.text).toMatch(/^Hola Ana, te confirmo la visita a RV0601/);
    expect(res.body.phone).toBe('+34612345678');
  });

  it('takes the viewing report and remembers that the buyer did not like it', async () => {
    await as('agent').post(`/api/calendar/events/${viewingId}/report`, { entries: [{ buyerId: ana.id, outcome: 'not_interested', rating: 2, comment: 'Demasiado lejos' }] }).expect(201);
    const e = await db.getRepository(CalendarEvent).findOneByOrFail({ id: viewingId });
    expect(e.status).toBe('done');
    const matches = await as('agent').get(`/api/matching/buyers/${ana.id}`).expect(200);
    expect(matches.body.items).toHaveLength(0);
    const all = await as('agent').get(`/api/matching/buyers/${ana.id}?includeRejected=true`).expect(200);
    expect(all.body.items[0].state).toBe('rejected');
    const report = await db.getRepository(Activity).findOne({ where: { recordId: ana.id, type: 'viewing_report' } });
    expect(report?.meta).toMatchObject({ outcome: 'not_interested', reference: 'RV0601' });
  });

  // ---------- tasks ----------

  it('lets an agent plan their own day', async () => {
    const t = await as('agent').post('/api/tasks', { title: 'Llamar a Ana', dueAt: ymdInZone(new Date(), 'Europe/Madrid'), objectKey: 'buyer', recordId: ana.id }).expect(201);
    expect(t.body).toMatchObject({ assigneeId: userId.agent, status: 'open', record: { id: ana.id } });
    const today = await as('agent').get('/api/tasks?view=today').expect(200);
    expect(today.body.map((x: any) => x.id)).toContain(t.body.id);
    const day = await as('agent').get('/api/work/my-day').expect(200);
    expect(day.body.counts.today).toBeGreaterThanOrEqual(1);
    // The buyer list shows the next open task, and "mine" filters to the agent's own buyers.
    const mine = await as('agent').get('/api/contacts/buyers?responsibleUserId=me&pageSize=500').expect(200);
    const row = mine.body.items.find((x: any) => x.id === ana.id);
    expect(row?.nextStep).toMatchObject({ title: 'Llamar a Ana' });
    expect(mine.body.items.every((x: any) => x.responsibleUserId === userId.agent)).toBe(true);
    await as('agent').post(`/api/tasks/${t.body.id}/complete`).expect(201);
    expect(await db.getRepository(Activity).findOne({ where: { recordId: ana.id, type: 'task_done' } })).toBeTruthy();
    // An agent cannot give tasks to colleagues, nor see theirs.
    await as('agent').post('/api/tasks', { title: 'Para otro', assigneeId: userId.agent2 }).expect(403);
    await as('agent2').get(`/api/tasks/${t.body.id}`).expect(403);
  });

  it('lets a manager delegate, and hear back when it is done', async () => {
    const t = await as('manager').post('/api/tasks', { title: 'Actualizar al propietario', assigneeId: userId.agent, dueAt: at(-2), dueAllDay: false, recurrence: 'weekly' }).expect(201);
    expect(await notes('agent', 'task_assigned')).toHaveLength(1);
    const overdue = await as('agent').get('/api/tasks?view=overdue').expect(200);
    expect(overdue.body.find((x: any) => x.id === t.body.id)?.overdue).toBe(true);
    await as('agent').post(`/api/tasks/${t.body.id}/complete`).expect(201);
    expect(await notes('manager', 'task_done')).toHaveLength(1);
    // The weekly task comes back for next time, in the future.
    const next = await db.getRepository(Task).find({ where: { title: 'Actualizar al propietario', status: 'open' } });
    expect(next).toHaveLength(1);
    expect(next[0].dueAt!.getTime()).toBeGreaterThan(Date.now());
    const theirs = await as('manager').get(`/api/tasks?view=open&assignee=${userId.agent}`).expect(200);
    expect(theirs.body.map((x: any) => x.id)).toContain(next[0].id);
  });

  it('stops a notification group for the person who turned it off, and keeps a profile photo', async () => {
    await as('agent2').patch('/api/me', { mutedNotifications: ['tasks'] }).expect(200);
    await as('agent2').patch('/api/me', { mutedNotifications: ['nonsense'] }).expect(400);
    await as('manager').post('/api/tasks', { title: 'Llamar al notario', assigneeId: userId.agent2, dueAt: at(5), dueAllDay: false }).expect(201);
    expect(await notes('agent2', 'task_assigned')).toHaveLength(0);
    await as('agent2').patch('/api/me', { mutedNotifications: [] }).expect(200);
    await as('manager').post('/api/tasks', { title: 'Enviar nota simple', assigneeId: userId.agent2, dueAt: at(6), dueAllDay: false }).expect(201);
    expect(await notes('agent2', 'task_assigned')).toHaveLength(1);

    // Saved list filters stay with the person.
    const view = { id: 'v1', page: 'buyers', name: 'Mis calientes', query: 'agent=me&stage=negotiating' };
    const saved = await as('agent2').patch('/api/me', { savedViews: [view] }).expect(200);
    expect(saved.body.savedViews).toEqual([view]);
    await as('agent2').patch('/api/me', { savedViews: [{ ...view, page: 'nowhere' }] }).expect(400);
    expect((await as('agent').get('/api/auth/me').expect(200)).body.user.savedViews).toEqual([]);
    expect((await as('agent2').get('/api/auth/me').expect(200)).body.user.savedViews).toEqual([view]);

    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
    await http().post('/api/me/avatar').set(H).set('Cookie', cookie.agent).attach('file', Buffer.from('not a picture'), 'x.png').expect(400);
    const up = await http().post('/api/me/avatar').set(H).set('Cookie', cookie.agent).attach('file', png, 'me.png').expect(201);
    expect(up.body.avatarUrl).toMatch(/^\/api\/users\/.+\/avatar\/[0-9a-f]{16}\.png$/);
    const pic = await as('manager').get(up.body.avatarUrl).expect(200);
    expect(pic.headers['content-type']).toBe('image/png');
    const dir = await as('manager').get('/api/users/directory').expect(200);
    expect(dir.body.find((u: any) => u.id === userId.agent).avatarUrl).toBe(up.body.avatarUrl);
    await as('agent').del('/api/me/avatar').expect(200);
    await as('manager').get(up.body.avatarUrl).expect(404);
  });

  // ---------- automatic follow-ups ----------

  it('makes the follow-ups once, and only for the rules that are on', async () => {
    const buyers = db.getRepository(Buyer);
    const longAgo = new Date(Date.now() - 20 * DAY);
    const quiet = await buyers.save(buyers.create({ firstName: 'Bruno', stage: 'negotiating', responsibleUserId: userId.agent2, createdAt: longAgo, stageChangedAt: longAgo, contactedAt: longAgo } as any) as any);
    await db.query('UPDATE buyer SET created_at = $1 WHERE id = $2', [longAgo, quiet.id]);
    const today = new Date().toISOString().slice(0, 10);
    const held = await buyers.save(buyers.create({ firstName: 'Carla', stage: 'on_hold', onHoldUntil: today, responsibleUserId: userId.agent, preApprovalExpiresAt: today } as any) as any);
    const wide = await buyers.save(buyers.create({ firstName: 'Diego', stage: 'actively_searching', stageChangedAt: new Date(), responsibleUserId: userId.agent2, maxBudget: 350_000 } as any) as any);
    // A viewing that ended an hour ago with no report.
    const past = await as('agent2').post('/api/calendar/events', { type: 'viewing', startAt: at(-2), endAt: at(-1), propertyId: flat.id, buyerIds: [wide.id] }).expect(201);
    // The villa's energy certificate runs out in ten days; the flat dropped its price today.
    await db.getRepository(Property).update({ id: villa.id }, { energyCertificateExpiresAt: new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10) });
    await db.getRepository(PropertyPriceChange).save({ propertyId: flat.id, oldPrice: 320_000, newPrice: 300_000, source: 'crm' } as any);

    const auto = app.get(AutomationsService);
    const first = await auto.runAll();
    expect(first.buyerNoContact).toBe(1);
    expect(first.onHoldReturn).toBe(1);
    expect(first.viewingReport).toBe(1);
    expect(first.viewingFeedback).toBe(1);
    expect(first.documentExpiry).toBe(2);
    expect(first.newListingAlert).toBe(1);
    const task = await db.getRepository(Task).findOneOrFail({ where: { recordId: quiet.id, automationKey: `buyer_no_contact:${quiet.id}:${longAgo.toISOString().slice(0, 10)}` } });
    expect(task.assigneeId).toBe(userId.agent2);
    expect(await db.getRepository(Task).findOne({ where: { recordId: held.id } })).toBeTruthy();
    expect((await notes('agent2', 'viewing_report_due'))[0].recordId).toBe(past.body.id);
    expect((await notes('agent2', 'match_new_listing'))[0].recordId).toBe(flat.id);
    expect(first.propertyNoViewing).toBe(1);

    // Running again changes nothing.
    const second = await auto.runAll();
    expect(Object.values(second).reduce((s, n) => s + n, 0)).toBe(0);

    // The admin switches the follow-up for quiet buyers off.
    const settings = await as('admin').get('/api/settings/agency').expect(200);
    expect(settings.body.automations.buyerNoContact.days).toBe(14);
    await as('admin').put('/api/settings/agency', { ...settings.body, automations: { ...settings.body.automations, buyerNoContact: { ...settings.body.automations.buyerNoContact, enabled: false } } }).expect(200);
    await db.query(`DELETE FROM task WHERE automation_key LIKE 'buyer_no_contact:%'`);
    expect((await auto.runAll()).buyerNoContact).toBe(0);
    await as('manager').post('/api/settings/automations/run').expect(403);
  });
});
