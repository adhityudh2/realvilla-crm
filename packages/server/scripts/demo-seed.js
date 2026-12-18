/**
 * Prepares an empty database for a demo or for UI screenshots: runs the migrations, adds the default
 * settings and four made-up team members, and signs each one in.
 * Writes { users: { key: { id, email, cookie } } } to the file given, so a script can act as each person.
 *
 * Refuses to run unless DEMO_DATABASE=1, because it wipes the database it is pointed at.
 * With DEMO_PASSWORD set (12 characters or more), every demo person can also sign in with that password,
 * as <key>@demo.realvilla.test (admin, manager, agent, agent2). The emailed sign-in code is shown on screen,
 * because those addresses get no mail.
 * Usage: DEMO_DATABASE=1 node scripts/demo-seed.js <sessions.json>   (after `nest build`)
 */
/* eslint-disable */
const fs = require('node:fs');
const path = require('node:path');

if (process.env.VERCEL_ENV === 'production') {
  console.error('This wipes the database, and this is the production deployment. Refusing.');
  process.exit(1);
}
if (process.env.DEMO_DATABASE !== '1') {
  console.error('This wipes the database. Set DEMO_DATABASE=1 to confirm it is a throwaway demo database.');
  process.exit(1);
}
if (/realvilla_crm(\?|$)/.test(process.env.DATABASE_URL ?? '')) {
  console.error('Point DATABASE_URL at a demo database, not the main one.');
  process.exit(1);
}
process.env.BACKGROUND_JOBS = 'false';
process.env.SANITY_WRITES = 'off';
const { NestFactory } = require('@nestjs/core');
const { getDataSourceToken } = require('@nestjs/typeorm');
const dist = path.join(__dirname, '..', 'dist');
const { AppModule } = require(path.join(dist, 'app.module'));
const { Role, User } = require(path.join(dist, 'entities'));
const { seedDefaults } = require(path.join(dist, 'database/seed'));
const { AuthService } = require(path.join(dist, 'modules/auth/auth.service'));
const { MarketingService } = require(path.join(dist, 'modules/marketing/marketing.service'));
const { DocumentTemplatesService } = require(path.join(dist, 'modules/integrations/document-templates.service'));

const PEOPLE = [
  { key: 'admin', role: 'super_admin', firstName: 'Luis', lastName: 'Demo', color: '#a8935f' },
  { key: 'manager', role: 'manager', firstName: 'Marta', lastName: 'Ruiz', color: '#2e7d4f' },
  { key: 'agent', role: 'agent', firstName: 'Carlos', lastName: 'Pérez', color: '#2f6db4' },
  { key: 'agent2', role: 'agent', firstName: 'Lucía', lastName: 'Gómez', color: '#7b4fa0' },
  { key: 'advisor', role: 'financial_advisor', firstName: 'Pablo', lastName: 'Navarro', color: '#b4572f' },
];

(async () => {
  const out = process.argv[2];
  if (!out) throw new Error('Give a file for the sessions');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const db = app.get(getDataSourceToken());
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await db.runMigrations();
  await seedDefaults(db);
  await app.get(MarketingService).seedTemplates();
  await app.get(DocumentTemplatesService).seedStarters();
  const auth = app.get(AuthService);
  const password = process.env.DEMO_PASSWORD;
  if (password && password.length < 12) throw new Error('DEMO_PASSWORD needs 12 characters or more');
  const passwordHash = password ? await auth.hashPassword(password) : null;
  const users = {};
  for (const p of PEOPLE) {
    const role = await db.getRepository(Role).findOneByOrFail({ key: p.role });
    const user = await db.getRepository(User).save(
      db.getRepository(User).create({
        email: `${p.key}@demo.realvilla.test`,
        firstName: p.firstName,
        lastName: p.lastName,
        roleId: role.id,
        status: 'active',
        locale: 'es',
        avatarColor: p.color,
        // Two-step sign-in is required for everyone. Demo addresses get no mail, so the sign-in screen shows the code.
        totpEnabled: true,
        twoFactorMethod: 'email',
        ...(passwordHash ? { passwordHash } : {}),
      }),
    );
    const session = await auth.createSession(user, { ip: '', userAgent: 'demo-seed' });
    users[p.key] = { id: user.id, email: user.email, cookie: `rv_session=${session.sessionToken}` };
  }
  fs.writeFileSync(out, JSON.stringify({ users }, null, 2));
  await app.close();
  console.log(`Demo database ready with ${PEOPLE.length} people.`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
