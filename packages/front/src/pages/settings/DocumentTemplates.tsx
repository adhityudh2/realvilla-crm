import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  COMMON_MERGE_FIELDS,
  DOCUMENT_TEMPLATE_KINDS,
  DOCUMENT_TEMPLATE_KIND_LABELS,
  MERGE_FIELDS,
  TEMPLATE_CONTEXTS,
  type DocumentTemplateKind,
  type DocumentTemplateView,
  type TemplateContext,
} from '@realvilla/shared';
import { useRef, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';

const CONTEXT_LABELS: Record<TemplateContext, { en: string; es: string }> = {
  property: { en: 'Property', es: 'Inmueble' },
  deal: { en: 'Deal', es: 'Operación' },
  buyer: { en: 'Buyer', es: 'Comprador' },
  owner: { en: 'Owner', es: 'Propietario' },
};

type Draft = { id?: string; name: string; kind: DocumentTemplateKind; context: TemplateContext; locale: 'en' | 'es'; body: string; isActive: boolean };

/** Listing agreements, reservations and viewing sheets with merge fields (brief: "document templates with merge fields"). */
export function DocumentTemplatesPage() {
  const { tx, pick } = useI18n();
  const q = useQuery({ queryKey: ['document-templates', 'all'], queryFn: () => api.get<DocumentTemplateView[]>('/document-templates') });
  const [editing, setEditing] = useState<Draft | null>(null);
  return (
    <div className="stack">
      <div className="row">
        <p className="small muted" style={{ margin: 0 }}>
          {tx(
            'Agents fill these from the Documents section of a record, check the text, and print it or keep it as a PDF. The legal wording comes from the agency’s lawyer.',
            'Los agentes las rellenan desde la sección Documentos de una ficha, revisan el texto y lo imprimen o lo guardan como PDF. El texto legal lo aporta el abogado de la agencia.',
          )}
        </p>
        <span className="spacer" />
        <button className="btn primary small" onClick={() => setEditing({ name: '', kind: 'other', context: 'property', locale: 'es', body: '', isActive: true })}>{tx('New template', 'Nueva plantilla')}</button>
      </div>
      <ErrorAlert error={q.error} />
      {q.isLoading ? (
        <Loading />
      ) : (
        <div className="card">
          <table className="table">
            <thead>
              <tr>
                <th>{tx('Name', 'Nombre')}</th>
                <th>{tx('Kind', 'Tipo')}</th>
                <th>{tx('Filled from', 'Se rellena desde')}</th>
                <th>{tx('Language', 'Idioma')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {q.data?.map((t) => (
                <tr key={t.id}>
                  <td>
                    <button className="link-button" onClick={() => setEditing({ ...t })}>{t.name}</button>
                    {t.isSample && <span className="badge warn" style={{ marginLeft: 8 }}>{tx('Sample wording', 'Texto de ejemplo')}</span>}
                    {!t.isActive && <span className="badge" style={{ marginLeft: 8 }}>{tx('Hidden', 'Oculta')}</span>}
                  </td>
                  <td>{pick(DOCUMENT_TEMPLATE_KIND_LABELS[t.kind].en, DOCUMENT_TEMPLATE_KIND_LABELS[t.kind].es)}</td>
                  <td>{pick(CONTEXT_LABELS[t.context].en, CONTEXT_LABELS[t.context].es)}</td>
                  <td>{t.locale.toUpperCase()}</td>
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <TemplateEditor draft={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TemplateEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { tx, pick } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [d, setD] = useState<Draft>(draft);
  const area = useRef<HTMLTextAreaElement>(null);
  const done = async (msg: string) => {
    await qc.invalidateQueries({ queryKey: ['document-templates'] });
    toast(msg);
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const { id, ...body } = d;
      return id ? api.patch(`/document-templates/${id}`, body) : api.post('/document-templates', body);
    },
    onSuccess: () => done(tx('Template saved', 'Plantilla guardada')),
  });
  const remove = useMutation({ mutationFn: () => api.del(`/document-templates/${d.id}`), onSuccess: () => done(tx('Template deleted', 'Plantilla eliminada')) });
  const insert = (key: string) => {
    const el = area.current;
    const token = `{{${key}}}`;
    if (!el) return setD({ ...d, body: d.body + token });
    const start = el.selectionStart ?? d.body.length;
    const end = el.selectionEnd ?? start;
    const body = d.body.slice(0, start) + token + d.body.slice(end);
    setD({ ...d, body });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };
  const fields = [...MERGE_FIELDS[d.context], ...COMMON_MERGE_FIELDS];
  return (
    <Modal
      title={d.id ? d.name || tx('Template', 'Plantilla') : tx('New template', 'Nueva plantilla')}
      onClose={onClose}
      wide
      footer={
        <>
          {d.id && <button className="btn danger" disabled={remove.isPending} onClick={() => window.confirm(tx('Delete this template?', '¿Eliminar esta plantilla?')) && remove.mutate()}>{tx('Delete', 'Eliminar')}</button>}
          <span className="spacer" />
          <button className="btn primary" disabled={!d.name.trim() || save.isPending} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</button>
        </>
      }
    >
      <div className="stack">
        <div className="grid2">
          <Field label={tx('Name', 'Nombre')}>
            <input className="input" value={d.name} maxLength={120} onChange={(e) => setD({ ...d, name: e.target.value })} />
          </Field>
          <Field label={tx('Kind', 'Tipo')}>
            <select className="input" value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value as DocumentTemplateKind })}>
              {DOCUMENT_TEMPLATE_KINDS.map((k) => <option key={k} value={k}>{pick(DOCUMENT_TEMPLATE_KIND_LABELS[k].en, DOCUMENT_TEMPLATE_KIND_LABELS[k].es)}</option>)}
            </select>
          </Field>
          <Field label={tx('Filled from', 'Se rellena desde')}>
            <select className="input" value={d.context} onChange={(e) => setD({ ...d, context: e.target.value as TemplateContext })}>
              {TEMPLATE_CONTEXTS.map((c) => <option key={c} value={c}>{pick(CONTEXT_LABELS[c].en, CONTEXT_LABELS[c].es)}</option>)}
            </select>
          </Field>
          <Field label={tx('Language', 'Idioma')}>
            <select className="input" value={d.locale} onChange={(e) => setD({ ...d, locale: e.target.value as 'en' | 'es' })}>
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
          </Field>
        </div>
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={d.isActive} onChange={(e) => setD({ ...d, isActive: e.target.checked })} />
          {tx('Agents can use it', 'Los agentes pueden usarla')}
        </label>
        <Field label={tx('Merge fields: click to insert', 'Campos: haz clic para insertar')} hint={tx('Custom fields work too, as {{buyer.custom.field_name}}.', 'Los campos personalizados también, como {{buyer.custom.nombre_campo}}.')}>
          <div className="row wrap" style={{ gap: 6 }}>
            {fields.map((f) => (
              <button key={f.key} type="button" className="chip" onClick={() => insert(f.key)}>{pick(f.label.en, f.label.es)}</button>
            ))}
          </div>
        </Field>
        <Field label={tx('Text', 'Texto')}>
          <textarea ref={area} className="input mono-text" rows={18} value={d.body} maxLength={60000} onChange={(e) => setD({ ...d, body: e.target.value })} />
        </Field>
        <ErrorAlert error={save.error ?? remove.error} />
      </div>
    </Modal>
  );
}
