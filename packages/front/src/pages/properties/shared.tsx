import { StatusIcon } from '@/components/status-options';
import { useQuery } from '@tanstack/react-query';
import { sanityImageUrl, type MediaImage, type PropertyAttributeValue, type PropertyMedia, type SyncStatus, type WebsiteSettings, type WebsiteState } from '@realvilla/shared';
import { ImageOffIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { formatMoney } from '../../i18n';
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
  priceHistory: { id: string; changedAt: string; oldPrice: number | null; newPrice: number | null; source: string; changedById: string | null }[];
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
  /** Null where this environment has no public site of its own. */
  websiteUrl: string | null;
  lastImport: { at: string; found: number; created: number; updated: number; unchanged: number; problems: number } | null;
  published: number;
  errors: number;
}

export interface DirectoryUser {
  id: string;
  firstName: string;
  lastName: string;
  avatarColor: string;
  avatarUrl: string | null;
  roleKey: string;
}

export const useMeta = () => useQuery({ queryKey: ['metadata'], queryFn: () => api.get<Metadata>('/metadata'), staleTime: 60_000 });
export const useDirectory = () => useQuery({ queryKey: ['users', 'directory'], queryFn: () => api.get<DirectoryUser[]>('/users/directory'), staleTime: 60_000 });
export const useWebsiteStatus = () => useQuery({ queryKey: ['website', 'status'], queryFn: () => api.get<WebsiteStatusInfo>('/website/status'), staleTime: 30_000 });
export const useWebsiteAttributes = () => useQuery({ queryKey: ['website', 'attributes'], queryFn: () => api.get<WebsiteAttribute[]>('/website/attributes'), staleTime: 60_000 });
export const useWebsiteSettings = () => useQuery({ queryKey: ['website', 'settings'], queryFn: () => api.get<WebsiteSettings>('/website/settings') });

/**
 * Addresses to try for an image, best first: the CRM copy while it is new, then the website CDN. Photos imported
 * from the live website keep their asset in the website's own dataset, which can differ from the one the CRM
 * writes to (audit B4), so both are tried.
 */
export function useImageSources() {
  const status = useWebsiteStatus();
  return (img: MediaImage | null | undefined, width = 480): string[] => {
    if (!img) return [];
    const out: string[] = [];
    if (img.fileId) out.push(`/api/media/${img.fileId}`);
    if (img.assetId && status.data) {
      for (const dataset of [...new Set([status.data.dataset, 'production'])]) {
        const url = sanityImageUrl(status.data.projectId, dataset, img.assetId, width);
        if (url) out.push(url);
      }
    }
    return out;
  };
}

/** First address for an image. Prefer PropertyImage, which falls back when an address fails. */
export function useImageSrc() {
  const sources = useImageSources();
  return (img: MediaImage | null | undefined, width = 480): string | null => sources(img, width)[0] ?? null;
}

/** A property photo that tries each address in turn and shows a quiet placeholder when none loads. */
export function PropertyImage({ img, width = 480, className, alt = '' }: { img: MediaImage | null | undefined; width?: number; className?: string; alt?: string }) {
  const sources = useImageSources()(img, width);
  const [tried, setTried] = useState(0);
  const key = sources.join('|');
  useEffect(() => setTried(0), [key]);
  const src = sources[tried];
  if (!src) {
    return (
      <div className={cn('flex items-center justify-center bg-muted text-muted-foreground/60', className)} aria-hidden={!alt} aria-label={alt || undefined}>
        <ImageOffIcon className="size-1/3 max-h-8 max-w-8" />
      </div>
    );
  }
  return <img src={src} alt={alt} loading="lazy" className={cn('bg-muted object-cover', className)} onError={() => setTried((t) => t + 1)} />;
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
      <StatusIcon value={status} stage={s} inherit />
      {s ? pick(s.labelEn, s.labelEs) : status}
    </span>
  );
}

/** What went wrong with a website send, in the user's language, with the next step. Never a server path. */
export function useSyncProblemText() {
  const { tx } = useI18n();
  return (syncError: string | null | undefined): string | null => {
    if (!syncError) return null;
    const [code, ...rest] = syncError.split(':');
    const detail = rest.join(':').trim();
    switch (code) {
      case 'WRITES_OFF':
        return tx('Sending to the website is switched off on this server.', 'El envío a la web está desactivado en este servidor.');
      case 'READ_ONLY':
        return tx('The CRM can read the website but cannot write to it yet. An admin needs to add the write key.', 'El CRM puede leer la web pero aún no puede escribir en ella. Un administrador tiene que añadir la clave de escritura.');
      case 'TEST_ONLY':
        return tx(
          'This is a test environment: only listings whose English title starts with [TEST] go to the website. Nothing is wrong with this listing.',
          'Este es un entorno de pruebas: solo se envían a la web los anuncios cuyo título en inglés empieza por [TEST]. Este anuncio no tiene ningún problema.',
        );
      case 'PHOTO_MISSING':
        return detail
          ? tx(`The photo “${detail}” was not found. Upload it again and send once more.`, `No se ha encontrado la foto «${detail}». Súbela de nuevo y vuelve a enviar.`)
          : tx('A photo was not found. Upload it again and send once more.', 'No se ha encontrado una foto. Súbela de nuevo y vuelve a enviar.');
      case 'UNSENT_ROLE':
        return tx('Saved in the CRM. The website gets these changes when a manager publishes them.', 'Guardado en el CRM. La web recibirá estos cambios cuando un responsable los publique.');
      case 'REJECTED':
        return tx('The website did not accept the change. Try again; if it keeps failing, tell an admin.', 'La web no ha aceptado el cambio. Vuelve a intentarlo; si sigue fallando, avisa a un administrador.') + (detail ? ` (${detail})` : '');
      default:
        // Older entries stored the message as text.
        return tx('The website did not accept the change. Try again; if it keeps failing, tell an admin.', 'La web no ha aceptado el cambio. Vuelve a intentarlo; si sigue fallando, avisa a un administrador.');
    }
  };
}

export function WebsiteBadge({ p }: { p: Pick<PropertyRow, 'websiteState' | 'websitePendingReview' | 'syncStatus'> }) {
  const { tx } = useI18n();
  const writes = useWebsiteStatus().data;
  if (p.syncStatus === 'error') return <span className="badge danger"><StatusIcon value="error" />{tx('Not sent: problem', 'No enviado: error')}</span>;
  if (p.syncStatus === 'pending') return <span className="badge"><StatusIcon value="pending" />{tx('Sending…', 'Enviando…')}</span>;
  if (p.syncStatus === 'unsent') return <span className="badge warn"><StatusIcon value="unsent" />{tx('Changes not sent', 'Cambios sin enviar')}</span>;
  // Held back by a setting that has since been lifted: the change is simply waiting to be sent.
  if (p.syncStatus === 'blocked' && writes?.writes === 'on' && writes.canWrite) return <span className="badge warn"><StatusIcon value="unsent" />{tx('Changes not sent', 'Cambios sin enviar')}</span>;
  if (p.syncStatus === 'blocked') return <span className="badge"><StatusIcon value="blocked" />{tx('Website sending off here', 'Envío a la web desactivado aquí')}</span>;
  if (p.websiteState === 'published' && p.websitePendingReview) return <span className="badge warn"><StatusIcon value="published" />{tx('Live, changes to review', 'Publicado, cambios por revisar')}</span>;
  if (p.websiteState === 'published') return <span className="badge ok"><StatusIcon value="published" />{tx('On the website', 'En la web')}</span>;
  if (p.websiteState === 'draft') return <span className="badge gold"><StatusIcon value="draft" />{tx('Website draft', 'Borrador en la web')}</span>;
  return <span className="badge"><StatusIcon value="not_published" />{tx('Not on the website', 'No está en la web')}</span>;
}

/**
 * Status and website in one badge, e.g. "Available · On the website" (audit, "Inmuebles"). A website problem
 * turns the second half red or amber so it still stands out.
 */
export function ListingBadge({ p }: { p: Pick<PropertyRow, 'status' | 'websiteState' | 'websitePendingReview' | 'syncStatus'> }) {
  const { tx, pick } = useI18n();
  const { stage } = useLabels();
  const s = stage(p.status);
  const color = STAGE_COLOR_HEX[s?.color ?? 'gray'] ?? '#8a8a8a';
  const web: [string, '' | 'warn' | 'danger'] | null =
    p.syncStatus === 'error'
      ? [tx('Website problem', 'Error en la web'), 'danger']
      : p.syncStatus === 'pending'
        ? [tx('Sending…', 'Enviando…'), '']
        : p.syncStatus === 'unsent'
          ? [tx('Changes not sent', 'Cambios sin enviar'), 'warn']
          : p.websiteState === 'published' && p.websitePendingReview
            ? [tx('Live, to review', 'En la web, por revisar'), 'warn']
            : p.websiteState === 'published'
              ? [tx('On the website', 'En la web'), '']
              : p.websiteState === 'draft'
                ? [tx('Website draft', 'Borrador web'), '']
                : null;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap" style={{ background: `${color}1f`, color }}>
      <StatusIcon value={p.status} stage={s} inherit />
      {s ? pick(s.labelEn, s.labelEs) : p.status}
      {web && (
        <>
          <span aria-hidden className="opacity-50">·</span>
          <span className={web[1] === 'danger' ? 'text-destructive' : web[1] === 'warn' ? 'text-[var(--warning)]' : 'text-foreground/70'}>{web[0]}</span>
        </>
      )}
    </span>
  );
}

export function formatPrice(n: number | null | undefined, locale: string) {
  return formatMoney(n, locale);
}

export const websitePath = (reference: string, locale: string) => `/${locale}/properties/${reference}`;
