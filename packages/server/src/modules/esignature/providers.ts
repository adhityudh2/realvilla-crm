import { createSign } from 'node:crypto';
import type { EsignProvider, SignatureSigner, SignatureStatus } from '@realvilla/shared';

/**
 * The two e-signature services, behind one small interface. The CRM never trusts a webhook's content:
 * a webhook only says "look now", and the status always comes from asking the service.
 */
export interface SignatureFile {
  name: string;
  mimeType: string;
  data: Buffer;
}

export interface SendInput {
  file: SignatureFile;
  signers: { name: string; email: string }[];
  subject: string;
  message: string;
  /** Where the service tells the CRM that something changed. */
  webhookUrl: string;
}

export interface ProviderStatus {
  status: SignatureStatus;
  signers: SignatureSigner[];
}

export interface SignatureProvider {
  send(input: SendInput): Promise<{ externalId: string; signers: SignatureSigner[] }>;
  status(externalId: string): Promise<ProviderStatus>;
  /** The signed PDF, once every signer has signed. */
  signedFile(externalId: string): Promise<Buffer>;
  cancel(externalId: string): Promise<void>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const take = async (res: Response, what: string) => {
  if (res.ok) return res;
  let detail = '';
  try {
    detail = (await res.text()).slice(0, 300);
  } catch {
    // ignore
  }
  throw new ProviderError(`${what} failed (${res.status})${detail ? `: ${detail}` : ''}`, res.status);
};

// ---------- Signaturit ----------

type SignaturitDocument = { id: string; email: string; name?: string; status: string };
type SignaturitSignature = { id: string; documents: SignaturitDocument[] };

/** Signaturit API v3 (https://docs.signaturit.com). One document per signer; the last one signed holds every signature. */
export class SignaturitProvider implements SignatureProvider {
  private readonly base: string;
  constructor(
    private readonly token: string,
    environment: string,
  ) {
    this.base = environment === 'production' ? 'https://api.signaturit.com/v3' : 'https://api.sandbox.signaturit.com/v3';
  }

  private headers() {
    return { Authorization: `Bearer ${this.token}` };
  }

  private static signerStatus(s: string): SignatureSigner['status'] {
    if (s === 'completed') return 'signed';
    if (s === 'declined') return 'declined';
    return 'pending';
  }

  private static overall(docs: SignaturitDocument[]): SignatureStatus {
    const st = docs.map((d) => d.status);
    if (st.length && st.every((x) => x === 'completed')) return 'completed';
    if (st.includes('declined')) return 'declined';
    if (st.includes('canceled')) return 'cancelled';
    if (st.includes('expired')) return 'expired';
    if (st.includes('error')) return 'error';
    return 'sent';
  }

  private toSigners(sig: SignaturitSignature): SignatureSigner[] {
    return sig.documents.map((d) => ({ name: d.name ?? d.email, email: d.email, status: SignaturitProvider.signerStatus(d.status) }));
  }

  async send(input: SendInput) {
    const form = new FormData();
    form.append('files[0]', new Blob([new Uint8Array(input.file.data)], { type: input.file.mimeType }), input.file.name);
    input.signers.forEach((s, i) => {
      form.append(`recipients[${i}][name]`, s.name);
      form.append(`recipients[${i}][email]`, s.email);
    });
    form.append('subject', input.subject);
    form.append('body', input.message);
    form.append('delivery_type', 'email');
    form.append('events_url', input.webhookUrl);
    const res = await take(await fetch(`${this.base}/signatures.json`, { method: 'POST', headers: this.headers(), body: form }), 'Sending to Signaturit');
    const sig = (await res.json()) as SignaturitSignature;
    return { externalId: sig.id, signers: this.toSigners(sig) };
  }

  private async get(id: string): Promise<SignaturitSignature> {
    const res = await take(await fetch(`${this.base}/signatures/${encodeURIComponent(id)}.json`, { headers: this.headers() }), 'Reading from Signaturit');
    return (await res.json()) as SignaturitSignature;
  }

  async status(id: string): Promise<ProviderStatus> {
    const sig = await this.get(id);
    return { status: SignaturitProvider.overall(sig.documents), signers: this.toSigners(sig) };
  }

  async signedFile(id: string): Promise<Buffer> {
    const sig = await this.get(id);
    const doc = sig.documents[sig.documents.length - 1];
    if (!doc) throw new ProviderError('Signaturit returned no document.');
    const res = await take(
      await fetch(`${this.base}/signatures/${encodeURIComponent(id)}/documents/${encodeURIComponent(doc.id)}/download/signed`, { headers: this.headers() }),
      'Downloading the signed copy',
    );
    return Buffer.from(await res.arrayBuffer());
  }

  async cancel(id: string): Promise<void> {
    await take(await fetch(`${this.base}/signatures/${encodeURIComponent(id)}/cancel.json`, { method: 'PATCH', headers: this.headers() }), 'Cancelling on Signaturit');
  }
}

// ---------- DocuSign ----------

export interface DocusignConfig {
  integrationKey: string;
  userId: string;
  accountId: string;
  privateKey: string;
  environment: string;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** DocuSign eSignature REST v2.1 with the JWT grant (the user gives consent once). */
export class DocusignProvider implements SignatureProvider {
  private token: { value: string; until: number } | null = null;
  private baseUri: string | null = null;
  private readonly authHost: string;

  constructor(private readonly cfg: DocusignConfig) {
    this.authHost = cfg.environment === 'production' ? 'account.docusign.com' : 'account-d.docusign.com';
  }

  /** A signed JWT asking for a token on behalf of the configured user. */
  jwt(now = Math.floor(Date.now() / 1000)): string {
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const body = b64url(JSON.stringify({ iss: this.cfg.integrationKey, sub: this.cfg.userId, aud: this.authHost, iat: now, exp: now + 3600, scope: 'signature impersonation' }));
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${body}`);
    let key = this.cfg.privateKey;
    // Pasted keys sometimes lose their line breaks.
    if (!key.includes('\n')) key = key.replace(/(-----BEGIN [A-Z ]+-----)\s*/, '$1\n').replace(/\s*(-----END [A-Z ]+-----)/, '\n$1');
    return `${header}.${body}.${b64url(signer.sign(key))}`;
  }

  private async auth(): Promise<{ token: string; base: string }> {
    if (!this.token || this.token.until < Date.now() + 60_000) {
      const res = await fetch(`https://${this.authHost}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: this.jwt() }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        if (text.includes('consent_required')) throw new ProviderError('DocuSign needs the user to give consent to the app once (see Settings, Agency integrations).', res.status);
        throw new ProviderError(`Signing in to DocuSign failed (${res.status}): ${text.slice(0, 200)}`, res.status);
      }
      const t = (await res.json()) as { access_token: string; expires_in: number };
      this.token = { value: t.access_token, until: Date.now() + t.expires_in * 1000 };
    }
    if (!this.baseUri) {
      const res = await take(await fetch(`https://${this.authHost}/oauth/userinfo`, { headers: { Authorization: `Bearer ${this.token.value}` } }), 'Reading the DocuSign account');
      const info = (await res.json()) as { accounts: { account_id: string; base_uri: string; is_default?: boolean }[] };
      const acc = info.accounts.find((a) => a.account_id === this.cfg.accountId);
      if (!acc) throw new ProviderError('The DocuSign account ID does not belong to that user.');
      this.baseUri = `${acc.base_uri.replace(/\/$/, '')}/restapi/v2.1/accounts/${encodeURIComponent(this.cfg.accountId)}`;
    }
    return { token: this.token.value, base: this.baseUri };
  }

  private static signerStatus(s: string): SignatureSigner['status'] {
    if (s === 'completed' || s === 'signed') return 'signed';
    if (s === 'declined') return 'declined';
    return 'pending';
  }

  private static overall(s: string): SignatureStatus {
    if (s === 'completed') return 'completed';
    if (s === 'declined') return 'declined';
    if (s === 'voided') return 'cancelled';
    return 'sent';
  }

  async send(input: SendInput) {
    const { token, base } = await this.auth();
    const ext = (input.file.name.split('.').pop() || 'pdf').toLowerCase();
    const body = {
      emailSubject: input.subject.slice(0, 100),
      emailBlurb: input.message.slice(0, 2000),
      status: 'sent',
      documents: [{ documentId: '1', name: input.file.name, fileExtension: ext, documentBase64: input.file.data.toString('base64') }],
      recipients: { signers: input.signers.map((s, i) => ({ recipientId: String(i + 1), routingOrder: '1', name: s.name, email: s.email })) },
      eventNotification: {
        url: input.webhookUrl,
        requireAcknowledgment: 'true',
        loggingEnabled: 'true',
        eventData: { version: 'restv2.1', format: 'json' },
        envelopeEvents: ['completed', 'declined', 'voided'].map((e) => ({ envelopeEventStatusCode: e })),
        recipientEvents: ['Completed', 'Declined'].map((e) => ({ recipientEventStatusCode: e })),
      },
    };
    const res = await take(
      await fetch(`${base}/envelopes`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      'Sending to DocuSign',
    );
    const env = (await res.json()) as { envelopeId: string };
    return { externalId: env.envelopeId, signers: input.signers.map((s) => ({ ...s, status: 'pending' as const })) };
  }

  async status(id: string): Promise<ProviderStatus> {
    const { token, base } = await this.auth();
    const res = await take(await fetch(`${base}/envelopes/${encodeURIComponent(id)}?include=recipients`, { headers: { Authorization: `Bearer ${token}` } }), 'Reading from DocuSign');
    const env = (await res.json()) as { status: string; recipients?: { signers?: { name: string; email: string; status: string }[] } };
    return {
      status: DocusignProvider.overall(env.status),
      signers: (env.recipients?.signers ?? []).map((s) => ({ name: s.name, email: s.email, status: DocusignProvider.signerStatus(s.status) })),
    };
  }

  async signedFile(id: string): Promise<Buffer> {
    const { token, base } = await this.auth();
    const res = await take(await fetch(`${base}/envelopes/${encodeURIComponent(id)}/documents/combined`, { headers: { Authorization: `Bearer ${token}` } }), 'Downloading the signed copy');
    return Buffer.from(await res.arrayBuffer());
  }

  async cancel(id: string): Promise<void> {
    const { token, base } = await this.auth();
    await take(
      await fetch(`${base}/envelopes/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'voided', voidedReason: 'Cancelled from the CRM' }),
      }),
      'Cancelling on DocuSign',
    );
  }
}

export const makeProvider = (provider: EsignProvider, config: Record<string, unknown>, secrets: Record<string, string>): SignatureProvider => {
  const environment = String(config.environment ?? 'sandbox');
  if (provider === 'docusign') {
    return new DocusignProvider({
      integrationKey: String(config.integrationKey ?? ''),
      userId: String(config.userId ?? ''),
      accountId: String(config.accountId ?? ''),
      privateKey: secrets.privateKey ?? '',
      environment,
    });
  }
  return new SignaturitProvider(secrets.apiKey ?? '', environment);
};
