import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MAPPED_CHARACTERISTICS, type MappedCharacteristic, type WebsiteSettings } from '@realvilla/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field, Loading, useToast } from '../../ui';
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
      refreshAll();
      qc.invalidateQueries({ queryKey: ['properties'] });
    },
  });

  if (status.isLoading || settings.isLoading || !form) return <Loading />;
  const s = status.data!;
  const numberAttrs = (attributes.data ?? []).filter((a) => a.valueType === 'number');
  const writesText = {
    off: tx('Off: the CRM never writes to the website.', 'Desactivado: el CRM nunca escribe en la web.'),
    'test-only': tx('Test only: the CRM writes only listings whose English title starts with [TEST].', 'Solo pruebas: el CRM solo escribe anuncios cuyo título en inglés empieza por [TEST].'),
    on: tx('On: the CRM writes every listing.', 'Activado: el CRM escribe todos los anuncios.'),
  }[s.writes];

  return (
    <div className="stack">
      <div className="card card-pad stack tight">
        <h2>{tx('Website connection', 'Conexión con la web')}</h2>
        {!s.configured && (
          <div className="alert warn">
            {tx('The website connection is not set up on the server yet.', 'La conexión con la web aún no está configurada en el servidor.')}
          </div>
        )}
        {s.configured && !s.canWrite && (
          <div className="alert warn">
            {tx('The CRM can read the website but cannot write to it yet: the server has no Sanity access token. Importing works; publishing waits for the token.', 'El CRM puede leer la web pero aún no puede escribir en ella: el servidor no tiene el token de acceso de Sanity. La importación funciona; publicar espera al token.')}
          </div>
        )}
        <div className="grid2 small">
          <div><span className="muted">{tx('Sanity project', 'Proyecto de Sanity')}</span><br />{s.projectId} · {s.dataset}</div>
          <div><span className="muted">{tx('Website', 'Web')}</span><br />{s.websiteUrl ? <a href={s.websiteUrl} target="_blank" rel="noreferrer">{s.websiteUrl}</a> : <span className="muted">{tx('No public site for this environment', 'Sin web pública en este entorno')}</span>}</div>
          <div><span className="muted">{tx('Writing to the website', 'Escritura en la web')}</span><br />{writesText}</div>
          <div>
            <span className="muted">{tx('Changes made in Studio', 'Cambios hechos en Studio')}</span><br />
            {s.webhook ? tx('Received by webhook', 'Recibidos por webhook') : tx('No webhook set up', 'Sin webhook')}
            {s.listener && s.listener !== 'off' ? ` · ${tx('live listener', 'escucha en directo')}: ${s.listener}` : ''}
          </div>
          <div><span className="muted">{tx('Listings on the website', 'Anuncios en la web')}</span><br />{s.published}</div>
          <div><span className="muted">{tx('Sync problems', 'Errores de sincronización')}</span><br />{s.errors}</div>
        </div>
      </div>

      <div className="card card-pad stack tight">
        <h2>{tx('Import from the website', 'Importar desde la web')}</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {tx(
            'Reads every listing on the website into the CRM, joining the English and Spanish versions. It only reads: nothing on the website changes. Running it again updates what changed and never duplicates.',
            'Lee todos los anuncios de la web en el CRM, uniendo las versiones en inglés y español. Solo lee: no cambia nada en la web. Si lo vuelves a ejecutar, actualiza lo que cambió y nunca duplica.',
          )}
        </p>
        {s.lastImport && (
          <p className="small" style={{ margin: 0 }}>
            {tx('Last import', 'Última importación')}: {formatDate(s.lastImport.at, true)} · {tx(`${s.lastImport.found} found, ${s.lastImport.created} new, ${s.lastImport.updated} updated`, `${s.lastImport.found} encontrados, ${s.lastImport.created} nuevos, ${s.lastImport.updated} actualizados`)}
          </p>
        )}
        <div className="row">
          <button className="btn primary" disabled={!s.configured || importAll.isPending} onClick={() => importAll.mutate()}>
            {importAll.isPending ? tx('Importing…', 'Importando…') : tx('Import listings', 'Importar anuncios')}
          </button>
          <button className="btn" disabled={!s.configured || catalog.isPending} onClick={() => catalog.mutate()}>{tx('Reload types and attributes', 'Recargar tipos y atributos')}</button>
        </div>
        {importAll.data && (
          <div className={`alert ${importAll.data.problems.length ? 'warn' : 'ok'}`}>
            {tx(
              `${importAll.data.found} listings found: ${importAll.data.created} new, ${importAll.data.updated} updated, ${importAll.data.unchanged} unchanged.`,
              `${importAll.data.found} anuncios encontrados: ${importAll.data.created} nuevos, ${importAll.data.updated} actualizados, ${importAll.data.unchanged} sin cambios.`,
            )}
            {importAll.data.problems.length > 0 && (
              <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                {importAll.data.problems.map((p, i) => <li key={i}>{p.code ? `${p.code}: ` : ''}{p.message}</li>)}
              </ul>
            )}
          </div>
        )}
        <ErrorAlert error={importAll.error ?? catalog.error} />
      </div>

      {s.writes !== 'on' && (
        <div className="card card-pad stack tight">
          <h2>{tx('Test data', 'Datos de prueba')}</h2>
          <p className="muted small" style={{ margin: 0 }}>
            {tx(
              'Only outside production. Removes listings whose English title starts with [TEST] or whose reference starts with E2E, and the website documents the CRM made for them in the test dataset. Listings that deals or documents still use are kept.',
              'Solo fuera de producción. Elimina los anuncios cuyo título en inglés empieza por [TEST] o cuya referencia empieza por E2E, y los documentos que el CRM creó para ellos en el dataset de pruebas. Se conservan los que todavía usan operaciones o documentos.',
            )}
          </p>
          <div className="row">
            <button
              className="btn danger"
              disabled={purge.isPending}
              onClick={() => window.confirm(tx('Remove all test listings? This cannot be undone.', '¿Eliminar todos los anuncios de prueba? No se puede deshacer.')) && purge.mutate()}
            >
              {purge.isPending ? tx('Removing…', 'Eliminando…') : tx('Remove test data', 'Purgar datos de prueba')}
            </button>
          </div>
          {purge.data && (
            <div className="alert ok small">
              {count(purge.data.removed, ['listing removed', 'listings removed'], ['anuncio eliminado', 'anuncios eliminados'])} · {count(purge.data.documents, ['website document', 'website documents'], ['documento de la web', 'documentos de la web'])}
              {purge.data.kept.length > 0 && <> · {tx('Kept because in use', 'Conservados por estar en uso')}: {purge.data.kept.map((k) => k.reference).join(', ')}</>}
            </div>
          )}
          <ErrorAlert error={purge.error} />
        </div>
      )}

      <div className="card card-pad stack">
        <h2>{tx('How listings match', 'Cómo se emparejan los anuncios')}</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {tx(
            'The CRM has its own fields for these numbers. Pick the website attribute that shows each one, so both stay the same.',
            'El CRM tiene sus propios campos para estos números. Elige el atributo de la web que muestra cada uno, para que coincidan siempre.',
          )}
        </p>
        <div className="grid2">
          {MAPPED_CHARACTERISTICS.map((k) => (
            <Field key={k} label={tx(CHAR_LABELS[k][0], CHAR_LABELS[k][1])}>
              <select className="input" value={form.attributeMap[k] ?? ''} onChange={(e) => setForm({ ...form, attributeMap: { ...form.attributeMap, [k]: e.target.value || null } })}>
                <option value="">{tx('Not on the website', 'No está en la web')}</option>
                {numberAttrs.map((a) => <option key={a.sanityId} value={a.sanityId}>{pick(a.labelEn, a.labelEs)}{a.unit ? ` (${a.unit})` : ''}</option>)}
              </select>
            </Field>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={form.acceptStudioChanges} onChange={(e) => setForm({ ...form, acceptStudioChanges: e.target.checked })} />
          {tx('Copy changes made in Sanity Studio into the CRM', 'Copiar al CRM los cambios hechos en Sanity Studio')}
        </label>
        <p className="muted small" style={{ margin: 0 }}>
          {tx('When this is off, edits in Studio stay on the website only and the CRM keeps its own version.', 'Si está desactivado, las ediciones en Studio se quedan solo en la web y el CRM mantiene su versión.')}
        </p>
        <div className="row">
          <button className="btn primary" disabled={save.isPending || JSON.stringify(form) === JSON.stringify(settings.data)} onClick={() => save.mutate()}>{tx('Save', 'Guardar')}</button>
        </div>
        <ErrorAlert error={save.error} />
      </div>
    </div>
  );
}
