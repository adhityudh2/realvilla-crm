import { useMutation, useQueryClient } from '@tanstack/react-query';
import { autoAttributeMap, MAPPED_CHARACTERISTICS, type MappedCharacteristic, type WebsiteSettings } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Loading, Modal, useToast } from '../../ui';
import { SaveBar } from '@/components/save-bar';
import { SelectField } from '@/components/select-field';
import { SwitchRow } from '@/components/switch-row';
import { UnsavedChangesGuard } from '@/components/unsaved-guard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AlertTriangleIcon, CheckCircle2Icon, DownloadIcon, ExternalLinkIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react';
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

interface ImportSummary {
  found: number;
  created: number;
  updated: number;
  unchanged: number;
  problems: { code: string | null; ids: string[]; message: string }[];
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
  const [showMap, setShowMap] = useState(false);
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
  const numberAttrs = (attributes.data ?? []).filter((a) => a.valueType === 'number');
  // What the server matches by itself, for the fields nobody matched by hand.
  const autoMap = autoAttributeMap({ attributeMap: {}, attributeMapManual: [] }, attributes.data ?? []);
  // The list only shows when a field needs a look: one the website has no attribute for, or one changed by hand.
  const unmatched = MAPPED_CHARACTERISTICS.filter((k) => !(form.attributeMapManual ?? []).includes(k) && !autoMap[k]);
  const mapNeedsLook = unmatched.length > 0 || (form.attributeMapManual ?? []).length > 0;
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
        title={tx('How listings match', 'Cómo se emparejan los anuncios')}
        description={tx(
          'Bedrooms, bathrooms and areas are matched to the website attributes with the same name, automatically. Every other website attribute appears in the CRM by itself.',
          'Dormitorios, baños y superficies se emparejan solos con los atributos de la web que tienen el mismo nombre. Los demás atributos de la web aparecen solos en el CRM.',
        )}
      >
        {!mapNeedsLook && !showMap ? (
          <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
            <CheckCircle2Icon className="size-4 shrink-0 text-emerald-600" />
            <span className="min-w-0 flex-1 text-sm">
              {tx(`All ${MAPPED_CHARACTERISTICS.length} fields match the website automatically.`, `Los ${MAPPED_CHARACTERISTICS.length} campos se emparejan solos con la web.`)}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setShowMap(true)}>{tx('Show', 'Ver')}</Button>
          </div>
        ) : (
        <>
        {unmatched.length > 0 && (
          <Alert>
            <AlertTriangleIcon className="text-amber-600" />
            <AlertDescription>
              {tx(
                `The website has no attribute for ${unmatched.map((k) => CHAR_LABELS[k][0].toLowerCase()).join(', ')}. Pick one below if the website calls it something else, or leave it.`,
                `La web no tiene un atributo para ${unmatched.map((k) => CHAR_LABELS[k][1].toLowerCase()).join(', ')}. Elige uno abajo si la web lo llama de otra forma, o déjalo así.`,
              )}
            </AlertDescription>
          </Alert>
        )}
        <ul className="divide-y rounded-lg border">
          {MAPPED_CHARACTERISTICS.map((k) => {
            const manual = (form.attributeMapManual ?? []).includes(k);
            const id = manual ? (form.attributeMap[k] ?? null) : (autoMap[k] ?? null);
            const attr = numberAttrs.find((a) => a.sanityId === id);
            const attrLabel = (a: (typeof numberAttrs)[number]) => `${pick(a.labelEn, a.labelEs)}${a.unit ? ` (${a.unit.trim()})` : ''}`;
            const setManual = (on: boolean, value?: string | null) =>
              setForm({
                ...form,
                attributeMapManual: on ? [...new Set([...(form.attributeMapManual ?? []), k])] : (form.attributeMapManual ?? []).filter((f) => f !== k),
                attributeMap: { ...form.attributeMap, [k]: on ? (value === undefined ? id : value) : (autoMap[k] ?? null) },
              });
            return (
              <li key={k} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                <span className="text-sm font-medium sm:w-44 sm:shrink-0">{tx(CHAR_LABELS[k][0], CHAR_LABELS[k][1])}</span>
                {manual ? (
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <SelectField
                      className="min-w-0 flex-1"
                      value={id ?? ''}
                      onChange={(v) => setManual(true, v || null)}
                      emptyLabel={tx('Not on the website', 'No está en la web')}
                      options={numberAttrs.map((a) => ({ value: a.sanityId, label: attrLabel(a) }))}
                    />
                    <Button variant="ghost" size="sm" onClick={() => setManual(false)}>{tx('Use automatic', 'Usar automático')}</Button>
                  </div>
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {attr ? (
                      <>
                        <span className="min-w-0 truncate text-sm">{attrLabel(attr)}</span>
                        <Badge variant="secondary" className="shrink-0">{tx('Automatic', 'Automático')}</Badge>
                      </>
                    ) : (
                      <span className="min-w-0 text-sm text-muted-foreground">{tx('The website has no attribute for this yet', 'La web aún no tiene un atributo para esto')}</span>
                    )}
                    <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setManual(true)}>{tx('Change', 'Cambiar')}</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        </>
        )}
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
