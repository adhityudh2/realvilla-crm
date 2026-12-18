import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ContactObject, SUPER_ADMIN_ROLE_KEY, displayName, isValidPhone, normalizeEmail, normalizePhone, scopeOf } from '@realvilla/shared';
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import { DataSource } from 'typeorm';
import type { AuthState, RequestMeta } from '../../common/request-context';
import { FieldMetadata, ImportJob, OptionList, User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { ContactRecord, ContactsService } from '../contacts/contacts.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const MAX_ROWS = 10_000;
const MAX_COLS = 80;

/** Fields that cannot be filled from a spreadsheet. */
const NOT_IMPORTABLE = new Set(['stage', 'responsibleUserId', 'tags', 'advisorUserId', 'searchCriteria', 'privacyAcceptedAt']);

export type DuplicateAction = 'skip' | 'update' | 'create';

export interface ImportOptions {
  /** Column index → field name (custom fields as "custom.<name>"). Unmapped columns are ignored. */
  mapping: Record<string, string>;
  duplicateAction: DuplicateAction;
  responsibleUserId: string | null;
  stage: string | null;
  leadSource: string | null;
  /** Consent stated in the old records (asked for in writing at the time); stored with channel "import". */
  privacyAccepted: boolean;
}

interface RowResult {
  row: number;
  status: 'new' | 'duplicate' | 'error';
  name: string;
  errors: string[];
  duplicateOf?: { id: string; name: string | null } | null;
}

@Injectable()
export class ImportsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly contacts: ContactsService,
    private readonly audit: AuditService,
  ) {}

  private check(auth: AuthState, object: ContactObject) {
    const ctx = auth.access;
    if (ctx.role.key !== SUPER_ADMIN_ROLE_KEY && scopeOf(ctx, object, 'create') !== 'all') {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the Super Admin or a manager can import contacts.' });
    }
  }

  /** Reads a CSV or Excel file and keeps its rows for the mapping step. */
  async upload(auth: AuthState, object: ContactObject, file: { originalname: string; buffer: Buffer }) {
    this.check(auth, object);
    const rows = await readSheet(file.originalname, file.buffer);
    const nonEmpty = rows.filter((r) => r.some((c) => c.trim()));
    if (nonEmpty.length < 2) throw new BadRequestException({ code: 'BAD_FILE', message: 'The file needs a header row and at least one row of data.' });
    if (nonEmpty.length - 1 > MAX_ROWS) throw new BadRequestException({ code: 'BAD_FILE', message: `Import at most ${MAX_ROWS} rows at a time.` });
    const [header, ...data] = nonEmpty;
    const width = Math.min(Math.max(...nonEmpty.map((r) => r.length)), MAX_COLS);
    const columns = Array.from({ length: width }, (_, i) => (header[i] ?? '').trim() || `Column ${i + 1}`);
    const job = await this.db.getRepository(ImportJob).save(
      this.db.getRepository(ImportJob).create({
        objectKey: object,
        fileName: file.originalname.slice(0, 200),
        columns,
        rows: data.map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim())),
        options: {},
        createdById: auth.user.id,
      }),
    );
    const fields = await this.importableFields(object);
    return { id: job.id, objectKey: object, fileName: job.fileName, columns, rowCount: job.rows.length, sample: job.rows.slice(0, 5), suggested: suggestMapping(columns, fields), fields: fields.map(fieldInfo) };
  }

  async get(auth: AuthState, id: string) {
    const job = await this.find(id);
    this.check(auth, job.objectKey);
    const fields = await this.importableFields(job.objectKey);
    return {
      id: job.id,
      objectKey: job.objectKey,
      fileName: job.fileName,
      columns: job.columns,
      rowCount: job.rows.length,
      sample: job.rows.slice(0, 5),
      suggested: suggestMapping(job.columns, fields),
      fields: fields.map(fieldInfo),
      status: job.status,
      options: job.options,
      result: job.result,
    };
  }

  private async find(id: string) {
    const job = await this.db.getRepository(ImportJob).findOne({ where: { id } });
    if (!job) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Import not found.' });
    return job;
  }

  private async importableFields(object: ContactObject) {
    const fields = await this.db.getRepository(FieldMetadata).find({ where: { objectKey: object, isActive: true }, order: { position: 'ASC' } });
    return fields.filter((f) => !NOT_IMPORTABLE.has(f.name) && f.type !== 'FILE' && f.type !== 'RELATION');
  }

  /** Checks every row with the chosen mapping and says what would happen. Writes nothing. */
  async preview(auth: AuthState, id: string, options: ImportOptions) {
    const job = await this.find(id);
    this.check(auth, job.objectKey);
    const plan = await this.plan(auth, job, options);
    return {
      counts: count(plan.rows),
      rows: plan.rows.filter((r) => r.status !== 'new').slice(0, 300).concat(plan.rows.filter((r) => r.status === 'new').slice(0, 20)),
    };
  }

  /** Imports the rows. New records go in; duplicates follow the chosen action. */
  async run(auth: AuthState, id: string, options: ImportOptions, meta: RequestMeta) {
    const job = await this.find(id);
    this.check(auth, job.objectKey);
    if (job.status === 'done') throw new BadRequestException({ code: 'ALREADY_IMPORTED', message: 'This file was already imported. Upload it again to import it once more.' });
    const object = job.objectKey;
    const plan = await this.plan(auth, job, options);
    const first = options.stage ?? (await this.contacts.firstStage(object))?.key ?? 'new_lead';
    const result = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] as { row: number; message: string }[] };

    for (const p of plan.items) {
      if (p.result.status === 'error') {
        result.failed++;
        result.errors.push({ row: p.result.row, message: p.result.errors.join('; ') });
        continue;
      }
      try {
        await this.db.transaction(async (tx) => {
          if (p.result.status === 'duplicate' && options.duplicateAction !== 'create') {
            if (options.duplicateAction === 'skip' || !p.result.duplicateOf) {
              result.skipped++;
              return;
            }
            // Update fills only the fields that are empty in the CRM, so nobody's work is overwritten.
            const r = await this.contacts.findOrFail(object, p.result.duplicateOf.id, tx);
            const filled: string[] = [];
            for (const [k, v] of Object.entries(p.values)) {
              if (k === 'custom') continue;
              if (empty((r as any)[k])) ((r as any)[k] = v), filled.push(k);
            }
            for (const [k, v] of Object.entries((p.values.custom as Record<string, unknown>) ?? {})) {
              if (empty(r.custom?.[k])) ((r.custom = { ...(r.custom ?? {}), [k]: v }), filled.push(k));
            }
            if (filled.length) {
              r.phoneNormalized = normalizePhone(r.phone);
              r.whatsappNormalized = normalizePhone(r.whatsapp);
              r.emailNormalized = normalizeEmail(r.email);
              await this.contacts.repo(object, tx).save(r);
              await this.contacts.addActivity(tx, object, r.id, 'imported', auth.user.id, `Filled from ${job.fileName}: ${filled.join(', ')}`, { importId: job.id, row: p.result.row });
            }
            result.updated++;
            return;
          }
          const data: Record<string, unknown> = {
            ...p.values,
            stage: first,
            responsibleUserId: options.responsibleUserId,
            leadSource: (p.values.leadSource as string) ?? options.leadSource ?? 'import',
          };
          if (options.privacyAccepted) Object.assign(data, { privacyAcceptedAt: new Date(), privacyChannel: 'import' });
          const r = await this.contacts.insert(object, data as Partial<ContactRecord>, auth.user.id, tx);
          await this.contacts.addActivity(tx, object, r.id, 'imported', auth.user.id, `Imported from ${job.fileName}`, { importId: job.id, row: p.result.row });
          await this.contacts.recordConsentFromFields(tx, object, r, null, auth.user.id, 'import');
          result.created++;
        });
      } catch (e) {
        result.failed++;
        result.errors.push({ row: p.result.row, message: (e as Error).message.slice(0, 300) });
      }
    }
    job.status = 'done';
    job.options = options;
    job.result = { ...result, errors: result.errors.slice(0, 500) };
    // The raw rows are no longer needed once imported, and they hold personal data.
    job.rows = [];
    await this.db.getRepository(ImportJob).save(job);
    await this.audit.log({ userId: auth.user.id, action: `${object}.imported`, objectKey: object, summary: `${job.fileName}: ${result.created} new, ${result.updated} updated, ${result.skipped} skipped, ${result.failed} failed`, meta });
    return job.result;
  }

  private async plan(auth: AuthState, job: ImportJob, options: ImportOptions) {
    const object = job.objectKey;
    const fields = await this.importableFields(object);
    const byName = new Map(fields.map((f) => [f.isCustom ? `custom.${f.name}` : f.name, f]));
    const mapped = Object.entries(options.mapping).filter(([, name]) => name);
    for (const [col, name] of mapped) {
      if (!byName.has(name)) throw new BadRequestException({ code: 'VALIDATION', message: `“${name}” cannot be imported.` });
      if (Number(col) >= job.columns.length) throw new BadRequestException({ code: 'VALIDATION', message: `There is no column ${col}.` });
    }
    const targets = mapped.map(([, n]) => n);
    if (new Set(targets).size !== targets.length) throw new BadRequestException({ code: 'VALIDATION', message: 'Two columns go to the same field.' });
    if (!targets.includes('firstName')) throw new BadRequestException({ code: 'VALIDATION', message: 'Pick the column with the name.' });
    if (options.responsibleUserId) await this.contacts.activeUser(options.responsibleUserId);
    if (options.stage && !(await this.contacts.stages(object)).some((s) => s.key === options.stage)) throw new BadRequestException({ code: 'VALIDATION', message: 'Unknown stage.' });

    const lists = await this.db.getRepository(OptionList).find({ relations: { items: true } });
    const seen = new Map<string, number>();
    const items: { values: Record<string, unknown>; result: RowResult }[] = [];

    for (let i = 0; i < job.rows.length; i++) {
      const row = job.rows[i];
      const values: Record<string, unknown> = {};
      const errors: string[] = [];
      for (const [col, name] of mapped) {
        const f = byName.get(name)!;
        const raw = row[Number(col)] ?? '';
        if (!raw) continue;
        const v = convert(f, raw, lists);
        if (v.error) errors.push(`${f.labelEn}: ${v.error}`);
        else if (f.isCustom) values.custom = { ...((values.custom as object) ?? {}), [f.name]: v.value };
        else values[name] = v.value;
      }
      // A single "Name" column with first and last name is split.
      if (values.firstName && !mapped.some(([, n]) => n === 'lastName')) {
        const parts = String(values.firstName).split(/\s+/);
        if (parts.length > 1) ((values.firstName = parts[0]), (values.lastName = parts.slice(1).join(' ')));
      }
      if (!values.firstName) errors.push('The name is empty');
      if (!errors.length) {
        try {
          await this.contacts.validate(object, values, fields);
        } catch (e) {
          errors.push((e as any)?.response?.message ?? (e as Error).message);
        }
      }
      const result: RowResult = { row: i + 2, status: errors.length ? 'error' : 'new', name: displayName(values as any), errors };
      if (!errors.length) {
        // Same person twice in the file: the later row is a duplicate of the earlier one.
        const keys = [normalizePhone(values.phone as string), normalizePhone(values.whatsapp as string), normalizeEmail(values.email as string)].filter(Boolean) as string[];
        const earlier = keys.map((k) => seen.get(k)).find((x) => x !== undefined);
        if (earlier !== undefined) {
          result.status = 'duplicate';
          result.duplicateOf = null;
          result.errors = [`Same person as row ${earlier}`];
        } else {
          const dups = (await this.contacts.findDuplicates(auth.access, values)).filter((d) => d.objectKey === object);
          if (dups.length) ((result.status = 'duplicate'), (result.duplicateOf = { id: dups[0].id, name: dups[0].name }));
        }
        for (const k of keys) if (!seen.has(k)) seen.set(k, result.row);
      }
      items.push({ values, result });
    }
    return { items, rows: items.map((x) => x.result) };
  }

  async users() {
    return this.db.getRepository(User).find({ where: { status: 'active' }, select: { id: true, firstName: true, lastName: true } });
  }
}

const count = (rows: RowResult[]) => ({
  total: rows.length,
  new: rows.filter((r) => r.status === 'new').length,
  duplicate: rows.filter((r) => r.status === 'duplicate').length,
  error: rows.filter((r) => r.status === 'error').length,
});

const empty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

const fieldInfo = (f: FieldMetadata) => ({ name: f.isCustom ? `custom.${f.name}` : f.name, labelEn: f.labelEn, labelEs: f.labelEs, type: f.type, group: f.fieldGroupKey });

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Common column titles in Spanish and English agency spreadsheets. */
const ALIASES: Record<string, string[]> = {
  firstName: ['nombre', 'name', 'first name', 'nombre completo', 'full name', 'cliente', 'client', 'contacto', 'contact'],
  lastName: ['apellidos', 'apellido', 'last name', 'surname'],
  phone: ['telefono', 'tel', 'movil', 'phone', 'mobile', 'telefono movil', 'celular'],
  whatsapp: ['whatsapp', 'wa'],
  email: ['email', 'e mail', 'correo', 'correo electronico', 'mail'],
  notes: ['notas', 'observaciones', 'comentarios', 'notes', 'comments'],
  address: ['direccion', 'address', 'domicilio'],
  nationality: ['nacionalidad', 'nationality'],
  preferredLanguage: ['idioma', 'language'],
  maxBudget: ['presupuesto', 'presupuesto maximo', 'budget', 'max budget'],
};

export function suggestMapping(columns: string[], fields: FieldMetadata[]) {
  const out: Record<string, string> = {};
  const used = new Set<string>();
  columns.forEach((c, i) => {
    const t = fold(c);
    const f =
      fields.find((x) => !used.has(x.name) && (fold(x.labelEn) === t || fold(x.labelEs) === t || fold(x.name) === t)) ??
      fields.find((x) => !used.has(x.name) && ALIASES[x.name]?.includes(t));
    if (f) {
      out[String(i)] = f.isCustom ? `custom.${f.name}` : f.name;
      used.add(f.name);
    }
  });
  return out;
}

/** Turns spreadsheet text into a field value. Lists accept the key or the English or Spanish label. */
export function convert(f: FieldMetadata, raw: string, lists: OptionList[]): { value?: unknown; error?: string } {
  const s = raw.trim();
  switch (f.type) {
    case 'NUMBER':
    case 'MONEY':
    case 'RATING': {
      const n = parseNumber(s);
      return n === null ? { error: `“${s}” is not a number` } : { value: n };
    }
    case 'BOOLEAN': {
      const t = fold(s);
      if (['si', 'yes', 'y', 's', 'true', '1', 'x', 'verdadero'].includes(t)) return { value: true };
      if (['no', 'n', 'false', '0', 'falso'].includes(t)) return { value: false };
      return { error: `“${s}” is not yes or no` };
    }
    case 'DATE':
    case 'DATE_TIME': {
      const d = parseDate(s);
      if (!d) return { error: `“${s}” is not a date` };
      return { value: f.type === 'DATE' ? d : new Date(`${d}T00:00:00Z`) };
    }
    case 'PHONE':
      return isValidPhone(s) ? { value: s } : { error: `“${s}” is not a phone number` };
    case 'EMAIL':
      return normalizeEmail(s) ? { value: s } : { error: `“${s}” is not an email address` };
    case 'SELECT':
    case 'MULTI_SELECT': {
      const options = optionsOf(f, lists);
      if (!options) return { value: s };
      const pick = (v: string) => options.find((o) => o.keys.includes(fold(v)))?.key;
      if (f.type === 'SELECT') {
        const k = pick(s);
        return k ? { value: k } : { error: `“${s}” is not one of the choices` };
      }
      const parts = s.split(/[;,|]/).map((x) => x.trim()).filter(Boolean);
      const keys = parts.map(pick);
      const bad = parts.filter((_, i) => !keys[i]);
      return bad.length ? { error: `“${bad.join(', ')}” not among the choices` } : { value: [...new Set(keys)] };
    }
    default:
      return { value: s.slice(0, f.type === 'RICH_TEXT' ? 20_000 : 500) };
  }
}

function optionsOf(f: FieldMetadata, lists: OptionList[]) {
  const listKey = f.settings?.listKey as string | undefined;
  if (listKey) {
    const l = lists.find((x) => x.key === listKey);
    return (l?.items ?? []).map((i) => ({ key: i.key, keys: [fold(i.key), fold(i.labelEn), fold(i.labelEs)] }));
  }
  const options = f.settings?.options as string[] | undefined;
  return options?.map((o) => ({ key: o, keys: [fold(o)] })) ?? null;
}

/** Accepts 1.234,56 (Spanish), 1,234.56 (English), 250000 and "250.000 €". */
export function parseNumber(s: string): number | null {
  let t = s.replace(/[€$£\s]/g, '').replace(/eur$/i, '');
  if (!t) return null;
  const lastComma = t.lastIndexOf(',');
  const lastDot = t.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    t = lastComma > lastDot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (lastComma > -1) {
    // "250,000" is thousands; "12,5" is a decimal.
    t = /^\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, '');
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Accepts 2024-03-31, 31/03/2024, 31-03-2024 and 31.03.24 (day first, as in Spain). */
export function parseDate(s: string): string | null {
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s))) {
    [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
    if (y < 100) y += y < 70 ? 2000 : 1900;
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** First sheet of an .xlsx, or a .csv (comma or semicolon). Every cell comes back as text. */
export async function readSheet(name: string, buffer: Buffer): Promise<string[][]> {
  const lower = name.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) return parseCsv(decode(buffer));
  if (!lower.endsWith('.xlsx')) throw new BadRequestException({ code: 'BAD_FILE', message: 'Upload an Excel (.xlsx) or CSV file. Save an old .xls file as .xlsx first.' });
  if (buffer.subarray(0, 2).toString() !== 'PK') throw new BadRequestException({ code: 'BAD_FILE', message: 'This is not a valid Excel file.' });
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.read(Readable.from(buffer));
  } catch {
    throw new BadRequestException({ code: 'BAD_FILE', message: 'This Excel file could not be read.' });
  }
  const ws = wb.worksheets.find((w) => w.state === 'visible' && w.rowCount > 0) ?? wb.worksheets[0];
  if (!ws) return [];
  const out: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    if (n > MAX_ROWS + 50) return;
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, c) => {
      if (c <= MAX_COLS) cells[c - 1] = cellText(cell.value);
    });
    out[n - 1] = Array.from({ length: cells.length }, (_, i) => cells[i] ?? '');
  });
  return Array.from({ length: out.length }, (_, i) => out[i] ?? []);
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return cellText((v as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ('richText' in v) return (v as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join('');
    if ('text' in v) return String((v as ExcelJS.CellHyperlinkValue).text);
    if ('error' in v) return '';
  }
  return String(v);
}

function decode(b: Buffer) {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return b.subarray(3).toString('utf8');
  const utf8 = b.toString('utf8');
  // Excel on Windows saves CSV as Windows-1252; a replacement character means it was not UTF-8.
  return utf8.includes('\uFFFD') ? b.toString('latin1') : utf8;
}

export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') ((cell += '"'), i++);
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) (row.push(cell), (cell = ''));
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      ((row = []), (cell = ''));
      if (rows.length > MAX_ROWS + 50) break;
    } else cell += ch;
  }
  if (cell || row.length) (row.push(cell), rows.push(row));
  return rows;
}
