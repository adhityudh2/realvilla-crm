import { statusOption, StatusIcon } from '@/components/status-options';
import { nextSort, sortParam, type SortState } from '@/components/sort';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ContactObject } from '@realvilla/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { InboxIcon } from 'lucide-react';
import { DataList, Pager, type Column } from '@/components/data-list';
import { FilterBar } from '@/components/filter-bar';
import { PageHeader } from '@/components/page-header';
import { SelectField } from '@/components/select-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { api } from '../../api';
import { useSession } from '../../auth';
import { useI18n } from '../../i18n';
import { useOpenFile } from '../../lib/files';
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

const STATUS: Record<string, [string, string, 'success' | 'brand' | 'muted' | 'danger']> = {
  created: ['New lead', 'Lead nuevo', 'success'],
  matched: ['Known contact', 'Contacto conocido', 'brand'],
  spam: ['Spam', 'Spam', 'muted'],
  error: ['Needs attention', 'Requiere atención', 'danger'],
};

/** What arrived from the website forms, and what the CRM did with each one. */
export function LeadsInboxPage() {
  const { tx, count, formatDate } = useI18n();
  const { flag } = useSession();
  const agentName = useAgentName();
  const [status, setStatus] = useState('');
  const [form, setForm] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const query = new URLSearchParams({ ...(status ? { status } : {}), ...(form ? { form } : {}), ...(sort ? { sort: sortParam(sort) } : {}), page: String(page) }).toString();
  const list = useQuery({
    queryKey: ['leads', 'submissions', query],
    queryFn: () => api.get<{ items: SubmissionRow[]; total: number; pageSize: number }>(`/leads/submissions?${query}`),
    placeholderData: keepPreviousData,
  });
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  const pair = (m: Record<string, [string, string, ...string[]]>, k: string) => (m[k] ? tx(m[k][0], m[k][1]) : k);
  const active = [status, form].filter(Boolean).length;
  const columns: Column<SubmissionRow>[] = [
    {
      key: 'from',
      header: tx('From', 'De'),
      mobile: 'title',
      sort: true,
      cell: (s) => (
        <div className="min-w-0">
          <div className="font-medium">{s.recordName ?? s.name}</div>
          {s.propertyCode && <div className="text-xs font-normal text-muted-foreground tabular-nums">{s.propertyCode}</div>}
        </div>
      ),
    },
    { key: 'result', header: tx('Result', 'Resultado'), mobile: 'badge', sort: true, cell: (s) => <Badge variant={STATUS[s.status]?.[2] ?? 'muted'}><StatusIcon value={s.status} />{pair(STATUS, s.status)}</Badge> },
    {
      key: 'form',
      header: tx('Form', 'Formulario'),
      mobile: 'line',
      sort: true,
      className: 'text-[13px]',
      cell: (s) => `${pair(FORM_LABELS, s.form)}${s.files > 0 ? ` · ${count(s.files, ['file', 'files'], ['archivo', 'archivos'])}` : ''}`,
    },
    { key: 'agent', header: tx('Agent', 'Agente'), hideBelow: 'lg', mobile: 'meta', sort: true, className: 'text-[13px]', cell: (s) => agentName(s.assignedUserId) || '—' },
    { key: 'received', header: tx('Received', 'Recibido'), mobile: 'meta', sort: true, className: 'whitespace-nowrap text-[13px] text-muted-foreground tabular-nums', cell: (s) => formatDate(s.receivedAt, true) },
  ];
  return (
    <div className="page">
      <PageHeader
        title={tx('Website leads', 'Leads de la web')}
        description={tx('Every form sent on the website, and the buyer or owner it went to.', 'Cada formulario enviado en la web y el comprador o propietario al que fue.')}
      />
      <FilterBar active={active} onClear={() => (setStatus(''), setForm(''), setPage(1))}>
        <SelectField
          value={status}
          onChange={(v) => (setStatus(v), setPage(1))}
          aria-label={tx('Status', 'Estado')}
          emptyLabel={tx('Any status', 'Cualquier estado')}
          options={Object.keys(STATUS).map((k) => statusOption(k, pair(STATUS, k)))}
        />
        <SelectField
          value={form}
          onChange={(v) => (setForm(v), setPage(1))}
          aria-label={tx('Form', 'Formulario')}
          emptyLabel={tx('Any form', 'Cualquier formulario')}
          options={Object.keys(FORM_LABELS).map((k) => ({ value: k, label: pair(FORM_LABELS, k) }))}
        />
      </FilterBar>
      <ErrorAlert error={list.error} />
      {list.isLoading ? (
        <Loading />
      ) : list.data?.items.length ? (
        <DataList
          rows={list.data.items}
          columns={columns}
          rowKey={(s) => s.id}
          onOpen={(s) => setOpen(s.id)}
          sort={sort}
          onSort={(key) => (setSort(nextSort(sort, key, key === 'received' ? 'desc' : 'asc')), setPage(1))}
          footer={<Pager page={page} pages={pages} onPage={setPage} label={(p, n) => tx(`Page ${p} of ${n}`, `Página ${p} de ${n}`)} />}
        />
      ) : (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon"><InboxIcon /></EmptyMedia>
            <EmptyTitle>{active ? tx('Nothing matches', 'Nada coincide') : tx('No website forms yet', 'Aún no hay formularios de la web')}</EmptyTitle>
            <EmptyDescription>
              {active
                ? tx('Clear the filters to see every form.', 'Quita los filtros para ver todos los formularios.')
                : tx(
                    'When someone sends a contact, valuation, mortgage or offer form on the website, it lands here and the CRM files it on the right buyer or owner, with the agent who looks after them.',
                    'Cuando alguien envía en la web un formulario de contacto, valoración, hipoteca u oferta, llega aquí y el CRM lo guarda en el comprador o propietario correcto, con su agente.',
                  )}
            </EmptyDescription>
          </EmptyHeader>
          {!active && flag('settings.manage') && (
            <EmptyContent>
              <Button variant="outline" asChild><Link to="/settings/website">{tx('Website settings', 'Ajustes de la web')}</Link></Button>
            </EmptyContent>
          )}
        </Empty>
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
  const openFile = useOpenFile();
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
        {s?.objectKey && s.recordId && <Button variant="outline" asChild><Link to={`${OBJECTS[s.objectKey].path}/${s.recordId}`}>{tx('Open record', 'Abrir ficha')}</Link></Button>}
        {s?.status === 'error' && manager && <Button disabled={retry.isPending} onClick={() => retry.mutate()}>{tx('Try again', 'Reintentar')}</Button>}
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
                <button type="button" key={f.fileId} className="btn small" onClick={() => openFile(`/api/leads/submissions/${s.id}/files/${f.fileId}`, { download: true, fileName: f.fileName })}>{f.fileName}</button>
              ))}
            </div>
          )}
          <ErrorAlert error={retry.error} />
        </div>
      )}
    </Modal>
  );
}
