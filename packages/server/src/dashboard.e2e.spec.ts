import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { addDaysYmd, periodRange, previousRange, ymdInZone } from '@realvilla/shared';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { SettingsService } from './modules/settings/settings.service';
import { AuditLog, Buyer, CalendarEvent, Deal, DealOffer, Notification, Owner, Property, Role, Task, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { MailService } from './modules/mail/mail.service';
import { DashboardService } from './modules/reports/dashboard.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';
import { WebsiteSyncService } from './modules/website/website-sync.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
const TZ = 'Europe/Madrid';

describe('Phase 6: dashboards, reports and the financial advisor', () => {
  let app: INestApplication;
  let db: DataSource;
  const cookie: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const today = ymdInZone(new Date(), TZ);
  const month = periodRange('month', today);
  const lastMonth = previousRange('month', month);
  const inLastMonth = new Date(`${lastMonth.from}T12:00:00Z`);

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
  });

  let anna: Buyer;
  let ben: Buyer;
  let villa: Property;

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
    await signIn('advisor', 'financial_advisor');

    const buyers = db.getRepository(Buyer);
    const base = { stageChangedAt: new Date(), lastName: 'Test' };
    // The agent's buyers: Anna came this month from the website and bought; Ben is new and nobody called him.
    anna = await buyers.save(buyers.create({ ...base, firstName: 'Anna', stage: 'reserved', responsibleUserId: userId.agent, leadSource: 'website_contact', contactedAt: new Date() } as any) as any);
    ben = await buyers.save(buyers.create({ ...base, firstName: 'Ben', stage: 'new_lead', responsibleUserId: userId.agent, leadSource: 'website_contact' } as any) as any);
    await db.query(`UPDATE buyer SET created_at = now() - interval '5 hours' WHERE id = $1`, [ben.id]);
    // Agent 2: one buyer this month, one from last month.
    await buyers.save(buyers.create({ ...base, firstName: 'Carla', stage: 'qualified', responsibleUserId: userId.agent2, leadSource: 'idealista' } as any) as any);
    const old = await buyers.save(buyers.create({ ...base, firstName: 'Dora', stage: 'lost', responsibleUserId: userId.agent2 } as any) as any);
    await db.query(`UPDATE buyer SET created_at = $2 WHERE id = $1`, [old.id, inLastMonth]);
    // Days at the start of a month can make "this month" one day long: keep Ben inside it.
    if (ymdInZone(new Date(Date.now() - 5 * 3600_000), TZ) < month.from) await db.query(`UPDATE buyer SET created_at = now() WHERE id = $1`, [ben.id]);

    const owners = db.getRepository(Owner);
    await owners.save(owners.create({ ...base, firstName: 'Olga', stage: 'agreement_signed', responsibleUserId: userId.agent, exclusivityExpiresAt: addDaysYmd(today, 10), leadSource: 'referral', contactedAt: new Date() } as any) as any);

    const props = db.getRepository(Property);
    villa = await props.save(props.create({ reference: 'RV0901', status: 'reserved', statusChangedAt: new Date(), titleEs: 'Villa', responsibleUserId: userId.agent, price: 500_000 } as any) as any);
    await props.save(props.create({ reference: 'RV0902', status: 'available', statusChangedAt: new Date(Date.now() - 60 * 86_400_000), titleEs: 'Piso', responsibleUserId: userId.agent2, price: 200_000 } as any) as any);
    await props.save(props.create({ reference: 'RV0903', status: 'sold', statusChangedAt: new Date(), titleEs: 'Casa', responsibleUserId: userId.agent2, price: 300_000 } as any) as any);

    await db.getRepository(CalendarEvent).save({ type: 'viewing', title: 'Visita', startAt: new Date(), endAt: new Date(Date.now() + 3600_000), userId: userId.agent, propertyId: villa.id, buyerIds: [anna.id], status: 'done' } as any);
    const deal = await db.getRepository(Deal).save({
      title: 'Anna · RV0901',
      stage: 'arras_signed',
      stageChangedAt: new Date(),
      buyerId: anna.id,
      propertyId: villa.id,
      responsibleUserId: userId.agent,
      agreedPrice: 500_000,
      sellerFeeType: 'percentage',
      sellerFeeValue: 3,
      splits: [
        { role: 'agency', userId: null, percent: 50 },
        { role: 'listing', userId: userId.agent, percent: 50 },
      ],
      commissionStatus: 'received',
      receivedAt: today,
      completionDeadline: addDaysYmd(today, 20),
    } as any);
    await db.getRepository(DealOffer).save({ dealId: (deal as any).id, party: 'buyer', amount: 480_000, offeredAt: new Date(), status: 'open' } as any);
    await db.getRepository(Task).save({ title: 'Llamar', dueAt: new Date(Date.now() - 86_400_000), assigneeId: userId.agent, status: 'open' } as any);
  });

  afterAll(async () => {
    await app.get(WebsiteSyncService).drain();
    await app.close();
  });

  it('shows the manager the whole agency, with the team and lead sources', async () => {
    const r = await as('manager').get('/api/dashboard?period=month').expect(200);
    const d = r.body;
    expect(d.scope).toBe('agency');
    expect(d.range).toEqual(month);
    const stage = (k: string) => d.buyers.stages.find((s: any) => s.key === k).count;
    expect(stage('reserved')).toBe(1);
    expect(stage('new_lead')).toBe(1);
    expect(stage('lost')).toBe(1);
    expect(d.buyers.newInPeriod).toEqual({ value: 3, previous: 1 });
    expect(d.owners.agreementsExpiring).toBe(1);
    expect(d.properties).toMatchObject({ available: 1, reserved: 1, sold: { value: 1, previous: 0 } });
    expect(d.deals.pendingOffers).toBe(1);
    expect(d.deals.inProgress).toBe(1);
    expect(d.deals.deadlines[0]).toMatchObject({ field: 'completionDeadline', date: addDaysYmd(today, 20) });
    // 3% of 500,000 = 15,000 net, received this month.
    expect(d.commissions.received.value).toBe(15_000);
    expect(d.commissions.mineOnly).toBe(false);
    // Funnel: three new buyers, two qualified (Anna, Carla), one viewing, one offer, no purchase yet.
    expect(d.funnel.map((s: any) => s.count)).toEqual([3, 2, 1, 1, 0]);
    const web = d.sources.find((s: any) => s.source === 'website_contact');
    expect(web).toMatchObject({ leads: 2, converted: 1, label: { es: 'Formulario de contacto web' } });
    const agentRow = d.team.find((t: any) => t.userId === userId.agent);
    expect(agentRow).toMatchObject({ newLeads: 3, overdueTasks: 1, viewings: 1, offers: 1, commission: 7_500 });
    expect(d.team.find((t: any) => t.userId === userId.advisor)).toBeUndefined();
    expect(d.attention).toMatchObject({ overdueTasks: 1, uncontactedLeads: 1, listingsWithoutViewings: 1 });
    expect(d.canExport).toBe(false);
  });

  it('gives an agent only their own figures, and lets a manager look at one agent', async () => {
    const mine = (await as('agent').get('/api/dashboard').expect(200)).body;
    expect(mine.scope).toBe('own');
    expect(mine.team).toBeNull();
    expect(mine.buyers.newInPeriod.value).toBe(2);
    expect(mine.properties.sold.value).toBe(0);
    expect(mine.commissions).toMatchObject({ received: { value: 7_500 }, mineOnly: true });
    expect(mine.attention.listingsWithoutViewings).toBe(0);
    await as('agent').get(`/api/dashboard?agentId=${userId.agent2}`).expect(403);
    const one = (await as('manager').get(`/api/dashboard?agentId=${userId.agent2}`).expect(200)).body;
    expect(one.agentId).toBe(userId.agent2);
    expect(one.buyers.newInPeriod.value).toBe(1);
    expect(one.team).toBeNull();
  });

  it('compares a year and a custom range with the period before', async () => {
    const y = (await as('manager').get('/api/dashboard?period=year').expect(200)).body;
    expect(y.range.from.endsWith('-01-01')).toBe(true);
    expect(y.previousRange.from).toBe(`${Number(y.range.from.slice(0, 4)) - 1}-01-01`);
    const c = (await as('manager').get(`/api/dashboard?period=custom&from=${lastMonth.from}&to=${lastMonth.to}`).expect(200)).body;
    expect(c.range).toEqual(lastMonth);
    expect(c.buyers.newInPeriod.value).toBe(1);
    await as('manager').get('/api/dashboard?period=custom').expect(400);
  });

  it('exports to Excel only for roles allowed to export', async () => {
    await as('manager').get('/api/dashboard/export.xlsx').expect(403);
    await as('agent').get('/api/dashboard/export.xlsx').expect(403);
    const r = await as('admin').get('/api/dashboard/export.xlsx?locale=es').buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(r.headers['content-type']).toContain('spreadsheetml');
    expect((r.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    const logged = await db.getRepository(AuditLog).findOneBy({ action: 'dashboard.exported' });
    expect(logged?.userId).toBe(userId.admin);
  });

  it('emails the monthly summary to the Super Admins once, on the 1st', async () => {
    const svc = app.get(DashboardService);
    const mail = app.get(MailService);
    mail.outbox.length = 0;
    const notFirst = await svc.monthlySummary(new Date(`${month.from.slice(0, 8)}15T10:00:00Z`));
    expect(notFirst.reason).toBe('not_today');
    const first = new Date(`${addDaysYmd(month.to, 1)}T09:00:00Z`);
    const sent = await svc.monthlySummary(first);
    expect(sent).toEqual({ sent: 1, reason: 'sent' });
    expect(mail.outbox).toHaveLength(1);
    expect(mail.outbox[0].to).toBe('admin@example.com');
    expect(mail.outbox[0].text).toContain('Compradores nuevos: 3');
    expect((await svc.monthlySummary(first)).reason).toBe('already_sent');
    await as('admin').put('/api/settings/agency', { ...(await as('admin').get('/api/settings/agency')).body, monthlySummaryEmail: false }).expect(200);
    expect((await svc.monthlySummary(new Date(`${addDaysYmd(month.to, 1).slice(0, 4)}-12-01T09:00:00Z`))).reason).toBe('off');
  });

  it('keeps the financial advisor away from dashboards and needs the buyer consent first', async () => {
    await as('advisor').get('/api/dashboard').expect(403);
    const no = await as('agent').put(`/api/contacts/buyers/${anna.id}/advisor`, { userId: userId.advisor }).expect(400);
    expect(no.body.code).toBe('ADVISOR_CONSENT');
    // Only an outside partner role can be the advisor.
    await as('agent').patch(`/api/contacts/buyers/${anna.id}`, { advisorConsent: true }).expect(200);
    await as('agent').put(`/api/contacts/buyers/${anna.id}/advisor`, { userId: userId.agent2 }).expect(400);
    await as('agent').put(`/api/contacts/buyers/${anna.id}/advisor`, { userId: userId.advisor }).expect(200);
    const told = await db.getRepository(Notification).findOneBy({ userId: userId.advisor, type: 'advisor_assigned' });
    expect(told).toBeTruthy();
  });

  it('logs what the advisor opens and tells the agent when the mortgage status changes', async () => {
    await as('advisor').get(`/api/contacts/buyers/${anna.id}`).expect(200);
    const seen = await db.getRepository(AuditLog).findOneBy({ action: 'buyer.viewed', userId: userId.advisor });
    expect(seen?.recordId).toBe(anna.id);
    await as('advisor').get(`/api/contacts/buyers/${ben.id}`).expect(403);
    await as('advisor').patch(`/api/contacts/buyers/${anna.id}`, { mortgageStatus: 'pre_approved', maxBudget: 520_000 }).expect(200);
    const note = await db.getRepository(Notification).findOneBy({ userId: userId.agent, type: 'advisor_update' });
    expect(note?.title).toContain('preaprobada');
  });

  it('takes the buyer away from the advisor when consent is withdrawn', async () => {
    await as('agent').patch(`/api/contacts/buyers/${anna.id}`, { advisorConsent: false }).expect(200);
    const b = await db.getRepository(Buyer).findOneByOrFail({ id: anna.id });
    expect(b.advisorUserId).toBeNull();
    await as('advisor').get(`/api/contacts/buyers/${anna.id}`).expect(403);
    const list = await as('advisor').get('/api/contacts/buyers').expect(200);
    expect(list.body.items).toHaveLength(0);
  });
});
