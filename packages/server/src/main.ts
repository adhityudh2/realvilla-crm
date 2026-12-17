import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { createApp } from './bootstrap-app';
import { env } from './config/env';

async function main() {
  const app = await createApp();
  await app.listen(env.PORT);
  new Logger('Bootstrap').log(`REALVILLA CRM API on http://localhost:${env.PORT}/api`);
}

void main();
