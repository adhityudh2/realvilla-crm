import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { env } from '../../config/env';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type SanityDoc = { _id: string; _type: string; _rev?: string; [k: string]: any };

export type Mutation =
  | { create: SanityDoc }
  | { createIfNotExists: SanityDoc }
  | { createOrReplace: SanityDoc }
  | { delete: { id: string } }
  | { patch: { id: string; set?: Record<string, any>; unset?: string[]; ifRevisionID?: string } };

export interface MutateResult {
  transactionId: string;
  documents: SanityDoc[];
}

export interface ListenEvent {
  type: 'mutation' | 'welcome' | 'reconnect' | 'disconnect';
  documentId?: string;
  transition?: 'update' | 'appear' | 'disappear';
  resultRev?: string;
  transactionId?: string;
}

/** What the CRM needs from Sanity. The real client talks HTTPS; tests use a fake. */
export interface SanityApi {
  /** The CRM can read the website (public datasets need no token). */
  readonly configured: boolean;
  /** The CRM holds a token that may write. */
  readonly canWrite: boolean;
  query<T = unknown>(groq: string, params?: Record<string, unknown>): Promise<T>;
  mutate(mutations: Mutation[]): Promise<MutateResult>;
  uploadImage(data: Buffer, fileName: string, mimeType: string): Promise<{ _id: string }>;
  /** Calls onEvent for each change to documents matching the query. Returns a stop function. */
  listen(groq: string, onEvent: (e: ListenEvent) => void): () => void;
}

export const SANITY_API = Symbol('SANITY_API');

const notConfigured = () =>
  new ServiceUnavailableException({
    code: 'WEBSITE_NOT_CONFIGURED',
    message: 'The website connection is not set up yet.',
  });
const readOnly = () =>
  new ServiceUnavailableException({
    code: 'WEBSITE_READ_ONLY',
    message: 'The CRM can read the website but has no write access yet (no Sanity token on the server).',
  });

export class HttpSanityApi implements SanityApi {
  private readonly log = new Logger('Sanity');
  private readonly base = `https://${env.SANITY_PROJECT_ID}.api.sanity.io/v${env.SANITY_API_VERSION}`;

  get configured() {
    return Boolean(env.SANITY_PROJECT_ID && env.SANITY_DATASET);
  }

  get canWrite() {
    return this.configured && Boolean(env.SANITY_API_TOKEN);
  }

  /** Reads go without a token when none is set: a public dataset still returns its published documents. */
  private headers(extra: Record<string, string> = {}, write = false) {
    if (!this.configured) throw notConfigured();
    if (write && !env.SANITY_API_TOKEN) throw readOnly();
    return { ...(env.SANITY_API_TOKEN ? { Authorization: `Bearer ${env.SANITY_API_TOKEN}` } : {}), ...extra };
  }

  private async request(url: string, init: RequestInit): Promise<any> {
    const res = await fetch(url, init);
    const body = await res.text();
    if (!res.ok) {
      this.log.warn(`Sanity ${init.method ?? 'GET'} ${url.split('?')[0]} failed: ${res.status} ${body.slice(0, 300)}`);
      throw new ServiceUnavailableException({ code: 'WEBSITE_ERROR', message: `The website returned an error (${res.status}).` });
    }
    return body ? JSON.parse(body) : null;
  }

  async query<T>(groq: string, params: Record<string, unknown> = {}): Promise<T> {
    // POST avoids URL length limits on large queries.
    const out = await this.request(`${this.base}/data/query/${env.SANITY_DATASET}?perspective=raw`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ query: groq, params }),
    });
    return out.result as T;
  }

  async mutate(mutations: Mutation[]): Promise<MutateResult> {
    const out = await this.request(
      `${this.base}/data/mutate/${env.SANITY_DATASET}?returnDocuments=true&visibility=sync`,
      { method: 'POST', headers: this.headers({ 'Content-Type': 'application/json' }, true), body: JSON.stringify({ mutations }) },
    );
    return { transactionId: out.transactionId, documents: (out.results ?? []).map((r: any) => r.document).filter(Boolean) };
  }

  async uploadImage(data: Buffer, fileName: string, mimeType: string) {
    const out = await this.request(
      `${this.base}/assets/images/${env.SANITY_DATASET}?filename=${encodeURIComponent(fileName)}`,
      { method: 'POST', headers: this.headers({ 'Content-Type': mimeType }, true), body: new Uint8Array(data) },
    );
    return { _id: out.document._id as string };
  }

  listen(groq: string, onEvent: (e: ListenEvent) => void): () => void {
    if (!this.configured) throw notConfigured();
    let stopped = false;
    let controller: AbortController | null = null;
    let delay = 1000;

    const run = async () => {
      while (!stopped) {
        controller = new AbortController();
        try {
          const url = `${this.base}/data/listen/${env.SANITY_DATASET}?query=${encodeURIComponent(groq)}&includeResult=false&includePreviousRevision=false&visibility=transaction`;
          const res = await fetch(url, { headers: this.headers({ Accept: 'text/event-stream' }), signal: controller.signal });
          if (!res.ok || !res.body) throw new Error(`listen failed: ${res.status}`);
          delay = 1000;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let idx: number;
            while ((idx = buffer.indexOf('\n\n')) >= 0) {
              const chunk = buffer.slice(0, idx);
              buffer = buffer.slice(idx + 2);
              const ev = parseSse(chunk);
              if (ev) onEvent(ev);
            }
          }
        } catch (e) {
          if (stopped) return;
          this.log.warn(`Sanity listener dropped: ${(e as Error).message}`);
        }
        if (stopped) return;
        onEvent({ type: 'disconnect' });
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 60_000);
      }
    };
    void run();
    return () => {
      stopped = true;
      controller?.abort();
    };
  }
}

export function parseSse(chunk: string): ListenEvent | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of chunk.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trim());
  }
  if (event === 'welcome') return { type: 'welcome' };
  if (event === 'reconnect') return { type: 'reconnect' };
  if (event !== 'mutation' || !data.length) return null;
  try {
    const d = JSON.parse(data.join('\n'));
    return { type: 'mutation', documentId: d.documentId, transition: d.transition, resultRev: d.resultRev, transactionId: d.transactionId };
  } catch {
    return null;
  }
}
