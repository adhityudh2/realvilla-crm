import { listIcon } from '@/components/list-options';
import { stageOptions } from '@/components/status-options';
import { userOption } from '@/components/record-select';
import { useMutation } from '@tanstack/react-query';
import type { ContactObject } from '@realvilla/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useI18n } from '../../i18n';
import { ErrorAlert, Field } from '../../ui';
import { SelectField } from '@/components/select-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { AlertTriangleIcon, CheckIcon, FileSpreadsheetIcon, RotateCcwIcon } from 'lucide-react';
import { SettingsHeader, SettingsSection } from './Layout';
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

  const step = result ? 4 : preview ? 3 : job ? 2 : 1;
  const steps = [tx('File', 'Archivo'), tx('Columns and options', 'Columnas y opciones'), tx('Check', 'Revisión'), tx('Done', 'Hecho')];
  const header = (
    <>
      <SettingsHeader
        title={tx('Import contacts', 'Importar contactos')}
        description={tx('Bring buyers or owners in from an Excel or CSV file. Nothing is saved until you press Import, and people already in the CRM are found first.', 'Trae compradores o propietarios desde un Excel o CSV. No se guarda nada hasta pulsar Importar, y antes se buscan las personas que ya están en el CRM.')}
        action={job ? <Button variant="outline" onClick={reset}><RotateCcwIcon />{tx('Start again', 'Empezar de nuevo')}</Button> : undefined}
      />
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" aria-label={tx('Steps', 'Pasos')}>
        {steps.map((label, i) => {
          const n = i + 1;
          const done = n < step || (n === 4 && step === 4);
          return (
            <li key={label} className="flex items-center gap-2">
              <span
                className={cn(
                  'flex size-6 items-center justify-center rounded-full border text-xs font-medium tabular-nums',
                  done ? 'border-primary bg-primary text-primary-foreground' : n === step ? 'border-primary text-foreground' : 'text-muted-foreground',
                )}
                aria-current={n === step ? 'step' : undefined}
              >
                {done ? <CheckIcon className="size-3.5" /> : n}
              </span>
              <span className={n === step ? 'font-medium' : 'text-muted-foreground'}>{label}</span>
              {n < steps.length && <span className="mx-1 h-px w-6 bg-border" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </>
  );

  if (result) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <SettingsSection title={tx('Import finished', 'Importación terminada')}>
          <div className="flex flex-wrap gap-2">
            <Badge variant="success">{count(result.created, ['added', 'added'], ['añadido', 'añadidos'])}</Badge>
            {result.updated > 0 && <Badge variant="secondary">{count(result.updated, ['completed', 'completed'], ['completado', 'completados'])}</Badge>}
            {result.skipped > 0 && <Badge variant="outline">{tx(`${result.skipped} skipped as duplicates`, `${result.skipped} omitidos por duplicados`)}</Badge>}
            {result.failed > 0 && <Badge variant="destructive">{tx(`${result.failed} with errors`, `${result.failed} con errores`)}</Badge>}
          </div>
          {result.errors.length > 0 && (
            <ul className="list-disc pl-5 text-sm">
              {result.errors.slice(0, 50).map((e) => <li key={e.row}>{tx('Row', 'Fila')} {e.row}: {e.message}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button asChild><Link to={OBJECTS[object].path}>{tx(`Open ${OBJECTS[object].many[0].toLowerCase()}`, `Abrir ${OBJECTS[object].many[1].toLowerCase()}`)}</Link></Button>
            <Button variant="outline" onClick={reset}>{tx('Import another file', 'Importar otro archivo')}</Button>
          </div>
        </SettingsSection>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {header}

      {!job && (
        <SettingsSection title={tx('Choose the file', 'Elige el archivo')}>
          <Field label={tx('The file has', 'El archivo contiene')}>
            <ToggleGroup type="single" variant="outline" value={object} onValueChange={(v) => v && setObject(v as ContactObject)} className="w-fit">
              <ToggleGroupItem value="buyer">{tx('Buyers', 'Compradores')}</ToggleGroupItem>
              <ToggleGroupItem value="owner">{tx('Owners', 'Propietarios')}</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <Field label={tx('File', 'Archivo')} hint={tx('.xlsx or .csv, first row with the column titles, up to 10,000 rows.', '.xlsx o .csv, con los títulos en la primera fila, hasta 10.000 filas.')}>
            <Input type="file" accept=".xlsx,.csv,.txt" className="cursor-pointer" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <ErrorAlert error={upload.error} />
          <div>
            <Button disabled={!file || upload.isPending} onClick={() => upload.mutate()}>
              <FileSpreadsheetIcon />
              {upload.isPending ? tx('Reading…', 'Leyendo…') : tx('Read the file', 'Leer el archivo')}
            </Button>
          </div>
        </SettingsSection>
      )}

      {job && (
        <>
          <SettingsSection
            title={tx(`Columns in ${job.fileName}`, `Columnas de ${job.fileName}`)}
            description={tx('Pick the CRM field for each column. Columns left empty are not imported. A single column with the full name is split into first and last name.', 'Elige el campo del CRM para cada columna. Las columnas sin campo no se importan. Una sola columna con el nombre completo se separa en nombre y apellidos.')}
            action={<Badge variant="outline" className="tabular-nums">{count(job.rowCount, ['row', 'rows'], ['fila', 'filas'])}</Badge>}
          >
            <div className="divide-y rounded-lg border">
              {job.columns.map((col, i) => (
                <div key={i} className="grid gap-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_14rem] sm:items-center">
                  <span className="truncate text-sm font-medium">{col || tx(`Column ${i + 1}`, `Columna ${i + 1}`)}</span>
                  <span className="truncate text-xs text-muted-foreground">{job.sample.map((r) => r[i]).filter(Boolean).slice(0, 2).join(' · ')}</span>
                  <SelectField
                    size="sm"
                    value={mapping[String(i)] ?? ''}
                    aria-label={tx(`CRM field for ${col || `column ${i + 1}`}`, `Campo del CRM para ${col || `columna ${i + 1}`}`)}
                    emptyLabel={tx('Do not import', 'No importar')}
                    onChange={(v) => {
                      const next = { ...mapping };
                      if (v) next[String(i)] = v;
                      else delete next[String(i)];
                      setMapping(next);
                      setPreview(null);
                    }}
                    options={job.fields
                      .filter((f) => !mapped.has(f.name) || mapping[String(i)] === f.name)
                      .map((f) => ({ value: f.name, label: pick(f.labelEn, f.labelEs) }))}
                  />
                </div>
              ))}
            </div>
            {!hasName && (
              <Alert>
                <AlertTriangleIcon />
                <AlertDescription>{tx('Pick the column with the first name (or the full name).', 'Elige la columna con el nombre (o el nombre completo).')}</AlertDescription>
              </Alert>
            )}
          </SettingsSection>

          <SettingsSection title={tx('How to import', 'Cómo importar')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tx('People already in the CRM', 'Personas que ya están en el CRM')}>
                <SelectField
                  value={options.duplicateAction}
                  onChange={(v) => (setOptions({ ...options, duplicateAction: v as typeof options.duplicateAction }), setPreview(null))}
                  options={[
                    { value: 'skip', label: tx('Skip them', 'Omitirlas') },
                    { value: 'update', label: tx('Fill in their empty fields only', 'Completar solo sus campos vacíos') },
                    { value: 'create', label: tx('Add them again anyway', 'Añadirlas igualmente') },
                  ]}
                />
              </Field>
              <Field label={tx('Responsible agent', 'Agente responsable')}>
                <SelectField
                  value={options.responsibleUserId}
                  onChange={(v) => setOptions({ ...options, responsibleUserId: v })}
                  emptyLabel={tx('Me', 'Yo')}
                  options={users.map(userOption)}
                />
              </Field>
              <Field label={tx('Stage, unless the file has one', 'Etapa, si el archivo no la trae')}>
                <SelectField
                  value={options.stage}
                  onChange={(v) => setOptions({ ...options, stage: v })}
                  emptyLabel={tx('First stage', 'Primera etapa')}
                  options={stageOptions(stages.stages.filter((s) => s.isActive), pick)}
                />
              </Field>
              <Field label={tx('Lead source, unless the file has one', 'Origen, si el archivo no lo trae')}>
                <SelectField
                  value={options.leadSource}
                  onChange={(v) => setOptions({ ...options, leadSource: v })}
                  options={stages.list('lead_sources').filter((i) => i.isActive && i.key).map((i) => ({ value: i.key as string, label: pick(i.labelEn, i.labelEs), icon: listIcon('lead_sources', i.key!) }))}
                />
              </Field>
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm">
              <Checkbox className="mt-0.5" checked={options.privacyAccepted} onCheckedChange={(on) => setOptions({ ...options, privacyAccepted: on === true })} />
              <span>{tx('These people accepted the privacy notice before (on paper or by email). Record it with today’s date and the channel “Import”.', 'Estas personas aceptaron antes el aviso de privacidad (en papel o por email). Registrarlo con la fecha de hoy y el canal «Importación».')}</span>
            </label>
            <ErrorAlert error={check.error} />
            <div>
              <Button variant={preview ? 'outline' : 'default'} disabled={!hasName || check.isPending} onClick={() => check.mutate()}>
                {check.isPending ? tx('Checking…', 'Revisando…') : preview ? tx('Check again', 'Revisar de nuevo') : tx('Check the rows', 'Revisar las filas')}
              </Button>
            </div>
          </SettingsSection>

          {preview && (
            <SettingsSection title={tx('What will happen', 'Qué va a pasar')}>
              <div className="flex flex-wrap gap-2">
                <Badge variant="success">{count(preview.counts.new, ['new', 'new'], ['nuevo', 'nuevos'])}</Badge>
                <Badge variant="warning">{tx(`${preview.counts.duplicate} already in the CRM or repeated`, `${preview.counts.duplicate} ya en el CRM o repetidos`)}</Badge>
                {preview.counts.error > 0 && <Badge variant="destructive">{tx(`${preview.counts.error} with errors, not imported`, `${preview.counts.error} con errores, no se importan`)}</Badge>}
              </div>
              {preview.rows.some((r) => r.status !== 'new') && (
                <div className="max-h-90 overflow-y-auto rounded-lg border">
                  <Table>
                    <TableBody>
                      {preview.rows.filter((r) => r.status !== 'new').map((r) => (
                        <TableRow key={r.row}>
                          <TableCell className="w-20 text-xs text-muted-foreground tabular-nums">{tx('Row', 'Fila')} {r.row}</TableCell>
                          <TableCell className="font-medium">{r.name || '—'}</TableCell>
                          <TableCell className="text-sm whitespace-normal">
                            {r.status === 'duplicate' ? (
                              r.duplicateOf ? (
                                <>
                                  {tx('Already in the CRM: ', 'Ya en el CRM: ')}
                                  <Link className="text-brand-text underline-offset-4 hover:underline" to={`${OBJECTS[job.objectKey].path}/${r.duplicateOf.id}`} target="_blank">
                                    {r.duplicateOf.name ?? tx('a colleague’s record', 'ficha de un compañero')}
                                  </Link>
                                </>
                              ) : (
                                r.errors.join('; ')
                              )
                            ) : (
                              <span className="text-destructive">{r.errors.join('; ')}</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <ErrorAlert error={run.error} />
              <div>
                <Button disabled={run.isPending || preview.counts.total === preview.counts.error} onClick={() => run.mutate()}>
                  {run.isPending ? tx('Importing…', 'Importando…') : tx(`Import ${preview.counts.total - preview.counts.error} rows`, `Importar ${preview.counts.total - preview.counts.error} filas`)}
                </Button>
              </div>
            </SettingsSection>
          )}
        </>
      )}
    </div>
  );
}
