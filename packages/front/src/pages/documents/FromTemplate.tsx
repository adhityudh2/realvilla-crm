import { useMutation, useQuery } from '@tanstack/react-query';
import { DOCUMENT_TEMPLATE_KIND_LABELS, type DocumentObject, type DocumentTemplateKind, type DocumentTemplateView } from '@realvilla/shared';
import { useState } from 'react';
import { api, ApiError } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';

/** The document type a filled template is saved as. */
const CATEGORY: Record<DocumentTemplateKind, string> = {
  listing_agreement: 'listing_agreement',
  reservation: 'reservation_contract',
  viewing_sheet: 'viewing_report',
  offer: 'offer_document',
  other: 'other',
};

async function textPdf(title: string, text: string): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const margin = 20;
  const width = 210 - margin * 2;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10.5);
  let y = margin;
  for (const para of text.split('\n')) {
    const lines = para.trim() === '' ? [''] : (pdf.splitTextToSize(para, width) as string[]);
    for (const line of lines) {
      if (y > 297 - margin) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, margin, y);
      y += 5.2;
    }
  }
  pdf.setProperties({ title });
  return pdf.output('blob');
}

const printText = (title: string, text: string) => {
  const w = window.open('', '_blank', 'noopener=no');
  if (!w) return;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  w.document.write(`<!doctype html><title>${esc(title)}</title><style>body{font:14px/1.6 Georgia,serif;margin:25mm;white-space:pre-wrap}</style><body>${esc(text)}</body>`);
  w.document.close();
  w.focus();
  w.print();
};

/** Fill a document template from this record, check the text, then print it or keep it as a PDF in the documents. */
export function FromTemplateModal({ objectKey, recordId, canSave, onClose, onSaved }: { objectKey: DocumentObject; recordId: string; canSave: boolean; onClose: () => void; onSaved: () => void }) {
  const { tx, pick } = useI18n();
  const toast = useToast();
  const templates = useQuery({ queryKey: ['document-templates', objectKey], queryFn: () => api.get<DocumentTemplateView[]>(`/document-templates?context=${objectKey}`) });
  const [templateId, setTemplateId] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [sample, setSample] = useState(false);
  const chosen = templates.data?.find((t) => t.id === templateId);
  const fill = useMutation({
    mutationFn: (id: string) => api.post<{ title: string; text: string; isSample: boolean }>(`/document-templates/${id}/render`, { recordId }),
    onSuccess: (r) => {
      setTitle(r.title);
      setText(r.text);
      setSample(r.isSample);
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      const blob = await textPdf(title, text);
      const form = new FormData();
      form.append('file', new File([blob], `${title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'document'}.pdf`, { type: 'application/pdf' }));
      form.append('objectKey', objectKey);
      form.append('recordId', recordId);
      form.append('category', CATEGORY[chosen?.kind ?? 'other']);
      form.append('title', title.slice(0, 200));
      form.append('status', 'draft');
      const res = await fetch('/api/documents', { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'realvilla-crm' }, body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(res.status, data?.code ?? 'ERROR', data?.message ?? res.statusText);
    },
    onSuccess: () => {
      toast(tx('Saved in the documents as a draft', 'Guardado en documentos como borrador'));
      onSaved();
      onClose();
    },
  });
  return (
    <Modal
      title={tx('Create from a template', 'Crear desde una plantilla')}
      onClose={onClose}
      wide
      footer={
        text ? (
          <>
            <button className="btn" onClick={() => printText(title, text)}>{tx('Print', 'Imprimir')}</button>
            {canSave && <button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? tx('Saving…', 'Guardando…') : tx('Save as PDF in documents', 'Guardar como PDF en documentos')}</button>}
          </>
        ) : undefined
      }
    >
      <div className="stack">
        {templates.isLoading ? (
          <Loading />
        ) : templates.data?.length ? (
          <Field label={tx('Template', 'Plantilla')}>
            <select
              className="input"
              value={templateId}
              onChange={(e) => {
                setTemplateId(e.target.value);
                setText('');
                if (e.target.value) fill.mutate(e.target.value);
              }}
            >
              <option value="">{tx('Choose…', 'Elige…')}</option>
              {templates.data.map((t) => (
                <option key={t.id} value={t.id}>{t.name} · {pick(DOCUMENT_TEMPLATE_KIND_LABELS[t.kind].en, DOCUMENT_TEMPLATE_KIND_LABELS[t.kind].es)}</option>
              ))}
            </select>
          </Field>
        ) : (
          <p className="muted small">{tx('There are no templates for this kind of record yet. An admin adds them in Settings, Document templates.', 'Aún no hay plantillas para este tipo de ficha. Un administrador las añade en Ajustes, Plantillas de documentos.')}</p>
        )}
        {fill.isPending && <Loading />}
        {sample && text && (
          <div className="alert warn small">{tx('This template still has sample wording. Use it with clients only after the agency’s lawyer has replaced it.', 'Esta plantilla aún tiene texto de ejemplo. Úsala con clientes solo cuando el abogado de la agencia lo haya sustituido.')}</div>
        )}
        {text && (
          <>
            <Field label={tx('Title', 'Título')}>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </Field>
            <Field label={tx('Text', 'Texto')} hint={tx('Blank lines (____) are for details the record does not have; fill them here or by hand.', 'Las líneas en blanco (____) son datos que la ficha no tiene; rellénalas aquí o a mano.')}>
              <textarea className="input mono-text" rows={18} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </>
        )}
        <ErrorAlert error={fill.error ?? save.error} />
      </div>
    </Modal>
  );
}
