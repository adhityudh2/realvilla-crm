import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { env } from './config/env';
import { seedDefaults } from './database/seed';
import { SettingsService } from './modules/settings/settings.service';
import { MediaFile, Role, StoredBlob, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { FileStore } from './modules/files/file-store.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';

jest.setTimeout(60_000);

// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const H = { 'X-Requested-With': 'realvilla-crm' };

describe('Stored files', () => {
  let app: INestApplication;
  let db: DataSource;
  let cookie = '';
  const before = env.STORAGE_DRIVER;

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
    const role = await db.getRepository(Role).findOneByOrFail({ key: 'super_admin' });
    const user = await db.getRepository(User).save(db.getRepository(User).create({ email: 'files@example.com', firstName: 'Files', roleId: role.id, status: 'active' }));
    const session = await app.get(AuthService).createSession(user, { ip: '', userAgent: 'test' });
    cookie = `rv_session=${(session as { sessionToken: string }).sessionToken}`;
  });
  afterAll(async () => {
    (env as { STORAGE_DRIVER?: string }).STORAGE_DRIVER = before;
    await app.close();
  });

  it('keeps photos in the database when the host has no lasting disk, and serves them', async () => {
    (env as { STORAGE_DRIVER?: string }).STORAGE_DRIVER = 'db';
    const res = await request(app.getHttpServer()).post('/api/media/images').set(H).set('Cookie', cookie).attach('file', PNG, 'dot.png');
    expect(res.status).toBe(201);
    const blob = await db.getRepository(StoredBlob).findOneByOrFail({ path: (await db.getRepository(MediaFile).findOneByOrFail({ id: res.body.id })).path });
    expect(blob.size).toBe(PNG.length);
    const got = await request(app.getHttpServer()).get(`/api/media/${res.body.id}`).set('Cookie', cookie);
    expect(got.status).toBe(200);
    expect(Buffer.compare(got.body as Buffer, PNG)).toBe(0);
  });

  it('says plainly that a file is gone instead of failing with a server error', async () => {
    const f = await db.getRepository(MediaFile).save(
      db.getRepository(MediaFile).create({ sha256: 'f'.repeat(64), fileName: 'lost.png', mimeType: 'image/png', size: 10, path: 'photos/ff/lost.png' }),
    );
    const got = await request(app.getHttpServer()).get(`/api/media/${f.id}`).set('Cookie', cookie);
    expect(got.status).toBe(404);
    expect(got.body.code).toBe('FILE_GONE');
  });

  it('puts the bytes back when the same photo is uploaded again after they went missing', async () => {
    const file = await db.getRepository(MediaFile).findOneByOrFail({ fileName: 'dot.png' });
    await db.getRepository(StoredBlob).delete({ path: file.path });
    await expect(app.get(FileStore).read(file.path)).rejects.toMatchObject({ status: 404 });
    await request(app.getHttpServer()).post('/api/media/images').set(H).set('Cookie', cookie).attach('file', PNG, 'dot.png').expect(201);
    expect((await app.get(FileStore).read(file.path)).length).toBe(PNG.length);
  });
});
