import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { seedDefaults } from './database/seed';
import { Role, User } from './entities';
import { AuthService } from './modules/auth/auth.service';
import { JobsService } from './modules/jobs/jobs.service';
import { SettingsService } from './modules/settings/settings.service';
import { FakeSanity } from './modules/website/fake-sanity';
import { SANITY_API } from './modules/website/sanity.client';
import { WebsiteSyncService } from './modules/website/website-sync.service';

jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };

describe('Background jobs on a host without timers', () => {
  let app: INestApplication;
  let db: DataSource;
  let cookie = '';
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(SANITY_API).useValue(new FakeSanity()).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    await app.init();
    db = app.get<DataSource>(getDataSourceToken());
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.runMigrations();
    await seedDefaults(db);
    app.get(SettingsService).forget();
    const role = await db.getRepository(Role).findOneByOrFail({ key: 'agent' });
    const user = await db.getRepository(User).save(db.getRepository(User).create({ email: 'jobs@example.com', firstName: 'Jo', lastName: 'Test', roleId: role.id, status: 'active' }));
    const session = await app.get(AuthService).createSession(user, { ip: '', userAgent: 'test' });
    cookie = `rv_session=${(session as { sessionToken: string }).sessionToken}`;
  });

  afterAll(async () => {
    await app.get(WebsiteSyncService).drain();
    await app.close();
  });

  it('runs what is due when the open CRM asks, and not again until it is due', async () => {
    await http().post('/api/jobs/tick').set(H).expect(401);
    const first = await http().post('/api/jobs/tick').set(H).set('Cookie', cookie).expect(200);
    expect(first.body.ran).toEqual(expect.arrayContaining(['leads', 'automations', 'monthlySummary']));
    expect(first.body.failed).toEqual([]);
    const again = await http().post('/api/jobs/tick').set(H).set('Cookie', cookie).expect(200);
    expect(again.body.ran).toEqual([]);
    // Six minutes on, the five-minute jobs are due again and the hourly one is not.
    const later = await app.get(JobsService).runDue(new Date(Date.now() + 6 * 60_000));
    expect(later.ran).toEqual(expect.arrayContaining(['leads', 'social']));
    expect(later.ran).not.toContain('monthlySummary');
  });

  it('keeps the scheduled address closed without CRON_SECRET', async () => {
    const res = await http().get('/api/jobs/cron').expect(401);
    expect(res.body.code).toBe('CRON_CLOSED');
  });
});
