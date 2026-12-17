import { useQuery } from '@tanstack/react-query';
import { sanityImageUrl, type MediaImage, type PropertyAttributeValue, type PropertyMedia, type SyncStatus, type WebsiteSettings, type WebsiteState } from '@realvilla/shared';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import type { Metadata } from '../../types';
import { STAGE_COLOR_HEX } from '../../ui';

export interface PropertyRow {
  id: string;
  reference: string;
  status: string;
  responsibleUserId: string;
  titleEn: string | null;
  titleEs: string | null;
  price: number | null;
  operation: string | null;
  propertyType: string | null;
  municipality: string | null;
  complexName: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  builtArea: number | null;
  cover: MediaImage | null;
  websiteState: WebsiteState;
  websitePendingReview: boolean;
  syncStatus: SyncStatus;
  updatedAt: string;
}

export interface PropertyDetail extends Record<string, unknown> {
  id: string;
  reference: string;
  status: string;
  statusChangedAt: string;
  responsibleUserId: string;
  websiteState: WebsiteState;
  websitePendingReview: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  sanityIdEn: string | null;
  sanityIdEs: string | null;
  portals?: string[];
  createdAt: string;
  updatedAt: string;
  attributes?: PropertyAttributeValue[];
  media?: PropertyMedia;
  custom?: Record<string, unknown>;
  access: Record<string, 'none' | 'read' | 'edit'>;
  shares: { userId: string; access: 'view' | 'edit' }[];
  priceHistory: { id: string; at: string; oldPrice: number | null; newPrice: number | null; source: string; changedById: string | null }[];
  permissions: { edit: boolean; delete: boolean; assign: boolean; publish: boolean; sendForReview: boolean };
}

export interface WebsiteAttribute {
  sanityId: string;
  labelEn: string;
  labelEs: string;
  shortLabelEn: string;
  shortLabelEs: string;
  valueType: string;
  options: { en: string; es: string }[];
  isMultiSelect: boolean;
  unit: string;
  categoryEn: string;
  categoryEs: string;
  displayOrder: number;
  isActive: boolean;
  /** Standard field (bedrooms, builtArea…) that already holds this value. */
  mappedTo: string | null;
}

export interface WebsiteStatusInfo {
  configured: boolean;
  canWrite: boolean;
  projectId: string;
  dataset: string;
  writes: 'off' | 'test-only' | 'on';
  listener: string;
  webhook: boolean;
  websiteUrl: string;
  lastImport: { at: string; found: number; created: number; updated: number; unchanged: number; problems: number } | null;
  published: number;
  errors: number;
}

export interface DirectoryUser {
  id: string;
  firstName: string;
  lastName: string;
  avatarColor: string;
  roleKey: string;
}

export const useMeta = () => useQuery({ queryKey: ['metadata'], queryFn: () => api.get<Metadata>('/metadata'), staleTime: 60_000 });
export const useDirectory = () => useQuery({ queryKey: ['users', 'directory'], queryFn: () => api.get<DirectoryUser[]>('/users/directory'), staleTime: 60_000 });
export const useWebsiteStatus = () => useQuery({ queryKey: ['website', 'status'], queryFn: () => api.get<WebsiteStatusInfo>('/website/status'), staleTime: 30_000 });
export const useWebsiteAttributes = () => useQuery({ queryKey: ['website', 'attributes'], queryFn: () => api.get<WebsiteAttribute[]>('/website/attributes'), staleTime: 60_000 });
export const useWebsiteSettings = () => useQuery({ queryKey: ['website', 'settings'], queryFn: () => api.get<WebsiteSettings>('/website/settings') });

/** Thumbnail address for an image: the CRM copy while it is new, the website CDN once it is on Sanity. */
export function useImageSrc() {
  const status = useWebsiteStatus();
  return (img: MediaImage | null | undefined, width = 480): string | null => {
    if (!img) return null;
    if (img.fileId) return `/api/media/${img.fileId}`;
    if (img.assetId && status.data) return sanityImageUrl(status.data.projectId, status.data.dataset, img.assetId, width);
    return null;
  };
}

export function useLabels() {
  const { pick } = useI18n();
  const meta = useMeta();
  const list = (key: string) => meta.data?.lists.find((l) => l.key === key)?.items ?? [];
  const stages = meta.data?.pipelines.find((p) => p.objectKey === 'property')?.stages ?? [];
  return {
    ready: !!meta.data,
    meta: meta.data,
    stages,
    list,
    item: (listKey: string, key: string | null | undefined) => {
      if (!key) return '';
      const it = list(listKey).find((i) => i.key === key);
      return it ? pick(it.labelEn, it.labelEs) : key;
    },
    stage: (key: string) => stages.find((s) => s.key === key),
  };
}

export function StatusBadge({ status }: { status: string }) {
  const { pick } = useI18n();
  const { stage } = useLabels();
  const s = stage(status);
  const color = STAGE_COLOR_HEX[s?.color ?? 'gray'] ?? '#8a8a8a';
  return (
    <span className="badge" style={{ background: `${color}1f`, color }}>
      {s ? pick(s.labelEn, s.labelEs) : status}
    </span>
  );
}

export function WebsiteBadge({ p }: { p: Pick<PropertyRow, 'websiteState' | 'websitePendingReview' | 'syncStatus'> }) {
  const { tx } = useI18n();
  if (p.syncStatus === 'error') return <span className="badge danger">{tx('Sync problem', 'Error de sincronización')}</span>;
  if (p.syncStatus === 'pending') return <span className="badge">{tx('Sending…', 'Enviando…')}</span>;
  if (p.websiteState === 'published' && p.websitePendingReview) return <span className="badge warn">{tx('Live, changes to review', 'Publicado, cambios por revisar')}</span>;
  if (p.websiteState === 'published') return <span className="badge ok">{tx('On the website', 'En la web')}</span>;
  if (p.websiteState === 'draft') return <span className="badge gold">{tx('Website draft', 'Borrador en la web')}</span>;
  return <span className="badge">{tx('Not on the website', 'No está en la web')}</span>;
}

export function formatPrice(n: number | null | undefined, locale: string) {
  if (n === null || n === undefined) return '—';
  return new Intl.NumberFormat(locale === 'es' ? 'es-ES' : 'en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
}

export const websitePath = (reference: string, locale: string) => `/${locale}/properties/${reference}`;
