/**
 * Builds a spreadsheet file in the browser and downloads it. Spanish Excel reads ";" as the column
 * separator and English Excel reads ",", so the separator follows the language. The byte-order mark
 * makes Excel read accents correctly.
 */
export type CsvCell = string | number | null | undefined;

export function toCsv(headers: string[], rows: CsvCell[][], separator: ',' | ';'): string {
  const cell = (v: CsvCell) => {
    if (v == null) return '';
    let s = String(v);
    // A cell that starts like a formula could run in the spreadsheet, so it is kept as text.
    // Phone numbers and plain amounts stay as they are.
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s)) s = `'${s}`;
    return /["\n\r,;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers, ...rows].map((r) => r.map(cell).join(separator)).join('\r\n');
}

export function downloadCsv(name: string, headers: string[], rows: CsvCell[][], locale: string) {
  const csv = toCsv(headers, rows, locale === 'es' ? ';' : ',');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Reads every page of a list endpoint with the same filters, for an export that matches what the list shows.
 * Stops after 100 pages as a guard.
 */
export async function fetchAllPages<T>(get: (query: string) => Promise<{ items: T[]; total: number }>, filters: URLSearchParams, pageSize: number): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= 100; page++) {
    const q = new URLSearchParams(filters);
    q.set('page', String(page));
    q.set('pageSize', String(pageSize));
    const res = await get(q.toString());
    all.push(...res.items);
    if (all.length >= res.total || res.items.length === 0) break;
  }
  return all;
}
