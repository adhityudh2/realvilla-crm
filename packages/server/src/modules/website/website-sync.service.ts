import { reviewRemoval, removeAttribute } from './attribute-removal';
import type { SyncProblem } from '@realvilla/shared';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  autoAttributeMap,
  DEFAULT_WEBSITE_SETTINGS,
  MAPPED_CHARACTERISTICS,
  MediaImage,
  PropertyMedia,
  WEBSITE_PLACEMENT,
  WebsiteSettings,
  allImages,
  parseReference,
} from '@realvilla/shared';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { FileStore } from '../files/file-store.service';
import { DataSource, In, Not, Repository } from 'typeorm';
import { env, websiteBase } from '../../config/env';
import {
  AppSetting,
  MediaFile,
  OptionList,
  OptionListItem,
  Property,
  PropertyPriceChange,
  RecordShare,
  WebsiteAttribute,
} from '../../entities';
import { AuditService } from '../audit/audit.service';
import { toKey } from '../metadata/metadata.service';
import { PropertiesService, diff } from '../properties/properties.service';
import { MapContext, WebsiteFields, fromSanity, isDraftId, stripDrafts, toSanity } from './property-mapper';
import { Mutation, SANITY_API, SanityApi, SanityDoc } from './sanity.client';

/* eslint-disable @typescript-eslint/no-explicit-any */

const WEBSITE_SETTINGS_KEY = 'website';
const TEST_PREFIX = '[TEST]';
const CATALOG_STAMP_KEY = 'website.catalogRefreshedAt';

export type PushMode = 'live' | 'review';

export interface NewAttribute {
  labelEn: string;
  labelEs: string;
  shortLabelEn?: string;
  shortLabelEs?: string;
  valueType: 'number' | 'boolean' | 'select' | 'string';
  options?: { en: string; es: string }[];
  isMultiSelect?: boolean;
  unitEn?: string;
  unitEs?: string;
  categoryId?: string | null;
}

export interface ImportSummary {
  found: number;
  created: number;
  updated: number;
  unchanged: number;
  problems: { code: string | null; ids: string[]; message: string }[];
}

interface DocPair {
  published: SanityDoc | null;
  draft: SanityDoc | null;
}

/** Fields the website owns; a Studio change to any of them updates the CRM. */
const WEBSITE_FIELD_KEYS: (keyof WebsiteFields)[] = [
  'reference',
  'status',
  'titleEn',
  'titleEs',
  'descriptionEn',
  'descriptionEs',
  'price',
  'propertyType',
  'complexName',
  'streetAddress',
  'municipality',
  'postalCode',
  'latitude',
  'longitude',
  'bedrooms',
  'bathrooms',
  'builtArea',
  'usableArea',
  'plotArea',
  'attributes',
  'media',
];

@Injectable()
export class WebsiteSyncService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('WebsiteSync');
  /** When this copy of the API last looked at the catalog stamp, so a busy page does not read it on every call. */
  private catalogCheckedAt = 0;
  private readonly queue = new Map<string, Promise<void>>();
  private stopListening: (() => void) | null = null;
  private listenerState: 'off' | 'connecting' | 'connected' | 'reconnecting' = 'off';

  constructor(
    @Inject(SANITY_API) private readonly sanity: SanityApi,
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(Property) private readonly properties: Repository<Property>,
    @InjectRepository(OptionList) private readonly lists: Repository<OptionList>,
    @InjectRepository(OptionListItem) private readonly items: Repository<OptionListItem>,
    @InjectRepository(WebsiteAttribute) private readonly attributes: Repository<WebsiteAttribute>,
    @InjectRepository(MediaFile) private readonly files: Repository<MediaFile>,
    @InjectRepository(AppSetting) private readonly settingsRepo: Repository<AppSetting>,
    private readonly store: FileStore,
    private readonly propertiesService: PropertiesService,
    private readonly audit: AuditService,
  ) {}

  // ---------- lifecycle ----------

  onApplicationBootstrap() {
    if (env.SANITY_LISTEN && this.sanity.configured && env.NODE_ENV !== 'test') this.startListening();
  }

  onModuleDestroy() {
    this.stopListening?.();
  }

  startListening() {
    this.stopListening?.();
    this.listenerState = 'connecting';
    this.stopListening = this.sanity.listen(`*[_type == "property"]`, (e) => {
      if (e.type === 'welcome') this.listenerState = 'connected';
      else if (e.type === 'disconnect' || e.type === 'reconnect') this.listenerState = 'reconnecting';
      else if (e.type === 'mutation' && e.documentId) {
        void this.handleChange(e.documentId).catch((err) => this.log.warn(`Studio change ${e.documentId}: ${(err as Error).message}`));
      }
    });
  }

  // ---------- settings and status ----------

  /** Saved settings with the attribute match worked out from the website's current attributes. */
  async getSettings(): Promise<WebsiteSettings> {
    const [row, attrs] = await Promise.all([this.settingsRepo.findOne({ where: { key: WEBSITE_SETTINGS_KEY } }), this.attributes.find({ where: { isActive: true } })]);
    const saved = { ...DEFAULT_WEBSITE_SETTINGS, ...((row?.value as Partial<WebsiteSettings>) ?? {}) };
    return { ...saved, attributeMap: autoAttributeMap(saved, attrs) };
  }

  async setSettings(value: WebsiteSettings, userId: string) {
    const before = await this.getSettings();
    const manual = [...new Set(value.attributeMapManual ?? [])].filter((f) => (MAPPED_CHARACTERISTICS as readonly string[]).includes(f));
    // Only the hand-made choices are kept; the rest is matched again whenever the settings are read.
    value = { ...value, attributeMapManual: manual, attributeMap: Object.fromEntries(manual.map((f) => [f, value.attributeMap[f] ?? null])) };
    await this.settingsRepo.save({ key: WEBSITE_SETTINGS_KEY, value, updatedById: userId });
    await this.audit.log({ userId, action: 'website.settings_updated', summary: 'Website settings', before, after: value });
    return this.getSettings();
  }

  async status() {
    const [counts, lastImport] = await Promise.all([
      this.properties
        .createQueryBuilder('p')
        .select('p.websiteState', 'state')
        .addSelect('p.syncStatus', 'sync')
        .addSelect('COUNT(*)::int', 'n')
        .groupBy('p.websiteState')
        .addGroupBy('p.syncStatus')
        .getRawMany<{ state: string; sync: string; n: number }>(),
      this.settingsRepo.findOne({ where: { key: 'website_last_import' } }),
    ]);
    return {
      configured: this.sanity.configured,
      canWrite: this.sanity.canWrite,
      projectId: env.SANITY_PROJECT_ID,
      dataset: env.SANITY_DATASET,
      writes: env.SANITY_WRITES,
      listener: this.listenerState,
      webhook: Boolean(env.SANITY_WEBHOOK_SECRET),
      websiteUrl: websiteBase(),
      lastImport: lastImport?.value ?? null,
      published: counts.filter((c) => c.state === 'published').reduce((a, c) => a + c.n, 0),
      errors: counts.filter((c) => c.sync === 'error').reduce((a, c) => a + c.n, 0),
    };
  }

  private requireConfigured() {
    if (!this.sanity.configured) {
      throw new ServiceUnavailableException({ code: 'WEBSITE_NOT_CONFIGURED', message: 'The website connection is not set up yet.' });
    }
  }

  async mapContext(): Promise<MapContext> {
    const lists = await this.lists.find({ where: { key: In(['property_types', 'municipalities']) }, relations: { items: true } });
    const types = lists.find((l) => l.key === 'property_types')?.items ?? [];
    const muns = lists.find((l) => l.key === 'municipalities')?.items ?? [];
    const settings = await this.getSettings();
    return {
      typeByCategory: new Map(types.filter((i) => i.externalRef).map((i) => [i.externalRef!, i.key])),
      categoryByType: new Map(types.filter((i) => i.externalRef).map((i) => [i.key, i.externalRef!])),
      municipalityKeyByName: new Map(muns.map((i) => [i.labelEs, i.key])),
      municipalityNameByKey: new Map(muns.map((i) => [i.key, i.labelEs])),
      attributeMap: settings.attributeMap,
    };
  }

  // ---------- catalog: categories and attribute definitions ----------

  /** Copies the website's property categories and attribute definitions into the CRM. Read only on Sanity. */
  async refreshCatalog(userId: string | null) {
    this.requireConfigured();
    const data = await this.sanity.query<{ categories: any[]; metas: any[] }>(`{
      "categories": *[_type == "propertyCategory" && !(_id in path("drafts.**"))]{_id, title, "slug": slug.current, order},
      "metas": *[_type == "propertyMeta" && !(_id in path("drafts.**"))]{
        _id, shortLabel, longLabel, valueType, selectOptions, isMultiSelect, unit, displayOrder,
        "category": category->{title}
      }
    }`);

    // Categories become the CRM's property types, linked by Sanity id.
    const typesList = await this.lists.findOneOrFail({ where: { key: 'property_types' }, relations: { items: true } });
    let position = typesList.items.length;
    let typesAdded = 0;
    for (const c of data.categories ?? []) {
      const en = loc(c.title, 'en') || c.slug || c._id;
      const es = loc(c.title, 'es') || en;
      const key = toKey(c.slug || en);
      const existing =
        typesList.items.find((i) => i.externalRef === c._id) ??
        typesList.items.find((i) => !i.externalRef && (i.key === key || i.labelEn.toLowerCase() === en.toLowerCase() || i.labelEs.toLowerCase() === es.toLowerCase()));
      if (existing) {
        if (existing.externalRef !== c._id) await this.items.update({ id: existing.id }, { externalRef: c._id });
        existing.externalRef = c._id;
      } else {
        let k = key;
        for (let n = 2; typesList.items.some((i) => i.key === k); n++) k = `${key}_${n}`;
        const created = await this.items.save(this.items.create({ listId: typesList.id, key: k, labelEn: en, labelEs: es, position: position++, externalRef: c._id }));
        typesList.items.push(created);
        typesAdded++;
      }
    }

    // Attribute definitions.
    const seen = new Set<string>();
    for (const m of data.metas ?? []) {
      seen.add(m._id);
      await this.attributes.save({
        sanityId: m._id,
        labelEn: loc(m.longLabel, 'en') || loc(m.shortLabel, 'en'),
        labelEs: loc(m.longLabel, 'es') || loc(m.shortLabel, 'es'),
        shortLabelEn: loc(m.shortLabel, 'en'),
        shortLabelEs: loc(m.shortLabel, 'es'),
        valueType: ['number', 'boolean', 'select', 'string'].includes(m.valueType) ? m.valueType : 'string',
        options: (Array.isArray(m.selectOptions) ? m.selectOptions : []).map((o: any) =>
          typeof o === 'string' ? { en: o, es: o } : { en: o?.en ?? '', es: o?.es ?? o?.en ?? '' },
        ),
        isMultiSelect: Boolean(m.isMultiSelect),
        unit: loc(m.unit, 'es') || loc(m.unit, 'en'),
        categoryEn: loc(m.category?.title, 'en'),
        categoryEs: loc(m.category?.title, 'es'),
        displayOrder: typeof m.displayOrder === 'number' ? m.displayOrder : 0,
        isActive: true,
      });
    }
    const all = await this.attributes.find();
    for (const a of all) if (!seen.has(a.sanityId) && a.isActive) await this.attributes.update({ sanityId: a.sanityId }, { isActive: false });

    await this.settingsRepo.save({ key: CATALOG_STAMP_KEY, value: new Date().toISOString(), updatedById: userId });
    this.catalogCheckedAt = Date.now();

    // Bedrooms, bathrooms and areas are matched to these attributes automatically when settings are read.
    const { attributeMap: map } = await this.getSettings();
    return { categories: (data.categories ?? []).length, typesAdded, attributes: seen.size, attributeMap: map };
  }

  /**
   * Copies the website's categories and attributes again when the last copy is older than maxAgeMinutes, so a
   * new attribute in Studio reaches the CRM without anyone pressing a button. Does nothing without Sanity, and a
   * failure only leaves the last copy in place.
   */
  async refreshCatalogIfStale(maxAgeMinutes: number) {
    if (!this.sanity.configured || env.NODE_ENV === 'test') return { refreshed: false };
    if (maxAgeMinutes > 0 && Date.now() - this.catalogCheckedAt < maxAgeMinutes * 60_000) return { refreshed: false };
    const stamp = await this.settingsRepo.findOne({ where: { key: CATALOG_STAMP_KEY } });
    const at = typeof stamp?.value === 'string' ? Date.parse(stamp.value) : 0;
    this.catalogCheckedAt = Date.now();
    if (maxAgeMinutes > 0 && Date.now() - at < maxAgeMinutes * 60_000) return { refreshed: false };
    try {
      await this.refreshCatalog(null);
      return { refreshed: true };
    } catch (e) {
      this.log.warn(`Catalog refresh failed: ${(e as Error).message}`);
      return { refreshed: false };
    }
  }

  /** Website attributes for the property form. mappedTo names the standard field that already holds the value. */
  async listAttributes() {
    await this.refreshCatalogIfStale(10);
    const [rows, settings] = await Promise.all([
      this.attributes.find({ where: { isActive: true }, order: { categoryEn: 'ASC', displayOrder: 'ASC', labelEn: 'ASC' } }),
      this.getSettings(),
    ]);
    const mapped = new Map(Object.entries(settings.attributeMap).filter(([, v]) => v).map(([k, v]) => [v as string, k]));
    return rows.map((r) => ({ ...r, mappedTo: mapped.get(r.sanityId) ?? null }));
  }

  async reviewAttributeRemoval(id: string) {
    return (await reviewRemoval(this.db.manager, this.sanity, await this.getSettings(), id)).review;
  }

  async deleteAttribute(id: string, revision: string, userId: string) {
    const settings = await this.getSettings();
    return this.db.transaction((tx) => removeAttribute(tx, this.sanity, settings, id, revision, userId));
  }

  /** The website's attribute groups (Details, Features...), for the form that adds an attribute. Read only. */
  async attributeCategories() {
    this.requireConfigured();
    const rows = await this.sanity.query<any[]>(
      `*[_type == "propertyMetaCategory" && !(_id in path("drafts.**"))] | order(filterGroupDisplayOrder asc){_id, title}`,
    );
    return (rows ?? []).map((c) => ({ id: c._id as string, labelEn: loc(c.title, 'en'), labelEs: loc(c.title, 'es') || loc(c.title, 'en') }));
  }

  /**
   * Adds a property attribute on the website (a propertyMeta document in Sanity) and copies the catalog again, so
   * it is at once in the property form, on the listing and in buyer criteria. It starts hidden from the website's
   * search filters: those are set in Studio. Needs the Sanity token; SANITY_WRITES only governs listings.
   */
  async createAttribute(input: NewAttribute, userId: string) {
    this.requireConfigured();
    if (!this.sanity.canWrite) {
      throw new ServiceUnavailableException({ code: 'WEBSITE_READ_ONLY', message: 'The CRM has no Sanity token, so it cannot add attributes to the website yet.' });
    }
    const labelEn = input.labelEn.trim();
    const labelEs = input.labelEs.trim();
    const same = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) === 0;
    const existing = await this.attributes.find({ where: { isActive: true } });
    const clash = existing.find((a) => [a.labelEn, a.shortLabelEn].some((x) => x && same(x, labelEn)) || [a.labelEs, a.shortLabelEs].some((x) => x && same(x, labelEs)));
    if (clash) throw new ConflictException({ code: 'ATTRIBUTE_EXISTS', message: `There is already an attribute called ${clash.labelEn || clash.labelEs}.` });

    let category: { id: string } | undefined;
    if (input.categoryId) {
      category = (await this.attributeCategories()).find((c) => c.id === input.categoryId);
      if (!category) throw new BadRequestException({ code: 'UNKNOWN_CATEGORY', message: 'That attribute group is not on the website.' });
    }
    const options = input.valueType === 'select' ? (input.options ?? []).map((o) => ({ en: o.en.trim(), es: o.es.trim() || o.en.trim() })).filter((o) => o.en) : [];
    if (input.valueType === 'select' && !options.length) {
      throw new BadRequestException({ code: 'OPTIONS_REQUIRED', message: 'A list attribute needs at least one option.' });
    }
    const unitEn = input.valueType === 'number' ? (input.unitEn ?? '').trim() : '';
    const unitEs = input.valueType === 'number' ? (input.unitEs ?? '').trim() || unitEn : '';

    const doc: SanityDoc = {
      _id: `crm-meta-${randomUUID()}`,
      _type: 'propertyMeta',
      shortLabel: { en: (input.shortLabelEn ?? '').trim() || labelEn, es: (input.shortLabelEs ?? '').trim() || labelEs },
      longLabel: { en: labelEn, es: labelEs },
      valueType: input.valueType,
      displayOrder: existing.reduce((max, a) => Math.max(max, a.displayOrder ?? 0), 0) + 1,
      showOnSearchModal: false,
      filter: { isFilterable: false },
    };
    if (category) doc.category = { _type: 'reference', _ref: category.id };
    if (input.valueType === 'select') {
      doc.selectOptions = options.map((o) => ({ _key: randomUUID().slice(0, 12), _type: 'selectOption', ...o }));
      doc.isMultiSelect = Boolean(input.isMultiSelect);
      doc.selectDisplayType = 'pill';
    }
    if (unitEn || unitEs) doc.unit = { en: unitEn, es: unitEs };

    await this.sanity.mutate([{ create: doc }]);
    await this.audit.log({ userId, action: 'website.attribute_created', summary: `${labelEn} / ${labelEs}`, after: { sanityId: doc._id, valueType: input.valueType } });
    await this.refreshCatalog(userId);
    return { sanityId: doc._id };
  }

  // ---------- test data ----------

  /**
   * Removes what QA and automated tests left behind, outside production only (audit B43): CRM listings
   * whose English title starts with "[TEST]" or whose reference starts with "E2E", and the website
   * documents the CRM made for them in the test dataset. A listing that deals or documents still point
   * to is kept and named in the answer.
   */
  async purgeTestData(userId: string) {
    if (env.SANITY_WRITES === 'on') {
      throw new ForbiddenException({ code: 'PRODUCTION', message: 'Test data can only be removed outside production.' });
    }
    const isTest = (title: unknown, code: unknown) => String(title ?? '').trim().startsWith(TEST_PREFIX) || /^E2E/i.test(String(code ?? '').trim());
    const rows = (await this.properties.find()).filter((p) => isTest(p.titleEn, p.reference) || isTest(p.titleEs, null));

    // Website side first, only documents the CRM made ("crm-" ids), so nothing someone made in Studio goes.
    let documents = 0;
    if (this.sanity.configured && this.sanity.canWrite) {
      const { docs, meta } = await this.fetchAllProperties();
      const ids = new Set<string>();
      for (const p of rows) for (const id of [p.sanityIdEn, p.sanityIdEs]) if (id?.startsWith('crm-')) ids.add(id);
      for (const d of docs) if (stripDrafts(d._id).startsWith('crm-') && isTest(d.title, d.propertyCode)) ids.add(stripDrafts(d._id));
      const existing = new Set(docs.map((d) => d._id));
      const mutations: Mutation[] = [];
      // The translation link points to the documents, so it goes first.
      for (const m of meta) if ((m.translations ?? []).some((t) => ids.has(stripDrafts(t.ref)))) mutations.push({ delete: { id: m._id } });
      for (const id of ids) {
        for (const x of [id, `drafts.${id}`]) if (existing.has(x)) {
          mutations.push({ delete: { id: x } });
          documents++;
        }
      }
      if (mutations.length) await this.sanity.mutate(mutations);
    }

    let removed = 0;
    const kept: { reference: string; reason: string }[] = [];
    for (const p of rows) {
      try {
        await this.db.transaction(async (tx) => {
          await tx.getRepository(RecordShare).delete({ objectKey: 'property', recordId: p.id });
          await tx.getRepository(PropertyPriceChange).delete({ propertyId: p.id });
          await tx.getRepository(Property).delete({ id: p.id });
        });
        removed++;
      } catch {
        kept.push({ reference: p.reference, reason: 'LINKED' });
      }
    }
    await this.audit.log({ userId, action: 'website.test_data_purged', objectKey: 'property', summary: `${removed} listings and ${documents} website documents removed${kept.length ? `; kept ${kept.map((k) => k.reference).join(', ')}` : ''}` });
    return { removed, documents, kept };
  }

  // ---------- import (website -> CRM) ----------

  private async fetchAllProperties() {
    return this.sanity.query<{ docs: SanityDoc[]; meta: { _id: string; translations: { lang: string; ref: string }[] }[] }>(`{
      "docs": *[_type == "property"],
      "meta": *[_type == "translation.metadata" && "property" in schemaTypes]{_id, "translations": translations[]{"lang": _key, "ref": value._ref}}
    }`);
  }

  /** Groups Sanity documents into listings: one entry per listing with its English and Spanish versions. */
  groupListings(docs: SanityDoc[], meta: { _id: string; translations: { lang: string; ref: string }[] }[]) {
    const byBase = new Map<string, DocPair>();
    for (const d of docs) {
      const base = stripDrafts(d._id);
      const pair = byBase.get(base) ?? { published: null, draft: null };
      if (isDraftId(d._id)) pair.draft = d;
      else pair.published = d;
      byBase.set(base, pair);
    }
    const metaOf = new Map<string, string>();
    for (const m of meta) for (const t of m.translations ?? []) if (t.ref) metaOf.set(stripDrafts(t.ref), stripDrafts(m._id));

    const groups = new Map<string, { metaId: string | null; en: string[]; es: string[] }>();
    for (const [base, pair] of byBase) {
      const doc = (pair.published ?? pair.draft)!;
      const metaId = metaOf.get(base) ?? null;
      const code = String(doc.propertyCode ?? '').trim().toUpperCase();
      const key = metaId ? `meta:${metaId}` : code ? `code:${code}` : `id:${base}`;
      const g = groups.get(key) ?? { metaId, en: [], es: [] };
      (doc.language === 'es' ? g.es : g.en).push(base);
      groups.set(key, g);
    }
    // A listing linked by translation metadata and one matched by code can be the same listing.
    for (const [key, g] of [...groups]) {
      if (!key.startsWith('code:')) continue;
      const other = [...groups.entries()].find(
        ([k, o]) => k.startsWith('meta:') && [...o.en, ...o.es].some((b) => String((byBase.get(b)!.published ?? byBase.get(b)!.draft)!.propertyCode ?? '').trim().toUpperCase() === key.slice(5)),
      );
      if (other && ((g.en.length && !other[1].en.length) || (g.es.length && !other[1].es.length))) {
        other[1].en.push(...g.en);
        other[1].es.push(...g.es);
        groups.delete(key);
      }
    }
    return { byBase, groups: [...groups.values()] };
  }

  /** One-off (and repeatable) import of every listing. Reads Sanity only. */
  async importAll(userId: string): Promise<ImportSummary> {
    this.requireConfigured();
    await this.refreshCatalog(userId);
    const { docs, meta } = await this.fetchAllProperties();
    const { byBase, groups } = this.groupListings(docs ?? [], meta ?? []);
    const ctx = await this.mapContext();
    const summary: ImportSummary = { found: groups.length, created: 0, updated: 0, unchanged: 0, problems: [] };
    const seenCodes = new Map<string, string[]>();

    for (const g of groups) {
      const newest = (bases: string[]) =>
        bases
          .map((b) => ({ base: b, pair: byBase.get(b)! }))
          .sort((a, b) => String((b.pair.published ?? b.pair.draft)!._updatedAt ?? '').localeCompare(String((a.pair.published ?? a.pair.draft)!._updatedAt ?? '')))[0];
      const en = newest(g.en);
      const es = newest(g.es);
      const ids = [...g.en, ...g.es];
      if (g.en.length > 1 || g.es.length > 1) {
        summary.problems.push({ code: null, ids, message: 'More than one document in the same language; the most recently edited one was used.' });
      }
      try {
        const result = await this.upsertFromWebsite(en ?? null, es ?? null, g.metaId, ctx, userId, 'import');
        summary[result.outcome]++;
        const list = seenCodes.get(result.reference) ?? [];
        list.push(...ids);
        seenCodes.set(result.reference, list);
        if (result.note) summary.problems.push({ code: result.reference, ids, message: result.note });
      } catch (e) {
        summary.problems.push({ code: null, ids, message: (e as Error).message });
      }
    }
    const value = { at: new Date().toISOString(), by: userId, ...summary, problems: summary.problems.length };
    await this.settingsRepo.save({ key: 'website_last_import', value, updatedById: userId });
    await this.audit.log({ userId, action: 'website.imported', summary: `Imported ${summary.found} listings`, after: value });
    return summary;
  }

  /**
   * Creates or updates the CRM property for one listing found on the website.
   * Never writes to Sanity.
   */
  private async upsertFromWebsite(
    en: { base: string; pair: DocPair } | null,
    es: { base: string; pair: DocPair } | null,
    metaId: string | null,
    ctx: MapContext,
    userId: string | null,
    source: 'import' | 'website',
  ): Promise<{ outcome: 'created' | 'updated' | 'unchanged'; reference: string; note?: string; propertyId: string }> {
    const enDoc = en ? (en.pair.published ?? en.pair.draft) : null;
    const esDoc = es ? (es.pair.published ?? es.pair.draft) : null;
    const mapped = fromSanity(enDoc, esDoc, ctx);
    const published = Boolean(en?.pair.published || es?.pair.published);
    const crmIds = [enDoc?.crmId, esDoc?.crmId].filter(Boolean) as string[];

    let existing =
      (crmIds.length ? await this.properties.findOne({ where: { id: In(crmIds) } }) : null) ??
      (en ? await this.properties.findOne({ where: { sanityIdEn: en.base } }) : null) ??
      (es ? await this.properties.findOne({ where: { sanityIdEs: es.base } }) : null);
    let note: string | undefined;
    const n = parseReference(mapped.reference);
    if (!existing && n !== null) {
      // Listings are matched by their Sanity ids, never by code alone: Studio can hand out a code that the
      // CRM already gave to a property that is not on the website yet, and the two must stay apart.
      const byCode = await this.properties.findOne({ where: { reference: mapped.reference } });
      if (byCode) note = `Code ${mapped.reference} is already used in the CRM by another property; this listing got a new code in the CRM.`;
    }
    if (n !== null) await this.propertiesService.reserveReference(n);

    const link = {
      sanityIdEn: en?.base ?? existing?.sanityIdEn ?? null,
      sanityIdEs: es?.base ?? existing?.sanityIdEs ?? null,
      sanityTranslationId: metaId ?? existing?.sanityTranslationId ?? null,
      sanityRevEn: enDoc?._rev ?? null,
      sanityRevEs: esDoc?._rev ?? null,
      websiteState: (published ? 'published' : 'draft') as Property['websiteState'],
      websitePendingReview: Boolean((en?.pair.published && en.pair.draft) || (es?.pair.published && es.pair.draft)),
      syncStatus: 'synced' as const,
      syncError: null,
      lastSyncedAt: new Date(),
    };

    if (!existing) {
      const reference = n !== null && !note ? mapped.reference : await this.propertiesService.nextReference();
      if (n === null) note = `The listing had no valid code (“${mapped.reference || 'empty'}”); it got ${reference} in the CRM.`;
      const status = published ? mapped.status : 'draft';
      const created = await this.db.transaction(async (tx) => {
        const row = await tx.getRepository(Property).save(
          tx.getRepository(Property).create({ ...mapped, ...link, reference, status, statusChangedAt: new Date(), responsibleUserId: userId, createdById: userId, custom: {} }),
        );
        if (row.price !== null) await tx.getRepository(PropertyPriceChange).insert({ propertyId: row.id, oldPrice: null, newPrice: row.price, changedById: userId, source });
        return row;
      });
      await this.audit.log({ userId, action: source === 'import' ? 'property.imported' : 'property.created_in_studio', objectKey: 'property', recordId: created.id, summary: created.reference, after: { reference: created.reference, sanityIdEn: link.sanityIdEn, sanityIdEs: link.sanityIdEs } });
      return { outcome: 'created', reference: created.reference, note, propertyId: created.id };
    }

    const before = { ...existing };
    const incoming: Partial<Property> = {};
    for (const k of WEBSITE_FIELD_KEYS) {
      if (k === 'reference') continue; // the CRM's code wins
      (incoming as any)[k] = mapped[k];
    }
    // A listing without a Plot mapping cannot overwrite the CRM-only measurement.
    if (!ctx.attributeMap.plotArea) delete incoming.plotArea;
    // Keep the CRM status when the website cannot express it (draft, pending, withdrawn).
    if (!published || WEBSITE_PLACEMENT[existing.status]?.mode !== 'publish') delete incoming.status;
    // Keep the Spanish or English text when the other language document is missing.
    if (!enDoc) for (const k of ['titleEn', 'descriptionEn'] as const) delete incoming[k];
    if (!esDoc) for (const k of ['titleEs', 'descriptionEs'] as const) delete incoming[k];
    // The CRM fills an empty language with the other one when it writes; don't import that copy back.
    for (const [mine, other] of [['titleEs', 'titleEn'], ['descriptionEs', 'descriptionEn'], ['titleEn', 'titleEs'], ['descriptionEn', 'descriptionEs']] as const) {
      if (!existing[mine] && existing[other] && incoming[mine] === existing[other]) delete incoming[mine];
    }
    if (incoming.media) incoming.media = keepLocalFiles(existing.media, incoming.media);

    Object.assign(existing, incoming, link);
    if (incoming.status && incoming.status !== before.status) existing.statusChangedAt = new Date();
    const changes = diff(before, existing);
    const contentChanged = Object.keys(changes.after).some((k) => WEBSITE_FIELD_KEYS.includes(k as keyof WebsiteFields));
    await this.db.transaction(async (tx) => {
      await tx.getRepository(Property).save(existing!);
      if (before.price !== existing!.price) {
        await tx.getRepository(PropertyPriceChange).insert({ propertyId: existing!.id, oldPrice: before.price, newPrice: existing!.price, changedById: userId, source });
      }
    });
    if (contentChanged) {
      await this.audit.log({
        userId,
        action: source === 'import' ? 'property.import_updated' : 'property.website_changed',
        objectKey: 'property',
        recordId: existing.id,
        summary: existing.reference,
        before: pick(changes.before, WEBSITE_FIELD_KEYS),
        after: pick(changes.after, WEBSITE_FIELD_KEYS),
      });
    }
    return { outcome: contentChanged ? 'updated' : 'unchanged', reference: existing.reference, note, propertyId: existing.id };
  }

  // ---------- Studio changes (website -> CRM) ----------

  /** Called for every change notice from Sanity (listener or webhook). */
  async handleChange(documentId: string) {
    if (!this.sanity.configured) return { ignored: 'not_configured' };
    const settings = await this.getSettings();
    const base = stripDrafts(documentId);
    // Draft edits in Studio stay drafts until someone publishes them.
    if (isDraftId(documentId)) {
      const p = await this.properties.findOne({ where: [{ sanityIdEn: base }, { sanityIdEs: base }] });
      if (p && p.websiteState === 'published' && !p.websitePendingReview) {
        await this.properties.update({ id: p.id }, { websitePendingReview: true });
      }
      return { ignored: 'draft' };
    }
    const meta = await this.sanity.query<{ _id: string; translations: { lang: string; ref: string }[] }[]>(
      `*[_type == "translation.metadata" && references($id)]{_id, "translations": translations[]{"lang": _key, "ref": value._ref}}`,
      { id: base },
    );
    const ids = new Set<string>([base]);
    for (const m of meta ?? []) for (const t of m.translations ?? []) if (t.ref) ids.add(stripDrafts(t.ref));
    // Siblings are found through the translation link, or by the same code when there is no link.
    const docs = await this.sanity.query<SanityDoc[]>(
      `*[_type == "property" && (_id in $ids || (defined(propertyCode) && propertyCode == *[_id == $id][0].propertyCode))]`,
      { ids: [...ids].flatMap((i) => [i, `drafts.${i}`]), id: base },
    );

    const existing = await this.properties.findOne({ where: [{ sanityIdEn: base }, { sanityIdEs: base }] });
    const { byBase, groups } = this.groupListings(docs, meta);
    const group = groups.find((g) => [...g.en, ...g.es].includes(base));
    if (!group) {
      // Both the published document and its draft are gone: the listing was deleted in Studio.
      if (existing) {
        const lang = existing.sanityIdEn === base ? 'En' : 'Es';
        await this.properties.update({ id: existing.id }, { [`sanityId${lang}`]: null, [`sanityRev${lang}`]: null, ...(existing.sanityIdEn && existing.sanityIdEs ? {} : { websiteState: 'none' }) });
        await this.audit.log({ userId: null, action: 'property.website_deleted', objectKey: 'property', recordId: existing.id, summary: `${existing.reference} (${lang.toUpperCase()}) deleted in Studio` });
      }
      return { deleted: true };
    }
    if (!settings.acceptStudioChanges && existing) return { ignored: 'studio_changes_off' };
    const pick1 = (bases: string[]) => (bases.length ? { base: bases[0], pair: byBase.get(bases[0])! } : null);
    const result = await this.upsertFromWebsite(pick1(group.en), pick1(group.es), group.metaId, await this.mapContext(), null, 'website');
    return { outcome: result.outcome, propertyId: result.propertyId };
  }

  /** Checks a Sanity webhook signature header: "t=<timestamp>,v1=<base64url HMAC-SHA256 of `${t}.${body}`>". */
  verifyWebhook(rawBody: Buffer | undefined, header: string | undefined): boolean {
    if (!env.SANITY_WEBHOOK_SECRET || !rawBody || !header) return false;
    const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=') as [string, string]));
    const t = Number(parts.t);
    if (!t || !parts.v1) return false;
    const ageMs = Math.abs(Date.now() - (t > 1e12 ? t : t * 1000));
    if (ageMs > 5 * 60_000) return false;
    const expected = createHmac('sha256', env.SANITY_WEBHOOK_SECRET).update(`${parts.t}.${rawBody.toString('utf8')}`).digest('base64url');
    const a = Buffer.from(expected);
    const b = Buffer.from(parts.v1.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'));
    return a.length === b.length && timingSafeEqual(a, b);
  }

  // ---------- CRM -> website ----------

  /**
   * Sends a saved change to the website and waits for it. On a serverless host the work stops once the answer
   * is sent, so a send left running in the background never happens (audit B36). Never throws: a failure is
   * kept on the listing for the app to show.
   */
  async sendAfterSave(propertyId: string, mode: PushMode, userId: string | null) {
    await this.schedule(propertyId, mode, userId);
  }

  /** A manual send from the Web card: the outcome is kept on the listing and shown there, never a raw error page. */
  async pushQuietly(propertyId: string, mode: PushMode, userId: string | null) {
    try {
      await this.push(propertyId, mode, userId);
    } catch (e) {
      this.log.warn(`Push ${propertyId} failed: ${(e as Error).message}`);
    }
  }

  /** Changes saved by a role that cannot send them: the listing shows that the website is behind. */
  async markUnsent(propertyId: string) {
    await this.properties.update({ id: propertyId, syncStatus: Not('blocked' as const) }, { syncStatus: 'unsent', syncError: 'UNSENT_ROLE' });
  }

  /** Runs pushes for one property one after another, never in parallel. */
  schedule(propertyId: string, mode: PushMode, userId: string | null): Promise<void> {
    const prev = this.queue.get(propertyId) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(() => this.push(propertyId, mode, userId))
      .then(() => undefined)
      .catch((e) => this.log.warn(`Push ${propertyId} failed: ${(e as Error).message}`));
    this.queue.set(propertyId, next);
    void next.finally(() => {
      if (this.queue.get(propertyId) === next) this.queue.delete(propertyId);
    });
    return next;
  }

  /** Waits for every scheduled push (used by tests and on shutdown). */
  async drain() {
    while (this.queue.size) await Promise.all([...this.queue.values()]);
  }

  /** Why this server will not write the listing to the website, or null when it will. */
  private writeAllowed(p: Property): SyncProblem | null {
    if (env.SANITY_WRITES === 'off') return 'WRITES_OFF';
    if (!this.sanity.canWrite) return 'READ_ONLY';
    if (env.SANITY_WRITES === 'test-only') {
      const crmDocs = [p.sanityIdEn, p.sanityIdEs].every((id) => !id || id.startsWith('crm-'));
      if (!p.titleEn.startsWith(TEST_PREFIX) || !crmDocs) return 'TEST_ONLY';
    }
    return null;
  }

  /**
   * Writes a property to Sanity.
   *  live:   the change goes live (or the listing is unpublished, for draft and withdrawn statuses)
   *  review: the change is saved as a Sanity draft for a manager to publish; the live version stays
   */
  async push(propertyId: string, mode: PushMode, userId: string | null) {
    if (!this.sanity.configured) return { skipped: 'not_configured' };
    const p = await this.properties.findOneOrFail({ where: { id: propertyId } });
    const blocked = this.writeAllowed(p);
    if (blocked) {
      // Not a fault: this server is set not to write this listing. Shown as a neutral note, not an error (audit B41).
      await this.properties.update({ id: p.id }, { syncStatus: 'blocked', syncError: blocked });
      return { skipped: 'blocked', message: blocked };
    }
    await this.properties.update({ id: p.id }, { syncStatus: 'pending' });
    try {
      return await this.pushNow(p, mode, userId);
    } catch (e) {
      const raw = String((e as any)?.response?.message ?? (e as Error).message);
      const code = (e as any)?.response?.code;
      // A code the app can explain, never a server path (audit B38).
      const problem = code === 'PHOTO_MISSING' ? `PHOTO_MISSING:${(e as any).response.fileName ?? ''}` : `REJECTED:${raw.replace(/\/(tmp|var|home|usr)\/\S*/g, '').slice(0, 300)}`;
      await this.properties.update({ id: p.id }, { syncStatus: 'error', syncError: problem.slice(0, 500) });
      await this.audit.log({ userId, action: 'property.website_error', objectKey: 'property', recordId: p.id, summary: `${p.reference}: ${raw}` });
      throw e;
    }
  }

  private async pushNow(p: Property, mode: PushMode, userId: string | null) {
    const placement = WEBSITE_PLACEMENT[p.status] ?? { mode: 'draft' };
    const media = await this.uploadPendingImages(p);
    if (media !== p.media) p.media = media;

    const ids = {
      en: p.sanityIdEn ?? `crm-${p.id}-en`,
      es: p.sanityIdEs ?? `crm-${p.id}-es`,
    };
    const current = await this.sanity.query<SanityDoc[]>(`*[_id in $ids]`, {
      ids: [ids.en, `drafts.${ids.en}`, ids.es, `drafts.${ids.es}`],
    });
    const find = (id: string) => current.find((d) => d._id === id) ?? null;
    const ctx = await this.mapContext();
    const now = new Date();
    const mutations: Mutation[] = [];
    let anyPublished = false;
    let anyDraft = false;

    for (const lang of ['en', 'es'] as const) {
      const id = ids[lang];
      const published = find(id);
      const draft = find(`drafts.${id}`);
      const base = draft ?? published;
      const { set, unset } = toSanity(p, lang, ctx, base, now);
      const doc = { ...clean(base), ...set, _type: 'property' } as Record<string, any> & { _type: string };
      for (const k of unset) delete doc[k];

      const goLive = mode === 'live' && placement.mode === 'publish';
      const takeDown = mode === 'live' && placement.mode !== 'publish';
      if (goLive) {
        // Same as Studio's Publish: the draft (with any Studio edits) plus the CRM fields becomes the live version.
        mutations.push({ createOrReplace: { ...doc, _id: id } });
        if (draft) mutations.push({ delete: { id: `drafts.${id}` } });
        anyPublished = true;
      } else if (takeDown) {
        mutations.push({ createOrReplace: { ...doc, _id: `drafts.${id}` } });
        if (published) mutations.push({ delete: { id } });
        anyDraft = true;
      } else {
        mutations.push({ createOrReplace: { ...doc, _id: `drafts.${id}` } });
        anyDraft = true;
        if (published) anyPublished = true;
      }
    }

    // Link the two languages the way the website's translation plugin does.
    const translationId = p.sanityTranslationId ?? `crm-${p.id}-translations`;
    if (!p.sanityTranslationId) {
      mutations.push({
        createIfNotExists: {
          _id: translationId,
          _type: 'translation.metadata',
          schemaTypes: ['property'],
          translations: (['en', 'es'] as const).map((lang) => ({
            _key: lang,
            _type: 'internationalizedArrayReferenceValue',
            value: { _type: 'reference', _ref: ids[lang], _weak: true, _strengthenOnPublish: { type: 'property' } },
          })),
        },
      });
    }

    const result = await this.sanity.mutate(mutations);
    const rev = (id: string) => result.documents.find((d) => d._id === id || d._id === `drafts.${id}`)?._rev ?? null;
    const websiteState: Property['websiteState'] = anyPublished ? 'published' : anyDraft ? 'draft' : 'none';
    const pendingReview = mode === 'review' || (placement.mode === 'draft' && anyPublished);
    await this.properties.update(
      { id: p.id },
      {
        media: p.media,
        sanityIdEn: ids.en,
        sanityIdEs: ids.es,
        sanityTranslationId: translationId,
        sanityRevEn: rev(ids.en),
        sanityRevEs: rev(ids.es),
        websiteState,
        websitePendingReview: pendingReview,
        syncStatus: 'synced',
        syncError: null,
        lastSyncedAt: now,
      },
    );
    const action =
      mode === 'review' || placement.mode === 'draft' && !anyPublished
        ? 'property.website_draft_saved'
        : placement.mode === 'publish'
          ? 'property.website_published'
          : 'property.website_unpublished';
    await this.audit.log({ userId, action, objectKey: 'property', recordId: p.id, summary: p.reference, after: { websiteState, pendingReview, transactionId: result.transactionId } });
    void this.revalidateWebsite(p.reference);
    return { websiteState, pendingReview, transactionId: result.transactionId };
  }

  /** Sends photos uploaded to the CRM to Sanity, once each. */
  private async uploadPendingImages(p: Property): Promise<PropertyMedia> {
    const pending = allImages(p.media).filter((i) => i.fileId && !i.assetId);
    if (!pending.length) return p.media;
    const media: PropertyMedia = JSON.parse(JSON.stringify(p.media));
    const assetFor = new Map<string, string>();
    for (const img of pending) {
      const file = await this.files.findOne({ where: { id: img.fileId! } });
      if (!file) throw new BadRequestException({ code: 'PHOTO_MISSING', fileName: '', message: 'A photo is missing; upload it again.' });
      let assetId = file.sanityAssetId;
      if (!assetId) {
        const data = await this.store.read(file.path).catch(() => {
          throw new BadRequestException({ code: 'PHOTO_MISSING', fileName: file.fileName, message: `The photo ${file.fileName} is no longer stored; upload it again.` });
        });
        assetId = (await this.sanity.uploadImage(data, file.fileName, file.mimeType))._id;
        await this.files.update({ id: file.id }, { sanityAssetId: assetId });
      }
      assetFor.set(file.id, assetId);
    }
    for (const img of allImages(media)) {
      if (img.fileId && !img.assetId && assetFor.has(img.fileId)) (img as MediaImage).assetId = assetFor.get(img.fileId)!;
    }
    return media;
  }

  /**
   * Asks the website to refresh its pages now instead of waiting for its cache to expire. The website's
   * /api/revalidate expects a Sanity-signed webhook, so the CRM signs the call the same way with the
   * website's SANITY_REVALIDATE_SECRET (set here as WEBSITE_REVALIDATE_SECRET).
   */
  private async revalidateWebsite(reference: string) {
    const secret = process.env.WEBSITE_REVALIDATE_SECRET;
    if (!secret || env.NODE_ENV === 'test') return;
    try {
      const body = JSON.stringify({ _type: 'property', propertyCode: reference });
      await fetch(`${env.WEBSITE_URL}/api/revalidate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'sanity-webhook-signature': signWebhook(body, secret) },
        body,
      });
    } catch (e) {
      this.log.warn(`Website refresh failed: ${(e as Error).message}`);
    }
  }
}

const loc = (v: any, lang: 'en' | 'es'): string => {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.find((x) => x?._key === lang)?.value ?? '';
  return typeof v[lang] === 'string' ? v[lang] : '';
};

const clean = (doc: SanityDoc | null): Record<string, any> => {
  if (!doc) return {};
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _rev, _createdAt, _updatedAt, _id, ...rest } = doc;
  return rest;
};

const pick = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));

/** Photos uploaded in the CRM and not yet sent stay when the website's version comes in. */
function keepLocalFiles(current: PropertyMedia, incoming: PropertyMedia): PropertyMedia {
  const out: PropertyMedia = JSON.parse(JSON.stringify(incoming));
  // Keep the link to the original upload for photos that already reached Sanity.
  const fileByAsset = new Map(allImages(current).filter((i) => i.fileId && i.assetId).map((i) => [i.assetId, i.fileId]));
  for (const img of allImages(out)) if (img.assetId && !img.fileId && fileByAsset.has(img.assetId)) img.fileId = fileByAsset.get(img.assetId);
  const local = allImages(current).filter((i) => i.fileId && !i.assetId);
  if (!local.length) return out;
  if (current.cover?.fileId && !current.cover.assetId) out.cover = current.cover;
  for (const g of current.groups) {
    const localItems = g.items.filter((it) => it.kind === 'image' && it.fileId && !it.assetId);
    if (!localItems.length) continue;
    const target = out.groups.find((x) => x.key === g.key);
    if (target) target.items.push(...localItems);
    else out.groups.push({ ...g, items: localItems });
  }
  return out;
}

/** A "sanity-webhook-signature" header value, in the format Sanity and @sanity/webhook use. */
export function signWebhook(body: string, secret: string, timestamp = Date.now()): string {
  const v1 = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('base64url');
  return `t=${timestamp},v1=${v1}`;
}
