import { ariaSort, SortButton, useSort } from '@/components/sort';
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
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TEMPLATE_KIND_ICON } from '@/components/list-options';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { SelectField } from '@/components/select-field';
import { SwitchRow } from '@/components/switch-row';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { CopyIcon, FilePlus2Icon, PlusIcon } from 'lucide-react';
import { SettingsHeader } from './Layout';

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
  const tsort = useSort(q.data ?? [], {
    name: (t) => t.name,
    kind: (t) => pick(DOCUMENT_TEMPLATE_KIND_LABELS[t.kind].en, DOCUMENT_TEMPLATE_KIND_LABELS[t.kind].es),
    context: (t) => pick(CONTEXT_LABELS[t.context].en, CONTEXT_LABELS[t.context].es),
    locale: (t) => t.locale,
  });
  const [params, setParams] = useSearchParams();
  const blank = (context: TemplateContext = 'property'): Draft => ({ name: '', kind: 'other', context, locale: 'es', body: '', isActive: true });
  // A link from a record's "Create from a template" opens a new template for that kind of record.
  useEffect(() => {
    const wanted = params.get('new');
    if (wanted === null) return;
    setEditing(blank((TEMPLATE_CONTEXTS as readonly string[]).includes(wanted) ? (wanted as TemplateContext) : 'property'));
    setParams((p) => {
      p.delete('new');
      return p;
    }, { replace: true });
  }, [params, setParams]);
  return (
    <div className="flex flex-col gap-4">
      <SettingsHeader
        title={tx('Document templates', 'Plantillas de documentos')}
        description={tx(
          'Agents fill these from the Documents section of a record, check the text, and print it or keep it as a PDF. The legal wording comes from the agency’s lawyer.',
          'Los agentes las rellenan desde la sección Documentos de una ficha, revisan el texto y lo imprimen o lo guardan como PDF. El texto legal lo aporta el abogado de la agencia.',
        )}
        action={
          <Button onClick={() => setEditing(blank())}>
            <PlusIcon />
            {tx('New template', 'Nueva plantilla')}
          </Button>
        }
      />
      <ErrorAlert error={q.error} />
      {q.isLoading ? (
        <Loading />
      ) : !q.data?.length ? (
        <Card className="items-center gap-3 px-6 py-10 text-center">
          <FilePlus2Icon className="size-9 text-muted-foreground" />
          <p className="font-medium">{tx('No document templates yet', 'Aún no hay plantillas de documentos')}</p>
          <p className="max-w-md text-sm text-muted-foreground">
            {tx(
              'Pick what the template is for, write the text, and click merge fields to drop in details such as the buyer’s name or the price. Agents then fill it from a record in one click.',
              'Elige para qué es la plantilla, escribe el texto y haz clic en los campos para insertar datos como el nombre del comprador o el precio. Después los agentes la rellenan desde una ficha con un clic.',
            )}
          </p>
          <Button onClick={() => setEditing(blank())}>
            <PlusIcon />
            {tx('New template', 'Nueva plantilla')}
          </Button>
        </Card>
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4" aria-sort={ariaSort(tsort.sort, 'name')}><SortButton label={tx('Name', 'Nombre')} sortKey="name" sort={tsort.sort} onSort={tsort.onSort} /></TableHead>
                <TableHead aria-sort={ariaSort(tsort.sort, 'kind')}><SortButton label={tx('Kind', 'Tipo')} sortKey="kind" sort={tsort.sort} onSort={tsort.onSort} /></TableHead>
                <TableHead className="max-md:hidden" aria-sort={ariaSort(tsort.sort, 'context')}><SortButton label={tx('Filled from', 'Se rellena desde')} sortKey="context" sort={tsort.sort} onSort={tsort.onSort} /></TableHead>
                <TableHead aria-sort={ariaSort(tsort.sort, 'locale')}><SortButton label={tx('Language', 'Idioma')} sortKey="locale" sort={tsort.sort} onSort={tsort.onSort} /></TableHead>
                <TableHead className="w-12 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {tsort.sorted.map((t) => (
                <TableRow key={t.id} className="cursor-pointer" onClick={() => setEditing({ ...t })}>
                  <TableCell className="pl-4 whitespace-normal">
                    <span className="mr-2 inline-flex size-7 items-center justify-center rounded-md bg-muted align-middle text-muted-foreground [&_svg]:size-4">{TEMPLATE_KIND_ICON[t.kind]}</span>
                    <span className="font-medium">{t.name}</span>
                    {t.isSample && <Badge variant="warning" className="ml-2">{tx('Sample wording', 'Texto de ejemplo')}</Badge>}
                    {!t.isActive && <Badge variant="secondary" className="ml-2">{tx('Hidden', 'Oculta')}</Badge>}
                  </TableCell>
                  <TableCell>{pick(DOCUMENT_TEMPLATE_KIND_LABELS[t.kind].en, DOCUMENT_TEMPLATE_KIND_LABELS[t.kind].es)}</TableCell>
                  <TableCell className="max-md:hidden">{pick(CONTEXT_LABELS[t.context].en, CONTEXT_LABELS[t.context].es)}</TableCell>
                  <TableCell>{t.locale.toUpperCase()}</TableCell>
                  <TableCell className="pr-4">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={tx('Duplicate', 'Duplicar')}
                      title={tx('Duplicate', 'Duplicar')}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing({ name: `${t.name} (${tx('copy', 'copia')})`.slice(0, 120), kind: t.kind, context: t.context, locale: t.locale, body: t.body, isActive: t.isActive });
                      }}
                    >
                      <CopyIcon />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <Modal
      title={d.id ? d.name || tx('Template', 'Plantilla') : tx('New template', 'Nueva plantilla')}
      onClose={onClose}
      wide
      footer={
        <>
          {d.id &&
            (confirmDelete ? (
              <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>{tx('Yes, delete it', 'Sí, eliminarla')}</Button>
            ) : (
              <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>{tx('Delete', 'Eliminar')}</Button>
            ))}
          <span className="flex-1" />
          <Button disabled={!d.name.trim() || save.isPending} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Name', 'Nombre')}>
            <Input value={d.name} maxLength={120} onChange={(e) => setD({ ...d, name: e.target.value })} />
          </Field>
          <Field label={tx('Kind', 'Tipo')}>
            <SelectField value={d.kind} onChange={(v) => setD({ ...d, kind: v as DocumentTemplateKind })} options={DOCUMENT_TEMPLATE_KINDS.map((k) => ({ value: k, label: pick(DOCUMENT_TEMPLATE_KIND_LABELS[k].en, DOCUMENT_TEMPLATE_KIND_LABELS[k].es) }))} />
          </Field>
          <Field label={tx('Filled from', 'Se rellena desde')}>
            <SelectField value={d.context} onChange={(v) => setD({ ...d, context: v as TemplateContext })} options={TEMPLATE_CONTEXTS.map((c) => ({ value: c, label: pick(CONTEXT_LABELS[c].en, CONTEXT_LABELS[c].es) }))} />
          </Field>
          <Field label={tx('Language', 'Idioma')}>
            <SelectField value={d.locale} onChange={(v) => setD({ ...d, locale: v as 'en' | 'es' })} options={[{ value: 'es', label: 'Español' }, { value: 'en', label: 'English' }]} />
          </Field>
        </div>
        <SwitchRow className="py-0" checked={d.isActive} onChange={(v) => setD({ ...d, isActive: v })} label={tx('Agents can use it', 'Los agentes pueden usarla')} />
        <Field label={tx('Merge fields: click to insert', 'Campos: haz clic para insertar')} hint={tx('Custom fields work too, as {{buyer.custom.field_name}}.', 'Los campos personalizados también, como {{buyer.custom.nombre_campo}}.')}>
          <div className="flex flex-wrap gap-1.5">
            {fields.map((f) => (
              <Button key={f.key} type="button" variant="outline" size="xs" className="rounded-full" onClick={() => insert(f.key)}>{pick(f.label.en, f.label.es)}</Button>
            ))}
          </div>
        </Field>
        <Field label={tx('Text', 'Texto')}>
          <Textarea ref={area} className="min-h-72 font-mono text-xs" rows={18} value={d.body} maxLength={60000} onChange={(e) => setD({ ...d, body: e.target.value })} />
        </Field>
        <ErrorAlert error={save.error ?? remove.error} />
      </div>
    </Modal>
  );
}
