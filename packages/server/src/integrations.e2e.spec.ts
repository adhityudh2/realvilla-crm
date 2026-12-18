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
import { AuditLog, Buyer, Deal, Integration, Owner, OwnerProperty, Property, Role, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { DocumentTemplatesService } from './modules/integrations/document-templates.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };

describe('Phase 7: integrations settings, portal feeds and document templates', () => {
  let app: INestApplication;
  let db: DataSource;
  const cookie: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const http = () => request(app.getHttpServer());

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

  let villa: Property;
  let flat: Property;
  let draft: Property;
  let anna: Buyer;
  let olga: Owner;
  let deal: Deal;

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
    await app.get(DocumentTemplatesService).seedStarters();
    await signIn('admin', 'super_admin');
    await signIn('agent', 'agent');
    await signIn('agent2', 'agent');

    const props = db.getRepository(Property);
    const base = { operation: 'sale', propertyType: 'villa', municipality: 'adeje', responsibleUserId: userId.agent };
    villa = await props.save(props.create({ ...base, reference: 'RV0001', status: 'available', price: 1_250_000, titleEn: 'Sea view villa & pool', titleEs: 'Villa con vistas', bedrooms: 4, bathrooms: 3, builtArea: 320, streetAddress: 'Calle Mar 1', cadastralReference: '1234567AB', media: { cover: { key: 'c', assetId: 'image-abc123-1200x800-jpg' }, groups: [] } } as any) as any);
    flat = await props.save(props.create({ ...base, reference: 'RV0002', status: 'available', price: 300_000, titleEn: 'Flat', responsibleUserId: userId.agent2 } as any) as any);
    draft = await props.save(props.create({ ...base, reference: 'RV0003', status: 'draft', price: 400_000, titleEn: 'Not ready' } as any) as any);
    anna = await db.getRepository(Buyer).save(db.getRepository(Buyer).create({ firstName: 'Anna', lastName: 'Berg', stage: 'negotiating', stageChangedAt: new Date(), responsibleUserId: userId.agent, address: 'Storgatan 2, Stockholm', custom: {} } as any) as any);
    olga = await db.getRepository(Owner).save(db.getRepository(Owner).create({ firstName: 'Olga', lastName: 'Ruiz', stage: 'agreement_signed', stageChangedAt: new Date(), responsibleUserId: userId.agent, address: 'Av. del Sol 5' } as any) as any);
    await db.getRepository(OwnerProperty).save({ ownerId: olga.id, propertyId: villa.id, role: 'owner' } as any);
    deal = await db.getRepository(Deal).save(db.getRepository(Deal).create({ stage: 'reserved', stageChangedAt: new Date(), buyerId: anna.id, propertyId: villa.id, ownerId: olga.id, responsibleUserId: userId.agent, agreedPrice: 1_200_000, reservationDeposit: 6000 } as any) as any);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('lets only admins see and change integrations, and never shows a key back', async () => {
    await as('agent').get('/api/integrations').expect(403);
    const list = await as('admin').get('/api/integrations').expect(200);
    expect(list.body.map((i: any) => i.key)).toEqual(expect.arrayContaining(['portal_feeds', 'esignature', 'whatsapp', 'google_calendar', 'outlook_calendar', 'meta', 'document_templates']));
    expect(list.body.every((i: any) => !i.enabled)).toBe(true);

    // Switching on before the required keys are in is refused.
    const no = await as('admin').put('/api/integrations/esignature', { enabled: true }).expect(400);
    expect(no.body.code).toBe('INTEGRATION_INCOMPLETE');
    const ok = await as('admin').put('/api/integrations/esignature', { enabled: true, config: { provider: 'signaturit', environment: 'sandbox' }, secrets: { apiKey: 'sk_test_123456' } }).expect(200);
    expect(ok.body).toMatchObject({ enabled: true, configured: true, secretsSet: ['apiKey'], config: { provider: 'signaturit', environment: 'sandbox' } });
    expect(JSON.stringify(ok.body)).not.toContain('sk_test_123456');
    const row = await db.getRepository(Integration).findOneByOrFail({ key: 'esignature' });
    expect(row.secretsEnc).not.toContain('sk_test_123456');
    const log = await db.getRepository(AuditLog).findOneByOrFail({ action: 'integration.updated' });
    expect(JSON.stringify(log)).not.toContain('sk_test_123456');
    await as('admin').put('/api/integrations/esignature', { config: { provider: 'fax' } }).expect(400);
    // Removing the key switches nothing off by itself, but the integration no longer counts as ready.
    const cleared = await as('admin').put('/api/integrations/esignature', { secrets: { apiKey: '' } }).expect(200);
    expect(cleared.body.configured).toBe(false);

    // A sample key is refused and never saved (audit B42), in a setting and in a secret.
    const fake = await as('admin').put('/api/integrations/meta', { enabled: true, config: { pageId: '123', instagramAccountId: '456' }, secrets: { pageAccessToken: 'demo-placeholder' } }).expect(400);
    expect(fake.body.code).toBe('SAMPLE_KEY');
    expect((await as('admin').put('/api/integrations/meta', { config: { pageId: 'changeme' } }).expect(400)).body.code).toBe('SAMPLE_KEY');
    const metaView = (await as('admin').get('/api/integrations').expect(200)).body.find((i: any) => i.key === 'meta');
    expect(metaView.secretsSet).not.toContain('pageAccessToken');
    expect(metaView.config.pageId ?? '').not.toBe('changeme');
    // A failed connection test hides the integration's buttons until a test passes.
    await as('admin').put('/api/integrations/google_calendar', { enabled: true, config: { clientId: 'not-a-google-id' }, secrets: { clientSecret: 'abc123secret' } }).expect(200);
    expect((await as('agent').get('/api/integrations/available').expect(200)).body.calendars).toContain('google');
    await as('agent').post('/api/integrations/google_calendar/test').expect(403);
    const tested = await as('admin').post('/api/integrations/google_calendar/test').expect(201);
    expect(tested.body.testError).toMatch(/apps\.googleusercontent\.com/);
    expect((await as('agent').get('/api/integrations/available').expect(200)).body.calendars).not.toContain('google');
    // New settings clear the old result.
    const again = await as('admin').put('/api/integrations/google_calendar', { enabled: false, config: { clientId: 'x.apps.googleusercontent.com' } }).expect(200);
    expect(again.body.testError).toBeNull();
    expect((await as('admin').post('/api/integrations/portal_feeds/test').expect(201)).body.testError).toBeNull();
  });

  it('serves each portal only the listings chosen for it, with the agency key', async () => {
    await as('agent').put(`/api/properties/${villa.id}/portals`, { portals: ['idealista', 'kyero', 'nowhere'] }).expect(200);
    await as('agent').put(`/api/properties/${draft.id}/portals`, { portals: ['idealista'] }).expect(200);
    // An agent cannot choose portals for a colleague's listing.
    await as('agent').put(`/api/properties/${flat.id}/portals`, { portals: ['idealista'] }).expect(403);
    // A listing without an operation can't go to portals.
    await db.getRepository(Property).update(draft.id, { operation: null } as any);
    const noOp = await as('agent').put(`/api/properties/${draft.id}/portals`, { portals: ['idealista', 'kyero'] }).expect(400);
    expect(noOp.body.code).toBe('OPERATION_REQUIRED');
    await as('agent').put(`/api/properties/${draft.id}/portals`, { portals: ['idealista'] }).expect(200);
    await db.getRepository(Property).update(draft.id, { operation: 'sale' } as any);
    const v = await as('agent').get(`/api/properties/${villa.id}`).expect(200);
    expect(v.body.portals).toEqual(['idealista', 'kyero']);

    // Feeds are closed until the admin switches them on.
    await http().get('/api/feeds/idealista.xml?key=x').expect(404);
    const on = await as('admin').put('/api/integrations/portal_feeds', { enabled: true, config: { portals: ['idealista', 'fotocasa'] } }).expect(200);
    const feed = on.body.info.feeds.find((f: any) => f.portal === 'idealista');
    const key = new URL(feed.url).searchParams.get('key')!;
    expect(key.length).toBeGreaterThan(20);
    expect((await as('agent').get('/api/integrations/portals').expect(200)).body).toEqual(['idealista', 'fotocasa']);

    await http().get('/api/feeds/idealista.xml?key=wrong').expect(404);
    // Kyero is not switched on for the agency, so its feed stays closed even with the key.
    await http().get(`/api/feeds/kyero.xml?key=${key}`).expect(404);
    const xml = await http().get(`/api/feeds/idealista.xml?key=${key}`).expect(200);
    expect(xml.headers['content-type']).toContain('application/xml');
    expect(xml.text).toContain('<ref>RV0001</ref>');
    expect(xml.text).toContain('<price>1250000</price>');
    // The province comes from the municipality, so nobody has to type it.
    expect(xml.text).toContain('<town>Adeje</town><province>Santa Cruz de Tenerife</province>');
    expect(xml.text).toContain('Sea view villa &amp; pool');
    expect(xml.text).toContain('https://cdn.sanity.io/images/');
    // Drafts and listings not chosen for the portal stay out.
    expect(xml.text).not.toContain('RV0003');
    expect(xml.text).not.toContain('RV0002');
    const fotocasa = await http().get(`/api/feeds/fotocasa.xml?key=${key}`).expect(200);
    expect(fotocasa.text).not.toContain('<property>');

    // A new key closes the old address.
    const renewed = await as('admin').post('/api/integrations/portal_feeds/new-key').expect(201);
    expect(renewed.body.info.feeds[0].url).not.toContain(key);
    await http().get(`/api/feeds/idealista.xml?key=${key}`).expect(404);
  });

  it('fills a document template from the record, and leaves out what the person may not see', async () => {
    const list = await as('agent').get('/api/document-templates?context=deal').expect(200);
    const reservation = list.body.find((t: any) => t.kind === 'reservation');
    expect(reservation.isSample).toBe(true);
    const filled = await as('agent').post(`/api/document-templates/${reservation.id}/render`, { recordId: deal.id }).expect(201);
    expect(filled.body.isSample).toBe(true);
    expect(filled.body.text).toContain('Anna Berg');
    expect(filled.body.text).toContain('RV0001');
    expect(filled.body.text).toMatch(/1\.200\.000\s?€/);
    expect(filled.body.text).toMatch(/6000\s?€|6\.000\s?€/);
    expect(filled.body.text).not.toContain('{{');
    // The other agent cannot fill it from a deal they cannot open.
    await as('agent2').post(`/api/document-templates/${reservation.id}/render`, { recordId: deal.id }).expect(403);

    const listing = (await as('agent').get('/api/document-templates?context=property').expect(200)).body.find((t: any) => t.kind === 'listing_agreement');
    const agreement = await as('agent').post(`/api/document-templates/${listing.id}/render`, { recordId: villa.id }).expect(201);
    expect(agreement.body.text).toContain('Olga Ruiz');
    expect(agreement.body.text).toContain('1234567AB');
    expect(agreement.body.text).toContain('320 m²');

    // Only admins write templates; custom fields can be used too; new wording is no longer a sample.
    await as('agent').post('/api/document-templates', { name: 'X', kind: 'other', context: 'buyer', locale: 'en', body: 'x' }).expect(403);
    await db.query(`UPDATE buyer SET custom = '{"passport": "P123"}' WHERE id = $1`, [anna.id]);
    const own = await as('admin').post('/api/document-templates', { name: 'Passport note', kind: 'other', context: 'buyer', locale: 'en', body: 'Buyer {{buyer.fullName}}, passport {{buyer.custom.passport}}, phone {{buyer.phone}}.' }).expect(201);
    const note = await as('admin').post(`/api/document-templates/${own.body.id}/render`, { recordId: anna.id }).expect(201);
    expect(note.body.text).toBe('Buyer Anna Berg, passport ________________, phone ________________.');
    const edited = await as('admin').patch(`/api/document-templates/${listing.id}`, { body: 'Agreement for {{property.reference}}' }).expect(200);
    expect(edited.body.isSample).toBe(false);
    await as('admin').patch(`/api/document-templates/${own.body.id}`, { isActive: false }).expect(200);
    const forAgent = await as('agent').get('/api/document-templates?context=buyer').expect(200);
    expect(forAgent.body.find((t: any) => t.id === own.body.id)).toBeUndefined();
    expect(await db.getRepository(AuditLog).countBy({ action: 'document_template.filled' })).toBeGreaterThanOrEqual(3);
  });
});
