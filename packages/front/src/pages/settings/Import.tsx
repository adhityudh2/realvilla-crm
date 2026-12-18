import { useMutation } from '@tanstack/react-query';
import type { ContactObject } from '@realvilla/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field } from '../../ui';
import { OBJECTS, useStages } from '../contacts/shared';
import { useDirectory } from '../properties/shared';

interface Job {
  id: string;
  objectKey: ContactObject;
  fileName: string;
  columns: string[];
  rowCount: number;
  sample: string[][];
  suggested: Record<string, string>;
  fields: { name: string; labelEn: string; labelEs: string; type: string; group: string }[];
}
interface Preview {
  counts: { total: number; new: number; duplicate: number; error: number };
  rows: { row: number; status: 'new' | 'duplicate' | 'error'; name: string; errors: string[]; duplicateOf?: { id: string; name: string | null } | null }[];
}
interface RunResult {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: { row: number; message: string }[];
}

async function uploadSheet(object: ContactObject, file: File): Promise<Job> {
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`/api/imports/${object === 'buyer' ? 'buyers' : 'owners'}`, { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'realvilla-crm' }, body });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.code ?? 'ERROR', Array.isArray(data?.message) ? data.message.join(' ') : (data?.message ?? res.statusText));
  return data as Job;
}

/** Brings existing contacts in from Excel or CSV: map the columns, check, then import. */
export function ImportPage() {
  const { tx, count, pick } = useI18n();
  const directory = useDirectory();
  const [object, setObject] = useState<ContactObject>('buyer');
  const stages = useStages(object);
  const [file, setFile] = useState<File | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [options, setOptions] = useState({ duplicateAction: 'skip' as 'skip' | 'update' | 'create', responsibleUserId: '', stage: '', leadSource: 'import', privacyAccepted: false });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);

  const body = () => ({
    mapping,
    duplicateAction: options.duplicateAction,
    responsibleUserId: options.responsibleUserId || null,
    stage: options.stage || null,
    leadSource: options.leadSource || null,
    privacyAccepted: options.privacyAccepted,
  });
  const upload = useMutation({
    mutationFn: () => uploadSheet(object, file!),
    onSuccess: (j) => {
      setJob(j);
      setMapping(j.suggested);
      setPreview(null);
      setResult(null);
    },
  });
  const check = useMutation({ mutationFn: () => api.post<Preview>(`/imports/job/${job!.id}/preview`, body()), onSuccess: setPreview });
  const run = useMutation({ mutationFn: () => api.post<RunResult>(`/imports/job/${job!.id}/run`, body()), onSuccess: setResult });
  const reset = () => (setJob(null), setFile(null), setPreview(null), setResult(null));
  const users = (directory.data ?? []).filter((u) => u.roleKey !== 'marketing_assistant');
  const mapped = new Set(Object.values(mapping));
  const hasName = mapped.has('firstName');

  if (result) {
    return (
      <div className="stack">
        <h2>{tx('Import finished', 'Importación terminada')}</h2>
        <div className="card card-pad stack">
          <div className="row">
            <span className="badge ok">{count(result.created, ['added', 'added'], ['añadido', 'añadidos'])}</span>
            {result.updated > 0 && <span className="badge gold">{count(result.updated, ['completed', 'completed'], ['completado', 'completados'])}</span>}
            {result.skipped > 0 && <span className="badge">{tx(`${result.skipped} skipped as duplicates`, `${result.skipped} omitidos por duplicados`)}</span>}
            {result.failed > 0 && <span className="badge danger">{tx(`${result.failed} with errors`, `${result.failed} con errores`)}</span>}
          </div>
          {result.errors.length > 0 && (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {result.errors.slice(0, 50).map((e) => <li key={e.row}>{tx('Row', 'Fila')} {e.row}: {e.message}</li>)}
            </ul>
          )}
          <div className="row">
            <Link className="btn primary" to={OBJECTS[object].path}>{tx(`Open ${OBJECTS[object].many[0].toLowerCase()}`, `Abrir ${OBJECTS[object].many[1].toLowerCase()}`)}</Link>
            <button className="btn" onClick={reset}>{tx('Import another file', 'Importar otro archivo')}</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div>
        <h2>{tx('Import contacts', 'Importar contactos')}</h2>
        <p className="muted">{tx('Bring buyers or owners in from an Excel or CSV file. Nothing is saved until you press Import, and people already in the CRM are found first.', 'Trae compradores o propietarios desde un Excel o CSV. No se guarda nada hasta pulsar Importar, y antes se buscan las personas que ya están en el CRM.')}</p>
      </div>

      {!job && (
        <div className="card card-pad stack">
          <div className="grid2">
            <Field label={tx('The file has', 'El archivo contiene')}>
              <select className="input" value={object} onChange={(e) => setObject(e.target.value as ContactObject)}>
                <option value="buyer">{tx('Buyers', 'Compradores')}</option>
                <option value="owner">{tx('Owners', 'Propietarios')}</option>
              </select>
            </Field>
            <Field label={tx('File', 'Archivo')} hint={tx('.xlsx or .csv, first row with the column titles, up to 10,000 rows.', '.xlsx o .csv, con los títulos en la primera fila, hasta 10.000 filas.')}>
              <input className="input" type="file" accept=".xlsx,.csv,.txt" style={{ paddingTop: 7 }} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
          </div>
          <ErrorAlert error={upload.error} />
          <div><button className="btn primary" disabled={!file || upload.isPending} onClick={() => upload.mutate()}>{upload.isPending ? tx('Reading…', 'Leyendo…') : tx('Read the file', 'Leer el archivo')}</button></div>
        </div>
      )}

      {job && (
        <>
          <div className="card card-pad stack">
            <div className="row between">
              <h3>{tx(`Columns in ${job.fileName}`, `Columnas de ${job.fileName}`)}</h3>
              <span className="small muted">{count(job.rowCount, ['row', 'rows'], ['fila', 'filas'])} · <button className="btn ghost small" onClick={reset}>{tx('Use another file', 'Usar otro archivo')}</button></span>
            </div>
            <p className="small muted">{tx('Pick the CRM field for each column. Columns left empty are not imported. A single column with the full name is split into first and last name.', 'Elige el campo del CRM para cada columna. Las columnas sin campo no se importan. Una sola columna con el nombre completo se separa en nombre y apellidos.')}</p>
            <div>
              {job.columns.map((col, i) => (
                <div className="map-cols" key={i}>
                  <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{col || tx(`Column ${i + 1}`, `Columna ${i + 1}`)}</strong>
                  <span className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{job.sample.map((r) => r[i]).filter(Boolean).slice(0, 2).join(' · ')}</span>
                  <select className="input compact" value={mapping[String(i)] ?? ''} onChange={(e) => {
                    const next = { ...mapping };
                    if (e.target.value) next[String(i)] = e.target.value;
                    else delete next[String(i)];
                    setMapping(next);
                    setPreview(null);
                  }}>
                    <option value="">{tx('Do not import', 'No importar')}</option>
                    {job.fields.map((f) => (
                      <option key={f.name} value={f.name} disabled={mapped.has(f.name) && mapping[String(i)] !== f.name}>{pick(f.labelEn, f.labelEs)}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {!hasName && <div className="alert warn">{tx('Pick the column with the first name (or the full name).', 'Elige la columna con el nombre (o el nombre completo).')}</div>}
          </div>

          <div className="card card-pad stack">
            <h3>{tx('How to import', 'Cómo importar')}</h3>
            <div className="grid2">
              <Field label={tx('People already in the CRM', 'Personas que ya están en el CRM')}>
                <select className="input" value={options.duplicateAction} onChange={(e) => (setOptions({ ...options, duplicateAction: e.target.value as typeof options.duplicateAction }), setPreview(null))}>
                  <option value="skip">{tx('Skip them', 'Omitirlas')}</option>
                  <option value="update">{tx('Fill in their empty fields only', 'Completar solo sus campos vacíos')}</option>
                  <option value="create">{tx('Add them again anyway', 'Añadirlas igualmente')}</option>
                </select>
              </Field>
              <Field label={tx('Responsible agent', 'Agente responsable')}>
                <select className="input" value={options.responsibleUserId} onChange={(e) => setOptions({ ...options, responsibleUserId: e.target.value })}>
                  <option value="">{tx('Me', 'Yo')}</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{`${u.firstName} ${u.lastName}`.trim()}</option>)}
                </select>
              </Field>
              <Field label={tx('Stage, unless the file has one', 'Etapa, si el archivo no la trae')}>
                <select className="input" value={options.stage} onChange={(e) => setOptions({ ...options, stage: e.target.value })}>
                  <option value="">{tx('First stage', 'Primera etapa')}</option>
                  {stages.stages.filter((s) => s.isActive).map((s) => <option key={s.key} value={s.key}>{pick(s.labelEn, s.labelEs)}</option>)}
                </select>
              </Field>
              <Field label={tx('Lead source, unless the file has one', 'Origen, si el archivo no lo trae')}>
                <select className="input" value={options.leadSource} onChange={(e) => setOptions({ ...options, leadSource: e.target.value })}>
                  {stages.list('lead_sources').filter((i) => i.isActive).map((i) => <option key={i.key} value={i.key}>{pick(i.labelEn, i.labelEs)}</option>)}
                </select>
              </Field>
            </div>
            <label className="check">
              <input type="checkbox" checked={options.privacyAccepted} onChange={(e) => setOptions({ ...options, privacyAccepted: e.target.checked })} />
              <span>{tx('These people accepted the privacy notice before (on paper or by email). Record it with today’s date and the channel “Import”.', 'Estas personas aceptaron antes el aviso de privacidad (en papel o por email). Registrarlo con la fecha de hoy y el canal «Importación».')}</span>
            </label>
            <ErrorAlert error={check.error} />
            <div><button className="btn" disabled={!hasName || check.isPending} onClick={() => check.mutate()}>{check.isPending ? tx('Checking…', 'Revisando…') : tx('Check the rows', 'Revisar las filas')}</button></div>
          </div>

          {preview && (
            <div className="card card-pad stack">
              <h3>{tx('What will happen', 'Qué va a pasar')}</h3>
              <div className="row">
                <span className="badge ok">{count(preview.counts.new, ['new', 'new'], ['nuevo', 'nuevos'])}</span>
                <span className="badge gold">{tx(`${preview.counts.duplicate} already in the CRM or repeated`, `${preview.counts.duplicate} ya en el CRM o repetidos`)}</span>
                {preview.counts.error > 0 && <span className="badge danger">{tx(`${preview.counts.error} with errors, not imported`, `${preview.counts.error} con errores, no se importan`)}</span>}
              </div>
              {preview.rows.some((r) => r.status !== 'new') && (
                <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
                  <table className="table">
                    <tbody>
                      {preview.rows.filter((r) => r.status !== 'new').map((r) => (
                        <tr key={r.row}>
                          <td className="small muted">{tx('Row', 'Fila')} {r.row}</td>
                          <td>{r.name || '—'}</td>
                          <td className="small">
                            {r.status === 'duplicate'
                              ? r.duplicateOf
                                ? <>{tx('Already in the CRM: ', 'Ya en el CRM: ')}<Link to={`${OBJECTS[job.objectKey].path}/${r.duplicateOf.id}`} target="_blank">{r.duplicateOf.name ?? tx('a colleague’s record', 'ficha de un compañero')}</Link></>
                                : r.errors.join('; ')
                              : <span style={{ color: 'var(--danger)' }}>{r.errors.join('; ')}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <ErrorAlert error={run.error} />
              <div>
                <button className="btn primary" disabled={run.isPending || preview.counts.total === preview.counts.error} onClick={() => run.mutate()}>
                  {run.isPending ? tx('Importing…', 'Importando…') : tx('Import', 'Importar')}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
