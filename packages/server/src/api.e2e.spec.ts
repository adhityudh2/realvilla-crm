import { INestApplication } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { authenticator } from 'otplib';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from './bootstrap-app';
import { seedDefaults, superAdminRole } from './database/seed';
import { SettingsService } from './modules/settings/settings.service';
import { MailService } from './modules/mail/mail.service';
import { UsersService } from './modules/users/users.service';

jest.setTimeout(60_000);

const H = { 'X-Requested-With': 'realvilla-crm' };
const PASSWORD = 'Sunny-terrace-2026';

describe('Phase 0 API', () => {
  let app: INestApplication;
  let db: DataSource;
  let mail: MailService;
  let adminCookie: string[];
  let adminSecret: string;
  let agentCookie: string[];

  const lastCode = (to = 'ana@example.com') => {
    const msg = [...mail.outbox].reverse().find((m) => m.to === to);
    const match = msg?.text.match(/(\d{3}) (\d{3})/);
    if (!match) throw new Error(`no code mailed to ${to}`);
    return match[1] + match[2];
  };
  const lastLink = (to: string) => {
    const msg = [...mail.outbox].reverse().find((m) => m.to === to);
    const match = msg?.text.match(/token=([A-Za-z0-9_-]+)/);
    if (!match) throw new Error(`no link mailed to ${to}`);
    return match[1];
  };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    db = app.get<DataSource>(getDataSourceToken());
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.runMigrations();
    await seedDefaults(db);
    // The app may have read settings from the old schema while starting up.
    app.get(SettingsService).forget();
    mail = app.get(MailService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects signed-out requests', async () => {
    await http().get('/api/auth/me').expect(401);
  });

  it('invites the first Super Admin, who must set up two-factor sign-in', async () => {
    const role = await superAdminRole(db);
    await app.get(UsersService).invite({ email: 'luis@example.com', firstName: 'Luis', lastName: 'Villarreal', roleId: role.id, locale: 'es' }, null);
    const token = lastLink('luis@example.com');

    const info = await http().get(`/api/auth/invite/${token}`).expect(200);
    expect(info.body).toMatchObject({ email: 'luis@example.com', requireTwoFactor: true });

    await http().post('/api/auth/invite/accept').set(H).send({ token, password: 'short' }).expect(400);
    const accepted = await http().post('/api/auth/invite/accept').set(H).send({ token, password: PASSWORD }).expect(200);
    expect(accepted.body.next).toBe('two_factor_setup');
    const challengeToken = accepted.body.challengeToken;

    const setup = await http().post('/api/auth/two-factor/challenge-setup/start').set(H).send({ challengeToken }).expect(200);
    adminSecret = setup.body.secret;
    expect(setup.body.qrDataUrl).toMatch(/^data:image\/png/);

    await http().post('/api/auth/two-factor/challenge-setup/confirm').set(H).send({ challengeToken, code: '000000' }).expect(400);
    const done = await http()
      .post('/api/auth/two-factor/challenge-setup/confirm')
      .set(H)
      .send({ challengeToken, code: authenticator.generate(adminSecret) })
      .expect(200);
    expect(done.body.recoveryCodes).toHaveLength(8);
    adminCookie = done.headers['set-cookie'] as unknown as string[];
    expect(adminCookie.join(';')).toMatch(/rv_session=.*HttpOnly/i);

    const me = await http().get('/api/auth/me').set('Cookie', adminCookie).expect(200);
    expect(me.body.role.key).toBe('super_admin');
    expect(me.body.user.totpEnabled).toBe(true);
  });

  it('blocks state-changing requests without the CSRF header', async () => {
    await http().post('/api/auth/logout').set('Cookie', adminCookie).expect(403);
  });

  it('lets the admin invite an agent, who also sets up two-step sign-in by emailed code', async () => {
    const roles = await http().get('/api/roles').set('Cookie', adminCookie).expect(200);
    const agentRole = roles.body.find((r: { key: string }) => r.key === 'agent');
    await http()
      .post('/api/users/invite')
      .set(H)
      .set('Cookie', adminCookie)
      .send({ email: 'Ana@Example.com', firstName: 'Ana', roleId: agentRole.id, locale: 'es' })
      .expect(201);
    await http()
      .post('/api/users/invite')
      .set(H)
      .set('Cookie', adminCookie)
      .send({ email: 'ana@example.com', firstName: 'Ana', roleId: agentRole.id, locale: 'es' })
      .expect(409);
    const token = lastLink('ana@example.com');
    const info = await http().get(`/api/auth/invite/${token}`).expect(200);
    expect(info.body.requireTwoFactor).toBe(true);
    const res = await http().post('/api/auth/invite/accept').set(H).send({ token, password: PASSWORD }).expect(200);
    expect(res.body.next).toBe('two_factor_setup');
    const challengeToken = res.body.challengeToken;
    const start = await http().post('/api/auth/two-factor/challenge-setup/email/start').set(H).send({ challengeToken }).expect(200);
    expect(start.body.emailHint).toBe('an***@example.com');
    expect(start.body.demoCode).toBeUndefined();
    const done = await http().post('/api/auth/two-factor/challenge-setup/email/confirm').set(H).send({ challengeToken, code: lastCode() }).expect(200);
    expect(done.body.recoveryCodes).toHaveLength(8);
    agentCookie = done.headers['set-cookie'] as unknown as string[];
    const me = await http().get('/api/auth/me').set('Cookie', agentCookie).expect(200);
    expect(me.body.user).toMatchObject({ totpEnabled: true, twoFactorMethod: 'email' });
  });

  it('keeps agents out of admin settings', async () => {
    await http().get('/api/users').set('Cookie', agentCookie).expect(403);
    await http().get('/api/roles').set('Cookie', agentCookie).expect(403);
    await http().get('/api/audit').set('Cookie', agentCookie).expect(403);
    const meta = await http().get('/api/metadata').set('Cookie', agentCookie).expect(200);
    expect(meta.body.pipelines).toHaveLength(4);
    const dir = await http().get('/api/users/directory').set('Cookie', agentCookie).expect(200);
    expect(dir.body.map((u: { firstName: string }) => u.firstName).sort()).toEqual(['Ana', 'Luis']);
  });

  it('lets the admin create a role by copying another, and edit its permission grid', async () => {
    const roles = await http().get('/api/roles').set('Cookie', adminCookie).expect(200);
    const agent = roles.body.find((r: { key: string }) => r.key === 'agent');
    const created = await http()
      .post('/api/roles')
      .set(H)
      .set('Cookie', adminCookie)
      .send({ nameEn: 'Senior agent', nameEs: 'Agente sénior', copyFromId: agent.id })
      .expect(201);
    expect(created.body.key).toBe('senior_agent');
    expect(created.body.objects.buyer.view).toBe('assigned');
    const updated = await http()
      .patch(`/api/roles/${created.body.id}`)
      .set(H)
      .set('Cookie', adminCookie)
      .send({ objects: { buyer: { ...created.body.objects.buyer, view: 'all' } }, flags: ['records.reassign'] })
      .expect(200);
    expect(updated.body.objects.buyer.view).toBe('all');
    expect(updated.body.objects.owner.view).toBe('assigned');
    await http().delete(`/api/roles/${created.body.id}`).set(H).set('Cookie', adminCookie).expect(200);

    const superAdmin = roles.body.find((r: { key: string }) => r.key === 'super_admin');
    const sa = await http()
      .patch(`/api/roles/${superAdmin.id}`)
      .set(H)
      .set('Cookie', adminCookie)
      .send({ flags: [], nameEn: 'Owner' })
      .expect(200);
    expect(sa.body.flags.length).toBeGreaterThan(5);
    expect(sa.body.nameEn).toBe('Owner');
  });

  it('lets the admin set up pipelines, lists, tags and custom fields', async () => {
    const meta = await http().get('/api/metadata').set('Cookie', adminCookie).expect(200);
    const buyerPipeline = meta.body.pipelines.find((p: { objectKey: string }) => p.objectKey === 'buyer');
    const stages = buyerPipeline.stages.map((s: Record<string, unknown>) => ({ ...s }));
    stages[0].labelEn = 'Fresh lead';
    const removed = stages.pop();
    stages.push({ labelEn: 'Nurturing', labelEs: 'Seguimiento', color: 'pink', kind: 'open', requiresReason: false, requiredFields: [], requiredDocuments: [], isActive: true });
    const saved = await http().put(`/api/pipelines/${buyerPipeline.id}/stages`).set(H).set('Cookie', adminCookie).send(stages).expect(200);
    const active = saved.body.filter((s: { isActive: boolean }) => s.isActive);
    expect(active[0].labelEn).toBe('Fresh lead');
    expect(active.at(-1).key).toBe('nurturing');
    expect(saved.body.find((s: { id: string }) => s.id === removed.id).isActive).toBe(false);

    const list = await http().post('/api/lists').set(H).set('Cookie', adminCookie).send({ labelEn: 'Zones', labelEs: 'Zonas' }).expect(201);
    const items = await http()
      .put(`/api/lists/${list.body.id}/items`)
      .set(H)
      .set('Cookie', adminCookie)
      .send([{ labelEn: 'Marbella', labelEs: 'Marbella' }, { labelEn: 'Estepona', labelEs: 'Estepona' }])
      .expect(200);
    expect(items.body.map((i: { key: string }) => i.key)).toEqual(['marbella', 'estepona']);

    const field = await http()
      .post('/api/fields')
      .set(H)
      .set('Cookie', adminCookie)
      .send({ objectKey: 'buyer', labelEn: 'Preferred zone', labelEs: 'Zona preferida', type: 'SELECT', fieldGroupKey: 'search', settings: { listKey: list.body.key } })
      .expect(201);
    expect(field.body).toMatchObject({ name: 'preferredZone', isCustom: true });
    await http().delete(`/api/lists/${list.body.id}`).set(H).set('Cookie', adminCookie).expect(400);

    const tags = await http()
      .put('/api/tags')
      .set(H)
      .set('Cookie', adminCookie)
      .send([{ labelEn: 'Golf lover', labelEs: 'Golf', color: 'green' }])
      .expect(200);
    expect(tags.body.filter((t: { isActive: boolean }) => t.isActive)).toHaveLength(1);

    const stdField = meta.body.fields.find((f: { objectKey: string; name: string }) => f.objectKey === 'buyer' && f.name === 'firstName');
    await http().patch(`/api/fields/${stdField.id}`).set(H).set('Cookie', adminCookie).send({ isActive: false }).expect(400);
  });

  it('saves agency settings', async () => {
    const current = await http().get('/api/settings/agency').set('Cookie', adminCookie).expect(200);
    const res = await http()
      .put('/api/settings/agency')
      .set(H)
      .set('Cookie', adminCookie)
      .send({ ...current.body, colleagueVisibility: 'private' })
      .expect(200);
    expect(res.body.colleagueVisibility).toBe('private');
  });

  it('reports which getting-started steps are done', async () => {
    const res = await http().get('/api/auth/me/getting-started').set('Cookie', adminCookie).expect(200);
    expect(res.body['/settings/agency']).toBe(true);
    expect(typeof res.body['/settings/users']).toBe('boolean');
    expect(typeof res.body['/settings/import']).toBe('boolean');
  });

  it('asks for the second factor at the next sign-in', async () => {
    const login = await http().post('/api/auth/login').set(H).send({ email: 'luis@example.com', password: PASSWORD }).expect(200);
    expect(login.body.next).toBe('two_factor');
    await http().post('/api/auth/two-factor/verify').set(H).send({ challengeToken: login.body.challengeToken, code: '123456' }).expect(401);
    const ok = await http()
      .post('/api/auth/two-factor/verify')
      .set(H)
      .send({ challengeToken: login.body.challengeToken, code: authenticator.generate(adminSecret) })
      .expect(200);
    expect(ok.body.next).toBe('done');
  });

  it('locks an account after 5 wrong passwords', async () => {
    for (let i = 0; i < 5; i++) {
      await http().post('/api/auth/login').set(H).send({ email: 'ana@example.com', password: 'wrong-password-1' }).expect(401);
    }
    const locked = await http().post('/api/auth/login').set(H).send({ email: 'ana@example.com', password: PASSWORD }).expect(401);
    expect(locked.body.code).toBe('LOCKED');
  });

  it('resets a password by email and signs out other devices', async () => {
    await http().post('/api/auth/password/forgot').set(H).send({ email: 'ana@example.com' }).expect(200);
    const token = lastLink('ana@example.com');
    await http().post('/api/auth/password/reset').set(H).send({ token, password: 'Another-house-77' }).expect(200);
    await http().get('/api/auth/me').set('Cookie', agentCookie).expect(401);
    const res = await http().post('/api/auth/login').set(H).send({ email: 'ana@example.com', password: 'Another-house-77' }).expect(200);
    expect(res.body.next).toBe('two_factor');
    const ok = await http().post('/api/auth/two-factor/verify').set(H).send({ challengeToken: res.body.challengeToken, code: lastCode() }).expect(200);
    agentCookie = ok.headers['set-cookie'] as unknown as string[];
  });

  it('asks for a fresh emailed code at every sign-in, and two-step sign-in cannot be switched off', async () => {
    const login = await http().post('/api/auth/login').set(H).send({ email: 'ana@example.com', password: 'Another-house-77' }).expect(200);
    expect(login.body).toMatchObject({ next: 'two_factor', method: 'email', emailHint: 'an***@example.com' });
    // Asking again straight away is refused, so a code cannot be requested in a loop.
    await http().post('/api/auth/two-factor/resend').set(H).send({ challengeToken: login.body.challengeToken }).expect(400);
    await http().post('/api/auth/two-factor/verify').set(H).send({ challengeToken: login.body.challengeToken, code: '111111' }).expect(401);
    const ok = await http().post('/api/auth/two-factor/verify').set(H).send({ challengeToken: login.body.challengeToken, code: lastCode() }).expect(200);
    expect(ok.body.next).toBe('done');
    agentCookie = ok.headers['set-cookie'] as unknown as string[];

    // Email is already the method, so starting it again is refused; moving to an app is allowed.
    await http().post('/api/auth/two-factor/email/start').set(H).set('Cookie', agentCookie).expect(400);
    const app = await http().post('/api/auth/two-factor/setup/start').set(H).set('Cookie', agentCookie).expect(200);
    expect(app.body.qrDataUrl).toMatch(/^data:image/);

    // Every role requires it, so it cannot be turned off, and a role cannot be saved without it.
    const off = await http().post('/api/auth/two-factor/disable').set(H).set('Cookie', agentCookie).send({ password: 'Another-house-77' }).expect(403);
    expect(off.body.code).toBe('TWO_FACTOR_REQUIRED');
    const roles = await http().get('/api/roles').set('Cookie', adminCookie).expect(200);
    const agentRole = roles.body.find((r: { key: string }) => r.key === 'agent');
    expect(agentRole.requireTwoFactor).toBe(true);
    const saved = await http().patch(`/api/roles/${agentRole.id}`).set(H).set('Cookie', adminCookie).send({ requireTwoFactor: false }).expect(200);
    expect(saved.body.requireTwoFactor).toBe(true);
  });

  it('never leaves the agency without an active Super Admin', async () => {
    const users = await http().get('/api/users').set('Cookie', adminCookie).expect(200);
    const luis = users.body.find((u: { email: string }) => u.email === 'luis@example.com');
    const res = await http().post(`/api/users/${luis.id}/deactivate`).set(H).set('Cookie', adminCookie).expect(400);
    expect(res.body.code).toBe('LAST_SUPER_ADMIN');
  });

  it('deactivating a user ends their sessions at once', async () => {
    const users = await http().get('/api/users').set('Cookie', adminCookie).expect(200);
    const ana = users.body.find((u: { email: string }) => u.email === 'ana@example.com');
    await http().post(`/api/users/${ana.id}/deactivate`).set(H).set('Cookie', adminCookie).expect(200);
    await http().get('/api/auth/me').set('Cookie', agentCookie).expect(401);
  });

  it('records everything in an audit log that cannot be edited', async () => {
    const log = await http().get('/api/audit?pageSize=200').set('Cookie', adminCookie).expect(200);
    const actions = log.body.items.map((i: { action: string }) => i.action);
    for (const a of ['user.invited', 'auth.two_factor_enabled', 'role.created', 'pipeline.updated', 'field.created', 'settings.updated', 'auth.sign_in_failed', 'user.deactivated']) {
      expect(actions).toContain(a);
    }
    expect(JSON.stringify(log.body)).not.toMatch(/Sunny-terrace/);
    await expect(db.query('UPDATE audit_log SET summary = $1', ['tampered'])).rejects.toThrow(/immutable/);
  });
});
