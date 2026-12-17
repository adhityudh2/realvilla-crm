import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { seedDefaults, superAdminRole } from '../database/seed';
import { UsersService } from '../modules/users/users.service';

/**
 * Creates a Super Admin invitation and prints the link.
 * Usage: pnpm create-admin --email luis@example.com --name "Luis Villarreal" [--locale es]
 */
async function main() {
  const args = Object.fromEntries(
    process.argv.slice(2).reduce<[string, string][]>((acc, cur, i, all) => {
      if (cur.startsWith('--')) acc.push([cur.slice(2), all[i + 1] ?? '']);
      return acc;
    }, []),
  );
  if (!args.email || !args.name) {
    console.error('Usage: create-admin --email you@example.com --name "First Last" [--locale es|en]');
    process.exit(1);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const db = app.get<DataSource>(getDataSourceToken());
  await seedDefaults(db);
  const role = await superAdminRole(db);
  const [firstName, ...rest] = String(args.name).split(' ');
  const { inviteLink } = await app.get(UsersService).invite(
    { email: args.email, firstName, lastName: rest.join(' '), roleId: role.id, locale: args.locale === 'en' ? 'en' : 'es' },
    null,
  );
  console.log(`\nSuper Admin invited. Open this link to set the password:\n${inviteLink}\n`);
  await app.close();
}

void main();
