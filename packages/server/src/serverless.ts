import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './bootstrap-app';

type Listener = (req: IncomingMessage, res: ServerResponse) => void;

let ready: Promise<Listener> | undefined;

/**
 * Request handler for a serverless host (the Vercel staging copy). The app is built once per warm
 * instance and reused. Background jobs should be off there (BACKGROUND_JOBS=false).
 */
export async function handler(req: IncomingMessage, res: ServerResponse) {
  ready ??= createApp().then(async (app) => {
    await app.init();
    return app.getHttpAdapter().getInstance() as Listener;
  });
  (await ready)(req, res);
}
