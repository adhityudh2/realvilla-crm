import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { INTEGRATIONS, IntegrationKey, IntegrationView, CalendarProvider, IntegrationsAvailable, PORTAL_KEYS, fieldApplies, integrationDefinition, looksLikePlaceholder } from '@realvilla/shared';
import { createPrivateKey } from 'node:crypto';
import { Repository } from 'typeorm';
import { decrypt, encrypt, randomToken } from '../../common/crypto';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { env } from '../../config/env';
import { CalendarConnection, Integration } from '../../entities';
import { AuditService } from '../audit/audit.service';

type Secrets = Record<string, string>;

/** Tokens the CRM makes for itself; never counted as keys the admin gave. */
const OWN_TOKENS = ['feedToken', 'webhookToken', 'verifyToken'];
export const apiBase = () => env.FRONT_URL.replace(/\/$/, '') + '/api';

export interface IntegrationUpdate {
  enabled?: boolean;
  config?: Record<string, string | string[]>;
  /** A value replaces the stored one; an empty string removes it; a missing key keeps it. */
  secrets?: Record<string, string>;
}

/** The switch, settings and encrypted keys of each integration (brief: "Integrations included"). */
@Injectable()
export class IntegrationsService {
  constructor(
    @InjectRepository(Integration) private readonly repo: Repository<Integration>,
    @InjectRepository(CalendarConnection) private readonly calendars: Repository<CalendarConnection>,
    private readonly audit: AuditService,
  ) {}

  private async row(key: IntegrationKey): Promise<Integration> {
    if (!integrationDefinition(key)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'No such integration.' });
    return (await this.repo.findOneBy({ key })) ?? this.repo.create({ key, enabled: false, config: {}, secretsEnc: null });
  }

  private readSecrets(r: Integration): Secrets {
    if (!r.secretsEnc) return {};
    try {
      return JSON.parse(decrypt(r.secretsEnc)) as Secrets;
    } catch {
      return {};
    }
  }

  /** Only real keys are kept: a sample value such as "demo-placeholder" is refused, never saved. */
  private refuseSample(label: string, v: string) {
    if (looksLikePlaceholder(v))
      throw new BadRequestException({ code: 'SAMPLE_KEY', message: `${label}: this looks like a sample value, not a real key. Paste the one from the provider's account.`, field: label });
  }

  private configured(r: Integration, secrets: Secrets): boolean {
    const def = integrationDefinition(r.key)!;
    // A placeholder such as "demo-placeholder" is not a key, so it never makes an integration usable.
    const real = (v: unknown) => !!v && (!Array.isArray(v) || v.length > 0) && !(typeof v === 'string' && looksLikePlaceholder(v));
    return def.fields.filter((f) => f.required && fieldApplies(f, r.config)).every((f) => real(f.kind === 'secret' ? secrets[f.key] : r.config[f.key]));
  }

  /** People with a working calendar connection, by provider. */
  private async connectedCounts(): Promise<Record<string, number>> {
    const counts = await this.calendars
      .createQueryBuilder('c')
      .select('c.provider', 'provider')
      .addSelect('COUNT(*)::int', 'n')
      .where("c.status = 'active'")
      .groupBy('c.provider')
      .getRawMany<{ provider: string; n: number }>();
    return Object.fromEntries(counts.map((c) => [c.provider, Number(c.n)]));
  }

  private async view(r: Integration): Promise<IntegrationView> {
    return this.viewOf(r, r.key === 'google_calendar' || r.key === 'outlook_calendar' ? await this.connectedCounts() : {});
  }

  private viewOf(r: Integration, connected: Record<string, number>): IntegrationView {
    const secrets = this.readSecrets(r);
    const info: Record<string, unknown> = {};
    if (r.key === 'portal_feeds' && secrets.feedToken) {
      const portals = (r.config.portals as string[] | undefined) ?? [];
      info.feeds = portals.map((p) => ({ portal: p, url: `${apiBase()}/feeds/${p}.xml?key=${secrets.feedToken}` }));
    }
    if (r.key === 'google_calendar' || r.key === 'outlook_calendar') {
      // Added to the OAuth client in Google Cloud or the app registration in Microsoft Entra.
      info.redirectUrl = `${apiBase()}/calendar-sync/${r.key === 'google_calendar' ? 'google' : 'outlook'}/callback`;
      // How many people have connected their own calendar through this app.
      info.connectedUsers = connected[r.key === 'google_calendar' ? 'google' : 'outlook'] ?? 0;
    }
    if (r.key === 'whatsapp' && secrets.verifyToken) {
      // Pasted into the app's webhook settings in Meta; it only proves the address is ours.
      info.webhookUrl = `${apiBase()}/webhooks/whatsapp`;
      info.verifyToken = secrets.verifyToken;
    }
    return {
      key: r.key as IntegrationKey,
      enabled: r.enabled,
      configured: this.configured(r, secrets),
      // A sample value saved before they were refused shows as empty, so nobody takes it for a real key.
      config: Object.fromEntries(Object.entries(r.config).map(([k, v]) => [k, typeof v === 'string' && looksLikePlaceholder(v) ? '' : v])),
      secretsSet: Object.keys(secrets).filter((k) => !OWN_TOKENS.includes(k) && !!secrets[k] && !looksLikePlaceholder(secrets[k])),
      lastRunAt: r.lastRunAt?.toISOString() ?? null,
      lastError: r.lastError,
      testedAt: r.testedAt?.toISOString() ?? null,
      testError: r.testError ?? null,
      info,
    };
  }

  async list(): Promise<IntegrationView[]> {
    const rows = await this.repo.find();
    const connected = await this.connectedCounts();
    return INTEGRATIONS.map((d) => this.viewOf(rows.find((r) => r.key === d.key) ?? this.repo.create({ key: d.key, enabled: false, config: {}, secretsEnc: null }), connected));
  }

  async get(key: IntegrationKey): Promise<IntegrationView> {
    return this.view(await this.row(key));
  }

  /** For the server only: is it on, and its settings and keys. */
  async active(key: IntegrationKey): Promise<{ config: Record<string, string | string[]>; secrets: Secrets } | null> {
    const r = await this.repo.findOneBy({ key });
    // Off, or the admin's last connection test failed: nobody gets buttons that would only end in an error.
    if (!r?.enabled || r.testError) return null;
    const secrets = this.readSecrets(r);
    return this.configured(r, secrets) ? { config: r.config, secrets } : null;
  }

  async secrets(key: IntegrationKey): Promise<Secrets> {
    const r = await this.repo.findOneBy({ key });
    return r ? this.readSecrets(r) : {};
  }

  async update(auth: AuthState, key: IntegrationKey, input: IntegrationUpdate, meta: RequestMeta): Promise<IntegrationView> {
    const r = await this.row(key);
    const def = integrationDefinition(key)!;
    const before = { enabled: r.enabled, config: { ...r.config } };
    if (input.config) {
      const next: Record<string, string | string[]> = {};
      for (const f of def.fields) {
        if (f.kind === 'secret' || input.config[f.key] === undefined) continue;
        const v = input.config[f.key];
        if (f.kind === 'multi') {
          const list = (Array.isArray(v) ? v : [v]).filter((x) => f.options?.some((o) => o.key === x));
          next[f.key] = [...new Set(list)];
        } else {
          const s = String(Array.isArray(v) ? v[0] ?? '' : v).trim().slice(0, 500);
          if (f.kind === 'select' && s && !f.options?.some((o) => o.key === s)) throw new BadRequestException({ code: 'VALIDATION', message: `${f.label.en}: pick one of the options.` });
          if (f.kind !== 'select') this.refuseSample(f.label.en, s);
          next[f.key] = s;
        }
      }
      r.config = { ...r.config, ...next };
    }
    const secrets = this.readSecrets(r);
    // Saving an integration also drops any sample value kept from before they were refused.
    for (const k of Object.keys(secrets)) if (looksLikePlaceholder(secrets[k])) delete secrets[k];
    for (const [k, v] of Object.entries(r.config)) if (typeof v === 'string' && looksLikePlaceholder(v)) r.config = { ...r.config, [k]: '' };
    if (input.secrets) {
      for (const f of def.fields.filter((x) => x.kind === 'secret')) {
        const v = input.secrets[f.key];
        if (v === undefined) continue;
        if (v === '') delete secrets[f.key];
        else {
          this.refuseSample(f.label.en, v);
          secrets[f.key] = v.trim().slice(0, 8000);
        }
      }
    }
    if (key === 'portal_feeds' && !secrets.feedToken) secrets.feedToken = randomToken(24);
    if (key === 'esignature' && !secrets.webhookToken) secrets.webhookToken = randomToken(24);
    if (key === 'whatsapp' && !secrets.verifyToken) secrets.verifyToken = randomToken(24);
    r.secretsEnc = Object.keys(secrets).length ? encrypt(JSON.stringify(secrets)) : null;
    if (input.enabled !== undefined) {
      if (input.enabled && !this.configured(r, secrets)) throw new BadRequestException({ code: 'INTEGRATION_INCOMPLETE', message: 'Fill in every required field before switching it on.' });
      r.enabled = input.enabled;
    }
    r.updatedById = auth.user.id;
    if (input.enabled === false) r.lastError = null;
    // New settings or keys need a new test; the old result says nothing about them.
    if (input.config || input.secrets) {
      r.testedAt = null;
      r.testError = null;
    }
    await this.repo.save(r);
    const changedSecrets = Object.keys(input.secrets ?? {});
    await this.audit.log({
      userId: auth.user.id,
      action: 'integration.updated',
      objectKey: 'integration',
      summary: `${def.name.en}${changedSecrets.length ? ` (keys changed: ${changedSecrets.join(', ')})` : ''}`,
      before,
      after: { enabled: r.enabled, config: r.config },
      meta,
    });
    return this.view(r);
  }

  /**
   * Checks that the keys work without sending anything to anyone: it asks each provider who the keys
   * belong to, or tries a sign-in that is bound to fail for a reason other than the keys.
   */
  async test(auth: AuthState, key: IntegrationKey, meta: RequestMeta): Promise<IntegrationView> {
    const r = await this.row(key);
    const secrets = this.readSecrets(r);
    if (!this.configured(r, secrets)) throw new BadRequestException({ code: 'INTEGRATION_INCOMPLETE', message: 'Fill in every required field before testing it.' });
    let error: string | null;
    try {
      error = await this.check(key, r.config as Record<string, string>, secrets);
    } catch (e) {
      error = `Could not reach the provider: ${(e as Error).message}`.slice(0, 500);
    }
    r.testedAt = new Date();
    r.testError = error;
    await this.repo.save(r);
    await this.audit.log({ userId: auth.user.id, action: 'integration.tested', objectKey: 'integration', summary: `${integrationDefinition(key)!.name.en}: ${error ? 'failed' : 'passed'}`, meta });
    return this.view(r);
  }

  private async check(key: IntegrationKey, c: Record<string, string>, s: Secrets): Promise<string | null> {
    const call = async (url: string, init: RequestInit = {}) => {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
      const text = await res.text();
      let body: any = null;
      try {
        body = JSON.parse(text);
      } catch {
        body = { raw: text.slice(0, 200) };
      }
      return { status: res.status, body };
    };
    const form = (o: Record<string, string>) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
    switch (key) {
      case 'portal_feeds':
      case 'document_templates':
        return null;
      case 'google_calendar': {
        if (!/\.apps\.googleusercontent\.com$/.test(c.clientId)) return 'The client ID should end in .apps.googleusercontent.com.';
        // A made-up code fails as invalid_grant when the client is right, and as invalid_client when it is not.
        const { body } = await call('https://oauth2.googleapis.com/token', form({ grant_type: 'authorization_code', code: 'connection-test', client_id: c.clientId, client_secret: s.clientSecret, redirect_uri: `${apiBase()}/calendar-sync/google/callback` }));
        if (body?.error === 'invalid_client' || body?.error === 'unauthorized_client') return `Google does not accept this client ID and secret (${body.error}).`;
        return null;
      }
      case 'outlook_calendar': {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.clientId)) return 'The application ID should look like 00000000-0000-0000-0000-000000000000.';
        const tenant = encodeURIComponent(c.tenant || 'common');
        // An app-only token proves the ID and secret; it is thrown away straight after.
        const { status, body } = await call(`https://login.microsoftonline.com/${tenant === 'common' ? 'organizations' : tenant}/oauth2/v2.0/token`, form({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: s.clientSecret, scope: 'https://graph.microsoft.com/.default' }));
        if (status === 200) return null;
        const code = String(body?.error_codes?.[0] ?? body?.error ?? status);
        if (['7000215', '7000222', '700016', 'invalid_client', 'unauthorized_client'].includes(code)) return `Microsoft does not accept this application ID and secret (${code}).`;
        return null;
      }
      case 'whatsapp': {
        const { status, body } = await call(`https://graph.facebook.com/v21.0/${encodeURIComponent(c.phoneNumberId)}?fields=id,display_phone_number`, { headers: { Authorization: `Bearer ${s.accessToken}` } });
        return status === 200 ? null : `Meta refused the phone number ID or token: ${body?.error?.message ?? status}`.slice(0, 500);
      }
      case 'meta': {
        const { status, body } = await call(`https://graph.facebook.com/v21.0/${encodeURIComponent(c.pageId)}?fields=id,name,instagram_business_account`, { headers: { Authorization: `Bearer ${s.pageAccessToken}` } });
        if (status !== 200) return `Meta refused the page ID or token: ${body?.error?.message ?? status}`.slice(0, 500);
        if (body?.instagram_business_account?.id && body.instagram_business_account.id !== c.instagramAccountId) return 'The Instagram account linked to this page has another ID.';
        return null;
      }
      case 'esignature': {
        if (c.provider === 'signaturit') {
          const host = c.environment === 'production' ? 'api.signaturit.com' : 'api.sandbox.signaturit.com';
          const { status } = await call(`https://${host}/v3/signatures/count.json`, { headers: { Authorization: `Bearer ${s.apiKey}` } });
          return status === 200 ? null : `Signaturit refused the token (${status}). Check that the mode matches the token.`;
        }
        // DocuSign signs in with a key pair; check what can be checked here, the first send checks the rest.
        const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (!guid.test(c.integrationKey) || !guid.test(c.userId) || !guid.test(c.accountId)) return 'The integration key, user ID and account ID should each look like 00000000-0000-0000-0000-000000000000.';
        try {
          createPrivateKey(s.privateKey);
        } catch {
          return 'The RSA private key could not be read. Paste the whole key, from BEGIN to END.';
        }
        return null;
      }
    }
    return null;
  }

  /** A new feed address, for when the old one has been passed to someone who should no longer read it. */
  async newFeedKey(auth: AuthState, meta: RequestMeta): Promise<IntegrationView> {
    const r = await this.row('portal_feeds');
    const secrets = { ...this.readSecrets(r), feedToken: randomToken(24) };
    r.secretsEnc = encrypt(JSON.stringify(secrets));
    await this.repo.save(r);
    await this.audit.log({ userId: auth.user.id, action: 'integration.feed_key_changed', objectKey: 'integration', summary: 'Property portals', meta });
    return this.view(r);
  }

  async markRun(key: IntegrationKey, error: string | null): Promise<void> {
    await this.repo.update({ key }, { lastRunAt: new Date(), lastError: error ? error.slice(0, 1000) : null });
  }

  /** The portals the agency has switched on, when the feeds are on. */
  async enabledPortals(): Promise<string[]> {
    const a = await this.active('portal_feeds');
    if (!a) return [];
    return ((a.config.portals as string[] | undefined) ?? []).filter((p) => (PORTAL_KEYS as string[]).includes(p));
  }

  /** For buttons that only make sense when an integration is on. */
  async available(): Promise<IntegrationsAvailable> {
    const [portals, esign, wa, google, outlook, meta] = await Promise.all([
      this.enabledPortals(),
      this.active('esignature'),
      this.active('whatsapp'),
      this.active('google_calendar'),
      this.active('outlook_calendar'),
      this.active('meta'),
    ]);
    const calendars: CalendarProvider[] = [...(google ? (['google'] as const) : []), ...(outlook ? (['outlook'] as const) : [])];
    return { portals, esignature: !!esign, whatsappAlerts: !!wa && !!String(wa.config.newListingTemplate ?? '').trim(), whatsappInbox: !!wa, calendars, socialPublishing: !!meta };
  }
}
