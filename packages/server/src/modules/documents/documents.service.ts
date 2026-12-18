import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  DOCUMENT_STATUSES,
  DocumentObject,
  DocumentStatus,
  FieldAccess,
  PREVIEWABLE_MIME_TYPES,
  RecordOwnership,
  SUPER_ADMIN_ROLE_KEY,
  canDo,
  canDoAny,
  fieldGroupAccess,
  isSensitiveCategory,
  scopeOf,
  ymdInZone,
} from '@realvilla/shared';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DataSource, EntityManager, In } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { env } from '../../config/env';
import { Deal, DocumentVersion, FieldGroup, MediaFile, OptionList, Property, RecordDocument, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { DealAccessService } from '../deals/deal-access.service';
import { MediaService } from '../media/media.controller';
import { PropertiesService } from '../properties/properties.service';
import { SettingsService } from '../settings/settings.service';
import { WorkLinksService } from '../work/work-links.service';

export interface DocumentInput {
  category: string;
  title?: string;
  status?: DocumentStatus;
  signedBy?: string | null;
  signedAt?: string | null;
  expiresAt?: string | null;
  notes?: string;
}

export interface DocumentFileInput {
  buffer: Buffer;
  originalname: string;
}

export interface DocumentQuery {
  objectKey?: DocumentObject;
  recordId?: string;
  category?: string;
  status?: string;
  /** Only documents that expire within this many days (or have expired). */
  expiringDays?: number;
  q?: string;
}

type ParentKey = `${DocumentObject}:${string}`;

/**
 * Documents on buyers, owners, properties and deals (brief: "Documents").
 * Access follows the record the document is on and the role; ID and financial papers are the
 * sensitive group, which needs its own permission.
 */
@Injectable()
export class DocumentsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly contacts: ContactsService,
    private readonly properties: PropertiesService,
    private readonly deals: DealAccessService,
    private readonly links: WorkLinksService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  // ---------- access ----------

  /** Ownership of the record a document is on; null when it is gone. */
  async parentOwnership(object: DocumentObject, id: string): Promise<RecordOwnership | null> {
    if (object === 'property') {
      const p = await this.db.getRepository(Property).findOne({ where: { id }, select: { id: true, responsibleUserId: true } });
      return p ? this.properties.ownership(p) : null;
    }
    if (object === 'deal') {
      const d = await this.db.getRepository(Deal).findOne({ where: { id } });
      return d ? this.deals.ownership(d) : null;
    }
    const r = await this.contacts.repo(object).findOne({ where: { id } });
    return r ? this.contacts.ownership(object, r) : null;
  }

  /** The document is the uploader's; everyone working on the record it is on is assigned to it. */
  docOwnership(doc: Pick<RecordDocument, 'createdById'>, parent: RecordOwnership): RecordOwnership {
    const assigned = [parent.responsibleUserId, ...(parent.assignedUserIds ?? [])].filter((x): x is string => !!x);
    return { responsibleUserId: doc.createdById, assignedUserIds: [...new Set(assigned)], shares: parent.shares };
  }

  private async sensitiveGroup() {
    return (await this.db.getRepository(FieldGroup).findOne({ where: { objectKey: 'document', key: 'sensitive' } })) ?? { key: 'sensitive', isSensitive: true };
  }

  /** What the user may do with a document: null = not even see it. */
  private access(auth: AuthState, doc: Pick<RecordDocument, 'createdById' | 'category' | 'objectKey'>, parent: RecordOwnership, group: { key: string; isSensitive: boolean }) {
    const ctx = auth.access;
    // The record itself must be open to the user, except for roles that see every document.
    const docOwn = this.docOwnership(doc, parent);
    if (!canDo(ctx, 'document', 'view', docOwn)) return null;
    const seesAll = ctx.role.key === SUPER_ADMIN_ROLE_KEY || scopeOf(ctx, 'document', 'view') === 'all';
    if (!seesAll && !canDo(ctx, doc.objectKey, 'view', parent)) return null;
    let sensitive: FieldAccess = 'edit';
    if (isSensitiveCategory(doc.category)) {
      sensitive = fieldGroupAccess(ctx, 'document', group, docOwn);
      if (sensitive === 'none') return null;
    }
    const editable = canDo(ctx, 'document', 'edit', docOwn) && sensitive === 'edit';
    const deletable = canDo(ctx, 'document', 'delete', docOwn) && sensitive === 'edit';
    return { editable, deletable };
  }

  private async authorize(auth: AuthState, id: string, action: 'view' | 'edit' | 'delete') {
    const doc = await this.db.getRepository(RecordDocument).findOne({ where: { id } });
    if (!doc) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Document not found.' });
    const parent = await this.parentOwnership(doc.objectKey, doc.recordId);
    const can = parent ? this.access(auth, doc, parent, await this.sensitiveGroup()) : null;
    // A document the user may not see does not exist for them.
    if (!can) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Document not found.' });
    if (action === 'edit' && !can.editable) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot change this document.' });
    if (action === 'delete' && !can.deletable) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot delete this document.' });
    return { doc, can };
  }

  /** Before adding a document: the record must be open, and sensitive papers need the sensitive permission. */
  private async checkCreate(auth: AuthState, object: DocumentObject, recordId: string, category: string) {
    const ctx = auth.access;
    if (!canDoAny(ctx, 'document', 'create')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot add documents.' });
    await this.links.check(auth, object, recordId);
    const parent = (await this.parentOwnership(object, recordId))!;
    const own = this.docOwnership({ createdById: auth.user.id }, parent);
    if (!canDo(ctx, 'document', 'create', own)) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot add documents to this record.' });
    }
    if (isSensitiveCategory(category) && fieldGroupAccess(ctx, 'document', await this.sensitiveGroup(), own) !== 'edit') {
      throw new ForbiddenException({ code: 'FIELD_FORBIDDEN', message: 'Your role cannot add ID or financial documents.' });
    }
    await this.checkCategory(category);
  }

  private async checkCategory(category: string) {
    const list = await this.db.getRepository(OptionList).findOne({ where: { key: 'document_categories' }, relations: { items: true } });
    if (list && !list.items.some((i) => i.key === category)) throw new BadRequestException({ code: 'VALIDATION', message: `“${category}” is not a document category.` });
  }

  // ---------- reading ----------

  async list(auth: AuthState, q: DocumentQuery) {
    if (!canDoAny(auth.access, 'document', 'view')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot see documents.' });
    const qb = this.db.getRepository(RecordDocument).createQueryBuilder('d');
    if (q.objectKey && q.recordId) {
      await this.links.check(auth, q.objectKey, q.recordId);
      qb.andWhere('d.object_key = :ok AND d.record_id = :rid', { ok: q.objectKey, rid: q.recordId });
    }
    if (q.category) qb.andWhere('d.category = :cat', { cat: q.category });
    if (q.status) qb.andWhere('d.status = :st', { st: q.status });
    if (q.q?.trim()) qb.andWhere('d.title ILIKE :q', { q: `%${q.q.trim()}%` });
    if (q.expiringDays !== undefined) {
      const { timeZone } = await this.settings.getAgency();
      const limit = new Date(Date.now() + q.expiringDays * 86_400_000);
      qb.andWhere('d.expires_at IS NOT NULL AND d.expires_at <= :limit', { limit: ymdInZone(limit, timeZone) });
    }
    const rows = await qb.orderBy('d.updated_at', 'DESC').take(500).getMany();
    return this.present(auth, rows);
  }

  private async present(auth: AuthState, rows: RecordDocument[]) {
    const group = await this.sensitiveGroup();
    const cache = new Map<ParentKey, RecordOwnership | null>();
    const visible: { doc: RecordDocument; can: { editable: boolean; deletable: boolean } }[] = [];
    for (const doc of rows) {
      const key: ParentKey = `${doc.objectKey}:${doc.recordId}`;
      if (!cache.has(key)) cache.set(key, await this.parentOwnership(doc.objectKey, doc.recordId));
      const parent = cache.get(key);
      const can = parent ? this.access(auth, doc, parent, group) : null;
      if (can) visible.push({ doc, can });
    }
    const ids = visible.map((v) => v.doc.id);
    const versions = ids.length ? await this.db.getRepository(DocumentVersion).find({ where: { documentId: In(ids) }, order: { version: 'DESC' } }) : [];
    const userIds = [...new Set([...visible.map((v) => v.doc.createdById), ...versions.map((v) => v.uploadedById)].filter((x): x is string => !!x))];
    const users = userIds.length ? await this.db.getRepository(User).find({ where: { id: In(userIds) } }) : [];
    const nameOf = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName ?? ''}`.trim()]));
    const labels = await this.links.labels({
      buyer: visible.filter((v) => v.doc.objectKey === 'buyer').map((v) => v.doc.recordId),
      owner: visible.filter((v) => v.doc.objectKey === 'owner').map((v) => v.doc.recordId),
      property: visible.filter((v) => v.doc.objectKey === 'property').map((v) => v.doc.recordId),
      deal: visible.filter((v) => v.doc.objectKey === 'deal').map((v) => v.doc.recordId),
    });
    const { timeZone } = await this.settings.getAgency();
    const today = ymdInZone(new Date(), timeZone);
    return visible.map(({ doc, can }) => {
      const mine = versions.filter((v) => v.documentId === doc.id);
      const current = mine.find((v) => v.version === doc.currentVersion) ?? mine[0];
      return {
        ...doc,
        sensitive: isSensitiveCategory(doc.category),
        expired: !!doc.expiresAt && doc.expiresAt < today,
        createdByName: doc.createdById ? (nameOf.get(doc.createdById) ?? '') : '',
        record: labels[doc.objectKey].get(doc.recordId) ?? { id: doc.recordId, name: '' },
        file: current ? { fileName: current.fileName, mimeType: current.mimeType, size: current.size, previewable: PREVIEWABLE_MIME_TYPES.includes(current.mimeType) } : null,
        versions: mine.map((v) => ({ version: v.version, fileName: v.fileName, size: v.size, mimeType: v.mimeType, uploadedByName: v.uploadedById ? (nameOf.get(v.uploadedById) ?? '') : '', createdAt: v.createdAt })),
        canEdit: can.editable,
        canDelete: can.deletable,
      };
    });
  }

  async get(auth: AuthState, id: string) {
    const { doc } = await this.authorize(auth, id, 'view');
    return (await this.present(auth, [doc]))[0];
  }

  /** The file of one version, for the browser to show or download. Every opening is in the audit log. */
  async file(auth: AuthState, id: string, version: number | undefined, meta: RequestMeta) {
    const { doc } = await this.authorize(auth, id, 'view');
    const v = await this.db.getRepository(DocumentVersion).findOne({ where: { documentId: id, version: version ?? doc.currentVersion } });
    if (!v) throw new NotFoundException({ code: 'NOT_FOUND', message: 'That version does not exist.' });
    const f = await this.db.getRepository(MediaFile).findOneOrFail({ where: { id: v.fileId } });
    await this.audit.log({ userId: auth.user.id, action: 'document.opened', objectKey: doc.objectKey, recordId: doc.recordId, summary: `${doc.title} (v${v.version})`, meta });
    return { fileName: v.fileName, mimeType: v.mimeType, data: await readFile(resolve(env.STORAGE_DIR, f.path)) };
  }

  // ---------- writing ----------

  /** Adds a document with its first file. Also used by the website offer form, with checks done by the caller. */
  async insert(tx: EntityManager, object: DocumentObject, recordId: string, input: DocumentInput, file: MediaFile, userId: string | null) {
    const doc = await tx.getRepository(RecordDocument).save(
      tx.getRepository(RecordDocument).create({
        objectKey: object,
        recordId,
        category: input.category,
        title: input.title?.trim() || file.fileName,
        status: input.status ?? 'draft',
        signedBy: input.signedBy ?? null,
        signedAt: input.signedAt ?? null,
        expiresAt: input.expiresAt ?? null,
        notes: input.notes ?? '',
        currentVersion: 1,
        createdById: userId,
      }),
    );
    await tx.getRepository(DocumentVersion).insert({ documentId: doc.id, version: 1, fileId: file.id, fileName: file.fileName, mimeType: file.mimeType, size: file.size, uploadedById: userId });
    await this.contacts.addActivity(tx, object, recordId, 'document', userId, doc.title, { documentId: doc.id, category: doc.category });
    return doc;
  }

  async create(auth: AuthState, object: DocumentObject, recordId: string, input: DocumentInput, upload: DocumentFileInput, meta: RequestMeta) {
    await this.checkCreate(auth, object, recordId, input.category);
    this.checkSigned(input);
    const file = await this.media.saveDocument(upload.buffer, upload.originalname, auth.user.id);
    const doc = await this.db.transaction((tx) => this.insert(tx, object, recordId, input, file, auth.user.id));
    await this.audit.log({ userId: auth.user.id, action: 'document.added', objectKey: object, recordId, summary: `${doc.title} (${doc.category})`, meta });
    return this.get(auth, doc.id);
  }

  private checkSigned(input: Partial<DocumentInput>) {
    if (input.status === 'signed' && (!input.signedBy?.trim() || !input.signedAt)) {
      throw new BadRequestException({ code: 'REQUIRED_FIELDS', message: 'Say who signed and when.', fields: ['signedBy', 'signedAt'] });
    }
  }

  async update(auth: AuthState, id: string, input: Partial<DocumentInput>, meta: RequestMeta) {
    const { doc } = await this.authorize(auth, id, 'edit');
    if (input.category && input.category !== doc.category) {
      await this.checkCategory(input.category);
      if (isSensitiveCategory(input.category) && !isSensitiveCategory(doc.category)) {
        const parent = (await this.parentOwnership(doc.objectKey, doc.recordId))!;
        if (fieldGroupAccess(auth.access, 'document', await this.sensitiveGroup(), this.docOwnership(doc, parent)) !== 'edit') {
          throw new ForbiddenException({ code: 'FIELD_FORBIDDEN', message: 'Your role cannot file ID or financial documents.' });
        }
      }
    }
    if (input.status && !DOCUMENT_STATUSES.includes(input.status)) throw new BadRequestException({ code: 'VALIDATION', message: 'Unknown status.' });
    const before = { ...doc };
    Object.assign(doc, {
      category: input.category ?? doc.category,
      title: input.title?.trim() || doc.title,
      status: input.status ?? doc.status,
      signedBy: input.signedBy !== undefined ? input.signedBy : doc.signedBy,
      signedAt: input.signedAt !== undefined ? input.signedAt : doc.signedAt,
      expiresAt: input.expiresAt !== undefined ? input.expiresAt : doc.expiresAt,
      notes: input.notes ?? doc.notes,
    });
    this.checkSigned(doc as DocumentInput);
    await this.db.getRepository(RecordDocument).save(doc);
    await this.audit.log({ userId: auth.user.id, action: 'document.updated', objectKey: doc.objectKey, recordId: doc.recordId, summary: doc.title, before, after: doc, meta });
    return this.get(auth, id);
  }

  /** The current file of a document someone may change, to send it for signature. */
  async fileForSigning(auth: AuthState, id: string) {
    const { doc } = await this.authorize(auth, id, 'edit');
    const v = await this.db.getRepository(DocumentVersion).findOneOrFail({ where: { documentId: id, version: doc.currentVersion } });
    const f = await this.db.getRepository(MediaFile).findOneOrFail({ where: { id: v.fileId } });
    return { doc, version: v.version, fileName: v.fileName, mimeType: v.mimeType, data: await readFile(resolve(env.STORAGE_DIR, f.path)) };
  }

  /** Sets a document's status from the e-signature service, with no user behind it. */
  async setSignatureStatus(id: string, status: DocumentStatus, signedBy?: string) {
    const patch: Partial<RecordDocument> = { status };
    if (status === 'signed') Object.assign(patch, { signedBy: signedBy?.slice(0, 250) ?? null, signedAt: ymdInZone(new Date(), (await this.settings.getAgency()).timeZone) });
    await this.db.getRepository(RecordDocument).update({ id }, patch);
  }

  /** The signed copy from the e-signature service, kept as the document's new version. */
  async addSignedVersion(id: string, data: Buffer, fileName: string, signedBy: string): Promise<number> {
    const doc = await this.db.getRepository(RecordDocument).findOneOrFail({ where: { id } });
    const file = await this.media.saveDocument(data, fileName, null);
    let version = 0;
    await this.db.transaction(async (tx) => {
      const last = await tx.getRepository(DocumentVersion).createQueryBuilder('v').select('MAX(v.version)', 'max').where('v.document_id = :id', { id }).getRawOne<{ max: number }>();
      version = Number(last?.max ?? 0) + 1;
      await tx.getRepository(DocumentVersion).insert({ documentId: id, version, fileId: file.id, fileName: file.fileName, mimeType: file.mimeType, size: file.size, uploadedById: null });
      await tx.getRepository(RecordDocument).update({ id }, { currentVersion: version });
      await this.contacts.addActivity(tx, doc.objectKey, doc.recordId, 'document', null, `${doc.title} (v${version}, signed)`, { documentId: id, version, signed: true });
    });
    await this.setSignatureStatus(id, 'signed', signedBy);
    return version;
  }

  /** A new file for the same document; earlier versions stay. */
  async addVersion(auth: AuthState, id: string, upload: DocumentFileInput, meta: RequestMeta) {
    const { doc } = await this.authorize(auth, id, 'edit');
    const file = await this.media.saveDocument(upload.buffer, upload.originalname, auth.user.id);
    await this.db.transaction(async (tx) => {
      const last = await tx.getRepository(DocumentVersion).createQueryBuilder('v').select('MAX(v.version)', 'max').where('v.document_id = :id', { id }).getRawOne<{ max: number }>();
      const version = Number(last?.max ?? 0) + 1;
      await tx.getRepository(DocumentVersion).insert({ documentId: id, version, fileId: file.id, fileName: file.fileName, mimeType: file.mimeType, size: file.size, uploadedById: auth.user.id });
      // A new file starts the signing over unless it is the signed copy.
      await tx.getRepository(RecordDocument).update({ id }, { currentVersion: version });
      await this.contacts.addActivity(tx, doc.objectKey, doc.recordId, 'document', auth.user.id, `${doc.title} (v${version})`, { documentId: id, version });
    });
    await this.audit.log({ userId: auth.user.id, action: 'document.version_added', objectKey: doc.objectKey, recordId: doc.recordId, summary: doc.title, meta });
    return this.get(auth, id);
  }

  async remove(auth: AuthState, id: string, meta: RequestMeta) {
    const { doc } = await this.authorize(auth, id, 'delete');
    await this.db.transaction(async (tx) => {
      await tx.getRepository(DocumentVersion).delete({ documentId: id });
      await tx.getRepository(RecordDocument).delete({ id });
    });
    await this.audit.log({ userId: auth.user.id, action: 'document.deleted', objectKey: doc.objectKey, recordId: doc.recordId, summary: doc.title, before: doc, meta });
  }

  /** Which of the expected categories a record already has, for stage checklists. */
  async categoriesOn(object: DocumentObject, recordIds: string[]) {
    if (!recordIds.length) return new Set<string>();
    const rows = await this.db.getRepository(RecordDocument).find({ where: { objectKey: object, recordId: In(recordIds) }, select: { id: true, category: true } });
    return new Set(rows.map((r) => r.category));
  }
}
