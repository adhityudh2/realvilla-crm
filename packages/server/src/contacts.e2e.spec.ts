import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { createHash, createHmac } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { Activity, Buyer, ConsentRecord, Notification, Owner, Property, Role, User, WebsiteEvent } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { LeadsService } from './modules/leads/leads.service';
import { SettingsService } from './modules/settings/settings.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';
import { WebsiteSyncService } from './modules/website/website-sync.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
const SECRET = process.env.LEADS_WEBHOOK_SECRET!;
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(64, 32)]);

const sign = (body: string, t = Date.now()) => `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${body}`).digest('base64url')}`;
let seq = 0;
const leadId = () => `test-${Date.now()}-${seq++}`;

describe('Phase 2: buyers, owners and website leads', () => {
  let app: INestApplication;
  let db: DataSource;
  let leads: LeadsService;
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

  /** What the website's server sends. */
  const sendLead = (payload: Record<string, any>, files: { field: string; name: string; data: Buffer }[] = [], opts: { signature?: string } = {}) => {
    const full = {
      ...payload,
      files: files.length ? files.map((f) => ({ field: f.field, fileName: f.name, sha256: createHash('sha256').update(f.data).digest('hex') })) : undefined,
    };
    const data = JSON.stringify(full);
    let req = http().post('/api/webhooks/website/leads').set('x-realvilla-signature', opts.signature ?? sign(data)).field('data', data);
    for (const f of files) req = req.attach(f.field, f.data, f.name);
    return req;
  };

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
    leads = app.get(LeadsService);
    await signIn('admin', 'super_admin');
    await signIn('manager', 'manager');
    await signIn('agent', 'agent');
    await signIn('agent2', 'agent');
    await signIn('advisor', 'financial_advisor');
    villa = await db.getRepository(Property).save(
      db.getRepository(Property).create({ reference: 'RV0500', titleEn: 'Test villa', responsibleUserId: userId.agent2, status: 'available', municipality: 'adeje' } as any) as any,
    );
  });

  afterAll(async () => {
    await app.get(WebsiteSyncService).drain();
    await app.close();
  });

  let buyerId: string;

  it('lets an agent add a buyer, who starts as a new lead and is theirs', async () => {
    const res = await as('agent').post('/api/contacts/buyers', { values: { firstName: 'Ana', lastName: 'López', phone: '612 345 678', email: 'Ana@Example.com', maxBudget: 400000 } }).expect(201);
    buyerId = res.body.id;
    expect(res.body).toMatchObject({ stage: 'new_lead', responsibleUserId: userId.agent, visibility: 'full', maxBudget: 400000, phone: '612 345 678' });
    const tl = await as('agent').get(`/api/contacts/buyers/${buyerId}/timeline`).expect(200);
    expect(tl.body.map((a: any) => a.type)).toContain('created');
  });

  it('refuses a phone number with letters, since calls and WhatsApp depend on it (B22)', async () => {
    const res = await as('agent').post('/api/contacts/buyers', { values: { firstName: 'Bad', phone: 'abc' } }).expect(400);
    expect(res.body).toMatchObject({ code: 'INVALID_PHONE', field: 'phone' });
    await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { whatsapp: '+34 600-12a' }).expect(400);
    await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { whatsapp: '+44 (20) 7946 0958' }).expect(200);
    await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { whatsapp: null }).expect(200);
  });

  it('stops a second agent from registering the same person (first registered keeps them)', async () => {
    const res = await as('agent2').post('/api/contacts/buyers', { values: { firstName: 'Ana', phone: '+34612345678' } }).expect(409);
    expect(res.body.code).toBe('DUPLICATE_OWNED');
    // The colleague learns the person is registered; with "limited" visibility they see the name and the agent.
    expect(res.body.matches[0]).toMatchObject({ id: buyerId, responsibleUserId: userId.agent, matchedOn: ['phone'] });
    const dup = await as('agent2').get('/api/contacts/duplicates?email=ana@example.com').expect(200);
    expect(dup.body).toHaveLength(1);
  });

  it('shows colleagues only the name, stage and agent of each other’s clients', async () => {
    const list = await as('agent2').get('/api/contacts/buyers').expect(200);
    const row = list.body.items.find((r: any) => r.id === buyerId);
    expect(row.visibility).toBe('limited');
    expect(row.phone).toBeUndefined();
    expect(row.maxBudget).toBeUndefined();
    await as('agent2').patch(`/api/contacts/buyers/${buyerId}`, { phone: '600000000' }).expect(403);
    // The financial advisor sees no buyers until one is assigned to them.
    const adv = await as('advisor').get('/api/contacts/buyers').expect(200);
    expect(adv.body.items).toHaveLength(0);
    // Assignment waits for the buyer's consent to share their data with the advisor.
    const noConsent = await as('agent').put(`/api/contacts/buyers/${buyerId}/advisor`, { userId: userId.advisor }).expect(400);
    expect(noConsent.body.code).toBe('ADVISOR_CONSENT');
    await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { advisorConsent: true }).expect(200);
    await as('agent').put(`/api/contacts/buyers/${buyerId}/advisor`, { userId: userId.advisor }).expect(200);
    const adv2 = await as('advisor').get('/api/contacts/buyers').expect(200);
    expect(adv2.body.items.map((r: any) => r.id)).toEqual([buyerId]);
  });

  it('lets an agent ask to collaborate on a colleague’s client, and the client’s agent answer', async () => {
    const own = await as('agent').post('/api/contacts/buyers', { values: { firstName: 'Clara', lastName: 'Ruiz', phone: '611 999 888' } }).expect(201);
    const id = own.body.id;
    // With the "first registered" rule the colleague asks; nothing is shared until the agent answers.
    const ask = await as('agent2').post(`/api/contacts/buyers/${id}/join`, { message: 'She called me about Adeje' }).expect(200);
    expect(ask.body.status).toBe('pending');
    expect(ask.body.record.visibility).toBe('limited');
    expect(ask.body.record.myCollaborationRequest).toBeTruthy();
    const again = await as('agent2').post(`/api/contacts/buyers/${id}/join`, {}).expect(200);
    expect(again.body.requestId).toBe(ask.body.requestId);
    const notes = await db.getRepository(Notification).findBy({ userId: userId.agent, type: 'collaboration_requested' });
    expect(notes.length).toBe(1);
    // The client's agent sees the request and can share without a manager.
    const seen = await as('agent').get(`/api/contacts/buyers/${id}`).expect(200);
    expect(seen.body.permissions).toMatchObject({ share: true, handOver: true, assign: false });
    expect(seen.body.collaborationRequests).toHaveLength(1);
    // Another agent cannot answer it.
    await as('agent2').post(`/api/contacts/buyers/${id}/collaboration-requests/${ask.body.requestId}/decide`, { approve: true }).expect(403);
    const ok = await as('agent').post(`/api/contacts/buyers/${id}/collaboration-requests/${ask.body.requestId}/decide`, { approve: true, access: 'edit' }).expect(200);
    expect(ok.body.shares).toEqual([{ userId: userId.agent2, access: 'edit' }]);
    expect(ok.body.collaborationRequests).toHaveLength(0);
    const now = await as('agent2').get(`/api/contacts/buyers/${id}`).expect(200);
    expect(now.body.visibility).toBe('full');
    expect(now.body.phone).toBe('611 999 888');
    await as('agent').post(`/api/contacts/buyers/${id}/collaboration-requests/${ask.body.requestId}/decide`, { approve: false }).expect(409);
    // The agent hands the client on and stays on it as a collaborator.
    await as('agent').put(`/api/contacts/buyers/${id}/responsible`, { userId: userId.agent2 }).expect(200);
    const after = await as('agent').get(`/api/contacts/buyers/${id}`).expect(200);
    expect(after.body.responsibleUserId).toBe(userId.agent2);
    expect(after.body.shares).toEqual([{ userId: userId.agent, access: 'edit' }]);
    // A manager can turn owner sharing off; then only managers change the team.
    const settings = app.get(SettingsService);
    const agency = await settings.getAgency();
    await as('admin').put('/api/settings/agency', { ...agency, agentsShareOwnClients: false }).expect(200);
    const locked = await as('agent2').get(`/api/contacts/buyers/${id}`).expect(200);
    expect(locked.body.permissions.share).toBe(false);
    await as('agent2').put(`/api/contacts/buyers/${id}/shares`, { shares: [] }).expect(403);
    await as('admin').put('/api/settings/agency', { ...agency, agentsShareOwnClients: true }).expect(200);
  });

  it('flags a new client with the same name as a colleague’s client', async () => {
    const res = await as('agent2').post('/api/contacts/buyers', { values: { firstName: 'ana', lastName: 'Lopez' } }).expect(409);
    expect(res.body.matches[0]).toMatchObject({ id: buyerId, matchedOn: ['name'] });
    const created = await as('agent2').post('/api/contacts/buyers', { values: { firstName: 'Ana', lastName: 'López' }, allowDuplicate: true }).expect(201);
    expect(created.body.ownershipReview).toBe(true);
    const dup = await as('agent2').get('/api/contacts/duplicates?firstName=ANA&lastName=lopez').expect(200);
    expect(dup.body.length).toBeGreaterThanOrEqual(1);
    await as('admin').del(`/api/contacts/buyers/${created.body.id}`).expect(204);
  });

  it('asks for a reason before a lead is lost, and a date before it goes on hold', async () => {
    const lost = await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { stage: 'lost' }).expect(400);
    expect(lost.body.code).toBe('REASON_REQUIRED');
    const hold = await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { stage: 'on_hold' }).expect(400);
    expect(hold.body.fields).toEqual(['onHoldUntil']);
    const ok = await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { stage: 'pending_qualification' }).expect(200);
    expect(ok.body.record.stage).toBe('pending_qualification');
    expect(ok.body.record.contactedAt).toBeTruthy();
  });

  it('asks for the details of every stage on the way, and leaves the deal stages to the deal', async () => {
    // Negotiating, Reserved and Purchased follow the buyer's deal, so a hand move into them is refused.
    for (const stage of ['negotiating', 'reserved', 'purchased']) {
      const locked = await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { stage }).expect(400);
      expect(locked.body.code).toBe('STAGE_FOLLOWS_DEAL');
    }
    // maxBudget was given when the buyer was added; the rest belongs to the stages before Actively searching.
    const skip = await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { stage: 'actively_searching' }).expect(400);
    expect(skip.body.code).toBe('REQUIRED_FIELDS');
    expect(skip.body.fields).toEqual(['leadSource', 'buyerType', 'needsFinancing']);
    const qualified = await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { stage: 'qualified', leadSource: 'referral', buyerType: 'second_home' }).expect(200);
    expect(qualified.body.record.stage).toBe('qualified');
    // Back to where it was, for the tests that follow.
    await as('agent').patch(`/api/contacts/buyers/${buyerId}`, { stage: 'pending_qualification' }).expect(200);
  });

  it('logs calls on the timeline and keeps consent with its wording', async () => {
    await as('agent').post(`/api/contacts/buyers/${buyerId}/timeline`, { type: 'call', body: 'Wants 3 bedrooms' }).expect(201);
    await as('agent').post(`/api/contacts/buyers/${buyerId}/timeline`, { type: 'call', body: 'Later', occurredAt: new Date(Date.now() + 86_400_000).toISOString() }).expect(400);
    await as('agent').post(`/api/contacts/buyers/${buyerId}/consents`, { kind: 'marketing', granted: true, channel: 'phone', wording: 'Agreed by phone to receive new listings' }).expect(201);
    const consents = await as('agent').get(`/api/contacts/buyers/${buyerId}/consents`).expect(200);
    expect(consents.body[0]).toMatchObject({ kind: 'marketing', granted: true, channel: 'phone' });
  });

  it('saves portal links for a buyer and builds the message to send them', async () => {
    const a = await as('agent').post(`/api/contacts/buyers/${buyerId}/portal-links`, { url: 'https://www.idealista.com/inmueble/123/?utm_source=x', price: 350000 }).expect(201);
    expect(a.body).toMatchObject({ portal: 'idealista', url: 'https://www.idealista.com/inmueble/123/' });
    await as('agent').post(`/api/contacts/buyers/${buyerId}/portal-links`, { url: 'https://www.idealista.com/inmueble/123/' }).expect(409);
    const sent = await as('agent').post(`/api/contacts/buyers/${buyerId}/portal-links/send`, { linkIds: [a.body.id], channel: 'whatsapp', locale: 'es' }).expect(200);
    expect(sent.body.count).toBe(1);
    expect(sent.body.text).toContain('https://www.idealista.com/inmueble/123/');
    expect(sent.body.whatsappUrl).toMatch(/^https:\/\/wa\.me\/34612345678\?text=/);
  });

  it('keeps portal links through their whole life: status, collection, email send and gone listings', async () => {
    const add = (url: string, extra: Record<string, unknown> = {}) => as('agent').post(`/api/contacts/buyers/${buyerId}/portal-links`, { url, ...extra }).expect(201);
    const f = await add('https://www.fotocasa.es/es/comprar/vivienda/marbella/123456/d', { title: 'Ático en Marbella', price: 420000, location: 'Marbella' });
    expect(f.body.portal).toBe('fotocasa');
    const h = await add('https://www.habitaclia.com/comprar-piso-marbella-i500.htm');
    expect(h.body.portal).toBe('habitaclia');
    const other = await add('https://www.example-portal.es/anuncio/9');
    expect(other.body.status).toBe('to_send');

    const changed = await as('agent').patch(`/api/contacts/buyers/${buyerId}/portal-links/${f.body.id}`, { status: 'interested', notes: 'Le gusta la terraza' }).expect(200);
    expect(changed.body).toMatchObject({ status: 'interested', notes: 'Le gusta la terraza' });

    const col = await as('agent').post(`/api/contacts/buyers/${buyerId}/collections`, { name: 'Opciones Marbella, dic', linkIds: [h.body.id, other.body.id] }).expect(201);
    await as('agent').patch(`/api/contacts/buyers/${buyerId}/portal-links/${other.body.id}`, { unavailable: true }).expect(200);
    const sent = await as('agent').post(`/api/contacts/buyers/${buyerId}/portal-links/send`, { collectionId: col.body.id, channel: 'email', locale: 'es' }).expect(200);
    expect(sent.body.count).toBe(1);
    expect(sent.body.text).toContain('habitaclia.com');
    expect(sent.body.text).not.toContain('example-portal');

    const list = await as('agent').get(`/api/contacts/buyers/${buyerId}/portal-links`).expect(200);
    const rows = (list.body.links ?? list.body) as { id: string; status: string; sentAt: string | null }[];
    expect(rows.find((r) => r.id === h.body.id)).toMatchObject({ status: 'sent' });
    expect(rows.find((r) => r.id === h.body.id)?.sentAt).toBeTruthy();
    expect(rows.find((r) => r.id === other.body.id)).toMatchObject({ status: 'to_send' });
    // Another agent's buyer stays closed.
    await as('agent2').get(`/api/contacts/buyers/${buyerId}/portal-links`).expect(403);
  });

  it('links owners to properties and keeps the shares at 100% or less', async () => {
    const o = await as('agent2').post('/api/contacts/owners', { values: { firstName: 'Pedro', email: 'pedro@example.com' } }).expect(201);
    await as('agent2').post(`/api/contacts/owners/${o.body.id}/properties`, { propertyId: villa.id, role: 'owner', sharePercent: 60 }).expect(201);
    const o2 = await as('agent2').post('/api/contacts/owners', { values: { firstName: 'Marta', email: 'marta@example.com' } }).expect(201);
    await as('agent2').post(`/api/contacts/owners/${o2.body.id}/properties`, { propertyId: villa.id, role: 'co_owner', sharePercent: 50 }).expect(400);
    await as('agent2').post(`/api/contacts/owners/${o2.body.id}/properties`, { propertyId: villa.id, role: 'co_owner', sharePercent: 40 }).expect(201);
    const owners = await as('agent2').get(`/api/properties/${villa.id}/owners`).expect(200);
    expect(owners.body).toHaveLength(2);
  });

  // ---------- website leads ----------

  it('turns away a lead with a wrong or old signature', async () => {
    const payload = { id: leadId(), form: 'contact', name: 'Mallory', email: 'm@example.com' };
    await sendLead(payload, [], { signature: 'v1=nope,t=1' }).expect(401);
    const data = JSON.stringify(payload);
    await sendLead(payload, [], { signature: sign(data, Date.now() - 10 * 60_000) }).expect(401);
  });

  it('gives a property enquiry to the listing’s agent, with consent, and only once', async () => {
    const payload = {
      id: leadId(),
      form: 'property_enquiry',
      locale: 'en',
      name: 'John Smith',
      email: 'john@example.com',
      phone: '+44 7700 900123',
      message: 'Is it still available?',
      propertyCode: 'rv0500',
      consent: { privacy: true, wording: { privacy: 'I accept the Privacy Policy.' } },
    };
    const res = await sendLead(payload).expect(200);
    expect(res.body).toMatchObject({ status: 'created', objectKey: 'buyer' });
    const again = await sendLead(payload).expect(200);
    expect(again.body.recordId).toBe(res.body.recordId);
    expect(await db.getRepository(Buyer).count({ where: { emailNormalized: 'john@example.com' } })).toBe(1);

    const b = await db.getRepository(Buyer).findOneByOrFail({ id: res.body.recordId });
    expect(b).toMatchObject({ responsibleUserId: userId.agent2, leadSource: 'website_enquiry', stage: 'new_lead', preferredLanguage: 'en', firstName: 'John', lastName: 'Smith' });
    expect(b.privacyAcceptedAt).toBeTruthy();
    const consent = await db.getRepository(ConsentRecord).findOneByOrFail({ recordId: b.id });
    expect(consent).toMatchObject({ kind: 'privacy', granted: true, channel: 'website_form', wording: 'I accept the Privacy Policy.' });
    const notes = await db.getRepository(Notification).find({ where: { userId: userId.agent2, type: 'new_lead' } });
    expect(notes[0].title).toContain('RV0500');
    // Each person reads notifications in their own language (users start in Spanish).
    expect(notes[0].title).toMatch(/^Nuevo lead: John Smith \(Consulta de inmueble RV0500\)$/);
    const onProperty = await db.getRepository(Activity).count({ where: { objectKey: 'property', recordId: villa.id, type: 'website_form' } });
    expect(onProperty).toBe(1);
  });

  it('adds a returning client’s enquiry to their record and reopens a lost lead', async () => {
    await db.getRepository(Buyer).update({ id: buyerId }, { stage: 'lost', stageReason: 'other' });
    const res = await sendLead({ id: leadId(), form: 'mortgage', name: 'Ana L', email: 'ana@example.com', phone: '612345678' }).expect(200);
    expect(res.body).toMatchObject({ status: 'matched', recordId: buyerId });
    const b = await db.getRepository(Buyer).findOneByOrFail({ id: buyerId });
    expect(b).toMatchObject({ stage: 'new_lead', needsFinancialAssessment: true, responsibleUserId: userId.agent, firstName: 'Ana' });
  });

  it('rotates leads with no property between the agents', async () => {
    const a = await sendLead({ id: leadId(), form: 'contact', name: 'One', email: 'one@example.com' }).expect(200);
    const b = await sendLead({ id: leadId(), form: 'contact', name: 'Two', email: 'two@example.com' }).expect(200);
    const owners = await db.getRepository(Buyer).find({ where: [{ id: a.body.recordId }, { id: b.body.recordId }] });
    const assigned = new Set(owners.map((o) => o.responsibleUserId));
    expect(assigned).toEqual(new Set([userId.agent, userId.agent2]));
  });

  it('turns a valuation request into an owner with the home to value', async () => {
    const res = await sendLead({
      id: leadId(),
      form: 'valuation',
      locale: 'es',
      name: 'Lucía Pérez',
      phone: '622 111 222',
      municipality: 'Adeje',
      propertyType: 'Villa',
      address: 'Calle Falsa 123',
      latitude: 28.1,
      longitude: -16.7,
      consent: { privacy: true, contact: true, wording: { privacy: 'Acepto', contact: 'Autorizo' } },
    }).expect(200);
    expect(res.body.objectKey).toBe('owner');
    const o = await db.getRepository(Owner).findOneByOrFail({ id: res.body.recordId });
    expect(o).toMatchObject({ leadSource: 'website_valuation', valuationAddress: 'Calle Falsa 123', valuationMunicipality: 'adeje', valuationPropertyType: 'villa', valuationLatitude: 28.1 });
    expect(await db.getRepository(ConsentRecord).count({ where: { recordId: o.id } })).toBe(2);
  });

  it('stores an offer with its receipt, and shows the ID number only to those who may see documents', async () => {
    const res = await sendLead(
      {
        id: leadId(),
        form: 'offer',
        name: 'Klaus Weber',
        email: 'klaus@example.com',
        propertyCode: 'RV0500',
        offer: { amount: 750000, depositAmount: 3000, idNumber: 'X1234567Z', conditions: 'Subject to survey', reference: 'BT-1' },
      },
      [{ field: 'receipt', name: 'receipt.pdf', data: PDF }],
    ).expect(200);
    const list = await as('manager').get('/api/leads/submissions?form=offer').expect(200);
    for (const col of ['from', 'result', 'form', 'agent', 'received']) await as('manager').get(`/api/leads/submissions?sort=${col}:asc`).expect(200);
    const sub = list.body.items.find((s: any) => s.id === res.body.submissionId);
    expect(sub).toMatchObject({ files: 1, recordName: 'Klaus Weber' });
    const full = await as('admin').get(`/api/leads/submissions/${sub.id}`).expect(200);
    expect(full.body.payload.offer.idNumber).toBe('X1234567Z');
    const file = await as('admin').get(`/api/leads/submissions/${sub.id}/files/${full.body.files[0].fileId}`).expect(200);
    expect(Buffer.from(file.body).subarray(0, 5).toString()).toBe('%PDF-');
    // The listing's agent, who now has the lead, sees it; another agent does not.
    expect(sub.assignedUserId).toBe(userId.agent2);
    await as('agent2').get(`/api/leads/submissions/${sub.id}`).expect(200);
    await as('agent').get(`/api/leads/submissions/${sub.id}`).expect(404);
    await as('agent').get(`/api/leads/submissions/${sub.id}/files/${full.body.files[0].fileId}`).expect(404);
    // A role without access to sensitive documents does not get the ID number.
    await signIn('marketing', 'marketing_assistant');
    await db.query(`UPDATE buyer SET responsible_user_id = $1 WHERE id = $2`, [userId.marketing, res.body.recordId]);
    const mView = await as('marketing').get(`/api/leads/submissions/${sub.id}`);
    if (mView.status === 200) expect(mView.body.payload.offer.idNumber).toBeUndefined();
    else expect(mView.status).toBe(404);
    await db.query(`UPDATE buyer SET responsible_user_id = $1 WHERE id = $2`, [userId.agent2, res.body.recordId]);
    // Documents never come out of the open media address.
    await as('admin').get(`/api/media/${full.body.files[0].fileId}`).expect(404);
    // A file that is not the one signed for is refused.
    const payload = { id: leadId(), form: 'offer', name: 'X', email: 'x@example.com', offer: { amount: 1 } };
    const data = JSON.stringify({ ...payload, files: [{ field: 'receipt', fileName: 'r.pdf', sha256: 'a'.repeat(64) }] });
    await http().post('/api/webhooks/website/leads').set('x-realvilla-signature', sign(data)).field('data', data).attach('receipt', PDF, 'r.pdf').expect(400);
  });

  it('records WhatsApp clicks on a listing', async () => {
    const body = JSON.stringify({ type: 'whatsapp_click', propertyCode: 'RV0500', path: '/en/properties/test-villa' });
    await http().post('/api/webhooks/website/events').set('Content-Type', 'application/json').set('x-realvilla-signature', sign(body)).send(body).expect(204);
    expect(await db.getRepository(WebsiteEvent).count({ where: { propertyId: villa.id } })).toBe(1);
  });

  it('escalates a lead nobody contacted within the working hours set', async () => {
    const res = await sendLead({ id: leadId(), form: 'contact', name: 'Waiting', email: 'waiting@example.com' }).expect(200);
    // Nothing yet a minute later.
    expect((await leads.runChecks(new Date(Date.now() + 60_000))).escalated).toBe(0);
    // Three working days later it is overdue.
    const later = new Date(Date.now() + 4 * 86_400_000);
    const first = await leads.runChecks(later);
    expect(first.escalated).toBeGreaterThanOrEqual(1);
    const b = await db.getRepository(Buyer).findOneByOrFail({ id: res.body.recordId });
    expect(b.escalatedAt).toBeTruthy();
    expect(await db.getRepository(Notification).count({ where: { userId: userId.manager, type: 'lead_uncontacted', recordId: b.id } })).toBe(1);
    // Only once.
    await leads.runChecks(later);
    expect(await db.getRepository(Notification).count({ where: { userId: userId.manager, type: 'lead_uncontacted', recordId: b.id } })).toBe(1);
  });

  it('reminds the agent before an exclusivity ends, once per threshold', async () => {
    const agency = await app.get(SettingsService).getAgency();
    const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const o = await as('agent').post('/api/contacts/owners', { values: { firstName: 'Excl', email: 'excl@example.com', exclusivityExpiresAt: inDays(10) } }).expect(201);
    await leads.runChecks();
    await leads.runChecks();
    const notes = await db.getRepository(Notification).find({ where: { userId: userId.agent, type: 'exclusivity_expiring', recordId: o.body.id } });
    expect(notes).toHaveLength(1);
    expect(agency.exclusivityReminderDays).toContain(14);
    const mine = await as('agent').get('/api/notifications').expect(200);
    expect(mine.body.unread).toBeGreaterThan(0);
  });

  it('merges two records of the same person', async () => {
    const a = await as('admin').post('/api/contacts/buyers', { values: { firstName: 'Twin', email: 'twin@example.com' } }).expect(201);
    const b = await as('admin').post('/api/contacts/buyers', { values: { firstName: 'Twin', phone: '633000111', email: 'twin@example.com' }, allowDuplicate: true }).expect(201);
    await as('agent').post(`/api/contacts/buyers/${a.body.id}/merge`, { sourceId: b.body.id }).expect(403);
    const merged = await as('admin').post(`/api/contacts/buyers/${a.body.id}/merge`, { sourceId: b.body.id }).expect(200);
    expect(merged.body.phone).toBe('633000111');
    await as('admin').get(`/api/contacts/buyers/${b.body.id}`).expect(404);
  });

  // ---------- spreadsheet import ----------

  it('imports contacts from a spreadsheet with a mapping step and a duplicate check', async () => {
    const csv = [
      'Nombre;Teléfono;Correo;Presupuesto;Notas',
      'Carmen Ruiz;611222333;carmen@example.com;"250.000 €";Busca piso',
      'Ana López;612 345 678;;300000;Ya está en el CRM',
      'Sin Contacto;;;abc;',
      'Carmen Ruiz;611222333;;;Repetida',
    ].join('\n');
    await as('agent').post('/api/imports/buyers').attach('file', Buffer.from(csv), 'contactos.csv').expect(403);
    const up = await http().post('/api/imports/buyers').set(H).set('Cookie', cookie.admin).attach('file', Buffer.from(csv), 'contactos.csv').expect(201);
    expect(up.body.columns).toEqual(['Nombre', 'Teléfono', 'Correo', 'Presupuesto', 'Notas']);
    expect(up.body.suggested).toEqual({ 0: 'firstName', 1: 'phone', 2: 'email', 3: 'maxBudget', 4: 'notes' });
    const options = { mapping: up.body.suggested, duplicateAction: 'skip', responsibleUserId: userId.agent, privacyAccepted: false };
    const preview = await as('admin').post(`/api/imports/job/${up.body.id}/preview`, options).expect(200);
    expect(preview.body.counts).toEqual({ total: 4, new: 1, duplicate: 2, error: 1 });
    const run = await as('admin').post(`/api/imports/job/${up.body.id}/run`, options).expect(200);
    expect(run.body).toMatchObject({ created: 1, skipped: 2, failed: 1 });
    const carmen = await db.getRepository(Buyer).findOneByOrFail({ emailNormalized: 'carmen@example.com' });
    expect(carmen).toMatchObject({ firstName: 'Carmen', lastName: 'Ruiz', maxBudget: 250000, responsibleUserId: userId.agent, leadSource: 'import' });
    await as('admin').post(`/api/imports/job/${up.body.id}/run`, options).expect(400);
  });

  it('sorts buyers by any column of the table, either way', async () => {
    const repo = db.getRepository(Buyer);
    await repo.save([
      repo.create({ firstName: 'Sort', lastName: 'Low', maxBudget: 100000, stage: 'new_lead', responsibleUserId: userId.agent }),
      repo.create({ firstName: 'Sort', lastName: 'High', maxBudget: 900000, stage: 'qualified', responsibleUserId: userId.agent }),
    ]);
    const names = async (sort: string) =>
      ((await as('admin').get(`/api/contacts/buyers?q=Sort&sort=${sort}`).expect(200)).body.items as any[]).map((b) => b.name);
    expect(await names('budget:desc')).toEqual(['Sort High', 'Sort Low']);
    expect(await names('budget:asc')).toEqual(['Sort Low', 'Sort High']);
    expect(await names('stage:asc')).toEqual(['Sort Low', 'Sort High']);
    expect(await names('name:asc')).toEqual(['Sort High', 'Sort Low']);
    for (const s of ['agent:asc', 'created:desc', 'updated:asc', 'nonsense:asc']) await as('admin').get(`/api/contacts/buyers?sort=${s}`).expect(200);
  });
});
