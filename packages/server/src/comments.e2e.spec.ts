import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { Buyer, Notification, Property, Role, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { SettingsService } from './modules/settings/settings.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';
import { WebsiteSyncService } from './modules/website/website-sync.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };

describe('Team comments and mentions', () => {
  let app: INestApplication;
  let db: DataSource;
  const cookie: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const http = () => request(app.getHttpServer());

  const signIn = async (key: string, roleKey: string) => {
    const role = await db.getRepository(Role).findOneByOrFail({ key: roleKey });
    const user = await db.getRepository(User).save(db.getRepository(User).create({ email: `${key}@example.com`, firstName: key, lastName: 'Test', roleId: role.id, status: 'active' }));
    userId[key] = user.id;
    const session = await app.get(AuthService).createSession(user, { ip: '', userAgent: 'test' });
    cookie[key] = `rv_session=${(session as { sessionToken: string }).sessionToken}`;
  };
  const as = (who: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie[who]),
    post: (url: string, body?: object) => http().post(url).set(H).set('Cookie', cookie[who]).send(body),
    patch: (url: string, body: object) => http().patch(url).set(H).set('Cookie', cookie[who]).send(body),
    del: (url: string) => http().delete(url).set(H).set('Cookie', cookie[who]),
  });
  const inbox = (who: string, type: string) => db.getRepository(Notification).find({ where: { userId: userId[who], type } as any });

  let villa: Property;
  let ana: Buyer;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(SANITY_API).useValue(new FakeSanity()).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    await app.init();
    db = app.get<DataSource>(getDataSourceToken());
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.runMigrations();
    await seedDefaults(db);
    app.get(SettingsService).forget();
    await signIn('admin', 'super_admin');
    await signIn('manager', 'manager');
    await signIn('agent', 'agent');
    await signIn('agent2', 'agent');
    villa = await db.getRepository(Property).save(
      db.getRepository(Property).create({ reference: 'RV0701', titleEs: 'Villa', responsibleUserId: userId.agent, status: 'available', statusChangedAt: new Date() } as any) as any,
    );
    ana = await db.getRepository(Buyer).save(
      db.getRepository(Buyer).create({ firstName: 'Ana', lastName: 'López', stage: 'actively_searching', stageChangedAt: new Date(), responsibleUserId: userId.agent }),
    );
  });

  afterAll(async () => {
    await app.get(WebsiteSyncService).drain();
    await app.close();
  });

  it('notifies mentioned colleagues who can open the record, and says who could not', async () => {
    const res = await as('agent')
      .post(`/api/comments/buyer/${ana.id}`, { body: 'Can you call her about financing?', mentions: [userId.manager, userId.agent2, userId.agent] })
      .expect(201);
    expect(res.body.comment.body).toBe('Can you call her about financing?');
    // Agent 2 cannot open a colleague's buyer, so hears nothing; the author never notifies themselves.
    expect(res.body.comment.mentions).toEqual([userId.manager]);
    expect(res.body.notNotified).toEqual([userId.agent2]);
    const got = await inbox('manager', 'mention');
    expect(got).toHaveLength(1);
    expect(got[0].title).toContain('Ana');
    expect(got[0].objectKey).toBe('buyer');
    expect(await inbox('agent2', 'mention')).toHaveLength(0);
    expect(await inbox('agent', 'mention')).toHaveLength(0);
  });

  it('lets only people who can open the record read its comments', async () => {
    const mine = await as('agent').get(`/api/comments/buyer/${ana.id}`).expect(200);
    expect(mine.body).toHaveLength(1);
    await as('manager').get(`/api/comments/buyer/${ana.id}`).expect(200);
    await as('agent2').get(`/api/comments/buyer/${ana.id}`).expect(403);
    await as('agent2').post(`/api/comments/buyer/${ana.id}`, { body: 'hi', mentions: [] }).expect(403);
  });

  it('tells the record’s agent about a colleague’s comment', async () => {
    await as('manager').post(`/api/comments/property/${villa.id}`, { body: 'Price looks high for the area.', mentions: [] }).expect(201);
    const got = await inbox('agent', 'comment');
    expect(got).toHaveLength(1);
    expect(got[0].title).toContain('RV0701');
  });

  it('lets the author edit, and the author or an admin remove', async () => {
    const list = await as('agent').get(`/api/comments/buyer/${ana.id}`).expect(200);
    const id = list.body[0].id;
    await as('manager').patch(`/api/comments/item/${id}`, { body: 'changed' }).expect(403);
    const edited = await as('agent').patch(`/api/comments/item/${id}`, { body: 'Call her today, please.' }).expect(200);
    expect(edited.body.editedAt).toBeTruthy();
    await as('manager').del(`/api/comments/item/${id}`).expect(403);
    await as('admin').del(`/api/comments/item/${id}`).expect(204);
    expect((await as('agent').get(`/api/comments/buyer/${ana.id}`).expect(200)).body).toHaveLength(0);
  });

  it('refuses empty comments and unknown record types', async () => {
    await as('agent').post(`/api/comments/buyer/${ana.id}`, { body: '   ', mentions: [] }).expect(400);
    await as('agent').post(`/api/comments/task/${ana.id}`, { body: 'x', mentions: [] }).expect(400);
  });
});
