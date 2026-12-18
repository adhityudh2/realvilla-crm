import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAPPED_CHARACTERISTICS, type MappedCharacteristic, type WebsiteSettings } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, Modal, useToast } from '../../ui';
import { SaveBar } from '@/components/save-bar';
import { SwitchRow } from '@/components/switch-row';
import { UnsavedChangesGuard } from '@/components/unsaved-guard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectField } from '@/components/select-field';
import { AlertTriangleIcon, CheckCircle2Icon, DownloadIcon, ExternalLinkIcon, PlusIcon, RefreshCwIcon, Trash2Icon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { SettingsHeader, SettingsSection } from './Layout';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm break-words">{children}</div>
    </div>
  );
}
import { useWebsiteAttributes, useWebsiteSettings, useWebsiteStatus } from '../properties/shared';

const CHAR_LABELS: Record<MappedCharacteristic, [string, string]> = {
  bedrooms: ['Bedrooms', 'Dormitorios'],
  bathrooms: ['Bathrooms', 'Baños'],
  builtArea: ['Built area', 'Superficie construida'],
  usableArea: ['Usable area', 'Superficie útil'],
  plotArea: ['Plot', 'Parcela'],
};

/** Active attributes by category, standard fields already linked to one of them included. */
function attributeGroups<T extends { isActive: boolean; displayOrder: number }>(list: T[], category: (a: T) => string) {
  const out = new Map<string, T[]>();
  for (const a of [...list].filter((x) => x.isActive).sort((x, y) => x.displayOrder - y.displayOrder)) out.set(category(a), [...(out.get(category(a)) ?? []), a]);
  return out;
}

interface ImportSummary {
  found: number;
  created: number;
  updated: number;
  unchanged: number;
  problems: { code: string | null; ids: string[]; message: string }[];
}

type AttributeKind = 'number' | 'boolean' | 'select' | 'string';
const KIND_LABELS: Record<AttributeKind, [string, string]> = {
  boolean: ['Yes / no (e.g. Pool)', 'Sí / no (p. ej. Piscina)'],
  number: ['Number (e.g. Terrace size)', 'Número (p. ej. Superficie de terraza)'],
  select: ['Choice from a list (e.g. Orientation)', 'Opción de una lista (p. ej. Orientación)'],
  string: ['Free text', 'Texto libre'],
};

/** Adds an attribute on the website, so it is at once on the property form, the listing and buyer criteria. */
function NewAttributeModal({ onClose }: { onClose: () => void }) {
  const { tx, pick } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const categories = useQuery({
    queryKey: ['website', 'attribute-categories'],
    queryFn: () => api.get<{ id: string; labelEn: string; labelEs: string }[]>('/website/attribute-categories'),
  });
  const [form, setForm] = useState({ labelEn: '', labelEs: '', valueType: 'boolean' as AttributeKind, categoryId: '', unitEn: '', isMultiSelect: false });
  const [options, setOptions] = useState([{ en: '', es: '' }]);
  const m = useMutation({
    mutationFn: () =>
      api.post('/website/attributes', {
        labelEn: form.labelEn,
        labelEs: form.labelEs,
        valueType: form.valueType,
        categoryId: form.categoryId || null,
        unitEn: form.valueType === 'number' ? form.unitEn : undefined,
        options: form.valueType === 'select' ? options.filter((o) => o.en.trim() || o.es.trim()).map((o) => ({ en: o.en || o.es, es: o.es || o.en })) : undefined,
        isMultiSelect: form.valueType === 'select' ? form.isMultiSelect : undefined,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['website'] });
      await qc.invalidateQueries({ queryKey: ['metadata'] });
      toast(tx(`${form.labelEn} added to the website and the CRM.`, `${form.labelEs} añadido a la web y al CRM.`));
      onClose();
    },
  });
  const setOption = (i: number, patch: Partial<{ en: string; es: string }>) => setOptions(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  return (
    <Modal
      title={tx('New attribute', 'Nuevo atributo')}
      description={tx(
        'It is added to the website, so you can fill it on any property, it shows on the listing and buyers can ask for it. Whether it is a filter in the website search is set in Sanity Studio.',
        'Se añade a la web: podrás rellenarlo en cualquier inmueble, se verá en el anuncio y los compradores podrán pedirlo. Si sale como filtro en el buscador de la web se decide en Sanity Studio.',
      )}
      onClose={onClose}
      footer={<Button form="attribute-form" disabled={m.isPending}>{m.isPending ? tx('Adding…', 'Añadiendo…') : tx('Add to the website', 'Añadir a la web')}</Button>}
    >
      <form id="attribute-form" className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), m.mutate())}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Name in English', 'Nombre en inglés')}><Input value={form.labelEn} onChange={(e) => setForm({ ...form, labelEn: e.target.value })} required maxLength={80} autoFocus /></Field>
          <Field label={tx('Name in Spanish', 'Nombre en español')}><Input value={form.labelEs} onChange={(e) => setForm({ ...form, labelEs: e.target.value })} required maxLength={80} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('Kind of value', 'Tipo de valor')} hint={form.valueType === 'string' ? tx('Shows on the website, but buyers cannot ask for it.', 'Se ve en la web, pero los compradores no pueden pedirlo.') : undefined}>
            <SelectField value={form.valueType} onChange={(valueType) => setForm({ ...form, valueType: valueType as AttributeKind })} options={(Object.keys(KIND_LABELS) as AttributeKind[]).map((k) => ({ value: k, label: tx(...KIND_LABELS[k]) }))} />
          </Field>
          <Field label={tx('Group', 'Grupo')}>
            <SelectField
              value={form.categoryId}
              onChange={(categoryId) => setForm({ ...form, categoryId })}
              emptyLabel={tx('No group', 'Sin grupo')}
              options={(categories.data ?? []).map((c) => ({ value: c.id, label: pick(c.labelEn, c.labelEs) }))}
            />
          </Field>
        </div>
        {form.valueType === 'number' && (
          <Field label={tx('Unit (optional)', 'Unidad (opcional)')} className="sm:max-w-[calc(50%-0.5rem)]">
            <Input value={form.unitEn} onChange={(e) => setForm({ ...form, unitEn: e.target.value })} maxLength={20} placeholder="m²" />
          </Field>
        )}
        {form.valueType === 'select' && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{tx('Options', 'Opciones')}</span>
            {options.map((o, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                <Input aria-label={tx('Option in English', 'Opción en inglés')} placeholder={tx('In English', 'En inglés')} value={o.en} onChange={(e) => setOption(i, { en: e.target.value })} maxLength={80} />
                <Input aria-label={tx('Option in Spanish', 'Opción en español')} placeholder={tx('In Spanish', 'En español')} value={o.es} onChange={(e) => setOption(i, { es: e.target.value })} maxLength={80} />
                <Button type="button" variant="ghost" size="icon" aria-label={tx('Remove option', 'Quitar opción')} disabled={options.length === 1} onClick={() => setOptions(options.filter((_, j) => j !== i))}>
                  <XIcon />
                </Button>
              </div>
            ))}
            <div>
              <Button type="button" variant="outline" size="sm" onClick={() => setOptions([...options, { en: '', es: '' }])}>
                <PlusIcon /> {tx('Add option', 'Añadir opción')}
              </Button>
            </div>
            <SwitchRow className="py-0" checked={form.isMultiSelect} onChange={(isMultiSelect) => setForm({ ...form, isMultiSelect })} label={tx('A property can have several', 'Un inmueble puede tener varias')} />
          </div>
        )}
        <ErrorAlert error={m.error} />
      </form>
    </Modal>
  );
}

export function WebsitePage() {
  const { tx, pick, formatDate, count } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const status = useWebsiteStatus();
  const settings = useWebsiteSettings();
  const attributes = useWebsiteAttributes();
  const [form, setForm] = useState<WebsiteSettings | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [addingAttribute, setAddingAttribute] = useState(false);
  useEffect(() => {
    if (settings.data) setForm(settings.data);
  }, [settings.data]);

  const refreshAll = () => qc.invalidateQueries({ queryKey: ['website'] });
  const save = useMutation({
    mutationFn: () => api.put<WebsiteSettings>('/website/settings', form),
    onSuccess: (data) => {
      qc.setQueryData(['website', 'settings'], data);
      refreshAll();
      toast(tx('Saved', 'Guardado'));
    },
  });
  const catalog = useMutation({
    mutationFn: () => api.post('/website/catalog/refresh'),
    onSuccess: () => {
      refreshAll();
      qc.invalidateQueries({ queryKey: ['metadata'] });
      toast(tx('Property types and attributes loaded from the website.', 'Tipos de inmueble y atributos cargados desde la web.'));
    },
  });
  const importAll = useMutation({
    mutationFn: () => api.post<ImportSummary>('/website/import'),
    onSuccess: () => {
      refreshAll();
      qc.invalidateQueries({ queryKey: ['properties'] });
      qc.invalidateQueries({ queryKey: ['metadata'] });
    },
  });

  const purge = useMutation({
    mutationFn: () => api.post<{ removed: number; documents: number; kept: { reference: string }[] }>('/website/test-data/purge'),
    onSuccess: () => {
      setConfirmPurge(false);
      refreshAll();
      qc.invalidateQueries({ queryKey: ['properties'] });
    },
  });

  if (status.isLoading || settings.isLoading || !form) return <Loading />;
  const s = status.data!;
  const writesText = {
    off: tx('Off: the CRM never writes to the website.', 'Desactivado: el CRM nunca escribe en la web.'),
    'test-only': tx('Test only: the CRM writes only listings whose English title starts with [TEST].', 'Solo pruebas: el CRM solo escribe anuncios cuyo título en inglés empieza por [TEST].'),
    on: tx('On: the CRM writes every listing.', 'Activado: el CRM escribe todos los anuncios.'),
  }[s.writes];

  const dirty = JSON.stringify(form) !== JSON.stringify(settings.data);
  return (
    <div className="flex flex-col gap-4">
      <UnsavedChangesGuard dirty={dirty} />
      <SettingsHeader
        title={tx('Website', 'Web')}
        description={tx('How the CRM and the website on Sanity stay in step.', 'Cómo se mantienen al día el CRM y la web en Sanity.')}
        action={
          s.websiteUrl ? (
            <Button variant="outline" asChild>
              <a href={s.websiteUrl} target="_blank" rel="noreferrer">
                <ExternalLinkIcon />
                {tx('Open website', 'Abrir la web')}
              </a>
            </Button>
          ) : undefined
        }
      />
      <SettingsSection
        title={tx('Connection', 'Conexión')}
        action={
          !s.configured ? (
            <Badge variant="destructive">{tx('Not set up', 'Sin configurar')}</Badge>
          ) : !s.canWrite ? (
            <Badge variant="warning">{tx('Read only', 'Solo lectura')}</Badge>
          ) : (
            <Badge variant="success">{tx('Connected', 'Conectada')}</Badge>
          )
        }
      >
        {!s.configured && (
          <Alert variant="destructive">
            <AlertTriangleIcon />
            <AlertDescription>{tx('The website connection is not set up on the server yet.', 'La conexión con la web aún no está configurada en el servidor.')}</AlertDescription>
          </Alert>
        )}
        {s.configured && !s.canWrite && (
          <Alert>
            <AlertTriangleIcon />
            <AlertDescription>
              {tx('The CRM can read the website but cannot write to it yet: the server has no Sanity access token. Importing works; publishing waits for the token.', 'El CRM puede leer la web pero aún no puede escribir en ella: el servidor no tiene el token de acceso de Sanity. La importación funciona; publicar espera al token.')}
            </AlertDescription>
          </Alert>
        )}
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <Fact label={tx('Sanity project', 'Proyecto de Sanity')}>{s.projectId} · {s.dataset}</Fact>
          <Fact label={tx('Website', 'Web')}>
            {s.websiteUrl ? <a className="text-brand-text underline-offset-4 hover:underline" href={s.websiteUrl} target="_blank" rel="noreferrer">{s.websiteUrl}</a> : <span className="text-muted-foreground">{tx('No public site for this environment', 'Sin web pública en este entorno')}</span>}
          </Fact>
          <Fact label={tx('Writing to the website', 'Escritura en la web')}>{writesText}</Fact>
          <Fact label={tx('Changes made in Studio', 'Cambios hechos en Studio')}>
            {s.webhook ? tx('Received by webhook', 'Recibidos por webhook') : tx('No webhook set up', 'Sin webhook')}
            {s.listener && s.listener !== 'off' ? ` · ${tx('live listener', 'escucha en directo')}: ${s.listener}` : ''}
          </Fact>
          <Fact label={tx('Listings on the website', 'Anuncios en la web')}><span className="tabular-nums">{s.published}</span></Fact>
          <Fact label={tx('Sync problems', 'Errores de sincronización')}>
            <span className={s.errors ? 'font-medium text-destructive tabular-nums' : 'tabular-nums'}>{s.errors}</span>
          </Fact>
        </div>
      </SettingsSection>

      <SettingsSection
        title={tx('Import from the website', 'Importar desde la web')}
        description={tx(
          'Reads every listing on the website into the CRM, joining the English and Spanish versions. It only reads: nothing on the website changes. Running it again updates what changed and never duplicates.',
          'Lee todos los anuncios de la web en el CRM, uniendo las versiones en inglés y español. Solo lee: no cambia nada en la web. Si lo vuelves a ejecutar, actualiza lo que cambió y nunca duplica.',
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={!s.configured || importAll.isPending} onClick={() => importAll.mutate()}>
            <DownloadIcon />
            {importAll.isPending ? tx('Importing…', 'Importando…') : tx('Import listings', 'Importar anuncios')}
          </Button>
          <Button variant="outline" disabled={!s.configured || catalog.isPending} onClick={() => catalog.mutate()}>
            <RefreshCwIcon className={catalog.isPending ? 'animate-spin' : undefined} />
            {tx('Reload types and attributes', 'Recargar tipos y atributos')}
          </Button>
        </div>
        {s.lastImport && !importAll.data && (
          <p className="text-xs text-muted-foreground">
            {tx('Last import', 'Última importación')}: {formatDate(s.lastImport.at, true)} · {tx(`${s.lastImport.found} found, ${s.lastImport.created} new, ${s.lastImport.updated} updated`, `${s.lastImport.found} encontrados, ${s.lastImport.created} nuevos, ${s.lastImport.updated} actualizados`)}
          </p>
        )}
        {importAll.data && (
          <Alert variant={importAll.data.problems.length ? 'destructive' : 'default'}>
            {importAll.data.problems.length ? <AlertTriangleIcon /> : <CheckCircle2Icon />}
            <AlertDescription>
              <p>
                {tx(
                  `${importAll.data.found} listings found: ${importAll.data.created} new, ${importAll.data.updated} updated, ${importAll.data.unchanged} unchanged.`,
                  `${importAll.data.found} anuncios encontrados: ${importAll.data.created} nuevos, ${importAll.data.updated} actualizados, ${importAll.data.unchanged} sin cambios.`,
                )}
              </p>
              {importAll.data.problems.length > 0 && (
                <ul className="mt-2 list-disc pl-5">
                  {importAll.data.problems.map((p, i) => <li key={i}>{p.code ? `${p.code}: ` : ''}{p.message}</li>)}
                </ul>
              )}
            </AlertDescription>
          </Alert>
        )}
        <ErrorAlert error={importAll.error ?? catalog.error} />
      </SettingsSection>

      <SettingsSection
        title={tx('Property attributes', 'Atributos de los inmuebles')}
        action={
          s.configured && s.canWrite ? (
            <Button variant="outline" size="sm" onClick={() => setAddingAttribute(true)}>
              <PlusIcon /> {tx('New attribute', 'Nuevo atributo')}
            </Button>
          ) : undefined
        }
        description={tx(
          'One list of attributes for the whole CRM, read from the website. Each attribute you fill on a property shows on its website listing and counts when matching buyers. Bedrooms, bathrooms and areas are attributes too: the CRM keeps them as numbers so buyers can ask for a range, and links them to the website by name on its own.',
          'Una sola lista de atributos para todo el CRM, leída de la web. Cada atributo que rellenas en un inmueble se muestra en su anuncio de la web y cuenta al emparejar compradores. Dormitorios, baños y superficies también son atributos: el CRM los guarda como números para que los compradores pidan un rango, y los enlaza solo con la web por su nombre.',
        )}
      >
        {attributes.isLoading ? (
          <Loading />
        ) : !(attributes.data ?? []).length ? (
          <p className="m-0 text-sm text-muted-foreground">
            {tx('The list has not been read from the website yet. Use Reload types and attributes above.', 'Aún no se ha leído la lista de la web. Usa Recargar tipos y atributos, arriba.')}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-sm">
              {count(
                (attributes.data ?? []).filter((a) => a.isActive).length + MAPPED_CHARACTERISTICS.filter((k) => !(attributes.data ?? []).some((a) => a.mappedTo === k)).length,
                ['attribute', 'attributes'],
                ['atributo', 'atributos'],
              )}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {[...attributeGroups(attributes.data ?? [], (a) => pick(a.categoryEn, a.categoryEs) || tx('Other', 'Otros'))].map(([cat, list]) => (
                <div key={cat} className="rounded-lg border px-3 py-2.5">
                  <div className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{cat}</div>
                  <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                    {list.map((a) => (
                      <li key={a.sanityId}>
                        <Badge variant="secondary" className="font-normal">
                          {pick(a.labelEn, a.labelEs)}
                          {a.unit ? ` (${a.unit.trim()})` : ''}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            {MAPPED_CHARACTERISTICS.some((k) => !(attributes.data ?? []).some((a) => a.mappedTo === k)) && (
              <p className="m-0 text-xs text-muted-foreground">
                {tx('Only in the CRM, because the website has no attribute for it yet: ', 'Solo en el CRM, porque la web aún no tiene este atributo: ')}
                {MAPPED_CHARACTERISTICS.filter((k) => !(attributes.data ?? []).some((a) => a.mappedTo === k))
                  .map((k) => tx(CHAR_LABELS[k][0], CHAR_LABELS[k][1]))
                  .join(', ')}
                {tx('. It still counts when matching buyers.', '. Sigue contando al emparejar compradores.')}
              </p>
            )}
            <p className="m-0 text-xs text-muted-foreground">
              {s.configured && s.canWrite
                ? tx(
                    'New attribute adds one to the website and the CRM at once. One made in Sanity Studio appears here after Reload types and attributes. Free-text attributes show on the website but cannot be a buyer criterion.',
                    'Nuevo atributo lo añade a la web y al CRM a la vez. Uno creado en Sanity Studio aparece aquí tras Recargar tipos y atributos. Los atributos de texto libre se muestran en la web pero no pueden ser criterio de un comprador.',
                  )
                : tx(
                    'Adding attributes from here needs the Sanity access token on the server. Until then, add them in Sanity Studio and use Reload types and attributes. Free-text attributes show on the website but cannot be a buyer criterion.',
                    'Para añadir atributos desde aquí, el servidor necesita el token de acceso de Sanity. Mientras tanto, añádelos en Sanity Studio y usa Recargar tipos y atributos. Los atributos de texto libre se muestran en la web pero no pueden ser criterio de un comprador.',
                  )}
            </p>
          </div>
        )}
      </SettingsSection>

      <SettingsSection title={tx('Changes made on the website', 'Cambios hechos en la web')}>
        <div className="rounded-lg border px-3">
          <SwitchRow
            checked={form.acceptStudioChanges}
            onChange={(acceptStudioChanges) => setForm({ ...form, acceptStudioChanges })}
            label={tx('Copy changes made in Sanity Studio into the CRM', 'Copiar al CRM los cambios hechos en Sanity Studio')}
            description={tx('When this is off, edits in Studio stay on the website only and the CRM keeps its own version.', 'Si está desactivado, las ediciones en Studio se quedan solo en la web y el CRM mantiene su versión.')}
          />
        </div>
      </SettingsSection>

      {s.writes !== 'on' && (
        <SettingsSection
          title={tx('Test data', 'Datos de prueba')}
          description={tx(
            'Only outside production. Removes listings whose English title starts with [TEST] or whose reference starts with E2E, and the website documents the CRM made for them in the test dataset. Listings that deals or documents still use are kept.',
            'Solo fuera de producción. Elimina los anuncios cuyo título en inglés empieza por [TEST] o cuya referencia empieza por E2E, y los documentos que el CRM creó para ellos en el dataset de pruebas. Se conservan los que todavía usan operaciones o documentos.',
          )}
        >
          <div>
            <Button variant="outline" className="text-destructive hover:text-destructive" disabled={purge.isPending} onClick={() => setConfirmPurge(true)}>
              <Trash2Icon />
              {tx('Remove test data', 'Purgar datos de prueba')}
            </Button>
          </div>
          {purge.data && (
            <Alert>
              <CheckCircle2Icon />
              <AlertDescription>
                {count(purge.data.removed, ['listing removed', 'listings removed'], ['anuncio eliminado', 'anuncios eliminados'])} · {count(purge.data.documents, ['website document', 'website documents'], ['documento de la web', 'documentos de la web'])}
                {purge.data.kept.length > 0 && <> · {tx('Kept because in use', 'Conservados por estar en uso')}: {purge.data.kept.map((k) => k.reference).join(', ')}</>}
              </AlertDescription>
            </Alert>
          )}
        </SettingsSection>
      )}
      <SaveBar show={dirty} onDiscard={() => setForm(settings.data!)} onSave={() => save.mutate()} pending={save.isPending} saveLabel={tx('Save', 'Guardar')} error={save.error ? <ErrorAlert error={save.error} /> : null} />
      {addingAttribute && <NewAttributeModal onClose={() => setAddingAttribute(false)} />}
      {confirmPurge && (
        <Modal
          title={tx('Remove all test listings?', '¿Eliminar todos los anuncios de prueba?')}
          onClose={() => setConfirmPurge(false)}
          footer={<Button variant="destructive" disabled={purge.isPending} onClick={() => purge.mutate()}>{purge.isPending ? tx('Removing…', 'Eliminando…') : tx('Remove test data', 'Purgar datos de prueba')}</Button>}
        >
          <p className="text-sm">{tx('This cannot be undone.', 'No se puede deshacer.')}</p>
          <ErrorAlert error={purge.error} />
        </Modal>
      )}
    </div>
  );
}
