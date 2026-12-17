import {
  MAPPED_CHARACTERISTICS,
  MappedCharacteristic,
  MediaGroup,
  MediaImage,
  MediaItem,
  PropertyAttributeValue,
  PropertyMedia,
  STAGE_FOR_WEBSITE_STATUS,
  WEBSITE_PLACEMENT,
  WebsiteStatus,
} from '@realvilla/shared';
import type { Property } from '../../entities';
import { blocksToText, mergeImages, ptKey, type PtNode } from './portable-text';
import type { SanityDoc } from './sanity.client';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const stripDrafts = (id: string | null | undefined) => (id ?? '').replace(/^drafts\./, '');
export const isDraftId = (id: string) => id.startsWith('drafts.');

export interface MapContext {
  /** Sanity category id -> CRM property type key */
  typeByCategory: Map<string, string>;
  /** CRM property type key -> Sanity category id */
  categoryByType: Map<string, string>;
  /** Municipality name as on the website -> CRM list key, and back */
  municipalityKeyByName: Map<string, string>;
  municipalityNameByKey: Map<string, string>;
  attributeMap: Partial<Record<MappedCharacteristic, string | null>>;
}

/** The CRM fields the website owns or shares. */
export type WebsiteFields = Pick<
  Property,
  | 'reference'
  | 'status'
  | 'titleEn'
  | 'titleEs'
  | 'descriptionEn'
  | 'descriptionEs'
  | 'price'
  | 'propertyType'
  | 'complexName'
  | 'streetAddress'
  | 'municipality'
  | 'postalCode'
  | 'latitude'
  | 'longitude'
  | 'bedrooms'
  | 'bathrooms'
  | 'builtArea'
  | 'usableArea'
  | 'plotArea'
  | 'attributes'
  | 'media'
>;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

const imageFromSanity = (img: any, captionEn?: string | null, captionEs?: string | null): MediaImage | null => {
  const ref = img?.asset?._ref;
  if (!ref) return null;
  return {
    // The cover image has no _key in Sanity; derive one from the asset so re-imports compare equal.
    key: img._key ?? `a${ref.replace(/^image-/, '').slice(0, 11)}`,
    assetId: ref,
    captionEn: captionEn ?? null,
    captionEs: captionEs ?? null,
    hotspot: img.hotspot ? { x: img.hotspot.x, y: img.hotspot.y, width: img.hotspot.width, height: img.hotspot.height } : null,
  };
};

function itemFromSanity(en: any, es: any): MediaItem | null {
  switch (en?._type) {
    case 'image': {
      const img = imageFromSanity(en, str(en.caption), str(es?.caption));
      return img ? { kind: 'image', ...img } : null;
    }
    case 'videoItem':
      return en.url ? { kind: 'youtube', key: en._key ?? ptKey(), url: en.url, thumbnail: imageFromSanity(en.thumbnail) } : null;
    case 'nativeVideoItem': {
      const ref = en.videoFile?.asset?._ref;
      return ref
        ? { kind: 'video', key: en._key ?? ptKey(), fileAssetId: ref, thumbnail: imageFromSanity(en.thumbnail), captionEn: str(en.caption), captionEs: str(es?.caption) }
        : null;
    }
    default:
      return null;
  }
}

export function mediaFromSanity(en: SanityDoc | null, es: SanityDoc | null): PropertyMedia {
  const primary = en ?? es;
  const groupsEn: any[] = Array.isArray(primary?.gallery) ? primary!.gallery : [];
  const groupsEs: any[] = Array.isArray((en ? es : null)?.gallery) ? es!.gallery : [];
  const groups: MediaGroup[] = groupsEn.map((g, i) => {
    const gEs = groupsEs.find((x) => x?._key && x._key === g._key) ?? groupsEs[i];
    const itemsEs: any[] = Array.isArray(gEs?.items) ? gEs.items : [];
    const items = (Array.isArray(g.items) ? g.items : [])
      .map((it: any, j: number) => itemFromSanity(it, itemsEs.find((x) => x?._key && x._key === it._key) ?? itemsEs[j]))
      .filter(Boolean) as MediaItem[];
    return {
      key: g._key ?? ptKey(),
      titleEn: str(en ? g.title : null) ?? str(gEs?.title) ?? '',
      titleEs: str(en ? gEs?.title : g.title) ?? '',
      type: g.mediaType === 'virtualTour' ? 'virtualTour' : 'regular',
      floorfyUrl: str(g.floorfyUrl),
      thumbnail: imageFromSanity(g.thumbnail),
      items,
    };
  });
  return { cover: imageFromSanity(primary?.image), groups };
}

export function attributesFromSanity(en: SanityDoc | null, es: SanityDoc | null): PropertyAttributeValue[] {
  const primary = en ?? es;
  const metaEs: any[] = Array.isArray((en ? es : null)?.meta) ? es!.meta : [];
  const out: PropertyAttributeValue[] = [];
  for (const m of Array.isArray(primary?.meta) ? primary!.meta : []) {
    const metaId = stripDrafts(m?.metaKey?._ref);
    if (!metaId || out.some((o) => o.metaId === metaId)) continue;
    const mEs = metaEs.find((x) => stripDrafts(x?.metaKey?._ref) === metaId);
    const stringValue = str(m.stringValue);
    const stringEs = str(mEs?.stringValue);
    out.push({
      metaId,
      number: num(m.numberValue),
      string: stringValue,
      stringEs: stringEs && stringEs !== stringValue ? stringEs : null,
      boolean: typeof m.booleanValue === 'boolean' ? m.booleanValue : null,
      select: str(m.selectValue),
      selectArray: Array.isArray(m.selectArrayValue) ? m.selectArrayValue.filter((x: unknown) => typeof x === 'string') : null,
    });
  }
  return out;
}

/** Merges the English and Spanish Sanity documents of one listing into CRM fields. */
export function fromSanity(en: SanityDoc | null, es: SanityDoc | null, ctx: MapContext): WebsiteFields {
  const primary = (en ?? es)!;
  const loc = primary.location ?? {};
  const attributes = attributesFromSanity(en, es);
  const fromMeta = (field: MappedCharacteristic) => {
    const id = ctx.attributeMap[field];
    return id ? (attributes.find((a) => a.metaId === id)?.number ?? null) : null;
  };
  const legacyArea = typeof primary.sqft === 'string' ? Number(primary.sqft.replace(/[^\d.]/g, '')) || null : num(primary.sqft);
  return {
    reference: String(primary.propertyCode ?? '').trim().toUpperCase(),
    status: STAGE_FOR_WEBSITE_STATUS[primary.status as WebsiteStatus] ?? 'available',
    titleEn: str(en?.title) ?? '',
    titleEs: str(es?.title) ?? '',
    descriptionEn: blocksToText(en?.description),
    descriptionEs: blocksToText(es?.description),
    price: num(primary.price),
    propertyType: ctx.typeByCategory.get(stripDrafts(primary.category?._ref)) ?? null,
    complexName: str(loc.complexName),
    streetAddress: str(loc.streetAddress),
    municipality: loc.municipality ? (ctx.municipalityKeyByName.get(loc.municipality) ?? null) : null,
    postalCode: str(loc.postalCode),
    latitude: num(loc.coordinates?.lat),
    longitude: num(loc.coordinates?.lng),
    bedrooms: fromMeta('bedrooms') ?? num(primary.beds),
    bathrooms: fromMeta('bathrooms') ?? num(primary.baths),
    builtArea: fromMeta('builtArea') ?? legacyArea,
    usableArea: fromMeta('usableArea'),
    plotArea: fromMeta('plotArea'),
    attributes,
    media: mediaFromSanity(en, es),
  };
}

// ---------------- CRM -> Sanity ----------------

const imageToSanity = (img: MediaImage | null | undefined, lang: 'en' | 'es', withCaption = false) => {
  if (!img?.assetId) return null;
  const out: any = { _type: 'image', asset: { _type: 'reference', _ref: img.assetId } };
  if (img.hotspot) out.hotspot = { _type: 'sanity.imageHotspot', ...img.hotspot };
  if (withCaption) {
    const caption = (lang === 'es' ? img.captionEs || img.captionEn : img.captionEn || img.captionEs) ?? '';
    if (caption) out.caption = caption;
  }
  return out;
};

function itemToSanity(it: MediaItem, lang: 'en' | 'es'): any | null {
  if (it.kind === 'image') {
    const img = imageToSanity(it, lang, true);
    return img ? { _key: it.key, ...img } : null;
  }
  if (it.kind === 'youtube') {
    const out: any = { _key: it.key, _type: 'videoItem', url: it.url };
    const thumb = imageToSanity(it.thumbnail, lang);
    if (thumb) out.thumbnail = thumb;
    return out;
  }
  const out: any = { _key: it.key, _type: 'nativeVideoItem', videoFile: { _type: 'file', asset: { _type: 'reference', _ref: it.fileAssetId } } };
  const thumb = imageToSanity(it.thumbnail, lang);
  if (thumb) out.thumbnail = thumb;
  const caption = lang === 'es' ? it.captionEs || it.captionEn : it.captionEn || it.captionEs;
  if (caption) out.caption = caption;
  return out;
}

export function galleryToSanity(media: PropertyMedia, lang: 'en' | 'es') {
  return media.groups.map((g) => {
    const out: any = {
      _key: g.key,
      _type: 'galleryGroup',
      title: (lang === 'es' ? g.titleEs || g.titleEn : g.titleEn || g.titleEs) || (lang === 'es' ? 'Fotos' : 'Photos'),
      mediaType: g.type,
    };
    if (g.type === 'virtualTour') {
      if (g.floorfyUrl) out.floorfyUrl = g.floorfyUrl;
      const thumb = imageToSanity(g.thumbnail, lang);
      if (thumb) out.thumbnail = thumb;
    } else {
      out.items = g.items.map((it) => itemToSanity(it, lang)).filter(Boolean);
    }
    return out;
  });
}

export function metaToSanity(p: Pick<Property, 'attributes' | MappedCharacteristic>, lang: 'en' | 'es', ctx: MapContext, current?: any[]) {
  const values = new Map(p.attributes.map((a) => [a.metaId, { ...a }]));
  // The CRM's standard number fields win over the attribute values they map to.
  for (const field of MAPPED_CHARACTERISTICS) {
    const metaId = ctx.attributeMap[field];
    if (!metaId) continue;
    const v = p[field];
    if (v === null || v === undefined) values.delete(metaId);
    else values.set(metaId, { ...(values.get(metaId) ?? { metaId }), number: v });
  }
  const currentRow = (metaId: string) => (current ?? []).find((m) => stripDrafts(m?.metaKey?._ref) === metaId);
  const out: any[] = [];
  for (const a of values.values()) {
    const cur = currentRow(a.metaId);
    const row: any = { _key: cur?._key ?? ptKey(), _type: cur?._type ?? 'object', metaKey: { _type: 'reference', _ref: a.metaId } };
    if (a.number !== null && a.number !== undefined) row.numberValue = a.number;
    const s = lang === 'es' ? (a.stringEs ?? a.string) : a.string;
    if (s) row.stringValue = s;
    if (a.boolean !== null && a.boolean !== undefined) row.booleanValue = a.boolean;
    if (a.select) row.selectValue = a.select;
    if (a.selectArray?.length) row.selectArrayValue = a.selectArray;
    if (Object.keys(row).length > 3) out.push(row);
  }
  // Keep the order the listing already had in Studio.
  const order = (current ?? []).map((m) => stripDrafts(m?.metaKey?._ref));
  out.sort((a, b) => {
    const ia = order.indexOf(a.metaKey._ref);
    const ib = order.indexOf(b.metaKey._ref);
    return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib);
  });
  return out;
}

/**
 * The CRM-owned fields of one language document, as a Sanity patch.
 * Fields the CRM does not own (SEO, anything else added in Studio) are never touched.
 */
export function toSanity(p: Property, lang: 'en' | 'es', ctx: MapContext, current: SanityDoc | null, syncedAt: Date) {
  const set: Record<string, any> = {
    language: lang,
    propertyCode: p.reference,
    title: (lang === 'es' ? p.titleEs || p.titleEn : p.titleEn || p.titleEs) || p.reference,
    crmId: p.id,
    crmSyncedAt: syncedAt.toISOString(),
  };
  const unset: string[] = [];

  const description = lang === 'es' ? p.descriptionEs || p.descriptionEn : p.descriptionEn || p.descriptionEs;
  set.description = mergeImages(description, current?.description);

  if (p.price === null) unset.push('price');
  else set.price = p.price;

  const placement = WEBSITE_PLACEMENT[p.status];
  if (placement?.mode === 'publish') set.status = placement.status;
  else if (!current?.status) set.status = 'for-sale';

  const location: any = { _type: 'propertyLocation' };
  if (p.complexName) location.complexName = p.complexName;
  if (p.streetAddress) location.streetAddress = p.streetAddress;
  const municipality = p.municipality ? ctx.municipalityNameByKey.get(p.municipality) : null;
  if (municipality) location.municipality = municipality;
  if (p.postalCode) location.postalCode = p.postalCode;
  if (p.latitude !== null && p.longitude !== null) location.coordinates = { _type: 'geopoint', lat: p.latitude, lng: p.longitude };
  set.location = location;

  const category = p.propertyType ? ctx.categoryByType.get(p.propertyType) : undefined;
  if (category) set.category = { _type: 'reference', _ref: category };
  else unset.push('category');

  const cover = imageToSanity(p.media.cover, lang);
  if (cover) set.image = cover;
  else unset.push('image');
  set.gallery = galleryToSanity(p.media, lang);
  set.meta = metaToSanity(p, lang, ctx, current?.meta);
  return { set, unset };
}
