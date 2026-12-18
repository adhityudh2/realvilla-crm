/**
 * The website sync against the real Sanity project, in a test dataset (never production).
 *
 * Runs only with SANITY_LIVE_TEST=1, a SANITY_API_TOKEN that may write, and SANITY_TEST_DATASET naming a dataset
 * other than "production" (GitHub Actions: the "Sanity sync" workflow). The CRM itself makes every write here,
 * with its own token, exactly as it would for an agent. Only listings whose English title starts with "[TEST]"
 * are written, and the test deletes what it made at the end, plus anything an earlier failed run left behind.
 */
import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { env } from './config/env';
import { seedDefaults } from './database/seed';
import { SettingsService } from './modules/settings/settings.service';
import { Role, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { WebsiteSyncService } from './modules/website/website-sync.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(180_000);

const LIVE = process.env.SANITY_LIVE_TEST === '1';
const DATASET = process.env.SANITY_TEST_DATASET ?? '';
const H = { 'X-Requested-With': 'realvilla-crm' };
// A real 16x16 JPEG, so Sanity accepts the upload.
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDKooor6w+VP//Z',
  'base64',
);
const CATALOG_TYPES = ['propertyCategory', 'propertyMetaCategory', 'propertyMeta'];

const describeLive = LIVE ? describe : describe.skip;

describeLive('Website sync against the real Sanity project (test dataset)', () => {
  let app: INestApplication;
  let db: DataSource;
  let sync: WebsiteSyncService;
  const cookie: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const made: { ids: Set<string>; assets: Set<string> } = { ids: new Set(), assets: new Set() };

  // ---------- direct access to the test dataset, for checking what the CRM wrote ----------

  const base = () => `https://${env.SANITY_PROJECT_ID}.api.sanity.io/v${env.SANITY_API_VERSION}`;
  const auth = () => ({ Authorization: `Bearer ${env.SANITY_API_TOKEN}` });
  const sanityQuery = async <T = any>(groq: string, params: Record<string, unknown> = {}, dataset = DATASET, withToken = true): Promise<T> => {
    const res = await fetch(`${base()}/data/query/${dataset}?perspective=raw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(withToken ? auth() : {}) },
      body: JSON.stringify({ query: groq, params }),
    });
    if (!res.ok) throw new Error(`Query on ${dataset} failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return (await res.json()).result as T;
  };
  const sanityMutate = async (mutations: any[]) => {
    // The test only ever writes to the test dataset.
    if (DATASET === 'production' || env.SANITY_DATASET !== DATASET) throw new Error('Refusing to write outside the test dataset');
    const res = await fetch(`${base()}/data/mutate/${DATASET}?visibility=sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth() },
      body: JSON.stringify({ mutations }),
    });
    if (!res.ok) throw new Error(`Mutation failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res.json();
  };
  const doc = async (id: string) => (await sanityQuery<any[]>('*[_id == $id]', { id }))[0] ?? null;

  /** Removes [TEST] listings the CRM wrote (this run or an earlier one) and their translation links and photos. */
  const cleanUp = async (extraIds: string[] = [], extraAssets: string[] = []) => {
    const left = await sanityQuery<any[]>(
      `*[_type == "property" && (string::startsWith(_id, "crm-") || string::startsWith(_id, "drafts.crm-")) && string::startsWith(title, "[TEST]")]{_id, "asset": image.asset._ref, "gallery": gallery[].images[].asset._ref}`,
    );
    const ids = new Set<string>([...extraIds, ...left.map((d) => d._id)]);
    const assets = new Set<string>([...extraAssets, ...left.flatMap((d) => [d.asset, ...(d.gallery ?? [])]).filter(Boolean)]);
    const crmIds = new Set([...ids].map((id) => id.replace(/^drafts\./, '').replace(/-(en|es)$/, '')));
    const translations = await sanityQuery<string[]>(`*[_type == "translation.metadata" && _id in $ids]._id`, { ids: [...crmIds].map((c) => `${c}-translations`) });
    const docs = [...ids, ...translations];
    if (docs.length) await sanityMutate(docs.map((id) => ({ delete: { id } })));
    for (const a of assets) {
      // A photo still used elsewhere stays; that is fine for a test dataset.
      await sanityMutate([{ delete: { id: a } }]).catch(() => undefined);
    }
    return docs.length;
  };

  // ---------- CRM users ----------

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
  });

  beforeAll(async () => {
    if (!DATASET || DATASET === 'production') throw new Error('Set SANITY_TEST_DATASET to a dataset other than production.');
    if (env.SANITY_DATASET !== DATASET) throw new Error('SANITY_DATASET must equal SANITY_TEST_DATASET for this test.');
    if (!env.SANITY_API_TOKEN) throw new Error('SANITY_API_TOKEN is not set.');

    // The website's catalog (property types and attributes) is copied from production, read only, so the
    // test listings can point at the same records the live site uses. Existing copies are left as they are.
    const catalog = await sanityQuery<any[]>(`*[_type in $types && !(_id in path("drafts.**"))]`, { types: CATALOG_TYPES }, 'production', false);
    if (!catalog.length) throw new Error('Could not read the website catalog from production.');
    // Icons and any other links to records outside the catalog are left out: the test dataset has no copy
    // of them, and Sanity refuses a document that points at something missing.
    const ids = new Set(catalog.map((d) => d._id as string));
    const keep = (v: any): any => {
      if (Array.isArray(v)) return v.map(keep).filter((x) => x !== undefined);
      if (!v || typeof v !== 'object') return v;
      if (typeof v._ref === 'string' && !ids.has(v._ref)) return undefined;
      if (v.asset && typeof v.asset._ref === 'string' && !ids.has(v.asset._ref)) return undefined;
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        const y = keep(x);
        if (y !== undefined) out[k] = y;
      }
      return out;
    };
    await sanityMutate(catalog.map(({ _rev, _createdAt, _updatedAt, ...d }) => ({ createIfNotExists: keep(d) })));
    const stale = await cleanUp();
    if (stale) console.log(`Removed ${stale} test document(s) left by an earlier run.`);

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error', 'warn'] }));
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
  });

  afterAll(async () => {
    try {
      if (sync) await sync.drain();
      await cleanUp([...made.ids], [...made.assets]);
      const left = await sanityQuery<string[]>(`*[_id in $ids]._id`, { ids: [...made.ids] });
      if (left.length) console.warn(`Test documents still in ${DATASET}: ${left.join(', ')}`);
    } finally {
      if (app) await app.close();
    }
  });

  let testId: string;
  let ids: { en: string; es: string };

  it('reads the website catalog from the test dataset', async () => {
    const res = await as('admin').post('/api/website/catalog/refresh').expect(200);
    expect(res.body).toBeTruthy();
    const meta = await as('admin').get('/api/metadata').expect(200);
    const types = meta.body.lists.find((l: any) => l.key === 'property_types').items;
    expect(types.filter((t: any) => t.externalRef).length).toBeGreaterThan(0);
  });

  it('refuses to write a listing that is not marked [TEST]', async () => {
    const created = await as('admin').post('/api/properties', { titleEn: 'Real looking listing', price: 100000, municipality: 'adeje' }).expect(201);
    await as('admin').post(`/api/properties/${created.body.id}/website/publish`).expect((r) => expect(r.status).toBeGreaterThanOrEqual(200));
    await sync.drain();
    const c = `crm-${created.body.id}`;
    const found = await sanityQuery<string[]>(`*[_id in $ids]._id`, { ids: [`${c}-en`, `${c}-es`, `drafts.${c}-en`, `drafts.${c}-es`, `${c}-translations`] });
    expect(found).toEqual([]);
    const p = await as('admin').get(`/api/properties/${created.body.id}`).expect(200);
    expect(p.body.syncStatus).toBe('blocked');
  });

  it('publishes a [TEST] listing in both languages, with its photo, linked as translations', async () => {
    const upload = await http().post('/api/media/images').set(H).set('Cookie', cookie.admin).attach('file', JPEG, 'test.jpg').expect(201);
    const types = (await as('admin').get('/api/metadata').expect(200)).body.lists.find((l: any) => l.key === 'property_types').items;
    const type = types.find((t: any) => t.externalRef);
    const created = await as('admin')
      .post('/api/properties', {
        titleEn: `[TEST] CI sync check ${process.env.GITHUB_RUN_ID ?? 'local'}`,
        titleEs: '[TEST] Prueba de sincronización',
        descriptionEn: 'Written by the CRM test suite. Not a real property.',
        descriptionEs: 'Escrito por las pruebas del CRM. No es un inmueble real.',
        price: 123456,
        propertyType: type.key,
        municipality: 'adeje',
        bedrooms: 3,
        bathrooms: 2,
        builtArea: 150,
        media: { cover: { key: 'c1', fileId: upload.body.id }, groups: [{ key: 'g1', titleEn: 'Photos', titleEs: 'Fotos', type: 'regular', items: [] }] },
      })
      .expect(201);
    testId = created.body.id;
    ids = { en: `crm-${testId}-en`, es: `crm-${testId}-es` };
    for (const id of [ids.en, ids.es, `drafts.${ids.en}`, `drafts.${ids.es}`, `crm-${testId}-translations`]) made.ids.add(id);

    const published = await as('admin').post(`/api/properties/${testId}/website/publish`).expect(200);
    expect(published.body).toMatchObject({ websiteState: 'published', syncStatus: 'synced', syncError: null });
    const asset = published.body.media.cover.assetId;
    expect(asset).toMatch(/^image-/);
    made.assets.add(asset);

    const en = await doc(ids.en);
    const es = await doc(ids.es);
    expect(en).toMatchObject({ _type: 'property', language: 'en', price: 123456, status: 'for-sale', crmId: testId, propertyCode: published.body.reference });
    expect(en.title).toMatch(/^\[TEST\] CI sync check/);
    expect(en.category._ref).toBe(type.externalRef);
    expect(en.image.asset._ref).toBe(asset);
    expect(es).toMatchObject({ language: 'es', title: '[TEST] Prueba de sincronización', location: { municipality: 'Adeje' } });
    expect(await doc(`drafts.${ids.en}`)).toBeNull();
    const tm = await doc(`crm-${testId}-translations`);
    expect(tm.translations.map((t: any) => t.value._ref).sort()).toEqual([ids.en, ids.es].sort());
    // The photo is really in Sanity.
    expect(await doc(asset)).toMatchObject({ _type: 'sanity.imageAsset', mimeType: 'image/jpeg' });
  });

  it('saves an agent’s change as a Sanity draft until a manager publishes it', async () => {
    await as('admin').put(`/api/properties/${testId}/shares`, { shares: [{ userId: userId.agent, access: 'edit' }] }).expect(200);
    await as('agent').patch(`/api/properties/${testId}`, { price: 130000 }).expect(200);
    await sync.drain();
    expect((await doc(ids.en)).price).toBe(123456);
    expect((await doc(`drafts.${ids.en}`)).price).toBe(130000);
    await as('manager').post(`/api/properties/${testId}/website/publish`).expect(200);
    expect((await doc(ids.en)).price).toBe(130000);
    expect((await doc(ids.es)).price).toBe(130000);
    expect(await doc(`drafts.${ids.en}`)).toBeNull();
  });

  it('takes an edit made in Sanity back into the CRM', async () => {
    await sanityMutate([{ patch: { id: ids.es, set: { title: '[TEST] Editado en Studio', price: 125000 } } }]);
    await sanityMutate([{ patch: { id: ids.en, set: { price: 125000 } } }]);
    const body = JSON.stringify({ _id: ids.es });
    const t = Date.now();
    const sig = createHmac('sha256', env.SANITY_WEBHOOK_SECRET!).update(`${t}.${body}`).digest('base64url');
    const res = await http().post('/api/webhooks/sanity').set('Content-Type', 'application/json').set('sanity-webhook-signature', `t=${t},v1=${sig}`).send(body).expect(200);
    expect(res.body.results[0]).toMatchObject({ outcome: 'updated' });
    const p = await as('admin').get(`/api/properties/${testId}`).expect(200);
    expect(p.body).toMatchObject({ titleEs: '[TEST] Editado en Studio', price: 125000 });
  });

  it('unpublishes by moving the listing back to a Sanity draft', async () => {
    const res = await as('admin').post(`/api/properties/${testId}/website/unpublish`).expect(200);
    expect(res.body).toMatchObject({ status: 'withdrawn', websiteState: 'draft' });
    expect(await doc(ids.en)).toBeNull();
    expect(await doc(ids.es)).toBeNull();
    expect((await doc(`drafts.${ids.en}`)).title).toMatch(/^\[TEST\]/);
    expect((await doc(`drafts.${ids.es}`)).title).toBe('[TEST] Editado en Studio');
  });
});
