import { useQuery } from '@tanstack/react-query';
import { ASSET_STATUS_LABELS, MARKETING_FORMATS, type AssetStatus, type MarketingFormat } from '@realvilla/shared';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import type { AssetView, StudioSettings, TemplateView } from './types';

export const MARKETING_SETTINGS_KEY = ['marketing', 'settings'];
export const TEMPLATES_KEY = ['marketing', 'templates'];
export const ASSETS_KEY = ['marketing', 'assets'];

export const useMarketingSettings = () => useQuery({ queryKey: MARKETING_SETTINGS_KEY, queryFn: () => api.get<StudioSettings>('/marketing/settings') });
export const useTemplates = () => useQuery({ queryKey: TEMPLATES_KEY, queryFn: () => api.get<TemplateView[]>('/marketing/templates') });
export const useAssets = (params: Record<string, string | undefined>) => {
  const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return useQuery({ queryKey: [...ASSETS_KEY, qs], queryFn: () => api.get<AssetView[]>(`/marketing/assets${qs ? `?${qs}` : ''}`) });
};

export const logoUrl = (s: StudioSettings | undefined) => (s?.brand.logoFileId ? `/api/media/${s.brand.logoFileId}` : null);

export function AssetStatusBadge({ status }: { status: AssetStatus }) {
  const { pick } = useI18n();
  const cls = status === 'ready' ? 'ok' : status === 'pending' ? 'warn' : 'danger';
  return <span className={`badge ${cls}`}>{pick(ASSET_STATUS_LABELS[status].en, ASSET_STATUS_LABELS[status].es)}</span>;
}

export function useFormatLabel() {
  const { pick } = useI18n();
  return (f: MarketingFormat) => pick(MARKETING_FORMATS[f].label.en, MARKETING_FORMATS[f].label.es);
}

/** One library item per set: a carousel's slides travel together. */
export function groupSets(items: AssetView[]) {
  const map = new Map<string, AssetView[]>();
  for (const a of items) map.set(a.setId, [...(map.get(a.setId) ?? []), a]);
  return [...map.values()].map((list) => list.sort((a, b) => a.position - b.position));
}

export const fileUrl = (a: AssetView, download = false) => `/api/marketing/assets/${a.id}/file${download ? '?download=1' : ''}`;
