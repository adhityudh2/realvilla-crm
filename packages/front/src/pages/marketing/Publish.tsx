import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SOCIAL_CAPTION_MAX, SOCIAL_NETWORK_NAMES, SOCIAL_POST_STATUS_LABELS, SocialNetwork, SocialPostView, socialNetworksFor } from '@realvilla/shared';
import { useState } from 'react';
import { ClockIcon, SendIcon } from 'lucide-react';
import { StatusIcon } from '@/components/status-options';
import { Segmented } from '@/components/select-field';
import { DateTimeField, isoToLocal } from '@/components/date-field';
import { api } from '../../api';
import { useIntegrationsAvailable } from '../../integrations';
import { useI18n } from '../../i18n';
import { ErrorAlert, Modal, useToast } from '../../ui';
import type { AssetView } from './types';

export const SOCIAL_POSTS_KEY = ['social-posts'];
const STATUS_CLASS: Record<string, string> = { scheduled: 'warn', publishing: 'warn', published: 'ok', failed: 'danger', cancelled: '' };

/** The posts made from the library, grouped by marketing set. Empty while Instagram and Facebook are off. */
export function useSocialPosts(propertyId?: string) {
  const on = useIntegrationsAvailable().socialPublishing;
  const q = useQuery({
    queryKey: [...SOCIAL_POSTS_KEY, propertyId ?? 'all'],
    enabled: on,
    queryFn: () => api.get<SocialPostView[]>(`/marketing/social-posts${propertyId ? `?propertyId=${propertyId}` : ''}`),
    // While something is about to go out, look again so the result shows without a reload.
    refetchInterval: (query) => ((query.state.data ?? []).some((p) => p.status === 'publishing' || (p.status === 'scheduled' && Date.parse(p.scheduledAt) < Date.now() + 60_000)) ? 5000 : false),
  });
  const bySet = new Map<string, SocialPostView[]>();
  for (const p of q.data ?? []) bySet.set(p.setId, [...(bySet.get(p.setId) ?? []), p]);
  return { on, bySet };
}

/** One line per post: where, when, how it went. */
export function SocialPostLine({ p, actions }: { p: SocialPostView; actions?: boolean }) {
  const { tx, pick, formatDate } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const done = () => qc.invalidateQueries({ queryKey: SOCIAL_POSTS_KEY });
  const cancel = useMutation({ mutationFn: () => api.post(`/marketing/social-posts/${p.id}/cancel`, {}), onSuccess: () => (toast(tx('Cancelled', 'Cancelado')), done()) });
  const retry = useMutation({ mutationFn: () => api.post(`/marketing/social-posts/${p.id}/retry`, {}), onSuccess: done });
  const when = p.status === 'published' && p.publishedAt ? p.publishedAt : p.scheduledAt;
  return (
    <div className="stack" style={{ gap: 2 }}>
      <div className="row small" style={{ gap: 6, flexWrap: 'wrap' }}>
        <strong>{SOCIAL_NETWORK_NAMES[p.network]}</strong>
        <span className={`badge ${STATUS_CLASS[p.status] ?? ''}`}><StatusIcon value={p.status} />{pick(SOCIAL_POST_STATUS_LABELS[p.status].en, SOCIAL_POST_STATUS_LABELS[p.status].es)}</span>
        <span className="muted">{formatDate(when, true)}</span>
        {p.permalink && <a href={p.permalink} target="_blank" rel="noreferrer">{tx('View', 'Ver')}</a>}
        {actions && p.status === 'scheduled' && <button className="btn ghost small" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{tx('Cancel', 'Cancelar')}</button>}
        {actions && p.status === 'failed' && <button className="btn ghost small" disabled={retry.isPending} onClick={() => retry.mutate()}>{tx('Try again', 'Reintentar')}</button>}
      </div>
      {p.status === 'failed' && p.error && <div className="small" style={{ color: 'var(--danger, #a33)' }}>{p.error}</div>}
      <ErrorAlert error={cancel.error ?? retry.error} />
    </div>
  );
}

/** Publish an approved picture now, or schedule it, on the agency's Instagram and Facebook. */
export function PublishModal({ set, posts, onClose }: { set: AssetView[]; posts: SocialPostView[]; onClose: () => void }) {
  const { tx } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const a = set[0]!;
  const allowed = socialNetworksFor(a.format);
  const busy = new Set(posts.filter((p) => p.status === 'scheduled' || p.status === 'publishing').map((p) => p.network));
  const [networks, setNetworks] = useState<SocialNetwork[]>(allowed.filter((n) => !busy.has(n)));
  const [caption, setCaption] = useState(a.caption);
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState('');
  const story = a.format === 'story';
  const publish = useMutation({
    mutationFn: () => api.post(`/marketing/assets/${a.id}/publish`, { networks, caption: story ? '' : caption, scheduledAt: later && when ? new Date(when).toISOString() : null }),
    onSuccess: () => {
      toast(later ? tx('Scheduled', 'Programado') : tx('Publishing…', 'Publicando…'));
      qc.invalidateQueries({ queryKey: SOCIAL_POSTS_KEY });
      onClose();
    },
  });
  const toggle = (n: SocialNetwork) => setNetworks(networks.includes(n) ? networks.filter((x) => x !== n) : [...networks, n]);
  const tooLong = caption.length > SOCIAL_CAPTION_MAX;
  return (
    <Modal
      title={tx('Publish', 'Publicar')}
      wide
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>{tx('Close', 'Cerrar')}</button>
          <button className="btn primary" disabled={publish.isPending || !networks.length || tooLong || (later && !when)} onClick={() => publish.mutate()}>
            {later ? tx('Schedule', 'Programar') : tx('Publish now', 'Publicar ahora')}
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>
          {a.title} · {set.length > 1 ? tx(`${set.length} pictures, as one carousel`, `${set.length} imágenes, como un carrusel`) : story ? tx('As a story', 'Como historia') : tx('One picture', 'Una imagen')}
        </p>
        <div className="row" style={{ gap: 16 }}>
          {allowed.map((n) => (
            <label key={n} className="row small" style={{ gap: 6 }}>
              <input type="checkbox" checked={networks.includes(n)} disabled={busy.has(n)} onChange={() => toggle(n)} />
              {SOCIAL_NETWORK_NAMES[n]}
              {busy.has(n) && <span className="muted">({tx('already scheduled', 'ya programado')})</span>}
            </label>
          ))}
        </div>
        {!story && (
          <label className="field">
            <span>{tx('Caption', 'Texto')}</span>
            <textarea className="input" rows={6} value={caption} onChange={(e) => setCaption(e.target.value)} />
            <small className={tooLong ? '' : 'muted'} style={tooLong ? { color: 'var(--danger, #a33)' } : undefined}>{caption.length} / {SOCIAL_CAPTION_MAX}</small>
          </label>
        )}
        <div className="row small" style={{ gap: 16, flexWrap: 'wrap' }}>
          <Segmented
            size="sm"
            value={later ? 'later' : 'now'}
            onChange={(v) => setLater(v === 'later')}
            options={[
              { value: 'now', label: tx('Now', 'Ahora'), icon: <SendIcon /> },
              { value: 'later', label: tx('Later', 'Más tarde'), icon: <ClockIcon /> },
            ]}
          />
          {later && <DateTimeField className="w-72 max-w-full" value={when} onChange={setWhen} min={isoToLocal(new Date().toISOString())} aria-label={tx('When', 'Cuándo')} />}
        </div>
        <p className="small muted" style={{ margin: 0 }}>{tx('It goes out on the agency’s accounts and can be seen by anyone.', 'Sale en las cuentas de la agencia y lo puede ver cualquiera.')}</p>
        <ErrorAlert error={publish.error} />
        {posts.length > 0 && (
          <div className="stack" style={{ gap: 8, borderTop: '1px solid var(--line, #e5e5e5)', paddingTop: 12 }}>
            {posts.map((p) => <SocialPostLine key={p.id} p={p} actions />)}
          </div>
        )}
      </div>
    </Modal>
  );
}
