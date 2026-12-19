/**
 * Deals, commissions and documents (brief: "Deals", "Commissions", "Documents").
 */

// ---------- deals ----------

export const DEAL_SOURCES = ['manual', 'website'] as const;
export type DealSource = (typeof DEAL_SOURCES)[number];

/** Who made an offer in a round of negotiation. */
export const OFFER_PARTIES = ['buyer', 'seller'] as const;
export type OfferParty = (typeof OFFER_PARTIES)[number];

export const OFFER_STATUSES = ['open', 'accepted', 'rejected', 'superseded'] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

/** Spanish "arras" contracts. */
export const ARRAS_TYPES = ['penitenciales', 'confirmatorias', 'penales'] as const;
export type ArrasType = (typeof ARRAS_TYPES)[number];

export const MORTGAGE_STATUSES = ['not_needed', 'not_started', 'applied', 'appraisal', 'approved', 'refused'] as const;
export type MortgageStatus = (typeof MORTGAGE_STATUSES)[number];

/** What happens to the deposit when a deal falls through. */
export const DEPOSIT_OUTCOMES = ['none', 'refunded', 'kept_by_seller', 'doubled_to_buyer', 'split', 'pending'] as const;
export type DepositOutcome = (typeof DEPOSIT_OUTCOMES)[number];

/** Dates on a deal that become deadline tasks for the responsible agent. */
export const DEAL_DEADLINES: { field: string; label: { en: string; es: string } }[] = [
  { field: 'offerExpiresAt', label: { en: 'Offer expires', es: 'Caduca la oferta' } },
  { field: 'completionDeadline', label: { en: 'Deadline to complete the sale (arras)', es: 'Plazo para escriturar (arras)' } },
  { field: 'appraisalDate', label: { en: 'Bank appraisal', es: 'Tasación del banco' } },
  { field: 'financingDeadline', label: { en: 'Financing deadline', es: 'Plazo de financiación' } },
  { field: 'notaryAt', label: { en: 'Signing at the notary', es: 'Firma en notaría' } },
];

/**
 * What a deal stage does to the buyer, the owner and the property (brief: "Deals").
 * Linked records only ever move forward; a record that is already further along stays put.
 */
export const DEAL_CASCADE: Record<string, { buyer?: string; owner?: string; property?: string }> = {
  offer_made: { buyer: 'negotiating', owner: 'offer_received' },
  counter_offer: { buyer: 'negotiating', owner: 'offer_received' },
  accepted: { buyer: 'negotiating', owner: 'offer_received' },
  // A reservation deposit takes the property off the market in Spain, so everyone moves to reserved here, not at arras.
  reservation: { buyer: 'reserved', owner: 'reserved', property: 'reserved' },
  arras_signed: { buyer: 'reserved', owner: 'reserved', property: 'reserved' },
  completed: { buyer: 'purchased', owner: 'sold', property: 'sold' },
};

/** Where linked records go back to when a deal falls through and nothing else holds them. */
export const DEAL_FALLBACK = { buyer: 'actively_searching', owner: 'on_market', property: 'available' } as const;

// ---------- commissions ----------

export const COMMISSION_STATUSES = ['expected', 'invoiced', 'received'] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

export const FEE_TYPES = ['percentage', 'fixed'] as const;
export type FeeType = (typeof FEE_TYPES)[number];

/** Who a share of the commission goes to. "agency" is what the agency keeps. */
export const SPLIT_ROLES = ['agency', 'listing', 'owner', 'selling', 'other'] as const;
export type SplitRole = (typeof SPLIT_ROLES)[number];

export interface CommissionSplit {
  role: SplitRole;
  /** The agent who gets it; empty for the agency's own share. */
  userId: string | null;
  percent: number;
}

export interface SplitTemplate {
  key: string;
  label: string;
  lines: { role: SplitRole; percent: number }[];
}

export interface CommissionSettings {
  /** Tax added to the fees: IGIC in the Canary Islands (7%), IVA elsewhere in Spain (21%). */
  vatPercent: number;
  vatLabel: string;
  /** Buyer-side fee for new deals, as a percentage of the price. 0 = none. */
  defaultBuyerFeePercent: number;
  splitTemplates: SplitTemplate[];
  defaultTemplateKey: string;
}

export const DEFAULT_COMMISSION_SETTINGS: CommissionSettings = {
  vatPercent: 7,
  vatLabel: 'IGIC',
  defaultBuyerFeePercent: 0,
  splitTemplates: [
    { key: 'standard', label: 'Standard', lines: [{ role: 'agency', percent: 50 }, { role: 'listing', percent: 25 }, { role: 'selling', percent: 25 }] },
    { key: 'single_agent', label: 'One agent', lines: [{ role: 'agency', percent: 60 }, { role: 'selling', percent: 40 }] },
  ],
  defaultTemplateKey: 'standard',
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A fee as money: a percentage of the price, or a fixed amount. */
export const feeAmount = (type: string | null | undefined, value: number | null | undefined, price: number | null | undefined): number => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 0;
  if (type === 'fixed') return round2(Number(value));
  return round2(((Number(price) || 0) * Number(value)) / 100);
};

export interface CommissionInput {
  price: number | null;
  sellerFeeType: string | null;
  sellerFeeValue: number | null;
  buyerFeeType: string | null;
  buyerFeeValue: number | null;
  vatPercent: number | null;
  externalAgencyPercent: number | null;
  splits: CommissionSplit[];
}

export interface CommissionBreakdown {
  price: number;
  sellerFee: number;
  buyerFee: number;
  /** Seller and buyer fees before tax. */
  net: number;
  vat: number;
  /** What is invoiced: net plus tax. */
  gross: number;
  /** The other agency's share, taken off the top. */
  external: number;
  /** What is shared between the agency and its agents. */
  distributable: number;
  lines: (CommissionSplit & { amount: number })[];
}

/** Works out the commission on a deal (brief: "Commissions"). Fees are entered without tax. */
export const commissionBreakdown = (c: CommissionInput): CommissionBreakdown => {
  const price = Number(c.price) || 0;
  const sellerFee = feeAmount(c.sellerFeeType, c.sellerFeeValue, price);
  const buyerFee = feeAmount(c.buyerFeeType, c.buyerFeeValue, price);
  const net = round2(sellerFee + buyerFee);
  const vat = round2((net * (Number(c.vatPercent) || 0)) / 100);
  const external = round2((net * (Number(c.externalAgencyPercent) || 0)) / 100);
  const distributable = round2(net - external);
  const lines = (c.splits ?? []).map((s) => ({ ...s, amount: round2((distributable * (Number(s.percent) || 0)) / 100) }));
  return { price, sellerFee, buyerFee, net, vat, gross: round2(net + vat), external, distributable, lines };
};

/** Null when the split is valid, otherwise why not. */
export const splitProblem = (splits: CommissionSplit[]): string | null => {
  if (!splits.length) return null;
  const total = round2(splits.reduce((s, x) => s + (Number(x.percent) || 0), 0));
  if (total !== 100) return `The shares add up to ${total}%, not 100%.`;
  if (splits.some((s) => s.percent < 0)) return 'A share cannot be negative.';
  if (splits.some((s) => s.role !== 'agency' && !s.userId)) return 'Choose the agent for every share except the agency’s.';
  return null;
};

export const withCommissionDefaults = (saved: Partial<CommissionSettings> | null | undefined): CommissionSettings => ({
  ...DEFAULT_COMMISSION_SETTINGS,
  ...(saved ?? {}),
  splitTemplates: saved?.splitTemplates?.length ? saved.splitTemplates : DEFAULT_COMMISSION_SETTINGS.splitTemplates,
});

// ---------- documents ----------

export const DOCUMENT_OBJECTS = ['buyer', 'owner', 'property', 'deal'] as const;
export type DocumentObject = (typeof DOCUMENT_OBJECTS)[number];

export const DOCUMENT_STATUSES = ['draft', 'sent_for_signature', 'signed', 'expired'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** Categories in the "sensitive" document group: ID and financial papers (brief: "Documents"). */
export const SENSITIVE_DOCUMENT_CATEGORIES = ['id_document', 'proof_of_funds', 'mortgage_preapproval', 'deposit_receipt', 'offer_document'];

export const isSensitiveCategory = (category: string) => SENSITIVE_DOCUMENT_CATEGORIES.includes(category);

export const DOCUMENT_MAX_BYTES = 25 * 1024 * 1024;

/** File types the CRM accepts for documents, by MIME type. */
export const DOCUMENT_MIME_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/msword': 'doc',
  'application/vnd.ms-excel': 'xls',
};

/** The browser can show these without downloading. */
export const PREVIEWABLE_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
