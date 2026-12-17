import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { ymd } from '../work/shared';

interface OwnerReport {
  ownerName: string;
  email: string | null;
  locale: 'en' | 'es';
  offersShown: boolean;
  properties: { id: string; reference: string; title: string }[];
  subject: string;
  html: string;
}

/** The owner report: views, enquiries, viewings with feedback and offers (brief: "Owner report"). */
export function OwnerReportModal({ ownerId, defaultLocale, canSend, onClose }: { ownerId: string; defaultLocale: 'en' | 'es'; canSend: boolean; onClose: () => void }) {
  const { tx } = useI18n();
  const toast = useToast();
  const frame = useRef<HTMLIFrameElement>(null);
  const today = new Date();
  const [from, setFrom] = useState(ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 30)));
  const [to, setTo] = useState(ymd(today));
  const [locale, setLocale] = useState<'en' | 'es'>(defaultLocale);
  const [propertyId, setPropertyId] = useState('');
  const [note, setNote] = useState('');
  const params = new URLSearchParams({ from, to, locale, ...(propertyId ? { propertyId } : {}) });
  const report = useQuery({ queryKey: ['owner-report', ownerId, params.toString()], queryFn: () => api.get<OwnerReport>(`/owners/${ownerId}/report?${params}`), enabled: !!from && !!to && from <= to });
  const send = useMutation({
    mutationFn: () => api.post<{ sent: boolean; to: string }>(`/owners/${ownerId}/report/send`, { from, to, locale, ...(propertyId ? { propertyId } : {}), ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: (r) => {
      toast(tx(`Report sent to ${r.to}`, `Informe enviado a ${r.to}`));
      onClose();
    },
  });
  const r = report.data;
  // The property choice comes from the report for all their properties.
  const [all, setAll] = useState<OwnerReport['properties']>([]);
  useEffect(() => {
    if (r && !propertyId) setAll(r.properties);
  }, [r, propertyId]);
  return (
    <Modal
      wide
      title={tx('Owner report', 'Informe al propietario')}
      onClose={onClose}
      footer={
        <>
          <button className="btn" disabled={!r} onClick={() => frame.current?.contentWindow?.print()}>{tx('Print or save as PDF', 'Imprimir o guardar en PDF')}</button>
          {canSend && (
            <button className="btn primary" disabled={!r || !r.email || !r.properties.length || send.isPending} onClick={() => send.mutate()}>
              {r?.email ? tx(`Email to ${r.email}`, `Enviar a ${r.email}`) : tx('No email on file', 'Sin email')}
            </button>
          )}
        </>
      }
    >
      <div className="stack">
        <div className="row">
          <Field label={tx('From', 'Desde')}><input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label={tx('To', 'Hasta')}><input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label={tx('Language', 'Idioma')}>
            <select className="input" value={locale} onChange={(e) => setLocale(e.target.value as 'en' | 'es')}>
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
          </Field>
          {all.length > 1 && (
            <Field label={tx('Property', 'Inmueble')}>
              <select className="input" value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
                <option value="">{tx('All their properties', 'Todos sus inmuebles')}</option>
                {all.map((p) => <option key={p.id} value={p.id}>{p.reference}</option>)}
              </select>
            </Field>
          )}
        </div>
        <ErrorAlert error={report.error} />
        {report.isLoading ? <Loading /> : r && (
          <>
            {!r.properties.length && <div className="alert warn">{tx('This owner has no linked property yet.', 'Este propietario aún no tiene inmuebles vinculados.')}</div>}
            {!r.offersShown && <p className="small muted" style={{ margin: 0 }}>{tx('Offers are left out because your role cannot see deals.', 'Las ofertas no aparecen porque tu rol no puede ver operaciones.')}</p>}
            {/* No scripts run inside; same origin only so the Print button can reach it. */}
            <iframe ref={frame} className="report-frame" title={r.subject} sandbox="allow-same-origin allow-modals" srcDoc={r.html} />
          </>
        )}
        {canSend && r?.email && (
          <Field label={tx('A personal note at the top (optional)', 'Una nota personal al principio (opcional)')}>
            <textarea className="input" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        )}
        <p className="small muted" style={{ margin: 0 }}>{tx('Buyers stay anonymous in the report.', 'Los compradores son anónimos en el informe.')}</p>
        <ErrorAlert error={send.error} />
      </div>
    </Modal>
  );
}
