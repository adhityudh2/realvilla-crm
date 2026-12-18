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
import { Notification, Property, Role, SocialPost, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { MetaClient, MetaError, PublishInput } from './modules/social/meta.client';
import { SocialService } from './modules/social/social.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
const JPG = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, n)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(64, 32)]);

/** Stands in for Meta: fetches each picture from the address it is given, as Meta does. */
class FakeMeta implements MetaClient {
  calls: { network: string; input: PublishInput; fetched: number[] }[] = [];
  fail: string | null = null;
  constructor(private readonly fetchPicture: (url: string) => Promise<number>) {}
  private async take(network: string, input: PublishInput) {
    if (this.fail) throw new MetaError(this.fail);
    const fetched = await Promise.all(input.imageUrls.map((u) => this.fetchPicture(u)));
    this.calls.push({ network, input, fetched });
    return { id: `${network}-${this.calls.length}`, permalink: `https://${network}.example/p/${this.calls.length}` };
  }
  publishInstagram(input: PublishInput) {
    return this.take('instagram', input);
  }
  publishFacebook(input: PublishInput) {
    return this.take('facebook', input);
  }
}

describe('Phase 7: Instagram and Facebook publishing', () => {
  let app: INestApplication;
  let db: DataSource;
  let social: SocialService;
  let fake: FakeMeta;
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
    del: (url: string) => http().delete(url).set(H).set('Cookie', cookie[who]),
    assets: (meta: object, files: { data: Buffer; name: string }[]) => {
      let r = http().post('/api/marketing/assets').set(H).set('Cookie', cookie[who]).field('meta', JSON.stringify(meta));
      for (const f of files) r = r.attach('files', f.data, f.name);
      return r;
    },
  });
  /** The path part of a public picture address, for the test server. */
  const path = (url: string) => url.slice(url.indexOf('/api/'));

  let villa: Property;
  let square: any;
  let carousel: any;
  let story: any;
  let brochure: any;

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
    social = app.get(SocialService);
    fake = new FakeMeta(async (url) => {
      const r = await http().get(path(url));
      return r.status;
    });
    social.clientFactory = () => fake;
    await signIn('admin', 'super_admin');
    await signIn('agent', 'agent');
    await signIn('marketing', 'marketing_assistant');

    const props = db.getRepository(Property);
    villa = await props.save(props.create({ status: 'available', statusChangedAt: new Date(), propertyType: 'villa', operation: 'sale', reference: 'RV0901', titleEs: 'Villa redes', responsibleUserId: userId.agent, municipality: 'adeje', price: 700_000 } as any) as any);
    const make = async (format: string, files: { data: Buffer; name: string }[], who = 'marketing') =>
      (await as(who).assets({ propertyId: villa.id, templateId: null, format, locale: 'es', title: `${format} RV0901`, caption: 'Nueva villa' }, files).expect(201)).body[0];
    square = await make('ig_square', [{ data: JPG(1), name: '1.jpg' }]);
    carousel = await make('ig_carousel', [
      { data: JPG(2), name: '1.jpg' },
      { data: JPG(3), name: '2.jpg' },
      { data: JPG(4), name: '3.jpg' },
    ]);
    story = await make('story', [{ data: JPG(5), name: 's.jpg' }]);
    brochure = await make('brochure', [{ data: PDF, name: 'b.pdf' }]);
  });

  afterAll(async () => {
    await social?.idle();
    await app?.close();
  });

  it('is closed until the admin switches it on, and only approvers publish', async () => {
    expect((await as('marketing').get('/api/integrations/available').expect(200)).body.socialPublishing).toBe(false);
    await as('marketing').post(`/api/marketing/assets/${square.id}/publish`, { networks: ['instagram'], caption: 'Hola' }).expect(400);
    await as('admin').put('/api/integrations/meta', { enabled: true, config: { pageId: '111' } }).expect(400);
    await as('admin').put('/api/integrations/meta', { enabled: true, config: { pageId: '111', instagramAccountId: '222' }, secrets: { pageAccessToken: 'EAAtest' } }).expect(200);
    expect((await as('marketing').get('/api/integrations/available').expect(200)).body.socialPublishing).toBe(true);
    // An agent cannot post for the agency.
    await as('agent').post(`/api/marketing/assets/${square.id}/publish`, { networks: ['instagram'], caption: 'Hola' }).expect(403);
    // Wrong places for a format, and PDFs, are refused.
    await as('marketing').post(`/api/marketing/assets/${story.id}/publish`, { networks: ['facebook'], caption: '' }).expect(400);
    await as('marketing').post(`/api/marketing/assets/${brochure.id}/publish`, { networks: ['instagram'], caption: '' }).expect(400);
    await as('marketing').post(`/api/marketing/assets/${square.id}/publish`, { networks: [], caption: '' }).expect(400);
    await as('marketing').post(`/api/marketing/assets/${square.id}/publish`, { networks: ['instagram'], caption: 'x'.repeat(2201) }).expect(400);
    expect(await db.getRepository(SocialPost).count()).toBe(0);
  });

  it('publishes now to both, with the pictures Meta can fetch, and shows the links', async () => {
    const res = await as('marketing').post(`/api/marketing/assets/${square.id}/publish`, { networks: ['instagram', 'facebook'], caption: 'Nueva villa en Adeje' }).expect(201);
    expect(res.body.map((p: any) => [p.network, p.status])).toEqual([
      ['instagram', 'scheduled'],
      ['facebook', 'scheduled'],
    ]);
    await social.idle();
    expect(fake.calls.map((c) => c.network).sort()).toEqual(['facebook', 'instagram']);
    for (const c of fake.calls) {
      expect(c.input.caption).toBe('Nueva villa en Adeje');
      expect(c.input.imageUrls[0]).toMatch(/\/api\/public\/social-media\/[\w-]+\.[\w-]+\.jpg$/);
      expect(c.fetched).toEqual([200]);
    }
    const list = await as('marketing').get(`/api/marketing/social-posts?propertyId=${villa.id}`).expect(200);
    expect(list.body.map((p: any) => [p.network, p.status, !!p.permalink]).sort()).toEqual([
      ['facebook', 'published', true],
      ['instagram', 'published', true],
    ]);
    // The picture address is signed: a changed one is turned away.
    const url = path(fake.calls[0].input.imageUrls[0]);
    await http().get(url.replace(/\.([\w-]+)\.jpg$/, '.AAAAAAAAAAAAAAAAAAAAAAAAAAAA.jpg')).expect(404);
    const pic = await http().get(url).expect(200);
    expect(pic.headers['content-type']).toBe('image/jpeg');
  });

  it('sends a carousel as one post and a story as a story', async () => {
    fake.calls = [];
    await as('marketing').post(`/api/marketing/assets/${carousel.id}/publish`, { networks: ['instagram'], caption: 'Tres fotos' }).expect(201);
    await as('marketing').post(`/api/marketing/assets/${story.id}/publish`, { networks: ['instagram'], caption: '' }).expect(201);
    await social.idle();
    const c = fake.calls.find((x) => x.input.imageUrls.length === 3)!;
    expect(c.fetched).toEqual([200, 200, 200]);
    expect(fake.calls.find((x) => x.input.story)).toBeTruthy();
  });

  it('schedules for later, can cancel, and publishes when the time comes', async () => {
    fake.calls = [];
    const later = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await as('marketing').post(`/api/marketing/assets/${square.id}/publish`, { networks: ['facebook'], caption: 'Mañana', scheduledAt: new Date(Date.now() - 3_600_000).toISOString() }).expect(400);
    await as('marketing').post(`/api/marketing/assets/${square.id}/publish`, { networks: ['facebook'], caption: 'Mañana', scheduledAt: new Date(Date.now() + 90 * 86_400_000).toISOString() }).expect(400);
    const s = await as('marketing').post(`/api/marketing/assets/${square.id}/publish`, { networks: ['facebook'], caption: 'Mañana', scheduledAt: later }).expect(201);
    // Not twice to the same place.
    await as('marketing').post(`/api/marketing/assets/${square.id}/publish`, { networks: ['facebook'], caption: 'Otra vez', scheduledAt: later }).expect(409);
    await social.processDue();
    expect(fake.calls).toHaveLength(0);

    await as('agent').post(`/api/marketing/social-posts/${s.body[0].id}/cancel`).expect(403);
    await as('marketing').post(`/api/marketing/social-posts/${s.body[0].id}/cancel`).expect(200);
    await as('marketing').post(`/api/marketing/social-posts/${s.body[0].id}/cancel`).expect(409);

    const s2 = await as('marketing').post(`/api/marketing/assets/${square.id}/publish`, { networks: ['facebook'], caption: 'Mañana', scheduledAt: later }).expect(201);
    await db.getRepository(SocialPost).update({ id: s2.body[0].id }, { scheduledAt: new Date(Date.now() - 1000) });
    await social.processDue();
    expect(fake.calls).toHaveLength(1);
    expect((await db.getRepository(SocialPost).findOneByOrFail({ id: s2.body[0].id })).status).toBe('published');
    // Running again does not post twice.
    await social.processDue();
    expect(fake.calls).toHaveLength(1);
  });

  it('keeps Meta’s reason when it fails, tells the person, and can try again', async () => {
    fake.calls = [];
    fake.fail = 'Invalid OAuth access token (code 190)';
    const r = await as('marketing').post(`/api/marketing/assets/${carousel.id}/publish`, { networks: ['facebook'], caption: 'Falla' }).expect(201);
    await social.idle();
    const failed = await db.getRepository(SocialPost).findOneByOrFail({ id: r.body[0].id });
    expect(failed).toMatchObject({ status: 'failed', error: 'Invalid OAuth access token (code 190)' });
    const notes = await db.getRepository(Notification).find({ where: { userId: userId.marketing } });
    expect(notes.some((n) => /Facebook/.test(n.title) && /RV0901/.test(n.title))).toBe(true);

    fake.fail = null;
    await as('marketing').post(`/api/marketing/social-posts/${r.body[0].id}/retry`).expect(200);
    await social.idle();
    expect((await db.getRepository(SocialPost).findOneByOrFail({ id: r.body[0].id })).status).toBe('published');
    await as('marketing').post(`/api/marketing/social-posts/${r.body[0].id}/retry`).expect(409);
  });

  it('does not publish what is no longer approved, and a half-done publish is not repeated', async () => {
    fake.calls = [];
    const later = new Date(Date.now() + 86_400_000).toISOString();
    const r = await as('marketing').post(`/api/marketing/assets/${story.id}/publish`, { networks: ['instagram'], caption: '', scheduledAt: later }).expect(201);
    // An approver sends it back for changes after it was scheduled.
    await db.query(`UPDATE marketing_asset SET status = 'rejected' WHERE set_id = $1`, [story.setId]);
    await db.getRepository(SocialPost).update({ id: r.body[0].id }, { scheduledAt: new Date(Date.now() - 1000) });
    await social.processDue();
    expect(fake.calls).toHaveLength(0);
    expect((await db.getRepository(SocialPost).findOneByOrFail({ id: r.body[0].id })).error).toMatch(/no longer approved/);
    // The picture's public address stops working too.
    expect((await http().get(path(social.mediaUrl(story.id)))).status).toBe(404);

    const stuck = await db.getRepository(SocialPost).save(db.getRepository(SocialPost).create({ setId: square.setId, propertyId: villa.id, network: 'instagram', caption: '', scheduledAt: new Date(), status: 'publishing' }));
    await db.query(`UPDATE social_post SET updated_at = now() - interval '1 hour' WHERE id = $1`, [stuck.id]);
    await social.processDue();
    expect((await db.getRepository(SocialPost).findOneByOrFail({ id: stuck.id })).status).toBe('failed');
    expect(fake.calls).toHaveLength(0);
  });
});
