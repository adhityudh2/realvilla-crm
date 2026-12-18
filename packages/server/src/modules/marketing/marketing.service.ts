import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  ASSET_MIME_TYPES,
  AssetStatus,
  BrandKit,
  CAROUSEL_MAX_SLIDES,
  DEFAULT_TEMPLATES,
  KIND_FORMATS,
  MARKETING_FORMATS,
  MarketingFormat,
  RecordOwnership,
  SUPER_ADMIN_ROLE_KEY,
  TemplateKind,
  TemplateLayout,
  TemplateOptions,
  TemplateScope,
  TemplateTheme,
  allImages,
  canDo,
  socialNetworksFor,
  canDoAny,
  hasFlag,
  sanityImageUrl,
  scopeOf,
  websitePath,
  withMarketingDefaults,
  withTemplateOptions,
} from '@realvilla/shared';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Brackets, DataSource, In } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { env } from '../../config/env';
import { MarketingAsset, MarketingTemplate, MediaFile, OptionListItem, OptionList, Property, Role, User, WebsiteAttribute } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { MediaService } from '../media/media.controller';
import { NotificationsService } from '../notifications/notifications.service';
import { PropertiesService } from '../properties/properties.service';
import { SettingsService } from '../settings/settings.service';

export interface TemplateInput {
  name: string;
  scope: TemplateScope;
  kind: TemplateKind;
  theme: TemplateTheme;
  layout: TemplateLayout;
  formats: MarketingFormat[];
  options: Partial<TemplateOptions>;
  captionEn: string;
  captionEs: string;
}

export interface AssetInput {
  propertyId: string;
  templateId: string | null;
  format: MarketingFormat;
  locale: 'en' | 'es';
  title: string;
  caption: string;
  width?: number | null;
  height?: number | null;
  pages?: number | null;
}

export interface AssetQuery {
  propertyId?: string;
  kind?: TemplateKind;
  status?: AssetStatus;
  createdById?: string;
  q?: string;
}

interface Upload {
  originalname: string;
  buffer: Buffer;
}

const label = (items: OptionListItem[], key: string | null) => {
  const it = key ? items.find((i) => i.key === key) : null;
  return { en: it?.labelEn ?? key ?? '', es: it?.labelEs ?? key ?? '' };
};

/**
 * Marketing studio (brief: "Marketing studio"): the brand kit, agency and personal templates, the property data the
 * studio draws from, and the library of what was made, with the optional approval step.
 */
@Injectable()
export class MarketingService implements OnModuleInit {
  private readonly log = new Logger(MarketingService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly settings: SettingsService,
    private readonly properties: PropertiesService,
    private readonly media: MediaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit() {
    try {
      // A database whose migrations have not run yet has no table to fill; the next start fills it.
      const [{ table }] = await this.db.query(`SELECT to_regclass('marketing_template') AS "table"`);
      if (table) await this.seedTemplates();
    } catch (e) {
      this.log.warn(`Could not add the starter templates: ${(e as Error).message}`);
    }
  }

  // ---------- access ----------

  private requireStudio(auth: AuthState) {
    if (!canDoAny(auth.access, 'template', 'view')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role has no access to the marketing studio.' });
  }

  /** Brand templates and the brand kit: the admin, managers and the marketing assistant by default. */
  canEditBrand(auth: AuthState) {
    return auth.access.role.key === SUPER_ADMIN_ROLE_KEY || hasFlag(auth.access, 'templates.brand_edit');
  }

  /** Approvers are the people who may edit brand templates. Their own material needs no approval. */
  private canApprove(auth: AuthState) {
    return this.canEditBrand(auth);
  }

  private async property(auth: AuthState, id: string) {
    const p = await this.db.getRepository(Property).findOne({ where: { id } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Property not found.' });
    const own = await this.properties.ownership(p);
    if (!canDo(auth.access, 'property', 'view', own)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Property not found.' });
    return p;
  }

  // ---------- settings ----------

  async getSettings(auth: AuthState) {
    this.requireStudio(auth);
    const { marketing, agencyName } = await this.settings.getAgency();
    return {
      ...withMarketingDefaults(marketing),
      agencyName,
      websiteUrl: env.WEBSITE_URL,
      canEditBrand: this.canEditBrand(auth),
      canApprove: this.canApprove(auth),
      canChangeApproval: hasFlag(auth.access, 'settings.manage'),
    };
  }

  async setSettings(auth: AuthState, input: { brand?: Partial<BrandKit>; approvalRequired?: boolean }, meta: RequestMeta) {
    if (!this.canEditBrand(auth)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only people who edit brand templates can change the brand kit.' });
    const agency = await this.settings.getAgency();
    const before = withMarketingDefaults(agency.marketing);
    if (input.approvalRequired !== undefined && input.approvalRequired !== before.approvalRequired && !hasFlag(auth.access, 'settings.manage')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only an admin can switch the approval step on or off.' });
    }
    if (input.brand?.logoFileId) await this.logoFile(input.brand.logoFileId);
    const after = {
      approvalRequired: input.approvalRequired ?? before.approvalRequired,
      brand: { ...before.brand, ...(input.brand ?? {}) },
    };
    await this.settings.setAgency({ ...agency, marketing: after }, auth.user.id);
    await this.audit.log({ userId: auth.user.id, action: 'marketing.settings_updated', objectKey: 'settings', before, after, meta });
    return this.getSettings(auth);
  }

  async uploadLogo(auth: AuthState, file: Upload & { mimetype: string; size: number }) {
    if (!this.canEditBrand(auth)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only people who edit brand templates can change the logo.' });
    const saved = await this.media.saveImage(file, auth.user.id);
    return { id: saved.id };
  }

  private async logoFile(id: string) {
    const f = await this.db.getRepository(MediaFile).findOne({ where: { id } });
    if (!f || !f.path.startsWith('photos')) throw new BadRequestException({ code: 'VALIDATION', message: 'Upload the logo first.' });
    return f;
  }

  // ---------- templates ----------

  /** The agency's templates and the user's own. People who edit brand templates also see everyone's personal ones. */
  async listTemplates(auth: AuthState, kind?: TemplateKind) {
    this.requireStudio(auth);
    const qb = this.db.getRepository(MarketingTemplate).createQueryBuilder('t').where('t.archived = false');
    if (kind) qb.andWhere('t.kind = :kind', { kind });
    if (!this.canEditBrand(auth)) qb.andWhere(new Brackets((w) => w.where(`t.scope = 'agency'`).orWhere('t.owner_user_id = :me', { me: auth.user.id })));
    const rows = await qb.orderBy('t.scope', 'ASC').addOrderBy('t.kind', 'ASC').addOrderBy('t.name', 'ASC').getMany();
    const owners = await this.userNames(rows.map((r) => r.ownerUserId));
    return rows.map((t) => this.shapeTemplate(auth, t, owners));
  }

  private shapeTemplate(auth: AuthState, t: MarketingTemplate, owners: Map<string, string>) {
    const editable = t.scope === 'agency' ? this.canEditBrand(auth) : t.ownerUserId === auth.user.id ? canDoAny(auth.access, 'template', 'edit') : this.canEditBrand(auth);
    return {
      ...t,
      options: withTemplateOptions(t.options),
      ownerName: t.ownerUserId ? (owners.get(t.ownerUserId) ?? '') : '',
      canEdit: editable,
      canDelete: editable,
    };
  }

  private async userNames(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    const users = list.length ? await this.db.getRepository(User).find({ where: { id: In(list) }, select: { id: true, firstName: true, lastName: true } }) : [];
    return new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
  }

  private async template(auth: AuthState, id: string) {
    const t = await this.db.getRepository(MarketingTemplate).findOne({ where: { id } });
    if (!t || t.archived) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Template not found.' });
    if (t.scope === 'personal' && t.ownerUserId !== auth.user.id && !this.canEditBrand(auth)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Template not found.' });
    return t;
  }

  private checkTemplate(input: Pick<TemplateInput, 'kind' | 'formats'>) {
    const allowed = KIND_FORMATS[input.kind];
    const formats = [...new Set(input.formats)].filter((f) => allowed.includes(f));
    if (!formats.length) throw new BadRequestException({ code: 'VALIDATION', message: 'Pick at least one size this kind of template can make.' });
    return formats;
  }

  async createTemplate(auth: AuthState, input: TemplateInput, meta: RequestMeta) {
    this.requireStudio(auth);
    if (input.scope === 'agency' && !this.canEditBrand(auth)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only people who edit brand templates can make agency templates.' });
    if (input.scope === 'personal' && !canDoAny(auth.access, 'template', 'create')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot make templates.' });
    const formats = this.checkTemplate(input);
    const repo = this.db.getRepository(MarketingTemplate);
    const t = await repo.save(
      repo.create({ ...input, formats, ownerUserId: input.scope === 'personal' ? auth.user.id : null, createdById: auth.user.id }),
    );
    await this.audit.log({ userId: auth.user.id, action: 'marketing.template_created', objectKey: 'template', recordId: t.id, after: t, meta });
    return this.shapeTemplate(auth, t, await this.userNames([t.ownerUserId]));
  }

  async updateTemplate(auth: AuthState, id: string, input: Partial<TemplateInput>, meta: RequestMeta) {
    const t = await this.template(auth, id);
    if (!this.shapeTemplate(auth, t, new Map()).canEdit) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot change this template.' });
    if (input.scope && input.scope !== t.scope) throw new BadRequestException({ code: 'VALIDATION', message: 'Copy the template to change whose it is.' });
    const before = { ...t };
    const kind = input.kind ?? t.kind;
    const next = { ...t, ...input, kind, options: input.options ? { ...t.options, ...input.options } : t.options };
    next.formats = this.checkTemplate({ kind, formats: input.formats ?? (input.kind ? KIND_FORMATS[kind] : t.formats) });
    const saved = await this.db.getRepository(MarketingTemplate).save(next);
    await this.audit.log({ userId: auth.user.id, action: 'marketing.template_updated', objectKey: 'template', recordId: id, before, after: saved, meta });
    return this.shapeTemplate(auth, saved, await this.userNames([saved.ownerUserId]));
  }

  /** Templates are archived, so the library keeps the name of the template each item came from. */
  async removeTemplate(auth: AuthState, id: string, meta: RequestMeta) {
    const t = await this.template(auth, id);
    if (!this.shapeTemplate(auth, t, new Map()).canDelete) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot delete this template.' });
    await this.db.getRepository(MarketingTemplate).update(id, { archived: true });
    await this.audit.log({ userId: auth.user.id, action: 'marketing.template_deleted', objectKey: 'template', recordId: id, before: t, meta });
  }

  /** An agent copies an agency template to adjust it as their own. */
  async copyTemplate(auth: AuthState, id: string, meta: RequestMeta) {
    const t = await this.template(auth, id);
    if (!canDoAny(auth.access, 'template', 'create')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot make templates.' });
    const repo = this.db.getRepository(MarketingTemplate);
    const copy = await repo.save(
      repo.create({
        name: `${t.name} (copy)`.slice(0, 120),
        scope: 'personal',
        ownerUserId: auth.user.id,
        kind: t.kind,
        theme: t.theme,
        layout: t.layout,
        formats: t.formats,
        options: t.options,
        captionEn: t.captionEn,
        captionEs: t.captionEs,
        copiedFromId: t.id,
        createdById: auth.user.id,
      }),
    );
    await this.audit.log({ userId: auth.user.id, action: 'marketing.template_created', objectKey: 'template', recordId: copy.id, after: copy, meta });
    return this.shapeTemplate(auth, copy, await this.userNames([copy.ownerUserId]));
  }

  /** The agency templates made on first start. */
  async seedTemplates() {
    const repo = this.db.getRepository(MarketingTemplate);
    if (await repo.count({ where: { scope: 'agency' } })) return;
    // Named in the agency's own language; the admin can rename them.
    const { defaultLocale } = await this.settings.getAgency();
    await repo.insert(
      DEFAULT_TEMPLATES.map((d) => ({
        name: d.name[defaultLocale] || d.name.en,
        scope: 'agency' as const,
        ownerUserId: null,
        kind: d.kind,
        theme: d.theme,
        layout: d.layout,
        formats: d.formats,
        options: d.options ?? {},
        captionEn: d.captionEn,
        captionEs: d.captionEs,
      })),
    );
  }

  // ---------- what the studio draws from ----------

  async context(auth: AuthState, propertyId: string) {
    this.requireStudio(auth);
    const p = await this.property(auth, propertyId);
    const lists = await this.db
      .getRepository(OptionListItem)
      .createQueryBuilder('i')
      .innerJoin(OptionList, 'l', 'l.id = i.list_id')
      .where('l.key IN (:...keys)', { keys: ['property_types', 'municipalities', 'operations'] })
      .addSelect('l.key', 'listKey')
      .getRawAndEntities();
    const byList = (key: string) => lists.entities.filter((_, i) => lists.raw[i].listKey === key);
    const agent = p.responsibleUserId
      ? await this.db.getRepository(User).findOne({ where: { id: p.responsibleUserId }, select: { id: true, firstName: true, lastName: true, phone: true, email: true } })
      : null;
    const attrIds = p.attributes.map((a) => a.metaId);
    const attrs = attrIds.length ? await this.db.getRepository(WebsiteAttribute).find({ where: { sanityId: In(attrIds) } }) : [];
    const features = { en: [] as string[], es: [] as string[] };
    for (const a of p.attributes) {
      const def = attrs.find((d) => d.sanityId === a.metaId);
      if (!def) continue;
      if (def.valueType === 'boolean' && a.boolean) {
        features.en.push(def.labelEn);
        features.es.push(def.labelEs || def.labelEn);
      } else if (def.valueType === 'select' && (a.select || a.selectArray?.length)) {
        const values = a.selectArray?.length ? a.selectArray : [a.select!];
        features.en.push(`${def.labelEn}: ${values.join(', ')}`);
        features.es.push(`${def.labelEs || def.labelEn}: ${values.join(', ')}`);
      }
    }
    const live = p.websiteState === 'published';
    const photos = allImages(p.media).map((img) => ({
      key: img.key,
      url: `/api/marketing/photos/${p.id}/${encodeURIComponent(img.key)}`,
      captionEn: img.captionEn ?? '',
      captionEs: img.captionEs ?? '',
    }));
    const seen = new Set<string>();
    return {
      property: {
        id: p.id,
        reference: p.reference,
        status: p.status,
        price: p.price,
        title: { en: p.titleEn || p.titleEs, es: p.titleEs || p.titleEn },
        description: { en: p.descriptionEn || p.descriptionEs, es: p.descriptionEs || p.descriptionEn },
        propertyType: label(byList('property_types'), p.propertyType),
        operation: label(byList('operations'), p.operation),
        town: label(byList('municipalities'), p.municipality),
        bedrooms: p.bedrooms,
        bathrooms: p.bathrooms,
        builtArea: p.builtArea,
        plotArea: p.plotArea,
        energyRating: p.energyRating,
        features,
        websiteUrl: live ? { en: `${env.WEBSITE_URL}${websitePath(p.reference, 'en')}`, es: `${env.WEBSITE_URL}${websitePath(p.reference, 'es')}` } : null,
      },
      photos: photos.filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true))),
      agent: agent ? { name: `${agent.firstName} ${agent.lastName}`.trim(), phone: agent.phone, email: agent.email } : null,
    };
  }

  /** A property photo from the CRM, so the studio can draw it without asking another site. */
  async photo(auth: AuthState, propertyId: string, key: string, width: number) {
    this.requireStudio(auth);
    const p = await this.property(auth, propertyId);
    const img = allImages(p.media).find((i) => i.key === key);
    if (!img) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Photo not found.' });
    if (img.fileId) {
      const f = await this.db.getRepository(MediaFile).findOne({ where: { id: img.fileId } });
      if (!f || !f.path.startsWith('photos')) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Photo not found.' });
      return { mimeType: f.mimeType, data: await readFile(resolve(env.STORAGE_DIR, f.path)) };
    }
    if (!img.assetId || !env.SANITY_PROJECT_ID) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Photo not found.' });
    // Photos imported from the live website keep their asset in that dataset.
    for (const dataset of [...new Set([env.SANITY_DATASET, 'production'])]) {
      const url = sanityImageUrl(env.SANITY_PROJECT_ID, dataset, img.assetId, width)?.replace('auto=format', 'fm=jpg&q=88');
      if (!url) break;
      const res = await fetch(url).catch(() => null);
      if (res?.ok) return { mimeType: res.headers.get('content-type') ?? 'image/jpeg', data: Buffer.from(await res.arrayBuffer()) };
    }
    throw new NotFoundException({ code: 'NOT_FOUND', message: 'Photo not found.' });
  }

  /** Similar properties for the owner valuation pack: same type, nearest in size, the same town first. */
  async comparables(auth: AuthState, propertyId: string) {
    this.requireStudio(auth);
    const p = await this.property(auth, propertyId);
    const qb = this.db
      .getRepository(Property)
      .createQueryBuilder('p')
      .where('p.id <> :id', { id: p.id })
      .andWhere('p.price IS NOT NULL')
      .andWhere(`p.status <> 'draft'`);
    if (p.propertyType) qb.andWhere('p.property_type = :t', { t: p.propertyType });
    if (p.operation) qb.andWhere('(p.operation = :o OR p.operation IS NULL)', { o: p.operation });
    if (scopeOf(auth.access, 'property', 'view') !== 'all' && auth.access.role.key !== SUPER_ADMIN_ROLE_KEY) qb.andWhere('p.responsible_user_id = :me', { me: auth.user.id });
    const rows = await qb.take(200).getMany();
    const area = p.builtArea ?? 0;
    const towns = await this.db
      .getRepository(OptionListItem)
      .createQueryBuilder('i')
      .innerJoin(OptionList, 'l', 'l.id = i.list_id')
      .where(`l.key = 'municipalities'`)
      .getMany();
    const ranked = rows
      .map((r) => ({ r, score: (r.municipality === p.municipality ? 0 : 1) * 10 + (area && r.builtArea ? Math.abs(r.builtArea - area) / area : 1) }))
      .sort((a, b) => a.score - b.score)
      .slice(0, 6)
      .map(({ r }) => ({
        id: r.id,
        reference: r.reference,
        title: { en: r.titleEn || r.titleEs, es: r.titleEs || r.titleEn },
        town: label(towns, r.municipality),
        status: r.status,
        price: r.price,
        bedrooms: r.bedrooms,
        builtArea: r.builtArea,
        pricePerM2: r.price && r.builtArea ? Math.round(r.price / r.builtArea) : null,
      }));
    const perM2 = ranked.map((c) => c.pricePerM2).filter((x): x is number => !!x);
    const avg = perM2.length ? Math.round(perM2.reduce((a, b) => a + b, 0) / perM2.length) : null;
    return { comparables: ranked, averagePricePerM2: avg, suggestedPrice: avg && area ? Math.round((avg * area) / 1000) * 1000 : null };
  }

  // ---------- library ----------

  async listAssets(auth: AuthState, q: AssetQuery) {
    this.requireStudio(auth);
    const qb = this.db.getRepository(MarketingAsset).createQueryBuilder('a').innerJoin(Property, 'p', 'p.id = a.property_id');
    if (q.propertyId) qb.andWhere('a.property_id = :pid', { pid: q.propertyId });
    if (q.kind) qb.andWhere('a.kind = :kind', { kind: q.kind });
    if (q.status) qb.andWhere('a.status = :status', { status: q.status });
    if (q.createdById) qb.andWhere('a.created_by_id = :cb', { cb: q.createdById });
    if (q.q) qb.andWhere(new Brackets((w) => w.where('a.title ILIKE :q').orWhere('p.reference ILIKE :q').orWhere('a.template_name ILIKE :q')), { q: `%${q.q.replace(/[%_]/g, '\\$&')}%` });
    // Material still waiting, or turned down, is seen only by its maker and the approvers.
    if (!this.canApprove(auth)) qb.andWhere(new Brackets((w) => w.where(`a.status = 'ready'`).orWhere('a.created_by_id = :me', { me: auth.user.id })));
    const rows = await qb.orderBy('a.createdAt', 'DESC').addOrderBy('a.position', 'ASC').take(500).getMany();
    return this.present(auth, rows);
  }

  private async present(auth: AuthState, rows: MarketingAsset[]) {
    const propIds = [...new Set(rows.map((r) => r.propertyId))];
    const props = propIds.length ? await this.db.getRepository(Property).find({ where: { id: In(propIds) }, select: { id: true, reference: true, titleEn: true, titleEs: true, responsibleUserId: true } }) : [];
    const visible = new Map<string, Property>();
    for (const p of props) if (canDo(auth.access, 'property', 'view', await this.properties.ownership(p))) visible.set(p.id, p);
    const names = await this.userNames(rows.flatMap((r) => [r.createdById, r.reviewedById]));
    return rows
      .filter((r) => visible.has(r.propertyId))
      .map((r) => {
        const p = visible.get(r.propertyId)!;
        return {
          ...r,
          property: { id: p.id, reference: p.reference, title: p.titleEs || p.titleEn },
          createdByName: r.createdById ? (names.get(r.createdById) ?? '') : '',
          reviewedByName: r.reviewedById ? (names.get(r.reviewedById) ?? '') : '',
          canDownload: r.status === 'ready' || this.canApprove(auth),
          canDelete: this.canDeleteAsset(auth, r),
          /** Approved pictures can go to the agency's Instagram and Facebook, by the people who approve. */
          canPublish: this.canApprove(auth) && r.status === 'ready' && socialNetworksFor(r.format).length > 0,
          canReview: this.canApprove(auth) && r.status !== 'ready' ? true : this.canApprove(auth) && r.status === 'ready' && r.reviewedById !== null,
        };
      });
  }

  private canDeleteAsset(auth: AuthState, a: MarketingAsset) {
    const own: RecordOwnership = { responsibleUserId: a.createdById };
    return canDo(auth.access, 'template', 'delete', own) || this.canEditBrand(auth);
  }

  async asset(auth: AuthState, id: string) {
    const a = await this.db.getRepository(MarketingAsset).findOne({ where: { id } });
    if (!a) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Item not found.' });
    await this.property(auth, a.propertyId);
    if (a.status !== 'ready' && a.createdById !== auth.user.id && !this.canApprove(auth)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Item not found.' });
    return a;
  }

  /** Saves what the studio made: one picture or PDF, or the slides of a carousel, as one set. */
  async createAssets(auth: AuthState, input: AssetInput, uploads: Upload[], meta: RequestMeta) {
    this.requireStudio(auth);
    if (!canDoAny(auth.access, 'template', 'create')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot make marketing material.' });
    const p = await this.property(auth, input.propertyId);
    if (!uploads.length) throw new BadRequestException({ code: 'BAD_FILE', message: 'No file received.' });
    const format = MARKETING_FORMATS[input.format];
    const max = format.output === 'images' ? CAROUSEL_MAX_SLIDES : 1;
    if (uploads.length > max) throw new BadRequestException({ code: 'VALIDATION', message: max === 1 ? 'Send one file.' : `A carousel has up to ${max} slides.` });
    let template: MarketingTemplate | null = null;
    if (input.templateId) template = await this.template(auth, input.templateId);
    const { marketing } = await this.settings.getAgency();
    const status: AssetStatus = withMarketingDefaults(marketing).approvalRequired && !this.canApprove(auth) ? 'pending' : 'ready';
    const setId = randomUUID();
    const saved: MarketingAsset[] = [];
    for (const [i, u] of uploads.entries()) {
      const file = await this.media.saveDocument(u.buffer, u.originalname, auth.user.id);
      const wantPdf = format.output === 'pdf';
      if (!ASSET_MIME_TYPES[file.mimeType] || (wantPdf ? file.mimeType !== 'application/pdf' : file.mimeType === 'application/pdf')) {
        throw new BadRequestException({ code: 'BAD_FILE', message: wantPdf ? 'Send a PDF.' : 'Send a PNG or JPG picture.' });
      }
      const ext = ASSET_MIME_TYPES[file.mimeType];
      const repo = this.db.getRepository(MarketingAsset);
      saved.push(
        await repo.save(
          repo.create({
            propertyId: p.id,
            templateId: template?.id ?? null,
            templateName: template?.name ?? '',
            kind: format.kind,
            format: input.format,
            locale: input.locale,
            setId,
            position: i + 1,
            title: input.title.slice(0, 200),
            caption: input.caption,
            status,
            fileId: file.id,
            fileName: `${p.reference}-${input.format}-${input.locale}${uploads.length > 1 ? `-${i + 1}` : ''}.${ext}`,
            mimeType: file.mimeType,
            size: file.size,
            width: input.width ?? null,
            height: input.height ?? null,
            pages: input.pages ?? null,
            createdById: auth.user.id,
          }),
        ),
      );
    }
    await this.audit.log({ userId: auth.user.id, action: 'marketing.created', objectKey: 'property', recordId: p.id, after: { setId, format: input.format, locale: input.locale, status, files: saved.length }, meta });
    if (status === 'pending') {
      await this.notifications.notify(await this.approvers(), {
        type: 'marketing_approval',
        title: { en: `Marketing for ${p.reference} is waiting for approval`, es: `Material de ${p.reference} pendiente de aprobación` },
        body: { en: input.title, es: input.title },
        objectKey: 'property',
        recordId: p.id,
      });
    }
    return this.present(auth, saved);
  }

  /** Active users whose role may approve: Super Admin and roles that edit brand templates. */
  private async approvers() {
    const roles = await this.db.getRepository(Role).find();
    const keys = roles.filter((r) => r.key === SUPER_ADMIN_ROLE_KEY || r.flags.includes('templates.brand_edit')).map((r) => r.key);
    return this.notifications.usersWithRoles(keys);
  }

  async review(auth: AuthState, id: string, approve: boolean, note: string | null, meta: RequestMeta) {
    if (!this.canApprove(auth)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only an approver can do this.' });
    const a = await this.asset(auth, id);
    const repo = this.db.getRepository(MarketingAsset);
    const status: AssetStatus = approve ? 'ready' : 'rejected';
    if (!approve && !note?.trim()) throw new BadRequestException({ code: 'VALIDATION', message: 'Say what to change.' });
    await repo.update({ setId: a.setId }, { status, reviewNote: note?.trim() || null, reviewedById: auth.user.id, reviewedAt: new Date() });
    await this.audit.log({ userId: auth.user.id, action: approve ? 'marketing.approved' : 'marketing.rejected', objectKey: 'property', recordId: a.propertyId, after: { setId: a.setId, note }, meta });
    if (a.createdById && a.createdById !== auth.user.id) {
      await this.notifications.notify([a.createdById], {
        type: 'marketing_review',
        title: approve ? { en: `Your ${a.title} was approved`, es: `Tu ${a.title} fue aprobado` } : { en: `Your ${a.title} needs changes`, es: `Tu ${a.title} necesita cambios` },
        body: note ?? undefined,
        objectKey: 'property',
        recordId: a.propertyId,
      });
    }
    return this.present(auth, await repo.find({ where: { setId: a.setId }, order: { position: 'ASC' } }));
  }

  async file(auth: AuthState, id: string) {
    const a = await this.asset(auth, id);
    if (a.status !== 'ready' && !this.canApprove(auth)) throw new ForbiddenException({ code: 'APPROVAL_PENDING', message: 'This can be downloaded once it is approved.' });
    const f = await this.db.getRepository(MediaFile).findOne({ where: { id: a.fileId } });
    if (!f) throw new NotFoundException({ code: 'NOT_FOUND', message: 'File not found.' });
    return { fileName: a.fileName, mimeType: a.mimeType, data: await readFile(resolve(env.STORAGE_DIR, f.path)) };
  }

  /** The picture itself, for the public address Meta fetches it from. No access check: the caller has done it. */
  async assetData(a: MarketingAsset) {
    const f = await this.db.getRepository(MediaFile).findOne({ where: { id: a.fileId } });
    if (!f) throw new NotFoundException({ code: 'NOT_FOUND', message: 'File not found.' });
    return readFile(resolve(env.STORAGE_DIR, f.path));
  }

  /** Deletes the whole set (all slides of a carousel). */
  async remove(auth: AuthState, id: string, meta: RequestMeta) {
    const a = await this.asset(auth, id);
    if (!this.canDeleteAsset(auth, a)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot delete this.' });
    await this.db.getRepository(MarketingAsset).delete({ setId: a.setId });
    await this.audit.log({ userId: auth.user.id, action: 'marketing.deleted', objectKey: 'property', recordId: a.propertyId, before: { setId: a.setId, title: a.title }, meta });
  }
}
