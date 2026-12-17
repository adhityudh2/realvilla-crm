import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ContactObject } from '@realvilla/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, Modal } from '../../ui';
import { FORM_LABELS, OBJECTS, useAgentName } from '../contacts/shared';

interface SubmissionRow {
  id: string;
  form: string;
  receivedAt: string;
  status: 'created' | 'matched' | 'spam' | 'error';
  objectKey: ContactObject | null;
  recordId: string | null;
  recordName: string | null;
  assignedUserId: string | null;
  propertyId: string | null;
  propertyCode: string | null;
  name: string;
  error: string | null;
  files: number;
}

interface SubmissionDetail extends Omit<SubmissionRow, 'files' | 'recordName' | 'name' | 'propertyCode'> {
  payload: Record<string, unknown> & { offer?: Record<string, unknown>; consent?: Record<string, unknown> };
  files: { fileId: string; kind: string; fileName: string }[];
}

const STATUS: Record<string, [string, string, string]> = {
  created: ['New lead', 'Lead nuevo', 'ok'],
  matched: ['Known contact', 'Contacto conocido', 'gold'],
  spam: ['Spam', 'Spam', ''],
  error: ['Needs attention', 'Requiere atención', 'danger'],
};

/** What arrived from the website forms, and what the CRM did with each one. */
export function LeadsInboxPage() {
  const { tx, formatDate } = useI18n();
  const agentName = useAgentName();
  const [status, setStatus] = useState('');
  const [form, setForm] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const query = new URLSearchParams({ ...(status ? { status } : {}), ...(form ? { form } : {}), page: String(page) }).toString();
  const list = useQuery({
    queryKey: ['leads', 'submissions', query],
    queryFn: () => api.get<{ items: SubmissionRow[]; total: number; pageSize: number }>(`/leads/submissions?${query}`),
    placeholderData: keepPreviousData,
  });
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  const pair = (m: Record<string, [string, string, ...string[]]>, k: string) => (m[k] ? tx(m[k][0], m[k][1]) : k);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{tx('Website leads', 'Leads de la web')}</h1>
          <p>{tx('Every form sent on the website, and the buyer or owner it went to.', 'Cada formulario enviado en la web y el comprador o propietario al que fue.')}</p>
        </div>
      </div>
      <div className="card filters">
        <select className="input" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} aria-label={tx('Status', 'Estado')}>
          <option value="">{tx('Any status', 'Cualquier estado')}</option>
          {Object.keys(STATUS).map((k) => <option key={k} value={k}>{pair(STATUS, k)}</option>)}
        </select>
        <select className="input" value={form} onChange={(e) => (setForm(e.target.value), setPage(1))} aria-label={tx('Form', 'Formulario')}>
          <option value="">{tx('Any form', 'Cualquier formulario')}</option>
          {Object.keys(FORM_LABELS).map((k) => <option key={k} value={k}>{pair(FORM_LABELS, k)}</option>)}
        </select>
      </div>
      <div className="card">
        {list.isLoading ? <Loading /> : list.data?.items.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{tx('Received', 'Recibido')}</th>
                  <th>{tx('From', 'De')}</th>
                  <th className="hide-mobile">{tx('Form', 'Formulario')}</th>
                  <th>{tx('Result', 'Resultado')}</th>
                  <th className="hide-mobile">{tx('Agent', 'Agente')}</th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((s) => (
                  <tr key={s.id} className="clickable" onClick={() => setOpen(s.id)}>
                    <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{formatDate(s.receivedAt, true)}</td>
                    <td>
                      <strong>{s.recordName ?? s.name}</strong>
                      {s.propertyCode && <div className="small muted">{s.propertyCode}</div>}
                    </td>
                    <td className="hide-mobile">{pair(FORM_LABELS, s.form)}{s.files > 0 && <span className="small muted"> · {tx(`${s.files} files`, `${s.files} archivos`)}</span>}</td>
                    <td><span className={`badge ${STATUS[s.status]?.[2] ?? ''}`}>{pair(STATUS, s.status)}</span></td>
                    <td className="hide-mobile small">{agentName(s.assignedUserId) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">{tx('No website forms yet.', 'Aún no hay formularios de la web.')}</div>
        )}
      </div>
      {pages > 1 && (
        <div className="row" style={{ marginTop: 12, justifyContent: 'center' }}>
          <button className="btn small" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
          <span className="small">{page} / {pages}</span>
          <button className="btn small" disabled={page >= pages} onClick={() => setPage(page + 1)}>›</button>
        </div>
      )}
      {open && <SubmissionModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

const FIELD_LABELS: Record<string, [string, string]> = {
  name: ['Name', 'Nombre'],
  email: ['Email', 'Email'],
  phone: ['Phone', 'Teléfono'],
  message: ['Message', 'Mensaje'],
  propertyCode: ['Property', 'Inmueble'],
  municipality: ['Municipality', 'Municipio'],
  propertyType: ['Property type', 'Tipo de inmueble'],
  address: ['Address', 'Dirección'],
  locale: ['Language', 'Idioma'],
  pageUrl: ['Page', 'Página'],
};
const OFFER_LABELS: Record<string, [string, string]> = {
  amount: ['Offer (EUR)', 'Oferta (EUR)'],
  depositAmount: ['Deposit (EUR)', 'Señal (EUR)'],
  conditions: ['Conditions', 'Condiciones'],
  idNumber: ['ID number', 'Número de documento'],
  address: ['Address', 'Dirección'],
  preferredLanguage: ['Language', 'Idioma'],
  reference: ['Offer reference', 'Referencia de la oferta'],
  validUntil: ['Valid until', 'Válida hasta'],
};

function SubmissionModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { tx } = useI18n();
  const { me } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['leads', 'submission', id], queryFn: () => api.get<SubmissionDetail>(`/leads/submissions/${id}`) });
  const retry = useMutation({
    mutationFn: () => api.post(`/leads/submissions/${id}/retry`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['leads'] }),
  });
  const s = q.data;
  const manager = me?.role.key === 'manager' || me?.role.key === 'super_admin';
  const show = (v: unknown) => (v === null || v === undefined || v === '' ? null : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return (
    <Modal title={tx('Website form', 'Formulario web')} onClose={onClose} wide footer={
      <>
        {s?.status === 'error' && manager && <button className="btn primary" disabled={retry.isPending} onClick={() => retry.mutate()}>{tx('Try again', 'Reintentar')}</button>}
        {s?.objectKey && s.recordId && <Link className="btn" to={`${OBJECTS[s.objectKey].path}/${s.recordId}`}>{tx('Open record', 'Abrir ficha')}</Link>}
      </>
    }>
      {q.isLoading ? <Loading /> : q.error || !s ? <ErrorAlert error={q.error} /> : (
        <div className="stack">
          {s.error && <div className="alert error">{s.error}</div>}
          <table className="table">
            <tbody>
              <tr><td className="muted small">{tx('Form', 'Formulario')}</td><td>{FORM_LABELS[s.form] ? tx(FORM_LABELS[s.form]![0], FORM_LABELS[s.form]![1]) : s.form}</td></tr>
              {Object.entries(FIELD_LABELS).map(([k, l]) => {
                const v = show(s.payload[k]);
                return v ? <tr key={k}><td className="muted small">{tx(l[0], l[1])}</td><td style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{v}</td></tr> : null;
              })}
              {s.payload.offer && Object.entries(OFFER_LABELS).map(([k, l]) => {
                const v = show(s.payload.offer![k]);
                return v ? <tr key={k}><td className="muted small">{tx(l[0], l[1])}</td><td>{v}</td></tr> : null;
              })}
            </tbody>
          </table>
          {s.payload.consent && (
            <div className="small">
              <strong>{tx('Consent on the form', 'Consentimiento en el formulario')}</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {(['privacy', 'contact', 'marketing'] as const).map((k) => {
                  const c = s.payload.consent as { [key: string]: unknown; wording?: Record<string, string> };
                  if (c[k] === undefined) return null;
                  return <li key={k}>{k}: {c[k] ? tx('yes', 'sí') : tx('no', 'no')}{c.wording?.[k] ? ` — “${c.wording[k]}”` : ''}</li>;
                })}
              </ul>
            </div>
          )}
          {s.files.length > 0 && (
            <div className="row">
              {s.files.map((f) => (
                <a key={f.fileId} className="btn small" href={`/api/leads/submissions/${s.id}/files/${f.fileId}`}>{f.fileName}</a>
              ))}
            </div>
          )}
          <ErrorAlert error={retry.error} />
        </div>
      )}
    </Modal>
  );
}
