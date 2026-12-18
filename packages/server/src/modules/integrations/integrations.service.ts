import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { INTEGRATIONS, IntegrationKey, IntegrationView, CalendarProvider, IntegrationsAvailable, PORTAL_KEYS, fieldApplies, integrationDefinition } from '@realvilla/shared';
import { Repository } from 'typeorm';
import { decrypt, encrypt, randomToken } from '../../common/crypto';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { env } from '../../config/env';
import { Integration } from '../../entities';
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

  private configured(r: Integration, secrets: Secrets): boolean {
    const def = integrationDefinition(r.key)!;
    return def.fields.filter((f) => f.required && fieldApplies(f, r.config)).every((f) => (f.kind === 'secret' ? !!secrets[f.key] : !!r.config[f.key] && r.config[f.key].length > 0));
  }

  private view(r: Integration): IntegrationView {
    const secrets = this.readSecrets(r);
    const info: Record<string, unknown> = {};
    if (r.key === 'portal_feeds' && secrets.feedToken) {
      const portals = (r.config.portals as string[] | undefined) ?? [];
      info.feeds = portals.map((p) => ({ portal: p, url: `${apiBase()}/feeds/${p}.xml?key=${secrets.feedToken}` }));
    }
    if (r.key === 'google_calendar' || r.key === 'outlook_calendar') {
      // Added to the OAuth client in Google Cloud or the app registration in Microsoft Entra.
      info.redirectUrl = `${apiBase()}/calendar-sync/${r.key === 'google_calendar' ? 'google' : 'outlook'}/callback`;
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
      config: r.config,
      secretsSet: Object.keys(secrets).filter((k) => !OWN_TOKENS.includes(k) && !!secrets[k]),
      lastRunAt: r.lastRunAt?.toISOString() ?? null,
      lastError: r.lastError,
      info,
    };
  }

  async list(): Promise<IntegrationView[]> {
    const rows = await this.repo.find();
    return INTEGRATIONS.map((d) => this.view(rows.find((r) => r.key === d.key) ?? this.repo.create({ key: d.key, enabled: false, config: {}, secretsEnc: null })));
  }

  async get(key: IntegrationKey): Promise<IntegrationView> {
    return this.view(await this.row(key));
  }

  /** For the server only: is it on, and its settings and keys. */
  async active(key: IntegrationKey): Promise<{ config: Record<string, string | string[]>; secrets: Secrets } | null> {
    const r = await this.repo.findOneBy({ key });
    if (!r?.enabled) return null;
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
          next[f.key] = s;
        }
      }
      r.config = { ...r.config, ...next };
    }
    const secrets = this.readSecrets(r);
    if (input.secrets) {
      for (const f of def.fields.filter((x) => x.kind === 'secret')) {
        const v = input.secrets[f.key];
        if (v === undefined) continue;
        if (v === '') delete secrets[f.key];
        else secrets[f.key] = v.trim().slice(0, 8000);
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
    return { portals, esignature: !!esign, whatsappAlerts: !!wa && !!String(wa.config.newListingTemplate ?? '').trim(), calendars, socialPublishing: !!meta };
  }
}
