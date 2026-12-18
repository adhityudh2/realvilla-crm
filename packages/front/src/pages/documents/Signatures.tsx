import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SIGNATURE_STATUS_LABELS, displayName, type DocumentObject, type SignatureRequestView } from '@realvilla/shared';
import { useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { StatusIcon } from '@/components/status-options';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import type { DocumentRow } from './shared';

export const SIGNABLE_TYPES = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

interface Signer {
  name: string;
  email: string;
}

const STATUS_CLASS: Record<string, string> = { sent: 'warn', completed: 'ok', declined: 'danger', expired: 'danger', cancelled: '', error: 'danger' };

/** The people a document goes to by default: the buyer or owner it belongs to. */
function useDefaultSigner(objectKey: DocumentObject, recordId: string) {
  return useQuery({
    queryKey: ['contact-signer', objectKey, recordId],
    enabled: objectKey === 'buyer' || objectKey === 'owner',
    queryFn: async () => {
      const r = await api.get<{ firstName?: string; lastName?: string; email?: string | null }>(`/contacts/${objectKey}/${recordId}`);
      return { name: displayName(r), email: r.email ?? '' };
    },
  });
}

/** Send a document for e-signature, and follow the requests already sent. */
export function SignaturesModal({ doc, onClose, onChanged }: { doc: DocumentRow; onClose: () => void; onChanged: () => void }) {
  const { tx, pick, formatDate } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const key = ['signatures', doc.id];
  const list = useQuery({ queryKey: key, queryFn: () => api.get<SignatureRequestView[]>(`/documents/${doc.id}/signatures`) });
  const fallback = useDefaultSigner(doc.objectKey, doc.recordId);
  const [signers, setSigners] = useState<Signer[] | null>(null);
  const [subject, setSubject] = useState(doc.title);
  const [message, setMessage] = useState('');
  const rows = signers ?? (fallback.data ? [fallback.data] : [{ name: '', email: '' }]);
  const setRow = (i: number, patch: Partial<Signer>) => setSigners(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const changed = () => {
    qc.invalidateQueries({ queryKey: key });
    onChanged();
  };
  const send = useMutation({
    mutationFn: () => api.post(`/documents/${doc.id}/signatures`, { signers: rows.filter((r) => r.name || r.email), subject, message }),
    onSuccess: () => (toast(tx('Sent for signature', 'Enviado a firmar')), changed()),
  });
  const check = useMutation({ mutationFn: (id: string) => api.post(`/signatures/${id}/check`, {}), onSuccess: changed });
  const cancel = useMutation({ mutationFn: (id: string) => api.post(`/signatures/${id}/cancel`, {}), onSuccess: changed });
  const open = list.data?.find((r) => r.status === 'sent');
  return (
    <Modal title={tx('Signatures', 'Firmas')} wide onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>{doc.title} · v{doc.currentVersion}</p>
        {list.isLoading ? <Loading /> : list.data && list.data.length > 0 && (
          <table className="table">
            <tbody>
              {list.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className={`badge ${STATUS_CLASS[r.status] ?? ''}`}><StatusIcon value={r.status} />{pick(SIGNATURE_STATUS_LABELS[r.status].en, SIGNATURE_STATUS_LABELS[r.status].es)}</span>
                    <div className="small muted">{formatDate(r.sentAt, true)} · v{r.documentVersion}{r.signedVersion ? ` → v${r.signedVersion}` : ''}</div>
                    {r.lastError && <div className="small" style={{ color: 'var(--danger)' }}>{r.lastError}</div>}
                  </td>
                  <td className="small">
                    {r.signers.map((s) => (
                      <div key={s.email}>{s.name} · {s.status === 'signed' ? tx('signed', 'firmado') : s.status === 'declined' ? tx('declined', 'rechazado') : tx('waiting', 'pendiente')}</div>
                    ))}
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {r.status === 'sent' && doc.canEdit && (
                      <>
                        <button className="btn ghost small" disabled={check.isPending} onClick={() => check.mutate(r.id)}>{tx('Check now', 'Comprobar')}</button>
                        <button className="btn ghost small danger" disabled={cancel.isPending} onClick={() => cancel.mutate(r.id)}>{tx('Cancel', 'Cancelar')}</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <ErrorAlert error={list.error ?? check.error ?? cancel.error} />
        {doc.canEdit && !open && (
          <div className="stack tight">
            <strong>{tx('Send for signature', 'Enviar a firmar')}</strong>
            {rows.map((r, i) => (
              <div className="grid2" key={i}>
                <Field label={tx('Name', 'Nombre')}><input className="input" value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} /></Field>
                <Field label="Email"><input className="input" type="email" value={r.email} onChange={(e) => setRow(i, { email: e.target.value })} /></Field>
              </div>
            ))}
            <div className="row">
              {rows.length < 10 && <button className="btn ghost small" onClick={() => setSigners([...rows, { name: '', email: '' }])}>{tx('Add a person', 'Añadir persona')}</button>}
              {rows.length > 1 && <button className="btn ghost small" onClick={() => setSigners(rows.slice(0, -1))}>{tx('Remove the last one', 'Quitar la última')}</button>}
            </div>
            <Field label={tx('Subject', 'Asunto')}><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={100} /></Field>
            <Field label={tx('Message (optional)', 'Mensaje (opcional)')}><textarea className="input" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} /></Field>
            <p className="small muted" style={{ margin: 0 }}>{tx('Each person gets an email from the signature service with a link to sign. The signed copy is saved here as a new version.', 'Cada persona recibe un email del servicio de firma con un enlace para firmar. La copia firmada se guarda aquí como nueva versión.')}</p>
            <ErrorAlert error={send.error} />
            <div><button className="btn primary" disabled={send.isPending} onClick={() => send.mutate()}>{tx('Send for signature', 'Enviar a firmar')}</button></div>
          </div>
        )}
      </div>
    </Modal>
  );
}
