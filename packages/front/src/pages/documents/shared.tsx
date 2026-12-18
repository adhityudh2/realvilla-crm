import { DownloadIcon, EllipsisIcon, EyeIcon, FileTextIcon, PencilIcon, SignatureIcon, Trash2Icon, UploadIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DOCUMENT_MAX_BYTES, DOCUMENT_MIME_TYPES, DOCUMENT_STATUSES, type DocumentObject } from '@realvilla/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { useLabels } from '../properties/shared';
import { RECORD_PATH } from '../work/shared';
import { useOptionLabel } from '../deals/shared';
import { FromTemplateModal } from './FromTemplate';
import { SIGNABLE_TYPES, SignaturesModal } from './Signatures';
import { useIntegrationsAvailable } from '../../integrations';
import { useOpenFile } from '../../lib/files';

export interface DocumentRow {
  id: string;
  objectKey: DocumentObject;
  recordId: string;
  category: string;
  title: string;
  status: 'draft' | 'sent_for_signature' | 'signed' | 'expired';
  currentVersion: number;
  signedBy: string | null;
  signedAt: string | null;
  expiresAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
  sensitive: boolean;
  expired: boolean;
  createdByName: string;
  record: { id: string; name: string };
  file: { fileName: string; mimeType: string; size: number; previewable: boolean } | null;
  versions: { version: number; fileName: string; size: number; mimeType: string; uploadedByName: string; createdAt: string }[];
  canEdit: boolean;
  canDelete: boolean;
}

export const OBJECT_LABELS: Record<DocumentObject, [string, string]> = {
  buyer: ['Buyer', 'Comprador'],
  owner: ['Owner', 'Propietario'],
  property: ['Property', 'Inmueble'],
  deal: ['Deal', 'Operación'],
};

const ACCEPT = Object.keys(DOCUMENT_MIME_TYPES).join(',');

export const fileUrl = (id: string, version?: number, download = false) => {
  const q = new URLSearchParams();
  if (version) q.set('version', String(version));
  if (download) q.set('download', '1');
  const s = q.toString();
  return `/api/documents/${id}/file${s ? `?${s}` : ''}`;
};

export const formatSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** Multipart upload; the JSON helper in api.ts cannot send files. */
async function upload<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`/api${path}`, { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'realvilla-crm' }, body: form });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.code ?? 'ERROR', Array.isArray(data?.message) ? data.message.join(' ') : (data?.message ?? res.statusText));
  return data as T;
}

function checkFile(file: File, tx: (en: string, es: string) => string) {
  if (file.size > DOCUMENT_MAX_BYTES) return tx('The file is larger than 25 MB.', 'El archivo supera los 25 MB.');
  if (file.type && !DOCUMENT_MIME_TYPES[file.type]) return tx('Use a PDF, a photo (JPG, PNG, WebP, HEIC) or a Word or Excel file.', 'Usa un PDF, una foto (JPG, PNG, WebP, HEIC) o un archivo de Word o Excel.');
  return null;
}

export function DocumentStatusBadge({ d }: { d: Pick<DocumentRow, 'status' | 'expired'> }) {
  const { tx } = useI18n();
  const label = useOptionLabel();
  if (d.expired || d.status === 'expired') return <span className="badge danger">{tx('Expired', 'Caducado')}</span>;
  const cls = d.status === 'signed' ? 'ok' : d.status === 'sent_for_signature' ? 'warn' : '';
  return <span className={`badge ${cls}`}>{label(d.status)}</span>;
}

/** Add a document, or a new version of one. */
export function UploadModal({ objectKey, recordId, doc, category: presetCategory, onClose, onSaved }: { objectKey: DocumentObject; recordId: string; doc?: DocumentRow; category?: string; onClose: () => void; onSaved: () => void }) {
  const { tx, pick } = useI18n();
  const labels = useLabels();
  const option = useOptionLabel();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState(presetCategory ?? 'other');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState('draft');
  const [expiresAt, setExpiresAt] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('file', file!);
      if (doc) return upload(`/documents/${doc.id}/versions`, form);
      form.append('objectKey', objectKey);
      form.append('recordId', recordId);
      form.append('category', category);
      if (title.trim()) form.append('title', title.trim());
      form.append('status', status);
      if (expiresAt) form.append('expiresAt', expiresAt);
      return upload('/documents', form);
    },
    onSuccess: () => {
      toast(doc ? tx('New version added', 'Nueva versión añadida') : tx('Document added', 'Documento añadido'));
      onSaved();
      onClose();
    },
  });
  const categories = labels.list('document_categories').filter((i) => i.isActive || i.key === category);
  return (
    <Modal
      title={doc ? tx(`New version of ${doc.title}`, `Nueva versión de ${doc.title}`) : tx('Add a document', 'Añadir un documento')}
      onClose={onClose}
      footer={<button className="btn primary" disabled={!file || !!problem || save.isPending} onClick={() => save.mutate()}>{save.isPending ? tx('Uploading…', 'Subiendo…') : tx('Upload', 'Subir')}</button>}
    >
      <div className="stack">
        <Field label={tx('File', 'Archivo')} hint={tx('PDF, photo, Word or Excel, up to 25 MB.', 'PDF, foto, Word o Excel, hasta 25 MB.')}>
          <input
            className="input"
            type="file"
            accept={ACCEPT}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              setProblem(f ? checkFile(f, tx) : null);
              if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ''));
            }}
          />
        </Field>
        {problem && <div className="alert error">{problem}</div>}
        {!doc && (
          <>
            <div className="grid2">
              <Field label={tx('Type of document', 'Tipo de documento')}>
                <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {categories.map((c) => <option key={c.key} value={c.key}>{pick(c.labelEn, c.labelEs)}</option>)}
                </select>
              </Field>
              <Field label={tx('Status', 'Estado')}>
                <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
                  {DOCUMENT_STATUSES.filter((s) => s !== 'expired').map((s) => <option key={s} value={s}>{option(s)}</option>)}
                </select>
              </Field>
              <Field label={tx('Title', 'Título')}>
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
              </Field>
              <Field label={tx('Expires on (optional)', 'Caduca el (opcional)')} hint={tx('You get a reminder before it expires.', 'Recibirás un aviso antes de que caduque.')}>
                <input className="input" type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
              </Field>
            </div>
          </>
        )}
        <ErrorAlert error={save.error} />
      </div>
    </Modal>
  );
}

/** Edit a document's details: type, status, signature and expiry. */
function EditModal({ doc, onClose, onSaved }: { doc: DocumentRow; onClose: () => void; onSaved: () => void }) {
  const { tx, pick, formatDate } = useI18n();
  const labels = useLabels();
  const option = useOptionLabel();
  const openFile = useOpenFile();
  const [form, setForm] = useState({
    category: doc.category,
    title: doc.title,
    status: doc.status,
    signedBy: doc.signedBy ?? '',
    signedAt: doc.signedAt ?? '',
    expiresAt: doc.expiresAt ?? '',
    notes: doc.notes ?? '',
  });
  const save = useMutation({ mutationFn: () => api.patch(`/documents/${doc.id}`, form), onSuccess: () => (onSaved(), onClose()) });
  const set = (k: keyof typeof form, v: string) => setForm({ ...form, [k]: v });
  return (
    <Modal title={doc.title} wide onClose={onClose} footer={doc.canEdit && <button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</button>}>
      <div className="stack">
        <div className="grid2">
          <Field label={tx('Type of document', 'Tipo de documento')}>
            <select className="input" disabled={!doc.canEdit} value={form.category} onChange={(e) => set('category', e.target.value)}>
              {labels.list('document_categories').filter((c) => c.isActive || c.key === form.category).map((c) => <option key={c.key} value={c.key}>{pick(c.labelEn, c.labelEs)}</option>)}
            </select>
          </Field>
          <Field label={tx('Title', 'Título')}><input className="input" disabled={!doc.canEdit} value={form.title} onChange={(e) => set('title', e.target.value)} /></Field>
          <Field label={tx('Status', 'Estado')}>
            <select className="input" disabled={!doc.canEdit} value={form.status} onChange={(e) => set('status', e.target.value)}>
              {DOCUMENT_STATUSES.map((s) => <option key={s} value={s}>{option(s)}</option>)}
            </select>
          </Field>
          <Field label={tx('Expires on', 'Caduca el')}><input className="input" type="date" disabled={!doc.canEdit} value={form.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} /></Field>
          <Field label={tx('Signed by', 'Firmado por')}><input className="input" disabled={!doc.canEdit} value={form.signedBy} onChange={(e) => set('signedBy', e.target.value)} /></Field>
          <Field label={tx('Signed on', 'Firmado el')}><input className="input" type="date" disabled={!doc.canEdit} value={form.signedAt} onChange={(e) => set('signedAt', e.target.value)} /></Field>
        </div>
        <Field label={tx('Notes', 'Notas')}><textarea className="input" rows={2} disabled={!doc.canEdit} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        <div>
          <strong>{tx('Versions', 'Versiones')}</strong>
          <table className="table" style={{ marginTop: 6 }}>
            <tbody>
              {doc.versions.map((v) => (
                <tr key={v.version}>
                  <td className="small">v{v.version}{v.version === doc.currentVersion && <span className="badge ok" style={{ marginLeft: 6 }}>{tx('Current', 'Actual')}</span>}</td>
                  <td className="small">{v.fileName} · {formatSize(v.size)}</td>
                  <td className="small muted hide-mobile">{formatDate(v.createdAt, true)}{v.uploadedByName ? ` · ${v.uploadedByName}` : ''}</td>
                  <td style={{ textAlign: 'right' }}><button type="button" className="btn ghost small" onClick={() => openFile(fileUrl(doc.id, v.version, true), { download: true, fileName: v.fileName })}>{tx('Download', 'Descargar')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ErrorAlert error={save.error} />
      </div>
    </Modal>
  );
}

/** A table of documents, used on records and on the Documents page. */
export function DocumentTable({ items, showRecord, onChanged }: { items: DocumentRow[]; showRecord?: boolean; onChanged: () => void }) {
  const { tx, formatDate } = useI18n();
  const labels = useLabels();
  const [editing, setEditing] = useState<DocumentRow | null>(null);
  const [versioning, setVersioning] = useState<DocumentRow | null>(null);
  const [deleting, setDeleting] = useState<DocumentRow | null>(null);
  const [signing, setSigning] = useState<DocumentRow | null>(null);
  const available = useIntegrationsAvailable();
  const remove = useMutation({ mutationFn: (id: string) => api.del(`/documents/${id}`), onSuccess: () => (setDeleting(null), onChanged()) });
  const openFile = useOpenFile();
  const download = (d: DocumentRow) => openFile(fileUrl(d.id, undefined, true), { download: true, fileName: d.file?.fileName });
  // Clicking a row opens the document: in the browser when it can show it, otherwise as a download (audit, "Documentos").
  const open = (d: DocumentRow) => (d.file?.previewable ? openFile(fileUrl(d.id)) : d.file ? download(d) : setEditing(d));
  const canSign = (d: DocumentRow) => available.esignature && (d.canEdit || d.status === 'sent_for_signature') && !!d.file && SIGNABLE_TYPES.includes(d.file.mimeType);
  /** One main action for each status; the rest sits in "…". */
  const primary = (d: DocumentRow): { label: string; run: () => void } | null => {
    if (d.status === 'draft' && canSign(d)) return { label: tx('Sign', 'Firmar'), run: () => setSigning(d) };
    if (d.status === 'sent_for_signature' && canSign(d)) return { label: tx('Signatures', 'Firmas'), run: () => setSigning(d) };
    if ((d.status === 'expired' || d.expired) && d.canEdit) return { label: tx('New version', 'Nueva versión'), run: () => setVersioning(d) };
    if (d.file) return { label: tx('Download', 'Descargar'), run: () => download(d) };
    return null;
  };
  return (
    <>
      <Table>
        <TableBody>
          {items.map((d) => {
            const main = primary(d);
            return (
              <TableRow key={d.id} className="cursor-pointer" onClick={() => open(d)}>
                <TableCell className="max-w-0 min-w-48 whitespace-normal">
                  <div className="flex items-center gap-2 font-medium">
                    <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{d.title || labels.item('document_categories', d.category)}</span>
                  </div>
                  <div className="truncate pl-6 text-xs text-muted-foreground">
                    {labels.item('document_categories', d.category)}
                    {d.sensitive && ` · ${tx('Sensitive', 'Sensible')}`}
                    {d.currentVersion > 1 && <span className="tabular-nums">{` · v${d.currentVersion}`}</span>}
                  </div>
                </TableCell>
                {showRecord && (
                  <TableCell className="hidden text-[13px] md:table-cell">
                    <Link to={`${RECORD_PATH[d.objectKey]}/${d.recordId}`} onClick={(e) => e.stopPropagation()}>{d.record.name || tx(OBJECT_LABELS[d.objectKey][0], OBJECT_LABELS[d.objectKey][1])}</Link>
                    <div className="text-xs text-muted-foreground">{tx(OBJECT_LABELS[d.objectKey][0], OBJECT_LABELS[d.objectKey][1])}</div>
                  </TableCell>
                )}
                <TableCell><DocumentStatusBadge d={d} /></TableCell>
                <TableCell className="hidden text-[13px] text-muted-foreground tabular-nums lg:table-cell">
                  {d.expiresAt ? `${tx('Expires', 'Caduca')} ${formatDate(d.expiresAt)}` : formatDate(d.updatedAt)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                  <div className="inline-flex items-center gap-1">
                    {main && <Button size="sm" variant="outline" className="h-7" onClick={main.run}>{main.label}</Button>}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost" className="size-7" aria-label={tx('More', 'Más')}><EllipsisIcon /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {d.file?.previewable && <DropdownMenuItem onSelect={() => openFile(fileUrl(d.id))}><EyeIcon />{tx('View', 'Ver')}</DropdownMenuItem>}
                        {d.file && <DropdownMenuItem onSelect={() => download(d)}><DownloadIcon />{tx('Download', 'Descargar')}</DropdownMenuItem>}
                        {canSign(d) && <DropdownMenuItem onSelect={() => setSigning(d)}><SignatureIcon />{d.status === 'sent_for_signature' ? tx('Signatures', 'Firmas') : tx('Sign', 'Firmar')}</DropdownMenuItem>}
                        <DropdownMenuItem onSelect={() => setEditing(d)}><PencilIcon />{d.canEdit ? tx('Edit details', 'Editar datos') : tx('Details', 'Detalles')}</DropdownMenuItem>
                        {d.canEdit && <DropdownMenuItem onSelect={() => setVersioning(d)}><UploadIcon />{tx('New version', 'Nueva versión')}</DropdownMenuItem>}
                        {d.canDelete && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(d)}><Trash2Icon />{tx('Delete', 'Eliminar')}</DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {editing && <EditModal doc={editing} onClose={() => setEditing(null)} onSaved={onChanged} />}
      {versioning && <UploadModal objectKey={versioning.objectKey} recordId={versioning.recordId} doc={versioning} onClose={() => setVersioning(null)} onSaved={onChanged} />}
      {signing && <SignaturesModal doc={signing} onClose={() => setSigning(null)} onChanged={onChanged} />}
      {deleting && (
        <Modal
          title={tx('Delete this document?', '¿Eliminar este documento?')}
          onClose={() => setDeleting(null)}
          footer={<button className="btn danger solid" disabled={remove.isPending} onClick={() => remove.mutate(deleting.id)}>{tx('Delete', 'Eliminar')}</button>}
        >
          <p>{tx(`${deleting.title} and all its versions will be deleted.`, `Se eliminarán ${deleting.title} y todas sus versiones.`)}</p>
          <ErrorAlert error={remove.error} />
        </Modal>
      )}
    </>
  );
}

/** Documents on one buyer, owner, property or deal. */
export function RecordDocuments({ objectKey, recordId, canAdd, missing }: { objectKey: DocumentObject; recordId: string; canAdd: boolean; missing?: string[] }) {
  const { tx } = useI18n();
  const { can, me } = useSession();
  const qc = useQueryClient();
  const labels = useLabels();
  const key = ['documents', objectKey, recordId];
  const list = useQuery({ queryKey: key, queryFn: () => api.get<DocumentRow[]>(`/documents?objectKey=${objectKey}&recordId=${recordId}`), enabled: can('document', 'view') });
  const [adding, setAdding] = useState<string | null>(null);
  const [fromTemplate, setFromTemplate] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['documents'] });
    qc.invalidateQueries({ queryKey: ['deal'] });
  };
  if (!can('document', 'view')) return null;
  const allowed = canAdd && can('document', 'create');
  return (
    <div className="stack tight">
      <div className="row">
        <h3 style={{ margin: 0 }}>{tx('Documents', 'Documentos')}</h3>
        <span className="spacer" />
        {!me?.role.isExternal && <button className="btn small" onClick={() => setFromTemplate(true)}>{tx('Create from a template', 'Crear desde plantilla')}</button>}
        {allowed && <button className="btn small" onClick={() => setAdding('other')}>{tx('Add a document', 'Añadir un documento')}</button>}
      </div>
      {missing && missing.length > 0 && (
        <div className="alert warn small">
          {tx('Still missing: ', 'Falta: ')}
          {missing.map((c, i) => (
            <span key={c}>
              {i > 0 && ', '}
              {allowed ? <button className="btn ghost small" style={{ padding: 0 }} onClick={() => setAdding(c)}>{labels.item('document_categories', c)}</button> : labels.item('document_categories', c)}
            </span>
          ))}
        </div>
      )}
      {list.isLoading ? <Loading /> : list.data?.length ? <DocumentTable items={list.data} onChanged={refresh} /> : <p className="small muted" style={{ margin: 0 }}>{tx('No documents yet.', 'Aún no hay documentos.')}</p>}
      <ErrorAlert error={list.error} />
      {adding && <UploadModal objectKey={objectKey} recordId={recordId} category={adding} onClose={() => setAdding(null)} onSaved={refresh} />}
      {fromTemplate && <FromTemplateModal objectKey={objectKey} recordId={recordId} canSave={allowed} onClose={() => setFromTemplate(false)} onSaved={refresh} />}
    </div>
  );
}
