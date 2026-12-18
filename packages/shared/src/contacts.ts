/**
 * Buyers, owners and leads (brief: "Buyers", "Owners", "Leads from website forms").
 */

export type ContactObject = 'buyer' | 'owner';
export const CONTACT_OBJECTS: ContactObject[] = ['buyer', 'owner'];

// ---------- buyer search criteria ----------

/** A criterion is either required (must match) or preferred (ranks higher). */
export type Importance = 'required' | 'preferred';

export const SEARCH_FEATURES = ['garage', 'terrace', 'pool', 'lift', 'garden', 'seaView'] as const;
export type SearchFeature = (typeof SEARCH_FEATURES)[number];

export interface BuyerSearchCriteria {
  /** Municipality keys, several zones allowed. */
  locations: string[];
  locationsImportance: Importance;
  propertyTypes: string[];
  propertyTypesImportance: Importance;
  operation: string | null;
  minBedrooms: number | null;
  minBedroomsImportance: Importance;
  minBathrooms: number | null;
  minBathroomsImportance: Importance;
  minArea: number | null;
  maxArea: number | null;
  areaImportance: Importance;
  minPrice: number | null;
  maxPrice: number | null;
  priceImportance: Importance;
  /** Feature -> importance. A feature that is not listed does not matter. */
  features: Partial<Record<SearchFeature, Importance>>;
  newBuild: 'new' | 'resale' | null;
  condition: 'new' | 'good' | 'to_renovate' | null;
  orientation: string[];
  floorLevel: 'ground' | 'middle' | 'top' | null;
}

export const emptySearchCriteria = (): BuyerSearchCriteria => ({
  locations: [],
  locationsImportance: 'required',
  propertyTypes: [],
  propertyTypesImportance: 'required',
  operation: 'sale',
  minBedrooms: null,
  minBedroomsImportance: 'required',
  minBathrooms: null,
  minBathroomsImportance: 'preferred',
  minArea: null,
  maxArea: null,
  areaImportance: 'preferred',
  minPrice: null,
  maxPrice: null,
  priceImportance: 'required',
  features: {},
  newBuild: null,
  condition: null,
  orientation: [],
  floorLevel: null,
});

// ---------- people ----------

/** Digits only with a leading +; Spanish numbers without a country code get +34. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = String(raw).trim();
  if (!s) return null;
  s = s.replace(/[^\d+]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (s.startsWith('+')) s = `+${s.slice(1).replace(/\+/g, '')}`;
  else if (/^[6789]\d{8}$/.test(s)) s = `+34${s}`;
  else if (/^34[6789]\d{8}$/.test(s)) s = `+${s}`;
  const digits = s.replace(/\D/g, '');
  return digits.length >= 6 ? s : null;
}

/** A phone number people can call or message: digits with the usual separators, 6 to 15 digits. */
export function isValidPhone(raw: string | null | undefined): boolean {
  if (!raw || !String(raw).trim()) return true;
  const s = String(raw).trim();
  if (!/^[+\d\s().\-/]+$/.test(s)) return false;
  const digits = s.replace(/\D/g, '').replace(/^00/, '');
  return digits.length >= 6 && digits.length <= 15;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

/** Splits "Maria del Mar López García" into a first name and the rest. */
export function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().replace(/\s+/g, ' ').split(' ');
  if (parts.length <= 1) return { firstName: parts[0] ?? '', lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export const displayName = (r: { firstName?: string | null; lastName?: string | null }) =>
  [r.firstName, r.lastName].filter(Boolean).join(' ').trim();

// ---------- activity timeline ----------

export const MANUAL_ACTIVITY_TYPES = ['call', 'whatsapp', 'email', 'meeting', 'note'] as const;
export const ACTIVITY_TYPES = [
  ...MANUAL_ACTIVITY_TYPES,
  'created',
  'stage_changed',
  'assigned',
  'website_form',
  'whatsapp_click',
  'merged',
  'imported',
  'consent',
  'portal_links_sent',
  'property_linked',
  'escalated',
  'appointment',
  'viewing',
  'viewing_report',
  'task_done',
  'matches_sent',
  'document',
  'deal',
  'offer',
  'owner_report',
  'marketing',
  'shared',
  'updated',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/** Logging one of these counts as having contacted the lead. */
export const CONTACT_ACTIVITY_TYPES: ActivityType[] = ['call', 'whatsapp', 'email', 'meeting'];

// ---------- consent ----------

export const CONSENT_KINDS = ['privacy', 'contact', 'marketing', 'advisor', 'publish'] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];
export const CONSENT_CHANNELS = ['website_form', 'email', 'phone', 'in_person', 'whatsapp', 'paper', 'import'] as const;
export type ConsentChannel = (typeof CONSENT_CHANNELS)[number];

// ---------- external portal links ----------

export const PORTAL_LINK_STATUSES = ['to_send', 'sent', 'interested', 'rejected', 'visited'] as const;
export type PortalLinkStatus = (typeof PORTAL_LINK_STATUSES)[number];

const PORTALS: { key: string; name: string; hosts: string[] }[] = [
  { key: 'idealista', name: 'Idealista', hosts: ['idealista.com', 'idealista.es', 'idealista.pt', 'idealista.it'] },
  { key: 'fotocasa', name: 'Fotocasa', hosts: ['fotocasa.es'] },
  { key: 'habitaclia', name: 'Habitaclia', hosts: ['habitaclia.com'] },
  { key: 'milanuncios', name: 'Milanuncios', hosts: ['milanuncios.com'] },
  { key: 'pisos', name: 'pisos.com', hosts: ['pisos.com'] },
  { key: 'yaencontre', name: 'yaencontre', hosts: ['yaencontre.com'] },
  { key: 'kyero', name: 'Kyero', hosts: ['kyero.com'] },
  { key: 'thinkspain', name: 'thinkSPAIN', hosts: ['thinkspain.com'] },
  { key: 'spainhouses', name: 'Spain Houses', hosts: ['spainhouses.net'] },
  { key: 'rightmove', name: 'Rightmove', hosts: ['rightmove.co.uk'] },
];

/** Recognises the portal from the address. Unknown sites are "other". */
export function detectPortal(url: string): { key: string; name: string } {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return { key: 'other', name: 'Other' };
  }
  const hit = PORTALS.find((p) => p.hosts.some((h) => host === h || host.endsWith(`.${h}`)));
  return hit ? { key: hit.key, name: hit.name } : { key: 'other', name: host.replace(/^www\./, '') };
}

// ---------- owners and properties ----------

export const OWNER_PROPERTY_ROLES = ['owner', 'co_owner', 'heir', 'company', 'legal_representative'] as const;
export type OwnerPropertyRole = (typeof OWNER_PROPERTY_ROLES)[number];

// ---------- website forms ----------

export const WEBSITE_FORMS = ['contact', 'property_enquiry', 'valuation', 'mortgage', 'offer'] as const;
export type WebsiteForm = (typeof WEBSITE_FORMS)[number];

/** What each website form creates (brief: "Leads from website forms"). */
export const WEBSITE_FORM_TARGET: Record<WebsiteForm, { object: ContactObject; leadSource: string }> = {
  contact: { object: 'buyer', leadSource: 'website_contact' },
  property_enquiry: { object: 'buyer', leadSource: 'website_enquiry' },
  valuation: { object: 'owner', leadSource: 'website_valuation' },
  mortgage: { object: 'buyer', leadSource: 'website_mortgage' },
  offer: { object: 'buyer', leadSource: 'website_offer' },
};

// ---------- lead assignment and escalation ----------

export interface WorkingHours {
  /** 0 = Sunday ... 6 = Saturday */
  days: number[];
  start: string; // "09:00"
  end: string; // "19:00"
}

export const DEFAULT_WORKING_HOURS: WorkingHours = { days: [1, 2, 3, 4, 5], start: '09:00', end: '19:00' };

const localParts = (d: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
};

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** Is this moment inside working hours, in the agency's time zone? */
export function isWorkingTime(d: Date, hours: WorkingHours, timeZone: string): boolean {
  const { day, minutes } = localParts(d, timeZone);
  return hours.days.includes(day) && minutes >= toMinutes(hours.start) && minutes < toMinutes(hours.end);
}

/**
 * The moment when `hours` working hours have passed since `start`.
 * Steps in 5-minute slices, which is exact enough for an alert and safe across clock changes.
 */
export function addWorkingHours(start: Date, hours: number, wh: WorkingHours, timeZone: string): Date {
  const step = 5 * 60_000;
  let remaining = Math.round(hours * 60) * 60_000;
  let t = new Date(Math.floor(start.getTime() / step) * step);
  if (!wh.days.length || toMinutes(wh.end) <= toMinutes(wh.start)) return new Date(start.getTime() + remaining);
  // 60 days is far beyond any sensible setting; stop there.
  const limit = start.getTime() + 60 * 86_400_000;
  while (remaining > 0 && t.getTime() < limit) {
    if (isWorkingTime(t, wh, timeZone)) remaining -= step;
    t = new Date(t.getTime() + step);
  }
  return t;
}
