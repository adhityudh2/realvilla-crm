import type { MediaGroup, MediaImage, MediaItem, PropertyMedia } from '@realvilla/shared';
import { useRef, useState } from 'react';
import { ApiError } from '../../api';
import { useI18n } from '../../i18n';
import { useToast } from '../../ui';
import { PropertyImage } from './shared';
import { ImagesIcon, Rotate3dIcon } from 'lucide-react';
import { Segmented } from '@/components/select-field';

const newKey = () => Math.random().toString(36).slice(2, 14);

async function uploadImage(file: File): Promise<MediaImage> {
  const body = new FormData();
  body.append('file', file);
  const res = await fetch('/api/media/images', { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'realvilla-crm' }, body });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.code ?? 'ERROR', data?.message ?? res.statusText);
  return { key: newKey(), fileId: data.id, assetId: data.sanityAssetId ?? null, captionEn: null, captionEs: null };
}

function Thumb({ img, label, onRemove, onCover, isCover, disabled }: { img: MediaImage; label?: string; onRemove?: () => void; onCover?: () => void; isCover?: boolean; disabled?: boolean }) {
  const { tx } = useI18n();

  return (
    <figure className={`media-thumb${isCover ? ' cover' : ''}`}>
      <PropertyImage img={img} width={360} alt={label ?? ''} className="h-full w-full" />
      {!img.assetId && <span className="badge gold media-new">{tx('Not sent yet', 'Aún no enviada')}</span>}
      {!disabled && (
        <div className="media-actions">
          {onCover && !isCover && <button type="button" className="btn small" onClick={onCover}>{tx('Use as cover', 'Usar de portada')}</button>}
          {onRemove && <button type="button" className="btn small ghost" onClick={onRemove} aria-label={tx('Remove', 'Quitar')}>✕</button>}
        </div>
      )}
    </figure>
  );
}

function UploadButton({ onFiles, label, multiple = true }: { onFiles: (files: File[]) => void; label: string; multiple?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn small" onClick={() => input.current?.click()}>{label}</button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple={multiple} hidden onChange={(e) => (onFiles([...(e.target.files ?? [])]), (e.target.value = ''))} />
    </>
  );
}

function ItemView({ item, disabled, onRemove, onCover }: { item: MediaItem; disabled: boolean; onRemove: () => void; onCover: () => void }) {
  const { tx } = useI18n();
  if (item.kind === 'image') return <Thumb img={item} disabled={disabled} onRemove={onRemove} onCover={onCover} />;
  return (
    <figure className="media-thumb">
      {item.thumbnail ? <Thumb img={item.thumbnail} disabled /> : <div className="media-missing">{item.kind === 'youtube' ? 'YouTube' : tx('Video', 'Vídeo')}</div>}
      <figcaption className="small">{item.kind === 'youtube' ? item.url : tx('Video uploaded in Studio', 'Vídeo subido en Studio')}</figcaption>
      {!disabled && <div className="media-actions"><button type="button" className="btn small ghost" onClick={onRemove} aria-label={tx('Remove', 'Quitar')}>✕</button></div>}
    </figure>
  );
}

/** Cover photo plus the website's gallery groups (photos, YouTube videos and virtual tours). */
export function MediaEditor({ value, onChange, disabled }: { value: PropertyMedia; onChange: (m: PropertyMedia) => void; disabled: boolean }) {
  const { tx, errorText } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(0);

  const upload = async (files: File[], place: (imgs: MediaImage[]) => void) => {
    setBusy((n) => n + files.length);
    const done: MediaImage[] = [];
    for (const f of files) {
      try {
        done.push(await uploadImage(f));
      } catch (e) {
        toast(e instanceof ApiError ? `${f.name}: ${errorText(e)}` : tx('Upload failed.', 'No se pudo subir.'), true);
      } finally {
        setBusy((n) => n - 1);
      }
    }
    if (done.length) place(done);
  };
  const setGroup = (key: string, patch: Partial<MediaGroup>) => onChange({ ...value, groups: value.groups.map((g) => (g.key === key ? { ...g, ...patch } : g)) });
  const move = (i: number, d: -1 | 1) => {
    const groups = [...value.groups];
    const j = i + d;
    if (j < 0 || j >= groups.length) return;
    [groups[i], groups[j]] = [groups[j]!, groups[i]!];
    onChange({ ...value, groups });
  };

  return (
    <div className="stack">
      <div>
        <h3>{tx('Cover photo', 'Foto de portada')}</h3>
        <p className="muted small">{tx('Shown in listings and when the page is shared.', 'Se muestra en los listados y al compartir la página.')}</p>
        <div className="media-grid">
          {value.cover ? (
            <Thumb img={value.cover} isCover disabled={disabled} onRemove={() => onChange({ ...value, cover: null })} />
          ) : (
            <div className="media-missing">{tx('No cover yet', 'Sin portada')}</div>
          )}
        </div>
        {!disabled && (
          <div className="row" style={{ marginTop: 8 }}>
            <UploadButton multiple={false} label={value.cover ? tx('Replace cover', 'Cambiar portada') : tx('Upload cover', 'Subir portada')} onFiles={(f) => upload(f, ([img]) => onChange({ ...value, cover: img! }))} />
          </div>
        )}
      </div>

      {value.groups.map((g, i) => (
        <div key={g.key} className="media-group">
          <div className="row between">
            <div className="row" style={{ flex: 1 }}>
              <input className="input" value={g.titleEn} placeholder={tx('Group title (English)', 'Título del grupo (inglés)')} onChange={(e) => setGroup(g.key, { titleEn: e.target.value })} disabled={disabled} />
              <input className="input" value={g.titleEs} placeholder={tx('Group title (Spanish)', 'Título del grupo (español)')} onChange={(e) => setGroup(g.key, { titleEs: e.target.value })} disabled={disabled} />
              <Segmented
                size="sm"
                className="shrink-0"
                disabled={disabled}
                value={g.type}
                onChange={(v) => setGroup(g.key, { type: v })}
                options={[
                  { value: 'regular' as MediaGroup['type'], label: tx('Photos and videos', 'Fotos y vídeos'), icon: <ImagesIcon /> },
                  { value: 'virtualTour' as MediaGroup['type'], label: tx('Virtual tour', 'Visita virtual'), icon: <Rotate3dIcon /> },
                ]}
              />
            </div>
            {!disabled && (
              <div className="row">
                <button type="button" className="btn small ghost" onClick={() => move(i, -1)} aria-label={tx('Move up', 'Subir')}>↑</button>
                <button type="button" className="btn small ghost" onClick={() => move(i, 1)} aria-label={tx('Move down', 'Bajar')}>↓</button>
                <button type="button" className="btn small ghost" onClick={() => onChange({ ...value, groups: value.groups.filter((x) => x.key !== g.key) })}>{tx('Remove group', 'Quitar grupo')}</button>
              </div>
            )}
          </div>
          {g.type === 'virtualTour' && (
            <input className="input" style={{ marginTop: 8 }} type="url" placeholder={tx('Floorfy tour address', 'Dirección de la visita de Floorfy')} value={g.floorfyUrl ?? ''} onChange={(e) => setGroup(g.key, { floorfyUrl: e.target.value || null })} disabled={disabled} />
          )}
          <div className="media-grid">
            {g.items.map((it) => (
              <ItemView
                key={it.key}
                item={it}
                disabled={disabled}
                onRemove={() => setGroup(g.key, { items: g.items.filter((x) => x.key !== it.key) })}
                onCover={() => it.kind === 'image' && onChange({ ...value, cover: { ...it, key: newKey() } })}
              />
            ))}
          </div>
          {!disabled && (
            <div className="row" style={{ marginTop: 8 }}>
              <UploadButton label={tx('Add photos', 'Añadir fotos')} onFiles={(f) => upload(f, (imgs) => setGroup(g.key, { items: [...g.items, ...imgs.map((img) => ({ kind: 'image' as const, ...img }))] }))} />
              <YoutubeAdd onAdd={(url) => setGroup(g.key, { items: [...g.items, { kind: 'youtube', key: newKey(), url }] })} />
            </div>
          )}
        </div>
      ))}

      {!disabled && (
        <div className="row">
          <button
            type="button"
            className="btn"
            onClick={() => onChange({ ...value, groups: [...value.groups, { key: newKey(), titleEn: 'Photos', titleEs: 'Fotos', type: 'regular', items: [] }] })}
          >
            {tx('Add a gallery group', 'Añadir un grupo de galería')}
          </button>
          {busy > 0 && <span className="muted small">{tx(`Uploading ${busy}…`, `Subiendo ${busy}…`)}</span>}
        </div>
      )}
      <p className="muted small">
        {tx(
          'New photos stay in the CRM until the listing is sent to the website. Videos uploaded in Studio are kept as they are.',
          'Las fotos nuevas se quedan en el CRM hasta que el anuncio se envía a la web. Los vídeos subidos en Studio se mantienen.',
        )}
      </p>
    </div>
  );
}

function YoutubeAdd({ onAdd }: { onAdd: (url: string) => void }) {
  const { tx } = useI18n();
  const [url, setUrl] = useState('');
  const valid = /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(url.trim());
  return (
    <span className="row" style={{ gap: 6 }}>
      <input className="input" type="url" placeholder={tx('YouTube address', 'Dirección de YouTube')} value={url} onChange={(e) => setUrl(e.target.value)} style={{ width: 240 }} />
      <button type="button" className="btn small" disabled={!valid} onClick={() => (onAdd(url.trim()), setUrl(''))}>{tx('Add video', 'Añadir vídeo')}</button>
    </span>
  );
}
