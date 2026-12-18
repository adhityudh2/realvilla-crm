import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { EsignProvider, SignatureRequestView, SignatureSigner } from '@realvilla/shared';
import { DataSource, In, LessThan, Or, IsNull } from 'typeorm';
import { safeEqual } from '../../common/crypto';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { env } from '../../config/env';
import { RecordDocument, SignatureRequest } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { DocumentsService } from '../documents/documents.service';
import { apiBase, IntegrationsService } from '../integrations/integrations.service';
import { NotificationsService } from '../notifications/notifications.service';
import { makeProvider, ProviderError, SignatureProvider } from './providers';

export interface SendForSignatureInput {
  signers: { name: string; email: string }[];
  subject?: string;
  message?: string;
}

/** Files the services take for signing. */
const SIGNABLE = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword'];

/** Send a document for signature, follow it, and keep the signed copy (brief: "E-signature"). */
@Injectable()
export class EsignatureService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Esignature');
  private timer: NodeJS.Timeout | null = null;
  /** Tests swap the service for a fake. */
  providerFactory = makeProvider;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly integrations: IntegrationsService,
    private readonly documents: DocumentsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    if (env.NODE_ENV === 'test' || !env.BACKGROUND_JOBS) return;
    // Webhooks can be lost; every 15 minutes the open requests are checked too.
    this.timer = setInterval(() => void this.checkOpen().catch((e) => this.log.warn(`Check failed: ${(e as Error).message}`)), 15 * 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async provider(): Promise<{ provider: SignatureProvider; key: EsignProvider; environment: string; webhookToken: string }> {
    const a = await this.integrations.active('esignature');
    if (!a) throw new BadRequestException({ code: 'INTEGRATION_OFF', message: 'E-signature is not switched on in Settings, Agency integrations.' });
    const key = String(a.config.provider) as EsignProvider;
    return { provider: this.providerFactory(key, a.config, a.secrets), key, environment: String(a.config.environment ?? 'sandbox'), webhookToken: a.secrets.webhookToken ?? '' };
  }

  private view(r: SignatureRequest): SignatureRequestView {
    return {
      id: r.id,
      documentId: r.documentId,
      documentVersion: r.documentVersion,
      provider: r.provider,
      status: r.status,
      signers: r.signers,
      sentById: r.sentById,
      sentAt: r.sentAt.toISOString(),
      completedAt: r.completedAt?.toISOString() ?? null,
      signedVersion: r.signedVersion,
      lastError: r.lastError,
    };
  }

  /** The signature requests of a document the user may see. */
  async list(auth: AuthState, documentId: string): Promise<SignatureRequestView[]> {
    await this.documents.get(auth, documentId);
    const rows = await this.db.getRepository(SignatureRequest).find({ where: { documentId }, order: { sentAt: 'DESC' } });
    return rows.map((r) => this.view(r));
  }

  async send(auth: AuthState, documentId: string, input: SendForSignatureInput, meta: RequestMeta): Promise<SignatureRequestView> {
    const f = await this.documents.fileForSigning(auth, documentId);
    if (!SIGNABLE.includes(f.mimeType)) throw new BadRequestException({ code: 'BAD_FILE', message: 'Only PDF and Word documents can be sent for signature.' });
    const signers = input.signers.map((s) => ({ name: s.name.trim(), email: s.email.trim().toLowerCase() }));
    if (!signers.length) throw new BadRequestException({ code: 'VALIDATION', message: 'Add at least one person to sign.' });
    if (new Set(signers.map((s) => s.email)).size !== signers.length) throw new BadRequestException({ code: 'VALIDATION', message: 'Each person needs their own email address.' });
    const open = await this.db.getRepository(SignatureRequest).findOneBy({ documentId, status: 'sent' });
    if (open) throw new ConflictException({ code: 'ALREADY_SENT', message: 'This document is already waiting for signatures. Cancel that request first.' });
    const p = await this.provider();
    const subject = input.subject?.trim() || f.doc.title;
    let sent: { externalId: string; signers: SignatureSigner[] };
    try {
      sent = await p.provider.send({
        file: { name: f.fileName, mimeType: f.mimeType, data: f.data },
        signers,
        subject,
        message: input.message?.trim() ?? '',
        webhookUrl: `${apiBase()}/webhooks/esignature/${p.key}?key=${p.webhookToken}`,
      });
    } catch (e) {
      await this.integrations.markRun('esignature', (e as Error).message);
      throw new BadRequestException({ code: 'PROVIDER_ERROR', message: `The signature service refused it: ${(e as Error).message}` });
    }
    await this.integrations.markRun('esignature', null);
    const r = await this.db.getRepository(SignatureRequest).save(
      this.db.getRepository(SignatureRequest).create({
        documentId,
        documentVersion: f.version,
        provider: p.key,
        environment: p.environment,
        externalId: sent.externalId,
        status: 'sent',
        signers: sent.signers.length ? sent.signers : signers.map((s) => ({ ...s, status: 'pending' as const })),
        sentById: auth.user.id,
        sentAt: new Date(),
      }),
    );
    await this.documents.setSignatureStatus(documentId, 'sent_for_signature');
    await this.audit.log({
      userId: auth.user.id,
      action: 'document.sent_for_signature',
      objectKey: f.doc.objectKey,
      recordId: f.doc.recordId,
      summary: `${f.doc.title} to ${signers.map((s) => s.name).join(', ')} (${p.key})`,
      meta,
    });
    return this.view(r);
  }

  /** Asks the service where the request stands; a finished one brings the signed copy back. */
  async refresh(id: string): Promise<SignatureRequest> {
    const repo = this.db.getRepository(SignatureRequest);
    const r = await repo.findOneByOrFail({ id });
    if (r.status !== 'sent') return r;
    const p = await this.provider();
    if (p.key !== r.provider) return r;
    try {
      const s = await p.provider.status(r.externalId);
      r.signers = s.signers.length ? s.signers : r.signers;
      r.lastCheckedAt = new Date();
      r.lastError = null;
      if (s.status === 'completed') {
        const doc = await this.db.getRepository(RecordDocument).findOneByOrFail({ id: r.documentId });
        const data = await p.provider.signedFile(r.externalId);
        const base = doc.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'document';
        r.signedVersion = await this.documents.addSignedVersion(r.documentId, data, `${base} (signed).pdf`, r.signers.map((x) => x.name).join(', '));
        r.status = 'completed';
        r.completedAt = new Date();
        await repo.save(r);
        await this.notifyDone(r, doc, { en: `Signed: ${doc.title}`, es: `Firmado: ${doc.title}` });
      } else if (s.status !== 'sent') {
        r.status = s.status;
        await repo.save(r);
        await this.documents.setSignatureStatus(r.documentId, 'draft');
        const doc = await this.db.getRepository(RecordDocument).findOneByOrFail({ id: r.documentId });
        await this.notifyDone(r, doc, { en: `Not signed (${s.status}): ${doc.title}`, es: `Sin firmar (${s.status}): ${doc.title}` });
      } else {
        await repo.save(r);
      }
    } catch (e) {
      r.lastError = (e as Error).message.slice(0, 1000);
      r.lastCheckedAt = new Date();
      await repo.save(r);
      if (!(e instanceof ProviderError)) throw e;
    }
    return r;
  }

  private async notifyDone(r: SignatureRequest, doc: RecordDocument, title: { en: string; es: string }) {
    await this.notifications.notify([r.sentById], { type: 'signature', title, objectKey: doc.objectKey, recordId: doc.recordId, dedupeKey: `signature:${r.id}:${r.status}` });
  }

  /** "Check now" from the document's page. */
  async check(auth: AuthState, id: string): Promise<SignatureRequestView> {
    const r = await this.db.getRepository(SignatureRequest).findOneBy({ id });
    if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    await this.documents.get(auth, r.documentId);
    return this.view(await this.refresh(id));
  }

  async cancel(auth: AuthState, id: string, meta: RequestMeta): Promise<SignatureRequestView> {
    const repo = this.db.getRepository(SignatureRequest);
    const r = await repo.findOneBy({ id });
    if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    const f = await this.documents.fileForSigning(auth, r.documentId);
    if (r.status !== 'sent') throw new ConflictException({ code: 'NOT_OPEN', message: 'This request is already finished.' });
    const p = await this.provider();
    try {
      await p.provider.cancel(r.externalId);
    } catch (e) {
      throw new BadRequestException({ code: 'PROVIDER_ERROR', message: `The signature service refused it: ${(e as Error).message}` });
    }
    r.status = 'cancelled';
    await repo.save(r);
    await this.documents.setSignatureStatus(r.documentId, 'draft');
    await this.audit.log({ userId: auth.user.id, action: 'document.signature_cancelled', objectKey: f.doc.objectKey, recordId: f.doc.recordId, summary: f.doc.title, meta });
    return this.view(r);
  }

  /**
   * The service says something changed. Only the address key is checked here; what changed is read from
   * the service itself, so a forged call can at most make the CRM look again.
   */
  async webhook(provider: string, key: string | undefined, body: unknown): Promise<void> {
    const a = await this.integrations.active('esignature');
    const token = a?.secrets.webhookToken;
    if (!a || !token || !key || !safeEqual(key, token) || a.config.provider !== provider) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    const ids = new Set<string>();
    const walk = (v: unknown, depth = 0) => {
      if (depth > 5 || !v || typeof v !== 'object') return;
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (typeof x === 'string' && ['envelopeId', 'signature_id', 'id'].includes(k) && x.length <= 80) ids.add(x);
        else walk(x, depth + 1);
      }
    };
    walk(body);
    const repo = this.db.getRepository(SignatureRequest);
    const rows = ids.size ? await repo.find({ where: { provider: provider as EsignProvider, externalId: In([...ids]), status: 'sent' } }) : [];
    // Nothing recognisable: look at every open request of this service.
    const targets = rows.length ? rows : await repo.find({ where: { provider: provider as EsignProvider, status: 'sent' }, take: 50 });
    for (const r of targets) await this.refresh(r.id).catch((e) => this.log.warn(`Refresh failed: ${(e as Error).message}`));
  }

  /** Open requests not looked at in the last 10 minutes. */
  async checkOpen(): Promise<number> {
    if (!(await this.integrations.active('esignature'))) return 0;
    const before = new Date(Date.now() - 10 * 60_000);
    const rows = await this.db.getRepository(SignatureRequest).find({ where: { status: 'sent', lastCheckedAt: Or(IsNull(), LessThan(before)) }, take: 50 });
    for (const r of rows) await this.refresh(r.id).catch((e) => this.log.warn(`Refresh failed: ${(e as Error).message}`));
    return rows.length;
  }
}
