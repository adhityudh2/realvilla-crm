/**
 * Property helpers shared by the server and the app: reference codes, website status
 * mapping, and the shapes of the structured property fields (attributes and media).
 */

/** Reference codes are "RV" plus at least 4 digits, issued by the CRM and never reused. */
export const REFERENCE_PATTERN = /^RV\d{4,}$/;

export const formatReference = (n: number): string => `RV${String(n).padStart(4, '0')}`;

export const parseReference = (code: string | null | undefined): number | null => {
  const m = /^RV(\d{4,})$/.exec((code ?? '').trim().toUpperCase());
  return m ? Number(m[1]) : null;
};

/** The three statuses the website knows. */
export type WebsiteStatus = 'for-sale' | 'reserved' | 'sold';

/**
 * How each CRM property status shows on the website.
 *  - publish: the listing is live with this website status
 *  - draft:   saved as a draft in Sanity, not visible
 *  - hidden:  unpublished (the draft is kept so nothing is lost)
 */
export type WebsitePlacement = { mode: 'publish'; status: WebsiteStatus } | { mode: 'draft' } | { mode: 'hidden' };

export const WEBSITE_PLACEMENT: Record<string, WebsitePlacement> = {
  draft: { mode: 'draft' },
  pending_approval: { mode: 'draft' },
  available: { mode: 'publish', status: 'for-sale' },
  reserved: { mode: 'publish', status: 'reserved' },
  sold: { mode: 'publish', status: 'sold' },
  withdrawn: { mode: 'hidden' },
};

/** CRM stage for a website status, used when a listing comes from Studio. */
export const STAGE_FOR_WEBSITE_STATUS: Record<WebsiteStatus, string> = {
  'for-sale': 'available',
  reserved: 'reserved',
  sold: 'sold',
};

export type WebsiteState = 'none' | 'draft' | 'published';
/**
 * never: not sent yet. pending: sending now. synced: the website has the latest. error: the website refused it.
 * blocked: this server does not write this listing to the website (switched off, read-only, or a test server
 * that only writes [TEST] listings); not a fault. unsent: someone saved changes their role cannot send, so a
 * person who publishes has to send them.
 */
export type SyncStatus = 'never' | 'pending' | 'synced' | 'error' | 'blocked' | 'unsent';

/**
 * Why a website send did not happen, stored in syncError so the app can say it in the user's language.
 * Free text (from the website) can follow after a colon.
 */
export const SYNC_PROBLEMS = ['WRITES_OFF', 'READ_ONLY', 'TEST_ONLY', 'PHOTO_MISSING', 'REJECTED', 'UNSENT_ROLE'] as const;
export type SyncProblem = (typeof SYNC_PROBLEMS)[number];

/** One value of a website attribute (Sanity "propertyMeta"). Values are shared by both languages. */
export interface PropertyAttributeValue {
  /** Sanity id of the attribute definition, without a "drafts." prefix. */
  metaId: string;
  number?: number | null;
  string?: string | null;
  /** Spanish text, only when the Spanish listing uses a different text. */
  stringEs?: string | null;
  boolean?: boolean | null;
  select?: string | null;
  selectArray?: string[] | null;
}

/** An image: a Sanity asset already on the website, or a file uploaded to the CRM and not yet sent. */
export interface MediaImage {
  key: string;
  /** Sanity image asset id, e.g. "image-abc123-1200x800-jpg". */
  assetId?: string | null;
  /** CRM upload id, until the image has been sent to Sanity. */
  fileId?: string | null;
  captionEn?: string | null;
  captionEs?: string | null;
  hotspot?: { x: number; y: number; width: number; height: number } | null;
}

export type MediaItem =
  | ({ kind: 'image' } & MediaImage)
  | { kind: 'youtube'; key: string; url: string; thumbnail?: MediaImage | null }
  | {
      kind: 'video';
      key: string;
      /** Sanity file asset id of an uploaded video. */
      fileAssetId: string;
      thumbnail?: MediaImage | null;
      captionEn?: string | null;
      captionEs?: string | null;
    };

export interface MediaGroup {
  key: string;
  titleEn: string;
  titleEs: string;
  type: 'regular' | 'virtualTour';
  floorfyUrl?: string | null;
  thumbnail?: MediaImage | null;
  items: MediaItem[];
}

export interface PropertyMedia {
  cover: MediaImage | null;
  groups: MediaGroup[];
}

export const emptyMedia = (): PropertyMedia => ({ cover: null, groups: [] });

/** Public URL of a Sanity image asset, resized. */
export const sanityImageUrl = (projectId: string, dataset: string, assetId: string, width = 800): string | null => {
  const m = /^image-([a-zA-Z0-9]+)-(\d+x\d+)-([a-z0-9]+)$/.exec(assetId);
  if (!m) return null;
  return `https://cdn.sanity.io/images/${projectId}/${dataset}/${m[1]}-${m[2]}.${m[3]}?w=${width}&auto=format`;
};

/** Every image of a property, cover first, for thumbnails and uploads. */
export const allImages = (media: PropertyMedia): MediaImage[] => {
  const out: MediaImage[] = [];
  if (media.cover) out.push(media.cover);
  for (const g of media.groups) {
    if (g.thumbnail) out.push(g.thumbnail);
    for (const it of g.items) {
      if (it.kind === 'image') out.push(it);
      else if (it.thumbnail) out.push(it.thumbnail);
    }
  }
  return out;
};

/** Standard CRM number fields that also exist as website attributes. */
export const MAPPED_CHARACTERISTICS = ['bedrooms', 'bathrooms', 'builtArea', 'usableArea', 'plotArea'] as const;
export type MappedCharacteristic = (typeof MAPPED_CHARACTERISTICS)[number];

/** Website sync settings an admin can change. Connection details live in the server environment. */
export interface WebsiteSettings {
  /**
   * Which website attribute holds each standard number field. Matched automatically from the website's attribute
   * names every time they are read; only the fields in attributeMapManual keep a choice an admin made.
   */
  attributeMap: Partial<Record<MappedCharacteristic, string | null>>;
  /** Fields an admin matched by hand. The rest follow the automatic match. */
  attributeMapManual?: MappedCharacteristic[];
  /** Listings changed in Studio are copied into the CRM. */
  acceptStudioChanges: boolean;
}

export const DEFAULT_WEBSITE_SETTINGS: WebsiteSettings = {
  attributeMap: {},
  attributeMapManual: [],
  acceptStudioChanges: true,
};

/**
 * The automatic match: for each standard field not matched by hand, the first number attribute whose name fits
 * CHARACTERISTIC_HINTS and that no other field already uses. A field with no fitting attribute is null.
 */
export function autoAttributeMap(
  settings: Pick<WebsiteSettings, 'attributeMap' | 'attributeMapManual'>,
  attributes: { sanityId: string; valueType: string; labelEn: string; labelEs: string; shortLabelEn: string; shortLabelEs: string }[],
): Partial<Record<MappedCharacteristic, string | null>> {
  const manual = new Set(settings.attributeMapManual ?? []);
  const map: Partial<Record<MappedCharacteristic, string | null>> = {};
  for (const f of MAPPED_CHARACTERISTICS) if (manual.has(f)) map[f] = settings.attributeMap[f] ?? null;
  const numbers = attributes.filter((a) => a.valueType === 'number');
  for (const f of MAPPED_CHARACTERISTICS) {
    if (manual.has(f)) continue;
    const used = new Set(Object.values(map).filter(Boolean));
    const hit = numbers.find((a) => !used.has(a.sanityId) && [a.shortLabelEn, a.labelEn, a.shortLabelEs, a.labelEs].some((l) => CHARACTERISTIC_HINTS[f].test(l ?? '')));
    map[f] = hit?.sanityId ?? null;
  }
  return map;
}

/** Words used to guess which website attribute matches a standard field, in English or Spanish labels. */
export const CHARACTERISTIC_HINTS: Record<MappedCharacteristic, RegExp> = {
  bedrooms: /\b(bed(room)?s?|dormitorios?|habitaci)/i,
  bathrooms: /\b(bath(room)?s?|baños?)\b/i,
  builtArea: /(built|construid|const\.)/i,
  usableArea: /(usable|útil|util|living area|interior)/i,
  plotArea: /(plot|parcela|land|terreno|solar)/i,
};

export interface AttributeRemovalReview {
  revision: string;
  properties: { reference: string; titleEn: string; titleEs: string }[];
  websiteDocuments: number;
  buyerSearches: number;
}
