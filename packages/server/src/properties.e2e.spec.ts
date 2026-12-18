import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { hash } from '@node-rs/argon2';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { SettingsService } from './modules/settings/settings.service';
import { Buyer, Role, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { textToBlocks } from './modules/website/portable-text';
import { SANITY_API } from './modules/website/sanity.client';
import { WebsiteSyncService } from './modules/website/website-sync.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
// Smallest valid JPEG header bytes are enough for the type check.
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);

const loc = (en: string, es: string) => ({ en, es });

describe('Phase 1: properties and website sync', () => {
  let app: INestApplication;
  let db: DataSource;
  let sanity: FakeSanity;
  let sync: WebsiteSyncService;
  const cookie: Record<'admin' | 'manager' | 'agent' | 'agent2' | 'marketer', string> = {} as any;
  const userId: Record<string, string> = {};
  const http = () => request(app.getHttpServer());

  const signIn = async (key: keyof typeof cookie, roleKey: string) => {
    const role = await db.getRepository(Role).findOneByOrFail({ key: roleKey });
    const user = await db.getRepository(User).save(
      db.getRepository(User).create({ email: `${key}@example.com`, firstName: key, roleId: role.id, status: 'active', passwordHash: await hash('Sunny-terrace-2026') }),
    );
    userId[key] = user.id;
    const session = await app.get(AuthService).createSession(user, { ip: '', userAgent: 'test' });
    cookie[key] = `rv_session=${(session as { sessionToken: string }).sessionToken}`;
  };

  const as = (who: keyof typeof cookie) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie[who]),
    post: (url: string, body?: object) => http().post(url).set(H).set('Cookie', cookie[who]).send(body),
    patch: (url: string, body: object) => http().patch(url).set(H).set('Cookie', cookie[who]).send(body),
    put: (url: string, body: object) => http().put(url).set(H).set('Cookie', cookie[who]).send(body),
    del: (url: string) => http().delete(url).set(H).set('Cookie', cookie[who]),
  });

  beforeAll(async () => {
    sanity = new FakeSanity();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(SANITY_API).useValue(sanity).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    await app.init();
    db = app.get<DataSource>(getDataSourceToken());
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.runMigrations();
    await seedDefaults(db);
    // The app may have read settings from the old schema while starting up.
    app.get(SettingsService).forget();
    sync = app.get(WebsiteSyncService);
    await signIn('admin', 'super_admin');
    await signIn('manager', 'manager');
    await signIn('agent', 'agent');
    await signIn('agent2', 'agent');
    await signIn('marketer', 'marketing_assistant');

    // What the website holds today (all in memory, nothing leaves the test).
    sanity.seed(
      { _id: 'cat-villa', _type: 'propertyCategory', title: loc('Villa', 'Villa'), slug: { current: 'villa' } },
      { _id: 'cat-apartment', _type: 'propertyCategory', title: loc('Apartment', 'Apartamento'), slug: { current: 'apartment' } },
      { _id: 'cat-finca', _type: 'propertyCategory', title: loc('Country house', 'Finca'), slug: { current: 'finca' } },
      { _id: 'mc-1', _type: 'propertyMetaCategory', title: loc('Basics', 'Básicos') },
      { _id: 'meta-beds', _type: 'propertyMeta', shortLabel: loc('Beds', 'Dorm.'), longLabel: loc('Bedrooms', 'Dormitorios'), valueType: 'number', category: { _ref: 'mc-1' } },
      { _id: 'meta-baths', _type: 'propertyMeta', shortLabel: loc('Baths', 'Baños'), longLabel: loc('Bathrooms', 'Baños'), valueType: 'number' },
      { _id: 'meta-built', _type: 'propertyMeta', shortLabel: loc('Built', 'Const.'), longLabel: loc('Built area', 'Superficie construida'), valueType: 'number', unit: 'm²' },
      { _id: 'meta-pool', _type: 'propertyMeta', shortLabel: loc('Pool', 'Piscina'), longLabel: loc('Pool', 'Piscina'), valueType: 'boolean' },
      // A live listing in both languages, linked by the translation plugin.
      {
        _id: 'real-1-en', _type: 'property', language: 'en', title: 'Sea view villa', propertyCode: 'RV0105', price: 1200000, status: 'for-sale',
        description: textToBlocks('Big **villa**.'), location: { municipality: 'Adeje', complexName: 'Abama' }, category: { _ref: 'cat-villa' },
        meta: [{ _key: 'a', metaKey: { _ref: 'meta-beds' }, numberValue: 4 }, { _key: 'b', metaKey: { _ref: 'meta-pool' }, booleanValue: true }],
      },
      {
        _id: 'real-1-es', _type: 'property', language: 'es', title: 'Villa con vistas', propertyCode: 'RV0105', price: 1200000, status: 'for-sale',
        description: textToBlocks('Gran villa.'), location: { municipality: 'Adeje' }, category: { _ref: 'cat-villa' },
      },
      {
        _id: 'tm-1', _type: 'translation.metadata', schemaTypes: ['property'],
        translations: [{ _key: 'en', value: { _ref: 'real-1-en' } }, { _key: 'es', value: { _ref: 'real-1-es' } }],
      },
      // A sold listing linked only by its code.
      { _id: 'real-2-en', _type: 'property', language: 'en', title: 'Flat', propertyCode: 'RV0007', price: 300000, status: 'sold', category: { _ref: 'cat-apartment' } },
      { _id: 'real-2-es', _type: 'property', language: 'es', title: 'Piso', propertyCode: 'RV0007', price: 300000, status: 'sold' },
      // A listing never published: only a draft.
      { _id: 'drafts.real-3', _type: 'property', title: 'Unfinished', propertyCode: 'RV0099', status: 'for-sale' },
    );
  });

  afterAll(async () => {
    await sync.drain();
    await app.close();
  });

  let real1: string;
  let testId: string;

  it('imports every website listing, merging the two languages, without writing to Sanity', async () => {
    const res = await as('admin').post('/api/website/import').expect(200);
    expect(res.body).toMatchObject({ found: 3, created: 3, problems: [] });
    expect(sanity.mutations).toHaveLength(0);

    const list = await as('admin').get('/api/properties?sort=reference').expect(200);
    expect(list.body.items.map((p: any) => p.reference)).toEqual(['RV0105', 'RV0099', 'RV0007']);
    // Any column the table shows can sort the list, either way; a column the server doesn't know is ignored.
    const byRef = await as('admin').get('/api/properties?sort=title:asc').expect(200);
    expect(byRef.body.items.map((p: any) => p.reference)).toEqual(['RV0007', 'RV0099', 'RV0105']);
    const byPrice = (await as('admin').get('/api/properties?sort=price:desc').expect(200)).body.items.map((p: any) => p.price);
    expect(byPrice.filter((v: number | null) => v !== null)).toEqual([...byPrice.filter((v: number | null) => v !== null)].sort((a, b) => b - a));
    await as('admin').get('/api/properties?sort=agent:asc').expect(200);
    await as('admin').get('/api/properties?sort=status:desc').expect(200);
    await as('admin').get('/api/properties?sort=id;drop:asc').expect(200);
    const p1 = list.body.items.find((p: any) => p.reference === 'RV0105');
    real1 = p1.id;
    const detail = await as('admin').get(`/api/properties/${real1}`).expect(200);
    expect(detail.body).toMatchObject({
      titleEn: 'Sea view villa',
      titleEs: 'Villa con vistas',
      descriptionEn: 'Big **villa**.',
      status: 'available',
      propertyType: 'villa',
      municipality: 'adeje',
      complexName: 'Abama',
      bedrooms: 4,
      websiteState: 'published',
      sanityIdEn: 'real-1-en',
      sanityIdEs: 'real-1-es',
    });
    expect(detail.body.attributes).toEqual(expect.arrayContaining([expect.objectContaining({ metaId: 'meta-pool', boolean: true })]));
    expect(list.body.items.find((p: any) => p.reference === 'RV0007')).toMatchObject({ status: 'sold', titleEs: 'Piso' });
    expect(list.body.items.find((p: any) => p.reference === 'RV0099')).toMatchObject({ status: 'draft', websiteState: 'draft' });

    // Website categories became property types, and the attribute map was guessed.
    const settings = await as('admin').get('/api/website/settings').expect(200);
    expect(settings.body.attributeMap).toMatchObject({ bedrooms: 'meta-beds', bathrooms: 'meta-baths', builtArea: 'meta-built' });
    const meta = await as('admin').get('/api/metadata').expect(200);
    const types = meta.body.lists.find((l: any) => l.key === 'property_types').items;
    expect(types.find((i: any) => i.key === 'finca')).toMatchObject({ labelEs: 'Finca', externalRef: 'cat-finca' });
  });

  it('issues the next free reference code, never one the website already used', async () => {
    const res = await as('agent').post('/api/properties', { titleEn: 'Agent flat', price: 250000, municipality: 'arona' }).expect(201);
    expect(res.body.reference).toBe('RV0106');
    expect(res.body.status).toBe('draft');
    expect(res.body.responsibleUserId).toBe(userId.agent);
    await as('agent').post('/api/properties', { municipality: 'Not a place' }).expect(400);
  });

  it('sends an agent’s request to go live to approval instead', async () => {
    const created = await as('agent').post('/api/properties', { titleEn: 'Second', status: 'available' }).expect(400);
    expect(created.body.code).toBe('REQUIRED_FIELDS');
    const ok = await as('agent').post('/api/properties', { titleEn: 'Second', price: 100000, status: 'available' }).expect(201);
    expect(ok.body.status).toBe('pending_approval');
  });

  it('limits agents to their own and shared listings for editing', async () => {
    await as('agent').patch(`/api/properties/${real1}`, { price: 1 }).expect(403);
    const mine = await as('agent').get('/api/properties').expect(200);
    expect(mine.body.total).toBe(5); // agents see every property by default
    await as('admin').put(`/api/properties/${real1}/shares`, { shares: [{ userId: userId.agent, access: 'edit' }] }).expect(200);
    const detail = await as('agent').get(`/api/properties/${real1}`).expect(200);
    expect(detail.body.permissions).toMatchObject({ edit: true, publish: false, sendForReview: true, delete: false });
  });

  it('never writes real listings while the server is in test-only mode', async () => {
    const res = await as('admin').patch(`/api/properties/${real1}`, { price: 1150000 }).expect(200);
    expect(res.body.priceHistory[0]).toMatchObject({ oldPrice: 1200000, newPrice: 1150000, source: 'crm' });
    await sync.drain();
    const after = await as('admin').get(`/api/properties/${real1}`).expect(200);
    // Not a fault: shown as a neutral note that sending is off for real listings here (audit B41).
    expect(after.body.syncStatus).toBe('blocked');
    expect(after.body.syncError).toBe('TEST_ONLY');
    expect(sanity.mutations).toHaveLength(0);
    expect(sanity.docs.get('real-1-en')!.price).toBe(1200000);
  });

  it('publishes a test listing in both languages, linked as translations, with its photo', async () => {
    const upload = await http().post('/api/media/images').set(H).set('Cookie', cookie.admin).attach('file', JPEG, 'pool.jpg').expect(201);
    await http().post('/api/media/images').set(H).set('Cookie', cookie.admin).attach('file', Buffer.from('not an image'), 'x.jpg').expect(400);
    const created = await as('admin')
      .post('/api/properties', {
        titleEn: '[TEST] Dummy villa',
        titleEs: '[TEST] Villa de prueba',
        descriptionEn: 'Test only.',
        price: 123456,
        propertyType: 'villa',
        municipality: 'adeje',
        bedrooms: 3,
        media: { cover: { key: 'c1', fileId: upload.body.id }, groups: [{ key: 'g1', titleEn: 'Photos', titleEs: 'Fotos', type: 'regular', items: [] }] },
      })
      .expect(201);
    testId = created.body.id;
    const published = await as('admin').post(`/api/properties/${testId}/website/publish`).expect(200);
    expect(published.body).toMatchObject({ status: 'available', websiteState: 'published', syncStatus: 'synced', websitePendingReview: false });

    const en = sanity.docs.get(`crm-${testId}-en`)!;
    const es = sanity.docs.get(`crm-${testId}-es`)!;
    expect(en).toMatchObject({ language: 'en', title: '[TEST] Dummy villa', status: 'for-sale', price: 123456, crmId: testId, category: { _ref: 'cat-villa' } });
    expect(es).toMatchObject({ language: 'es', title: '[TEST] Villa de prueba', location: { municipality: 'Adeje' } });
    expect(es.gallery[0].title).toBe('Fotos');
    expect(en.meta.find((m: any) => m.metaKey._ref === 'meta-beds').numberValue).toBe(3);
    expect(en.image.asset._ref).toBe(sanity.uploads[0]);
    expect(sanity.docs.get(`crm-${testId}-translations`)!.translations.map((t: any) => t.value._ref)).toEqual([`crm-${testId}-en`, `crm-${testId}-es`]);
    expect(published.body.media.cover.assetId).toBe(sanity.uploads[0]);
  });

  it('saves an agent’s change to a live listing as a draft for review', async () => {
    await as('admin').put(`/api/properties/${testId}/shares`, { shares: [{ userId: userId.agent, access: 'edit' }] }).expect(200);
    await as('agent').patch(`/api/properties/${testId}`, { price: 130000 }).expect(200);
    await sync.drain();
    expect(sanity.docs.get(`crm-${testId}-en`)!.price).toBe(123456);
    expect(sanity.docs.get(`drafts.crm-${testId}-en`)!.price).toBe(130000);
    const p = await as('admin').get(`/api/properties/${testId}`).expect(200);
    expect(p.body).toMatchObject({ websiteState: 'published', websitePendingReview: true });

    await as('manager').post(`/api/properties/${testId}/website/publish`).expect(200);
    expect(sanity.docs.get(`crm-${testId}-en`)!.price).toBe(130000);
    expect(sanity.docs.has(`drafts.crm-${testId}-en`)).toBe(false);
  });

  it('takes changes made in Studio into the CRM, signed webhooks only', async () => {
    const body = JSON.stringify({ _id: `crm-${testId}-es` });
    await http().post('/api/webhooks/sanity').set('Content-Type', 'application/json').set('sanity-webhook-signature', 't=1,v1=bad').send(body).expect(401);

    const docEs = sanity.docs.get(`crm-${testId}-es`)!;
    sanity.seed({ ...docEs, title: '[TEST] Villa editada', price: 125000 });
    const sanityEn = sanity.docs.get(`crm-${testId}-en`)!;
    sanity.seed({ ...sanityEn, price: 125000 });
    const t = Date.now();
    const sig = createHmac('sha256', 'test-webhook-secret').update(`${t}.${body}`).digest('base64url');
    const res = await http()
      .post('/api/webhooks/sanity')
      .set('Content-Type', 'application/json')
      .set('sanity-webhook-signature', `t=${t},v1=${sig}`)
      .send(body)
      .expect(200);
    expect(res.body.results[0]).toMatchObject({ outcome: 'updated' });
    const p = await as('admin').get(`/api/properties/${testId}`).expect(200);
    expect(p.body).toMatchObject({ titleEs: '[TEST] Villa editada', price: 125000, titleEn: '[TEST] Dummy villa' });
    expect(p.body.priceHistory[0]).toMatchObject({ newPrice: 125000, source: 'website' });

    // The CRM's own writes come back as notices too; they change nothing.
    const again = await sync.handleChange(`crm-${testId}-en`);
    expect(again).toMatchObject({ outcome: 'unchanged' });
  });

  it('sends a manager’s ordinary save to the website before answering (audit B36)', async () => {
    // No drain: on a serverless host nothing runs after the answer, so the send has to be done by then.
    const res = await as('manager').patch(`/api/properties/${testId}`, { price: 127000 }).expect(200);
    expect(res.body.syncStatus).toBe('synced');
    expect(sanity.docs.get(`crm-${testId}-en`)!.price).toBe(127000);
  });

  it('tells everyone when a change is saved by a role that cannot send it to the website (audit B39)', async () => {
    await as('admin').put(`/api/properties/${testId}/shares`, { shares: [{ userId: userId.marketer, access: 'edit' }] }).expect(200);
    const res = await as('marketer').patch(`/api/properties/${testId}`, { descriptionEn: 'Sea views from every room.' }).expect(200);
    expect(res.body).toMatchObject({ syncStatus: 'unsent', syncError: 'UNSENT_ROLE' });
    expect(sanity.docs.get(`crm-${testId}-en`)!.price).toBe(127000);
    const sent = await as('manager').post(`/api/properties/${testId}/website/publish`).expect(200);
    expect(sent.body.syncStatus).toBe('synced');
  });

  it('unpublishes by marking the listing withdrawn, keeping it as a Sanity draft', async () => {
    const res = await as('admin').post(`/api/properties/${testId}/website/unpublish`).expect(200);
    expect(res.body).toMatchObject({ status: 'withdrawn', websiteState: 'draft' });
    expect(sanity.docs.has(`crm-${testId}-en`)).toBe(false);
    expect(sanity.docs.get(`drafts.crm-${testId}-en`)!.title).toBe('[TEST] Dummy villa');
    // Listings that were on the website are never deleted.
    const del = await as('admin').del(`/api/properties/${testId}`).expect(409);
    expect(del.body.code).toBe('PROPERTY_ON_WEBSITE');
  });

  it('keeps the agent out of publishing and lets them delete only their own drafts', async () => {
    await as('agent').post(`/api/properties/${testId}/website/publish`).expect(403);
    const list = await as('agent').get('/api/properties?q=agent%20flat').expect(200);
    const own = list.body.items[0];
    await as('agent2').del(`/api/properties/${own.id}`).expect(403);
    await as('agent').del(`/api/properties/${own.id}`).expect(204);
    const next = await as('agent').post('/api/properties', { titleEn: 'After delete' }).expect(201);
    // Numbers are never reused; a failed save may leave a gap.
    expect(next.body.reference > 'RV0108').toBe(true);
  });

  it('records every change in the property history', async () => {
    const res = await as('admin').get(`/api/properties/${testId}/activity`).expect(200);
    const actions = res.body.map((a: any) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['property.created', 'property.website_published', 'property.website_changed', 'property.website_unpublished']));
  });

  it('shows each saved change field by field and puts earlier values back as a new version', async () => {
    const before = (await as('admin').get(`/api/properties/${testId}`).expect(200)).body;
    await as('admin').patch(`/api/properties/${testId}`, { bedrooms: (before.bedrooms ?? 0) + 3, complexName: 'Version check' }).expect(200);
    const history = (await as('admin').get(`/api/properties/${testId}/activity`).expect(200)).body;
    const edit = history.find((a: any) => a.action === 'property.updated' && a.changes?.some((c: any) => c.field === 'complexName' && c.after === 'Version check'));
    expect(edit).toBeTruthy();
    expect(edit.restorable).toBe(true);
    expect(edit.changes).toEqual(expect.arrayContaining([{ field: 'bedrooms', before: before.bedrooms ?? null, after: (before.bedrooms ?? 0) + 3 }]));

    // An agent who cannot edit this listing cannot put a version back either.
    await as('agent2').post(`/api/properties/${testId}/restore/${edit.id}`).expect((r) => expect([403, 404]).toContain(r.status));
    await as('admin').post(`/api/properties/${testId}/restore/not-a-version`).expect(404);

    const restored = (await as('admin').post(`/api/properties/${testId}/restore/${edit.id}`).expect(200)).body;
    expect(restored.bedrooms ?? null).toBe(before.bedrooms ?? null);
    expect(restored.complexName ?? null).toBe(before.complexName ?? null);
    const after = (await as('admin').get(`/api/properties/${testId}/activity`).expect(200)).body;
    expect(after.map((a: any) => a.action)).toContain('property.restored');
  });

  it('removes test listings and the website documents the CRM made for them (audit B43)', async () => {
    sanity.seed({ _id: 'crm-e2e-old-en', _type: 'property', title: 'Old run', propertyCode: 'E2E-123' }, { _id: 'studio-made', _type: 'property', title: '[TEST] made in Studio', propertyCode: 'RV0999' });
    const before = (await as('admin').get('/api/properties?q=Dummy').expect(200)).body.items.length;
    expect(before).toBeGreaterThan(0);
    await as('agent').post('/api/website/test-data/purge').expect(403);
    const res = await as('admin').post('/api/website/test-data/purge').expect(200);
    expect(res.body.removed).toBeGreaterThan(0);
    expect(sanity.docs.has(`drafts.crm-${testId}-en`)).toBe(false);
    expect(sanity.docs.has('crm-e2e-old-en')).toBe(false);
    // Only documents the CRM made are removed.
    expect(sanity.docs.has('studio-made')).toBe(true);
    await as('admin').get(`/api/properties/${testId}`).expect(404);
  });

  it('adds an attribute on the website from the CRM, ready for listings and buyer criteria', async () => {
    const cats = await as('admin').get('/api/website/attribute-categories').expect(200);
    expect(cats.body).toEqual([{ id: 'mc-1', labelEn: 'Basics', labelEs: 'Básicos' }]);
    await as('agent').get('/api/website/attribute-categories').expect(403);

    const view = { labelEn: 'Sea view', labelEs: 'Vistas al mar', valueType: 'select', options: [{ en: 'Partial', es: 'Parcial' }, { en: 'Full', es: 'Total' }], categoryId: 'mc-1' };
    await as('agent').post('/api/website/attributes', view).expect(403);
    // A list needs its options, and an attribute's name can't be taken twice.
    await as('admin').post('/api/website/attributes', { ...view, options: [] }).expect(400);
    const dup = await as('admin').post('/api/website/attributes', { labelEn: 'swimming', labelEs: 'piscina', valueType: 'boolean' }).expect(409);
    expect(dup.body.code).toBe('ATTRIBUTE_EXISTS');
    await as('admin').post('/api/website/attributes', { ...view, categoryId: 'nope' }).expect(400);

    const res = await as('admin').post('/api/website/attributes', view).expect(201);
    const doc = sanity.docs.get(res.body.sanityId)!;
    expect(doc).toMatchObject({
      _type: 'propertyMeta',
      longLabel: { en: 'Sea view', es: 'Vistas al mar' },
      shortLabel: { en: 'Sea view', es: 'Vistas al mar' },
      valueType: 'select',
      category: { _ref: 'mc-1' },
      filter: { isFilterable: false },
      selectOptions: [expect.objectContaining({ en: 'Partial', es: 'Parcial' }), expect.objectContaining({ en: 'Full', es: 'Total' })],
    });

    const terrace = await as('admin').post('/api/website/attributes', { labelEn: 'Terrace size', labelEs: 'Superficie de terraza', valueType: 'number', unitEn: 'm²' }).expect(201);
    expect(sanity.docs.get(terrace.body.sanityId)).toMatchObject({ unit: { en: 'm²', es: 'm²' } });

    // The catalog is copied again, so the attributes are in the list at once.
    const attrs = await as('agent').get('/api/website/attributes').expect(200);
    expect(attrs.body.find((a: any) => a.sanityId === res.body.sanityId)).toMatchObject({ labelEs: 'Vistas al mar', categoryEs: 'Básicos', options: [{ en: 'Partial', es: 'Parcial' }, { en: 'Full', es: 'Total' }] });
    expect(attrs.body.find((a: any) => a.sanityId === terrace.body.sanityId)).toMatchObject({ valueType: 'number', unit: 'm²' });

    // Without a token the CRM says so and writes nothing.
    sanity.canWrite = false;
    const ro = await as('admin').post('/api/website/attributes', { labelEn: 'Lift', labelEs: 'Ascensor', valueType: 'boolean' }).expect(503);
    expect(ro.body.code).toBe('WEBSITE_READ_ONLY');
    sanity.canWrite = true;
  });

  it('reviews custom attribute use, rejects stale reviews and removes only the confirmed values', async () => {
    const api = '/api/website/attributes';
    const created = await as('admin').post(api, { labelEn: 'Testing', labelEs: 'Prueba', valueType: 'boolean' }).expect(201);
    const id = created.body.sanityId;
    const url = api + '/' + id;
    await as('agent').get(url + '/removal').expect(403);
    await as('admin').get(api + '/meta-beds/removal').expect(403);
    const initial = await as('admin').get(url + '/removal').expect(200);
    expect(initial.body.properties).toEqual([]);
    const keep = { metaId: 'meta-pool', boolean: true };
    const attrs = [keep, { metaId: id, boolean: false }];
    const p = (await as('admin').post('/api/properties', { titleEn: '[TEST] Coast', attributes: attrs, latitude: 28.123456, longitude: -16.654321 }).expect(201)).body;
    const path = '/api/properties/' + p.id;
    const buyer = await db.getRepository(Buyer).save({
      stage: 'new', firstName: 'Example', searchCriteria: {
        attributes: { [id]: { importance: 'required' }, 'meta-pool': { importance: 'preferred' } },
      },
    });
    const retained = { metaKey: { _ref: 'meta-pool' }, booleanValue: true };
    sanity.seed({ _id: 'drafts.crm-test-en', _type: 'property', title: '[TEST] Coast', propertyCode: p.reference,
      meta: [retained, { metaKey: { _ref: id }, booleanValue: false }] });
    await as('admin').post(url + '/remove', { revision: initial.body.revision }).expect(409);
    const { body } = await as('admin').get(url + '/removal').expect(200);
    expect(body.properties).toEqual([expect.objectContaining({ reference: p.reference })]);
    expect(body.websiteDocuments).toBe(1);
    expect(body.buyerSearches).toBe(1);
    const confirm = { revision: body.revision };
    await as('agent').post(url + '/remove', confirm).expect(403);
    await as('admin').post(url + '/remove', {}).expect(400);
    expect((await as('admin').get(path)).body.attributes).toHaveLength(2);
    const failure = jest.spyOn(sanity, 'mutate').mockRejectedValueOnce(new Error('Sanity unavailable'));
    await expect(sync.deleteAttribute(id, body.revision, userId.admin)).rejects.toThrow('Sanity unavailable');
    failure.mockRestore();
    expect((await as('admin').get(path)).body.attributes).toHaveLength(2);
    await as('admin').post(url + '/remove', confirm).expect(200);
    const after = await db.getRepository(Buyer).findOneByOrFail({ id: buyer.id });
    expect(after.searchCriteria?.attributes).toEqual({ 'meta-pool': { importance: 'preferred' } });
    expect(sanity.docs.has(id)).toBe(false);
    expect(sanity.docs.get('drafts.crm-test-en')!.meta).toEqual([retained]);
    expect((await as('admin').get(path)).body).toMatchObject({ latitude: 28.123456, longitude: -16.654321, attributes: [keep] });
    await as('admin').patch(path, { attributes: attrs }).expect(409);
    await sync.refreshCatalog(null);
    expect((await as('admin').get(api)).body.some((a: any) => a.sanityId === id)).toBe(false);
  });

  it('reviews Plot including zero, clears its values and prevents stale forms restoring it', async () => {
    const url = '/api/website/attributes/plotArea';
    const p = (await as('admin').post('/api/properties', { titleEn: 'Plot test', plotArea: 0, builtArea: 108 }).expect(201)).body;
    const review = (await as('admin').get(url + '/removal').expect(200)).body;
    expect(review.properties.some((r: any) => r.reference === p.reference)).toBe(true);
    await as('admin').post(url + '/remove', { revision: review.revision }).expect(200);
    expect((await as('admin').get('/api/properties/' + p.id)).body).toMatchObject({ plotArea: null, builtArea: 108 });
    await as('admin').patch('/api/properties/' + p.id, { plotArea: 20 }).expect(409);
    await as('admin').get(url + '/removal').expect(403);
  });
});
