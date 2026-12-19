import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { emptySearchCriteria } from '@realvilla/shared';
import { createHash, createHmac } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { MatchingService } from './modules/matching/matching.service';
import { SettingsService } from './modules/settings/settings.service';
import { Activity, Buyer, CalendarEvent, Deal, Notification, Owner, OwnerProperty, Property, RecordDocument, Role, Task, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { MailService } from './modules/mail/mail.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';
import { WebsiteSyncService } from './modules/website/website-sync.service';
import { AutomationsService } from './modules/work/automations.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
const DAY = 86_400_000;
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(64, 32)]);
const SECRET = process.env.LEADS_WEBHOOK_SECRET!;
const sign = (body: string, t = Date.now()) => `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${body}`).digest('base64url')}`;
const ymd = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

describe('Phase 4: deals, offers, documents, commissions and owner reports', () => {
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
    upload: (url: string, fields: Record<string, string>, file: Buffer, name: string) => {
      let r = http().post(url).set(H).set('Cookie', cookie[who]);
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return r.attach('file', file, name);
    },
  });

  let villa: Property;
  let flat: Property;
  let ana: Buyer;
  let bob: Buyer;
  let olga: Owner;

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
    await signIn('marketing', 'marketing_assistant');
    const props = db.getRepository(Property);
    villa = await props.save(props.create({ reference: 'RV0701', titleEs: 'Villa del trato', responsibleUserId: userId.agent, status: 'available', statusChangedAt: new Date(), municipality: 'adeje', propertyType: 'villa', price: 500_000 } as any) as any);
    flat = await props.save(props.create({ reference: 'RV0702', titleEs: 'Piso web', responsibleUserId: userId.agent2, status: 'available', statusChangedAt: new Date(), municipality: 'arona', propertyType: 'apartment', price: 250_000 } as any) as any);
    const buyer = (first: string, responsible: string) =>
      db.getRepository(Buyer).save(
        db.getRepository(Buyer).create({ firstName: first, lastName: 'Test', email: `${first.toLowerCase()}@example.com`, stage: 'actively_searching', stageChangedAt: new Date(), responsibleUserId: responsible, searchCriteria: emptySearchCriteria() }),
      );
    ana = await buyer('Ana', userId.agent);
    bob = await buyer('Bob', userId.agent2);
    olga = await db.getRepository(Owner).save(
      db.getRepository(Owner).create({ firstName: 'Olga', lastName: 'Owner', email: 'olga@example.com', preferredLanguage: 'es', stage: 'on_market', stageChangedAt: new Date(), responsibleUserId: userId.agent, feeType: 'percentage', feeValue: 4 } as any) as any,
    );
    await db.getRepository(OwnerProperty).insert({ ownerId: olga.id, propertyId: villa.id, role: 'owner' });
  });

  afterAll(async () => {
    await app.get(WebsiteSyncService).drain();
    await app.close();
  });

  let dealId: string;

  it('starts a deal from an offer and moves the buyer and the owner along', async () => {
    await as('marketing').post('/api/deals', { buyerId: ana.id, propertyId: villa.id, offerAmount: 450_000 }).expect(403);
    const res = await as('agent').post('/api/deals', { buyerId: ana.id, propertyId: villa.id, offerAmount: 450_000, offerExpiresAt: new Date(Date.now() + 3 * DAY).toISOString() }).expect(201);
    dealId = res.body.id;
    expect(res.body).toMatchObject({ stage: 'offer_made', ownerId: olga.id, buyerName: 'Ana Test', ownerName: 'Olga Owner', offerAmount: 450_000 });
    expect(res.body.offers).toHaveLength(1);
    // The seller's fee comes from the owner's agreement.
    expect(res.body).toMatchObject({ sellerFeeType: 'percentage', sellerFeeValue: 4 });
    expect((await db.getRepository(Buyer).findOneByOrFail({ id: ana.id })).stage).toBe('negotiating');
    expect((await db.getRepository(Owner).findOneByOrFail({ id: olga.id })).stage).toBe('offer_received');
    // A deadline task for the offer's expiry.
    const tasks = await db.getRepository(Task).find({ where: { objectKey: 'deal', recordId: dealId } as any });
    expect(tasks.some((t) => t.automationKey?.includes('offerExpiresAt'))).toBe(true);
    // Another agent cannot open it.
    await as('agent2').get(`/api/deals/${dealId}`).expect(403);
    const list = await as('agent2').get('/api/deals').expect(200);
    expect(list.body.items).toHaveLength(0);
  });

  it('records offer rounds and sets the agreed price when one is accepted', async () => {
    const counter = await as('agent').post(`/api/deals/${dealId}/offers`, { party: 'seller', amount: 480_000 }).expect(201);
    expect(counter.body.stage).toBe('counter_offer');
    const open = counter.body.offers.find((o: any) => o.status === 'open');
    expect(open).toMatchObject({ party: 'seller', amount: 480_000 });
    expect(counter.body.offers.filter((o: any) => o.status === 'superseded')).toHaveLength(1);
    const accepted = await as('agent').post(`/api/deals/${dealId}/offers/${open.id}/answer`, { answer: 'accepted' }).expect(201);
    expect(accepted.body).toMatchObject({ stage: 'accepted', agreedPrice: 480_000 });
  });

  it('asks for each stage’s fields and lists the documents still missing', async () => {
    const bad = await as('agent').patch(`/api/deals/${dealId}`, { stage: 'reservation' }).expect(400);
    expect(bad.body.fields).toEqual(expect.arrayContaining(['reservationDeposit', 'reservationDate']));
    const ok = await as('agent').patch(`/api/deals/${dealId}`, { stage: 'reservation', reservationDeposit: 10_000, reservationDate: ymd(0) }).expect(200);
    // The buyer moves to reserved with the deal (audit B8).
    const buyerNow = await as('agent').get(`/api/contacts/buyers/${ok.body.buyerId}`).expect(200);
    expect(buyerNow.body.stage).toBe('reserved');
    const reservation = ok.body.checklist.find((c: any) => c.stage === 'reservation');
    expect(reservation.documents).toEqual([
      { category: 'reservation_contract', present: false },
      { category: 'deposit_receipt', present: false },
    ]);
  });

  let docId: string;

  it('keeps documents on the deal, with versions, and only for those who may see them', async () => {
    const up = await as('agent').upload('/api/documents', { objectKey: 'deal', recordId: dealId, category: 'reservation_contract', title: 'Reserva firmada' }, PDF, 'reserva.pdf').expect(201);
    docId = up.body.id;
    expect(up.body).toMatchObject({ category: 'reservation_contract', status: 'draft', currentVersion: 1 });
    // A renamed file does not pass as a PDF.
    await as('agent').upload('/api/documents', { objectKey: 'deal', recordId: dealId, category: 'other' }, Buffer.from('MZ not a pdf'), 'virus.pdf').expect(400);
    // Signed needs who and when.
    await as('agent').patch(`/api/documents/${docId}`, { status: 'signed' }).expect(400);
    await as('agent').patch(`/api/documents/${docId}`, { status: 'signed', signedBy: 'Ana Test, Olga Owner', signedAt: ymd(0) }).expect(200);
    const v2 = await as('agent').upload(`/api/documents/${docId}/versions`, {}, PDF, 'reserva-v2.pdf').expect(201);
    expect(v2.body.currentVersion).toBe(2);
    expect(v2.body.versions).toHaveLength(2);
    const file = await as('agent').get(`/api/documents/${docId}/file`).expect(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toMatch(/^inline/);
    expect(file.headers['cache-control']).toContain('no-store');
    const dl = await as('agent').get(`/api/documents/${docId}/file?version=1&download=1`).expect(200);
    expect(dl.headers['content-disposition']).toMatch(/^attachment/);
    // The checklist sees it now.
    const deal = await as('agent').get(`/api/deals/${dealId}`).expect(200);
    expect(deal.body.checklist.find((c: any) => c.stage === 'reservation').documents[0]).toEqual({ category: 'reservation_contract', present: true });
    // Another agent: not found.
    await as('agent2').get(`/api/documents/${docId}`).expect(404);
    await as('agent2').get(`/api/documents/${docId}/file`).expect(404);
    // The deposit receipt is a sensitive document: the marketing assistant cannot see it.
    const receipt = await as('agent').upload('/api/documents', { objectKey: 'deal', recordId: dealId, category: 'deposit_receipt' }, PDF, 'receipt.pdf').expect(201);
    await as('marketing').get(`/api/documents/${receipt.body.id}`).expect(404);
    await as('manager').get(`/api/documents/${receipt.body.id}`).expect(200);
    const listed = await as('agent').get(`/api/documents?objectKey=deal&recordId=${dealId}`).expect(200);
    expect(listed.body.map((d: any) => d.category).sort()).toEqual(['deposit_receipt', 'reservation_contract']);
  });

  it('reserves the property at arras and makes the deadline tasks and the notary appointment', async () => {
    await as('agent').patch(`/api/deals/${dealId}`, { stage: 'arras_signed' }).expect(400);
    const notaryAt = new Date(Date.now() + 40 * DAY).toISOString();
    const res = await as('agent')
      .patch(`/api/deals/${dealId}`, { stage: 'arras_signed', arrasDeposit: 48_000, arrasSignedAt: ymd(0), arrasType: 'penitenciales', completionDeadline: ymd(60), notaryAt, notaryName: 'Notaría Adeje' })
      .expect(200);
    expect(res.body.stage).toBe('arras_signed');
    expect((await db.getRepository(Property).findOneByOrFail({ id: villa.id })).status).toBe('reserved');
    expect((await db.getRepository(Buyer).findOneByOrFail({ id: ana.id })).stage).toBe('reserved');
    const tasks = await db.getRepository(Task).find({ where: { objectKey: 'deal', recordId: dealId, status: 'open' } as any });
    expect(tasks.some((t) => t.automationKey?.includes('completionDeadline'))).toBe(true);
    const notary = await db.getRepository(CalendarEvent).find({ where: { type: 'notary', propertyId: villa.id } });
    expect(notary).toHaveLength(1);
  });

  it('works out the commission and shows an agent only their own share', async () => {
    const splits = [
      { role: 'agency', userId: null, percent: 50 },
      { role: 'listing', userId: userId.agent, percent: 30 },
      { role: 'selling', userId: userId.agent2, percent: 20 },
    ];
    await as('manager').patch(`/api/deals/${dealId}`, { splits: [{ role: 'agency', userId: null, percent: 90 }] }).expect(400);
    const m = await as('manager').patch(`/api/deals/${dealId}`, { splits, buyerFeeType: 'percentage', buyerFeeValue: 0 }).expect(200);
    // 4% of 480,000 = 19,200 net.
    expect(m.body.commission.net).toBe(19_200);
    expect(m.body.commission.lines.map((l: any) => l.amount)).toEqual([9_600, 5_760, 3_840]);
    const a = await as('agent').get(`/api/deals/${dealId}`).expect(200);
    expect(a.body.commission.lines).toHaveLength(1);
    expect(a.body.commission.lines[0]).toMatchObject({ userId: userId.agent, amount: 5_760 });
    expect(a.body.splits).toHaveLength(1);
    await as('agent').patch(`/api/deals/${dealId}`, { commissionStatus: 'invoiced' }).expect(403);
    const mine = await as('agent').get('/api/deals/commissions').expect(200);
    expect(mine.body.totals.mine).toBe(5_760);
  });

  it('needs a reason and the deposit outcome when a deal falls through, then frees the records', async () => {
    await as('agent').patch(`/api/deals/${dealId}`, { stage: 'fallen_through' }).expect(400);
    const noDeposit = await as('agent').patch(`/api/deals/${dealId}`, { stage: 'fallen_through', stageReason: 'buyer_withdrew' }).expect(400);
    expect(noDeposit.body.fields).toEqual(['depositOutcome']);
    await as('agent').patch(`/api/deals/${dealId}`, { stage: 'fallen_through', stageReason: 'buyer_withdrew', depositOutcome: 'kept_by_seller' }).expect(200);
    expect((await db.getRepository(Property).findOneByOrFail({ id: villa.id })).status).toBe('available');
    expect((await db.getRepository(Buyer).findOneByOrFail({ id: ana.id })).stage).toBe('actively_searching');
    expect((await db.getRepository(Owner).findOneByOrFail({ id: olga.id })).stage).toBe('on_market');
    const open = await db.getRepository(Task).count({ where: { objectKey: 'deal', recordId: dealId, status: 'open' } as any });
    expect(open).toBe(0);
  });

  it('turns a website offer into a deal with its files', async () => {
    const payload = { id: `deal-test-${Date.now()}`, form: 'offer', name: 'Klaus Weber', email: 'klaus@example.com', propertyCode: 'RV0702', offer: { amount: 240_000, depositAmount: 500, idNumber: 'X1234567Z', conditions: 'Subject to survey', validUntil: new Date(Date.now() + 5 * DAY).toISOString() } };
    const full = { ...payload, files: [{ field: 'receipt', fileName: 'receipt.pdf', sha256: createHash('sha256').update(PDF).digest('hex') }] };
    const data = JSON.stringify(full);
    await http().post('/api/webhooks/website/leads').set('x-realvilla-signature', sign(data)).field('data', data).attach('receipt', PDF, 'receipt.pdf').expect(200);
    const deal = await db.getRepository(Deal).findOneOrFail({ where: { propertyId: flat.id } });
    expect(deal).toMatchObject({ source: 'website', offerAmount: 240_000, reservationDeposit: 500, conditions: 'Subject to survey', responsibleUserId: userId.agent2 });
    const docs = await db.getRepository(RecordDocument).find({ where: { objectKey: 'deal', recordId: deal.id } });
    expect(docs.map((d) => d.category)).toEqual(['deposit_receipt']);
    // The listing agent sees it with the deposit button.
    const seen = await as('agent2').get(`/api/deals/${deal.id}`).expect(200);
    expect(seen.body.buyerName).toBe('Klaus Weber');
    const got = await as('agent2').post(`/api/deals/${deal.id}/deposit-received`).expect(201);
    expect(got.body.depositReceivedAt).toBeTruthy();
  });

  it('builds the owner report without buyer names and emails it', async () => {
    await db.getRepository(CalendarEvent).insert({
      type: 'viewing',
      title: 'Viewing',
      startAt: new Date(Date.now() - 2 * DAY),
      endAt: new Date(Date.now() - 2 * DAY + 3_600_000),
      userId: userId.agent,
      propertyId: villa.id,
      buyerIds: [bob.id],
      status: 'done',
      report: [{ buyerId: bob.id, outcome: 'interested', rating: 4, comment: 'Loved the terrace' }],
    } as any);
    const q = `from=${ymd(-30)}&to=${ymd(1)}`;
    await as('agent2').get(`/api/owners/${olga.id}/report?${q}`).expect(403);
    const r = await as('agent').get(`/api/owners/${olga.id}/report?${q}`).expect(200);
    expect(r.body.locale).toBe('es');
    const p = r.body.properties[0];
    expect(p.reference).toBe('RV0701');
    expect(p.viewings).toHaveLength(1);
    expect(p.viewings[0]).toMatchObject({ visitors: 1, ratings: [4], comments: ['Loved the terrace'] });
    expect(p.offers.map((o: any) => o.amount)).toEqual([450_000, 480_000]);
    expect(r.body.html).not.toContain('Ana');
    expect(r.body.html).not.toContain('Bob');
    expect(r.body.html).toContain('480.000');
    const mail = app.get(MailService);
    const before = mail.outbox.length;
    await as('agent').post(`/api/owners/${olga.id}/report/send`, { from: ymd(-30), to: ymd(1), note: 'Un saludo' }).expect(201);
    expect(mail.outbox.length).toBe(before + 1);
    expect(mail.outbox.at(-1)).toMatchObject({ to: 'olga@example.com' });
    expect(mail.outbox.at(-1)!.html).toContain('Un saludo');
  });

  it('reminds about documents that expire', async () => {
    const doc = await as('agent').upload('/api/documents', { objectKey: 'buyer', recordId: ana.id, category: 'id_document', expiresAt: ymd(5) }, PDF, 'dni.pdf').expect(201);
    expect(doc.body.expiresAt).toBe(ymd(5));
    const run = await app.get(AutomationsService).runAll();
    expect(run.documentExpiry).toBeGreaterThanOrEqual(1);
  });

  it('checks the commission settings', async () => {
    const s = await as('admin').get('/api/settings/agency').expect(200);
    expect(s.body.commissions.vatPercent).toBe(7);
    const bad = { ...s.body, commissions: { ...s.body.commissions, splitTemplates: [{ key: 'x', label: 'X', lines: [{ role: 'agency', percent: 70 }] }], defaultTemplateKey: 'x' } };
    await as('admin').put('/api/settings/agency', bad).expect(400);
    const good = { ...s.body, commissions: { ...s.body.commissions, vatPercent: 21, vatLabel: 'IVA' } };
    const saved = await as('admin').put('/api/settings/agency', good).expect(200);
    expect(saved.body.commissions).toMatchObject({ vatPercent: 21, vatLabel: 'IVA' });
  });

  it('lets the listing agent on a colleague’s deal read it, record offers and read the buyer, but not change it', async () => {
    const props = db.getRepository(Property);
    const home = await props.save(props.create({ reference: 'RV0703', titleEs: 'Casa compartida', responsibleUserId: userId.agent, status: 'available', statusChangedAt: new Date(), municipality: 'adeje', propertyType: 'villa', price: 300_000 } as any) as any);
    const carla = await db.getRepository(Buyer).save(
      db.getRepository(Buyer).create({ firstName: 'Carla', lastName: 'Test', email: 'carla@example.com', stage: 'actively_searching', stageChangedAt: new Date(), responsibleUserId: userId.agent2, searchCriteria: emptySearchCriteria() }),
    );
    const created = await as('agent2').post('/api/deals', { buyerId: carla.id, propertyId: home.id, offerAmount: 280_000 }).expect(201);
    const id = created.body.id;
    // The listing agent (agent) takes part in agent2's deal.
    const seen = await as('agent').get(`/api/deals/${id}`).expect(200);
    expect(seen.body.fieldAccess.general).toBe('read');
    expect(seen.body.can).toMatchObject({ edit: true, stage: false, offers: true });
    const bad = await as('agent').patch(`/api/deals/${id}`, { sellingAgentId: userId.agent }).expect(403);
    expect(bad.body.code).toBe('FIELD_FORBIDDEN');
    await as('agent').patch(`/api/deals/${id}`, { stage: 'accepted' }).expect(403);
    await as('agent').post(`/api/deals/${id}/offers`, { party: 'seller', amount: 295_000 }).expect(201);
    const list = await as('agent').get('/api/deals').expect(200);
    expect(list.body.items.find((x: any) => x.id === id).canChangeStage).toBe(false);
    // The buyer link on the deal opens for the listing agent, read only.
    const buyer = await as('agent').get(`/api/contacts/buyers/${carla.id}`).expect(200);
    expect(buyer.body.visibility).toBe('full');
    expect(buyer.body.email).toBe('carla@example.com');
    expect(buyer.body.permissions.edit).toBe(false);
    expect(buyer.body.shares).toEqual([]);
    // When the agency lets participants change the general fields, the change is on the timeline and agent2 is told.
    const s = await as('admin').get('/api/settings/agency').expect(200);
    await as('admin').put('/api/settings/agency', { ...s.body, dealParticipantEdits: ['offer', 'general'] }).expect(200);
    await as('agent').patch(`/api/deals/${id}`, { title: 'Casa compartida: Carla' }).expect(200);
    const changes = await db.getRepository(Activity).find({ where: { objectKey: 'deal', recordId: id, type: 'updated' } as any });
    expect(changes).toHaveLength(1);
    expect(changes[0]!.userId).toBe(userId.agent);
    expect((changes[0]!.meta as any).changes).toEqual([{ field: 'title', group: 'general', from: created.body.title, to: 'Casa compartida: Carla' }]);
    const told = await db.getRepository(Notification).findBy({ userId: userId.agent2, type: 'deal_updated' });
    expect(told).toHaveLength(1);
    await as('admin').put('/api/settings/agency', s.body).expect(200);
  });
  it('lets settings change what a deal stage does to the buyer, owner and property', async () => {
    const meta = await as('admin').get('/api/metadata').expect(200);
    const pipe = meta.body.pipelines.find((p: any) => p.objectKey === 'deal');
    const body = (patch: (s: any) => any) =>
      pipe.stages.map((s: any) => patch({ id: s.id, key: s.key, labelEn: s.labelEn, labelEs: s.labelEs, color: s.color, kind: s.kind, requiresReason: s.requiresReason, requiredFields: s.requiredFields, requiredDocuments: s.requiredDocuments, isActive: s.isActive }));
    // A stage key that the buyer pipeline doesn't have is refused, and nothing is saved.
    const bad = await as('admin').put(`/api/pipelines/${pipe.id}/stages`, body((s) => (s.key === 'offer_made' ? { ...s, cascade: { buyer: 'nope' } } : s))).expect(400);
    expect(bad.body.code).toBe('BAD_CASCADE');
    // Only people who may change settings can change it.
    await as('agent').put(`/api/pipelines/${pipe.id}/stages`, body((s) => s)).expect(403);
    // An offer now moves the buyer only, and to a different stage than the built-in rule.
    const saved = await as('admin').put(`/api/pipelines/${pipe.id}/stages`, body((s) => (s.key === 'offer_made' ? { ...s, cascade: { buyer: 'reserved' } } : s))).expect(200);
    expect(saved.body.find((s: any) => s.key === 'offer_made').cascade).toEqual({ buyer: 'reserved' });
    // Stages that were sent without a rule keep the built-in one.
    expect(saved.body.find((s: any) => s.key === 'reservation').cascade).toBeNull();
    const props = db.getRepository(Property);
    const home = await props.save(props.create({ reference: 'RV0704', titleEs: 'Casa regla', responsibleUserId: userId.agent, status: 'available', statusChangedAt: new Date(), municipality: 'adeje', propertyType: 'villa', price: 200_000 } as any) as any);
    const owner = await db.getRepository(Owner).save(
      db.getRepository(Owner).create({ firstName: 'Omar', lastName: 'Owner', email: 'omar@example.com', stage: 'on_market', stageChangedAt: new Date(), responsibleUserId: userId.agent } as any) as any,
    );
    await db.getRepository(OwnerProperty).insert({ ownerId: owner.id, propertyId: home.id, role: 'owner' });
    const dina = await db.getRepository(Buyer).save(
      db.getRepository(Buyer).create({ firstName: 'Dina', lastName: 'Test', email: 'dina@example.com', stage: 'actively_searching', stageChangedAt: new Date(), responsibleUserId: userId.agent, searchCriteria: emptySearchCriteria() }),
    );
    await as('agent').post('/api/deals', { buyerId: dina.id, propertyId: home.id, offerAmount: 190_000 }).expect(201);
    expect((await db.getRepository(Buyer).findOneByOrFail({ id: dina.id })).stage).toBe('reserved');
    expect((await db.getRepository(Owner).findOneByOrFail({ id: owner.id })).stage).toBe('on_market');
    // Back to the built-in rule.
    const reset = await as('admin').put(`/api/pipelines/${pipe.id}/stages`, body((s) => (s.key === 'offer_made' ? { ...s, cascade: null } : s))).expect(200);
    expect(reset.body.find((s: any) => s.key === 'offer_made').cascade).toBeNull();
  });

  it('keeps owner and property assignments aligned unless a manager confirms an exception', async () => {
    const created = await as('admin').post('/api/properties', { ownerId: olga.id, titleEn: 'Same agent' }).expect(201);
    expect(created.body.responsibleUserId).toBe(userId.agent);
    const propertyId = created.body.id;
    expect(await db.getRepository(OwnerProperty).existsBy({ propertyId, ownerId: olga.id })).toBe(true);
    const path = `/api/properties/${propertyId}/reassign`;
    await as('manager').post(path, { userId: userId.agent2 }).expect(409);
    await as('manager').post(path, { userId: userId.agent2, confirmDifferent: true }).expect(200);
    await as('agent').put(`/api/contacts/owners/${olga.id}/responsible`, { userId: userId.agent2, confirmDifferent: true }).expect(403);
    const another = await as('agent2').post('/api/properties', { titleEn: 'Align during link' }).expect(201);
    const link = { propertyId: another.body.id, role: 'owner', sharePercent: null };
    const url = `/api/contacts/owners/${olga.id}/properties`;
    await as('agent').post(url, { ...link, decision: 'keep' }).expect(403);
    await as('manager').post(url, link).expect(409);
    await as('manager').post(url, { ...link, decision: 'align' }).expect(201);
    expect((await db.getRepository(Property).findOneByOrFail({ id: link.propertyId })).responsibleUserId).toBe(userId.agent);
  });

  it('coordinates A/B/C/D without leaking restricted buyers, inviting observers or sharing other agents’ splits', async () => {
    await signIn('sellerC', 'agent');
    await signIn('sellerD', 'agent');
    const house = await db.getRepository(Property).save(db.getRepository(Property).create({
      reference: 'RV0833', titleEn: 'Cross-team', responsibleUserId: userId.agent, status: 'available', statusChangedAt: new Date(),
      municipality: 'adeje', propertyType: 'villa', price: 300000,
    }));
    const owner = await db.getRepository(Owner).save(db.getRepository(Owner).create({
      firstName: 'PrivateOwner', responsibleUserId: userId.agent2, stage: 'on_market', stageChangedAt: new Date(),
    }));
    const linkUrl = `/api/contacts/owners/${owner.id}/properties`;
    await as('manager').post(linkUrl, { propertyId: house.id, role: 'owner', sharePercent: null, decision: 'keep' }).expect(201);
    const createBuyer = async (agent: string) => db.getRepository(Buyer).save(db.getRepository(Buyer).create({
      firstName: 'Private' + agent, stage: 'actively_searching', stageChangedAt: new Date(), responsibleUserId: userId[agent],
      maxBudget: 313579, searchCriteria: emptySearchCriteria(),
    }));
    const c = await createBuyer('sellerC');
    const d = await createBuyer('sellerD');
    await app.get(MatchingService).alertNewListing(house.id, 'available', 'cross-test');
    for (const agent of ['agent', 'agent2']) {
      const alerts = await db.getRepository(Notification).findBy({ userId: userId[agent], recordId: house.id, type: 'match_new_listing' });
      expect(alerts.length).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(alerts)).not.toContain(c.firstName);
    }
    await as('sellerC').patch('/api/contacts/buyers/' + c.id, { maxBudget: 313580 }).expect(200);
    const inbox = (await as('agent').get('/api/notifications').expect(200)).body.items;
    expect(inbox.some((n: any) => n.recordId === house.id && n.type === 'match_new_listing')).toBe(true);
    for (const field of [c.id, c.firstName, '313580', 'dedupeKey']) expect(JSON.stringify(inbox)).not.toContain(field);
    const matches = '/api/matching/properties/' + house.id;
    const result = (await as('agent').get(matches).expect(200)).body;
    expect(result.otherAgents).toEqual(expect.arrayContaining([{ agentId: userId.sellerC, count: 1 }, { agentId: userId.sellerD, count: 1 }]));
    for (const secret of [c.id, d.id, 'Privateseller', '313579']) expect(JSON.stringify(result)).not.toContain(secret);
    await as('sellerD').post(matches + '/request', { agentId: userId.sellerC }).expect(403);
    await as('agent').post(matches + '/request', { agentId: userId.sellerC }).expect(201);
    expect((await as('agent').get(matches)).body.items.some((m: any) => m.buyer.id === c.id)).toBe(false);
    const buyerUrl = '/api/contacts/buyers/' + c.id;
    const requests = (await as('sellerC').get(buyerUrl)).body.collaborationRequests;
    expect(requests).toHaveLength(1);
    await as('sellerC').post(buyerUrl + '/collaboration-requests/' + requests[0].id + '/decide', { approve: false }).expect(200);
    const denied = await db.getRepository(Notification).findOneByOrFail({ userId: userId.agent, type: 'collaboration_declined' });
    expect(denied.recordId).toBeNull();
    expect(JSON.stringify(denied)).not.toContain(c.firstName);
    const start = Date.now() + 3 * DAY;
    const event = await as('sellerC').post('/api/calendar/events', {
      type: 'viewing', title: 'Secret buyer meeting', startAt: new Date(start).toISOString(), endAt: new Date(start + 3600000).toISOString(),
      propertyId: house.id, buyerIds: [c.id],
    }).expect(201);
    expect(event.body.attendeeUserIds).toEqual([]);
    for (const agent of ['agent', 'agent2']) {
      await as(agent).get('/api/calendar/events/' + event.body.id).expect(403);
      const notices = await db.getRepository(Notification).findBy({ userId: userId[agent], type: 'event_created' });
      const notice = notices.find((n) => n.title.includes(house.reference));
      expect(notice).toBeDefined();
      expect(JSON.stringify(notice)).not.toContain('Secret buyer');
    }
    const settings = app.get(SettingsService);
    const previous = await settings.getAgency();
    await settings.setAgency({ ...previous, commissions: { ...previous.commissions, defaultTemplateKey: 'cross', splitTemplates: [
      { key: 'cross', label: 'Cross team', lines: [{ role: 'agency', percent: 50 }, { role: 'owner', percent: 10 }, { role: 'listing', percent: 20 }, { role: 'selling', percent: 20 }] },
    ] } }, userId.admin);
    await as('sellerC').post('/api/deals', { buyerId: c.id, propertyId: house.id, offerAmount: 280000, sellingAgentId: userId.sellerD }).expect(403);
    const deal = (await as('sellerC').post('/api/deals', { buyerId: c.id, propertyId: house.id, offerAmount: 280000 }).expect(201)).body;
    expect(deal).toMatchObject({ listingAgentId: userId.agent, ownerAgentId: userId.agent2, buyerAgentId: userId.sellerC, responsibleUserId: userId.sellerC });
    const path = '/api/deals/' + deal.id;
    const b = (await as('agent2').get(path).expect(200)).body;
    expect(b.can.edit).toBe(false);
    expect(b.splits).toEqual([{ role: 'owner', userId: userId.agent2, percent: 10 }]);
    await as('agent2').patch(path, { stage: 'accepted' }).expect(403);
    await as('sellerD').get(path).expect(403);
    await as('sellerC').post(path + '/collaborators', { ids: [userId.sellerD] }).expect(403);
    await as('sellerC').patch(path, { stage: 'reservation', reservationDate: ymd(0), reservationDeposit: 5000 }).expect(200);
    const notices = await db.getRepository(Notification).findBy({ userId: userId.sellerD, recordId: house.id });
    expect(notices.some((n) => n.title.includes('RV0833') && n.dedupeKey?.startsWith('unavailable:'))).toBe(true);
    expect(JSON.stringify(notices)).not.toContain(c.firstName);
    await as('sellerD').get(path).expect(403);
    await as('admin').post(path + '/collaborators', { ids: [userId.sellerD] }).expect(201);
    expect((await as('sellerD').get(path).expect(200)).body.can.edit).toBe(false);
    await as('admin').post(path + '/collaborators', { ids: [] }).expect(201);
    await as('sellerD').get(path).expect(403);
    await settings.setAgency(previous, userId.admin);
  });
});
