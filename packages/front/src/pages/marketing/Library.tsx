import { statusOption } from '@/components/status-options';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TEMPLATE_KIND_LABELS, TEMPLATE_KINDS, ASSET_STATUSES, ASSET_STATUS_LABELS } from '@realvilla/shared';
import { useState } from 'react';
import { SelectField } from '@/components/select-field';
import { Input } from '@/components/ui/input';
import { MARKETING_KIND_ICON } from './icons';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, Modal, useToast } from '../../ui';
import { downloadBlob, downloadFiles } from './exporter';
import { PublishModal, SocialPostLine, useSocialPosts } from './Publish';
import { ASSETS_KEY, AssetStatusBadge, fileUrl, groupSets, useAssets, useFormatLabel } from './shared';
import type { AssetView } from './types';

function Thumb({ a }: { a: AssetView }) {
  const { tx } = useI18n();
  if (a.mimeType === 'application/pdf' || !a.canDownload) {
    return (
      <div className="asset-thumb doc">
        <span>{a.mimeType === 'application/pdf' ? 'PDF' : tx('Waiting', 'Pendiente')}</span>
        {a.pages ? <small>{a.pages} {tx('pages', 'páginas')}</small> : null}
      </div>
    );
  }
  return <img className="asset-thumb" src={fileUrl(a)} alt="" loading="lazy" />;
}

function ReviewModal({ set, onClose }: { set: AssetView[]; onClose: () => void }) {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const [note, setNote] = useState(set[0]!.reviewNote ?? '');
  const review = useMutation({
    mutationFn: (approve: boolean) => api.post(`/marketing/assets/${set[0]!.id}/review`, { approve, note: note.trim() || null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ASSETS_KEY });
      onClose();
    },
  });
  return (
    <Modal
      title={tx('Review', 'Revisar')}
      onClose={onClose}
      footer={
        <>
          <button className="btn danger" disabled={review.isPending || !note.trim()} onClick={() => review.mutate(false)}>{tx('Ask for changes', 'Pedir cambios')}</button>
          <button className="btn primary" disabled={review.isPending} onClick={() => review.mutate(true)}>{tx('Approve', 'Aprobar')}</button>
        </>
      }
    >
      <div className="stack">
        <div className="asset-review">
          {set.map((a) => (a.mimeType === 'application/pdf' ? <a key={a.id} href={fileUrl(a)} target="_blank" rel="noreferrer">{tx('Open the PDF', 'Abrir el PDF')}</a> : <img key={a.id} src={fileUrl(a)} alt="" />))}
        </div>
        {set[0]!.caption && <pre className="caption-box">{set[0]!.caption}</pre>}
        <label className="field">
          <span>{tx('Note for the author (needed to ask for changes)', 'Nota para el autor (necesaria para pedir cambios)')}</span>
          <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </label>
        <ErrorAlert error={review.error} />
      </div>
    </Modal>
  );
}

/** What the studio made: social pictures, brochures, presentations and valuation packs. */
export function AssetLibrary({ propertyId, onCreate }: { propertyId?: string; onCreate?: () => void }) {
  const { tx, pick, formatDate } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const formatLabel = useFormatLabel();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const list = useAssets({ propertyId, q: q.trim() || undefined, kind: kind || undefined, status: status || undefined });
  const [reviewing, setReviewing] = useState<AssetView[] | null>(null);
  const [publishing, setPublishing] = useState<AssetView[] | null>(null);
  const social = useSocialPosts(propertyId);
  const [deleting, setDeleting] = useState<AssetView | null>(null);
  const remove = useMutation({
    mutationFn: (a: AssetView) => api.del(`/marketing/assets/${a.id}`),
    onSuccess: () => {
      setDeleting(null);
      qc.invalidateQueries({ queryKey: ASSETS_KEY });
    },
  });

  const download = async (set: AssetView[]) => {
    try {
      const files = await Promise.all(
        set.map(async (a) => {
          const res = await fetch(fileUrl(a, true), { credentials: 'include' });
          if (!res.ok) throw new Error(String(res.status));
          return { name: a.fileName, blob: await res.blob(), mime: a.mimeType };
        }),
      );
      if (files.length === 1) downloadBlob(files[0]!.blob, files[0]!.name);
      else await downloadFiles(files, set[0]!.fileName.replace(/-\d+\.\w+$/, ''), set[0]!.caption || undefined);
    } catch {
      toast(tx('Could not download it.', 'No se ha podido descargar.'), true);
    }
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(tx('Caption copied', 'Texto copiado'));
    } catch {
      toast(tx('Select the text and copy it.', 'Selecciona el texto y cópialo.'), true);
    }
  };

  const sets = groupSets(list.data ?? []);
  return (
    <div className="stack">
      <div className="filters card card-pad row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Input className="min-w-44 flex-1" placeholder={tx('Title, reference or template', 'Título, referencia o plantilla')} value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField className="w-44" value={kind} onChange={setKind} aria-label={tx('Kind', 'Tipo')} emptyLabel={tx('All kinds', 'Todos los tipos')} placeholder={tx('All kinds', 'Todos los tipos')} options={TEMPLATE_KINDS.map((k) => ({ value: k, label: pick(TEMPLATE_KIND_LABELS[k].en, TEMPLATE_KIND_LABELS[k].es), icon: MARKETING_KIND_ICON[k] }))} />
        <SelectField className="w-44" value={status} onChange={setStatus} aria-label={tx('Status', 'Estado')} emptyLabel={tx('Any status', 'Cualquier estado')} placeholder={tx('Any status', 'Cualquier estado')} options={ASSET_STATUSES.map((s) => statusOption(s, pick(ASSET_STATUS_LABELS[s].en, ASSET_STATUS_LABELS[s].es)))} />
        {/* On the Marketing page the header holds Create; inside a property the library keeps its own. */}
        {onCreate && propertyId && <button className="btn primary" onClick={onCreate}>{tx('Create', 'Crear')}</button>}
      </div>
      <ErrorAlert error={list.error} />
      {list.isLoading ? (
        <Loading />
      ) : !sets.length ? (
        <div className="card empty">
          <p className="m-0">{q || kind || status ? tx('Nothing matches these filters.', 'Nada coincide con estos filtros.') : tx('Nothing made yet.', 'Aún no hay nada.')}</p>
          {onCreate && !(q || kind || status) && <button className="btn primary" style={{ marginTop: 12 }} onClick={onCreate}>{tx('Create', 'Crear')}</button>}
        </div>
      ) : (
        <div className="asset-grid">
          {sets.map((set) => {
            const a = set[0]!;
            return (
              <div key={a.setId} className="card asset-card">
                <div className="asset-thumbs">
                  <Thumb a={a} />
                  {set.length > 1 && <span className="asset-count">{set.length}</span>}
                </div>
                <div className="asset-body">
                  <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
                    <strong className="asset-title">{a.title}</strong>
                    <AssetStatusBadge status={a.status} />
                  </div>
                  <div className="small muted">
                    {!propertyId && <><Link to={`/properties/${a.property.id}`}>{a.property.reference}</Link> · </>}
                    {formatLabel(a.format)} · {a.locale.toUpperCase()}
                  </div>
                  <div className="small muted">{a.createdByName} · {formatDate(a.createdAt)}</div>
                  {a.status === 'rejected' && a.reviewNote && <div className="alert warn small" style={{ margin: 0 }}>{a.reviewNote}</div>}
                  {(social.bySet.get(a.setId) ?? []).filter((p) => p.status !== 'cancelled').slice(0, 3).map((p) => <SocialPostLine key={p.id} p={p} />)}
                  <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginTop: 'auto' }}>
                    {a.canDownload && <button className="btn small" onClick={() => download(set)}>{tx('Download', 'Descargar')}</button>}
                    {a.caption && <button className="btn small ghost" onClick={() => copy(a.caption)}>{tx('Copy caption', 'Copiar texto')}</button>}
                    {social.on && a.canPublish && <button className="btn small gold" onClick={() => setPublishing(set)}>{tx('Publish', 'Publicar')}</button>}
                    {a.canReview && a.status !== 'ready' && <button className="btn small gold" onClick={() => setReviewing(set)}>{tx('Review', 'Revisar')}</button>}
                    {a.canDelete && <button className="btn small ghost danger" onClick={() => setDeleting(a)}>{tx('Delete', 'Eliminar')}</button>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {reviewing && <ReviewModal set={reviewing} onClose={() => setReviewing(null)} />}
      {publishing && <PublishModal set={publishing} posts={social.bySet.get(publishing[0]!.setId) ?? []} onClose={() => setPublishing(null)} />}
      {deleting && (
        <Modal
          title={tx('Delete this item?', '¿Eliminar este material?')}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button className="btn" onClick={() => setDeleting(null)}>{tx('Cancel', 'Cancelar')}</button>
              <button className="btn danger solid" disabled={remove.isPending} onClick={() => remove.mutate(deleting)}>{tx('Delete', 'Eliminar')}</button>
            </>
          }
        >
          <p>{tx('It leaves the library for everyone. Files already downloaded are not affected.', 'Desaparece de la biblioteca para todos. Los archivos ya descargados no se ven afectados.')}</p>
          <ErrorAlert error={remove.error} />
        </Modal>
      )}
    </div>
  );
}
