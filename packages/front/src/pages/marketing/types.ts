import type { AssetStatus, MarketingFormat, MarketingSettings, TemplateKind, TemplateLayout, TemplateOptions, TemplateScope, TemplateTheme } from '@realvilla/shared';

type Both = { en: string; es: string };

export interface StudioContext {
  property: {
    id: string;
    reference: string;
    status: string;
    price: number | null;
    title: Both;
    description: Both;
    propertyType: Both;
    operation: Both;
    town: Both;
    bedrooms: number | null;
    bathrooms: number | null;
    builtArea: number | null;
    plotArea: number | null;
    energyRating: string | null;
    features: { en: string[]; es: string[] };
    websiteUrl: Both | null;
  };
  photos: { key: string; url: string; captionEn: string; captionEs: string }[];
  agent: { name: string; phone: string | null; email: string } | null;
}

export interface StudioSettings extends MarketingSettings {
  agencyName: string;
  websiteUrl: string | null;
  canEditBrand: boolean;
  canApprove: boolean;
  canChangeApproval: boolean;
}

export interface TemplateView {
  id: string;
  name: string;
  scope: TemplateScope;
  ownerUserId: string | null;
  ownerName: string;
  kind: TemplateKind;
  theme: TemplateTheme;
  layout: TemplateLayout;
  formats: MarketingFormat[];
  options: TemplateOptions;
  captionEn: string;
  captionEs: string;
  copiedFromId: string | null;
  canEdit: boolean;
  canDelete: boolean;
}

export interface AssetView {
  id: string;
  propertyId: string;
  property: { id: string; reference: string; title: string };
  templateId: string | null;
  templateName: string;
  kind: TemplateKind;
  format: MarketingFormat;
  locale: 'en' | 'es';
  setId: string;
  position: number;
  title: string;
  caption: string;
  status: AssetStatus;
  reviewNote: string | null;
  reviewedByName: string;
  reviewedAt: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  width: number | null;
  height: number | null;
  pages: number | null;
  createdById: string | null;
  createdByName: string;
  createdAt: string;
  canDownload: boolean;
  canDelete: boolean;
  canReview: boolean;
  canPublish: boolean;
}

export interface Comparables {
  comparables: { id: string; reference: string; title: Both; town: Both; status: string; price: number | null; bedrooms: number | null; builtArea: number | null; pricePerM2: number | null }[];
  averagePricePerM2: number | null;
  suggestedPrice: number | null;
}
