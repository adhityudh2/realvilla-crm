/**
 * Marketing studio (brief: "Marketing studio"). Templates turn a property into social posts, stories and PDFs.
 * The pictures and PDFs are drawn in the browser from the property's data and the brand kit, then saved to the
 * marketing library on the server.
 */

import type { Localized as Pair } from './defaults';

export const MARKETING_FORMATS = {
  ig_square: { label: { en: 'Instagram post (square)', es: 'Post de Instagram (cuadrado)' }, width: 1080, height: 1080, output: 'image', kind: 'social' },
  ig_portrait: { label: { en: 'Instagram post (portrait)', es: 'Post de Instagram (vertical)' }, width: 1080, height: 1350, output: 'image', kind: 'social' },
  ig_carousel: { label: { en: 'Instagram carousel', es: 'Carrusel de Instagram' }, width: 1080, height: 1350, output: 'images', kind: 'social' },
  story: { label: { en: 'Instagram and Facebook story', es: 'Historia de Instagram y Facebook' }, width: 1080, height: 1920, output: 'image', kind: 'social' },
  fb_post: { label: { en: 'Facebook post', es: 'Post de Facebook' }, width: 1200, height: 630, output: 'image', kind: 'social' },
  brochure: { label: { en: 'Brochure (A4 PDF)', es: 'Folleto (PDF A4)' }, width: 794, height: 1123, output: 'pdf', kind: 'brochure' },
  presentation: { label: { en: 'Presentation (landscape PDF)', es: 'Presentación (PDF horizontal)' }, width: 1123, height: 794, output: 'pdf', kind: 'presentation' },
  valuation: { label: { en: 'Owner valuation pack (PDF)', es: 'Dossier de valoración (PDF)' }, width: 794, height: 1123, output: 'pdf', kind: 'valuation' },
} as const satisfies Record<string, { label: Pair; width: number; height: number; output: 'image' | 'images' | 'pdf'; kind: TemplateKind }>;
export type MarketingFormat = keyof typeof MARKETING_FORMATS;
export const FORMAT_KEYS = Object.keys(MARKETING_FORMATS) as [MarketingFormat, ...MarketingFormat[]];

export const TEMPLATE_KINDS = ['social', 'brochure', 'presentation', 'valuation'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];
export const TEMPLATE_KIND_LABELS: Record<TemplateKind, Pair> = {
  social: { en: 'Social post', es: 'Post para redes' },
  brochure: { en: 'Brochure', es: 'Folleto' },
  presentation: { en: 'Presentation', es: 'Presentación' },
  valuation: { en: 'Valuation pack', es: 'Dossier de valoración' },
};
/** The formats each kind of template can make. */
export const KIND_FORMATS: Record<TemplateKind, MarketingFormat[]> = {
  social: ['ig_square', 'ig_portrait', 'ig_carousel', 'story', 'fb_post'],
  brochure: ['brochure'],
  presentation: ['presentation'],
  valuation: ['valuation'],
};

export const TEMPLATE_THEMES = ['just_listed', 'price_reduced', 'open_house', 'reserved', 'sold', 'featured'] as const;
export type TemplateTheme = (typeof TEMPLATE_THEMES)[number];
export const THEME_HEADLINES: Record<TemplateTheme, Pair> = {
  just_listed: { en: 'Just listed', es: 'Nueva en venta' },
  price_reduced: { en: 'Price reduced', es: 'Precio rebajado' },
  open_house: { en: 'Open house', es: 'Jornada de puertas abiertas' },
  reserved: { en: 'Reserved', es: 'Reservada' },
  sold: { en: 'Sold', es: 'Vendida' },
  featured: { en: 'Featured property', es: 'Propiedad destacada' },
};

export const TEMPLATE_LAYOUTS = ['classic', 'framed', 'split'] as const;
export type TemplateLayout = (typeof TEMPLATE_LAYOUTS)[number];
export const LAYOUT_LABELS: Record<TemplateLayout, Pair> = {
  classic: { en: 'Photo with a band', es: 'Foto con franja' },
  framed: { en: 'Full photo with a panel', es: 'Foto completa con panel' },
  split: { en: 'Photo and text side by side', es: 'Foto y texto lado a lado' },
};

/** How a heading's letters are written: as typed, ALL CAPITALS, Title Case or Sentence case. */
export const TEXT_CASES = ['as_written', 'upper', 'title', 'sentence'] as const;
export type TextCase = (typeof TEXT_CASES)[number];

export const TEXT_CASE_LABELS: Record<TextCase, { en: string; es: string }> = {
  as_written: { en: 'As written', es: 'Como está escrito' },
  upper: { en: 'UPPERCASE', es: 'MAYÚSCULAS' },
  title: { en: 'Title Case', es: 'Tipo Título' },
  sentence: { en: 'Sentence case', es: 'Tipo oración' },
};

/** Small words that Title Case leaves in lower case unless they open the heading. */
const MINOR_WORDS = new Set([
  ...['a', 'al', 'con', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'lo', 'los', 'o', 'para', 'por', 'sin', 'u', 'un', 'una', 'y'],
  ...['an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'per', 'the', 'to', 'via', 'with'],
]);

/** A word written in capitals on purpose, such as RV0005 or BBQ, keeps its capitals. */
const isAcronym = (w: string) => w.length > 1 && w === w.toLocaleUpperCase() && w !== w.toLocaleLowerCase();

const capitalise = (w: string, locale: string) => w.charAt(0).toLocaleUpperCase(locale) + w.slice(1);

/** Writes a heading in the chosen letter case. */
export function applyTextCase(text: string, mode: TextCase | undefined, locale = 'es'): string {
  if (!text || !mode || mode === 'as_written') return text;
  if (mode === 'upper') return text.toLocaleUpperCase(locale);
  // In a heading typed all in capitals, only codes with digits (RV0005) are kept as they are.
  const allCaps = text === text.toLocaleUpperCase(locale);
  let first = true;
  return text.replace(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu, (w) => {
    const opening = first;
    first = false;
    if (isAcronym(w) && (/\p{N}/u.test(w) || (!allCaps && w.length <= 4))) return w;
    const lower = w.toLocaleLowerCase(locale);
    if (mode === 'sentence') return opening ? capitalise(lower, locale) : lower;
    return opening || !MINOR_WORDS.has(lower) ? capitalise(lower, locale) : lower;
  });
}

export interface TemplateOptions {
  showPrice: boolean;
  /** Spanish regional rules generally require the energy rating in adverts, so it is on by default. */
  showEnergy: boolean;
  showAgent: boolean;
  showQr: boolean;
  showReference: boolean;
  showFeatures: boolean;
  /** Overrides the theme's headline when set. */
  headlineEn: string;
  headlineEs: string;
  /** Letter case of the property title on the design. */
  titleCase: TextCase;
  /** Letter case of the short headline above the title, such as "Just listed". */
  headlineCase: TextCase;
}

export const DEFAULT_TEMPLATE_OPTIONS: TemplateOptions = {
  showPrice: true,
  showEnergy: true,
  showAgent: true,
  showQr: true,
  showReference: true,
  showFeatures: true,
  headlineEn: '',
  headlineEs: '',
  titleCase: 'as_written',
  headlineCase: 'upper',
};

export const withTemplateOptions = (saved: Partial<TemplateOptions> | null | undefined): TemplateOptions => ({ ...DEFAULT_TEMPLATE_OPTIONS, ...(saved ?? {}) });

export const TEMPLATE_SCOPES = ['agency', 'personal'] as const;
export type TemplateScope = (typeof TEMPLATE_SCOPES)[number];

/** The words a caption pattern can use, each filled from the property. */
export const CAPTION_FIELDS = [
  'headline',
  'title',
  'price',
  'town',
  'bedrooms',
  'bathrooms',
  'area',
  'rooms',
  'energy',
  'reference',
  'url',
  'agent',
  'agentPhone',
  'agency',
] as const;
export type CaptionField = (typeof CAPTION_FIELDS)[number];

/** Fills {title}, {price} and the other caption words. Unknown words are left as written; empty lines are dropped. */
export const fillCaption = (pattern: string, values: Partial<Record<CaptionField, string>>): string =>
  pattern
    .replace(/\{(\w+)\}/g, (all, key: string) => ((CAPTION_FIELDS as readonly string[]).includes(key) ? (values[key as CaptionField] ?? '') : all))
    .split('\n')
    .filter((line, i, lines) => line.trim() !== '' || (i > 0 && lines[i - 1].trim() !== ''))
    .join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();

export interface TemplateDefinition {
  key: string;
  name: Pair;
  kind: TemplateKind;
  theme: TemplateTheme;
  layout: TemplateLayout;
  formats: MarketingFormat[];
  options?: Partial<TemplateOptions>;
  captionEn: string;
  captionEs: string;
}

const SOCIAL_FORMATS: MarketingFormat[] = ['ig_square', 'ig_portrait', 'ig_carousel', 'story', 'fb_post'];
const caption = (en: string, es: string) => ({
  captionEn: `${en}\n\n{title} in {town}\n{rooms}\n{price}\nEnergy rating: {energy}\nRef. {reference}\n\nMore at {url}\n\n#realestate #tenerife #{agency} #propertyforsale`,
  captionEs: `${es}\n\n{title} en {town}\n{rooms}\n{price}\nCertificado energético: {energy}\nRef. {reference}\n\nMás en {url}\n\n#inmobiliaria #tenerife #{agency} #casaenventa`,
});

/** Agency templates made on first start; the admin can change or remove them. */
export const DEFAULT_TEMPLATES: TemplateDefinition[] = [
  { key: 'just_listed', name: { en: 'Just listed', es: 'Nueva en venta' }, kind: 'social', theme: 'just_listed', layout: 'classic', formats: SOCIAL_FORMATS, ...caption('✨ Just listed', '✨ Nueva en venta') },
  { key: 'price_reduced', name: { en: 'Price reduced', es: 'Precio rebajado' }, kind: 'social', theme: 'price_reduced', layout: 'framed', formats: SOCIAL_FORMATS, ...caption('Price reduced', 'Precio rebajado') },
  { key: 'open_house', name: { en: 'Open house', es: 'Puertas abiertas' }, kind: 'social', theme: 'open_house', layout: 'split', formats: SOCIAL_FORMATS, ...caption('Open house', 'Jornada de puertas abiertas') },
  { key: 'reserved', name: { en: 'Reserved', es: 'Reservada' }, kind: 'social', theme: 'reserved', layout: 'framed', formats: SOCIAL_FORMATS, options: { showPrice: false, showQr: false }, ...caption('Reserved', 'Reservada') },
  { key: 'sold', name: { en: 'Sold', es: 'Vendida' }, kind: 'social', theme: 'sold', layout: 'framed', formats: SOCIAL_FORMATS, options: { showPrice: false, showQr: false }, ...caption('Sold', 'Vendida') },
  { key: 'featured', name: { en: 'Featured', es: 'Destacada' }, kind: 'social', theme: 'featured', layout: 'classic', formats: SOCIAL_FORMATS, ...caption('Featured property', 'Propiedad destacada') },
  { key: 'brochure', name: { en: 'Property brochure', es: 'Folleto del inmueble' }, kind: 'brochure', theme: 'featured', layout: 'classic', formats: ['brochure'], captionEn: '', captionEs: '' },
  { key: 'presentation', name: { en: 'Meeting presentation', es: 'Presentación para reuniones' }, kind: 'presentation', theme: 'featured', layout: 'classic', formats: ['presentation'], captionEn: '', captionEs: '' },
  { key: 'valuation', name: { en: 'Owner valuation pack', es: 'Dossier de valoración' }, kind: 'valuation', theme: 'featured', layout: 'classic', formats: ['valuation'], options: { showQr: false }, captionEn: '', captionEs: '' },
];

// ---------- brand kit ----------

export const BRAND_FONTS = ['Cormorant Garamond', 'Manrope', 'Georgia', 'Helvetica'] as const;
export type BrandFont = (typeof BRAND_FONTS)[number];

export interface BrandKit {
  /** Uploaded logo (media file id). Without one, the REALVILLA lettering from the website is used. */
  logoFileId: string | null;
  /** Main dark colour (text, bands). */
  primaryColor: string;
  /** Accent (the website's gold). */
  accentColor: string;
  /** Light background. */
  backgroundColor: string;
  headingFont: BrandFont;
  bodyFont: BrandFont;
  phone: string;
  email: string;
  /** Shown under the logo, e.g. "Real estate in the south of Tenerife". */
  taglineEn: string;
  taglineEs: string;
}

/** Filled in from the website at launch: its colours and fonts. */
export const DEFAULT_BRAND_KIT: BrandKit = {
  logoFileId: null,
  primaryColor: '#111111',
  accentColor: '#BCAF8B',
  backgroundColor: '#F9F9F6',
  headingFont: 'Cormorant Garamond',
  bodyFont: 'Manrope',
  phone: '',
  email: '',
  taglineEn: '',
  taglineEs: '',
};

export interface MarketingSettings {
  brand: BrandKit;
  /** Material made by someone who cannot edit brand templates waits for approval before it can be downloaded. */
  approvalRequired: boolean;
}

export const DEFAULT_MARKETING_SETTINGS: MarketingSettings = { brand: DEFAULT_BRAND_KIT, approvalRequired: false };

export const withMarketingDefaults = (saved: Partial<MarketingSettings> | null | undefined): MarketingSettings => ({
  approvalRequired: saved?.approvalRequired ?? false,
  brand: { ...DEFAULT_BRAND_KIT, ...(saved?.brand ?? {}) },
});

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

// ---------- library ----------

export const ASSET_STATUSES = ['ready', 'pending', 'rejected'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const ASSET_STATUS_LABELS: Record<AssetStatus, Pair> = {
  ready: { en: 'Ready', es: 'Lista' },
  pending: { en: 'Waiting for approval', es: 'Pendiente de aprobación' },
  rejected: { en: 'Not approved', es: 'No aprobada' },
};

/** Files the library accepts from the studio. */
export const ASSET_MIME_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf' };
export const ASSET_MAX_BYTES = 25 * 1024 * 1024;
export const CAROUSEL_MAX_SLIDES = 10;
