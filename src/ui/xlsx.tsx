// SheetJS, loaded the first time someone imports or exports a spreadsheet (#317). It ships as its own file in
// the artifact folder, so the first screen does not download it and nothing is fetched from a CDN.
import { useState } from 'react';
import { fileName, sheetRows, toWorkbook, type SheetSpec } from '@/kernel/sheets';
import { parseCsv } from '@/kernel/intake';
import { Btn } from './bits';

export const loadXlsx = () => import('xlsx');

/** The reader itself did not load, as when the connection is gone: nothing is known of the file, so it is not to blame (#2160). */
export class NoReader extends Error {
  constructor() {
    super('The page could not load its Excel reader. Check your connection and choose the file again.');
  }
}
/** What to say of a file that could not be opened: the reader's own words when it was the reader, and not the file. */
export const readError = (e: unknown, otherwise = 'That file couldn’t be read. Use Excel (.xlsx) or CSV.') => (e instanceof NoReader ? e.message : otherwise);
const reader = <T,>(load: Promise<T>): Promise<T> => load.catch(() => Promise.reject(new NoReader()));

/** A file's first sheet as rows of text cells (CSV is read without SheetJS). */
export async function readFileRows(f: File, exact = false, preserveCsvRows = false): Promise<string[][]> {
  if (/\.(xlsx|xlsm|xls|ods)$/i.test(f.name)) {
    const X = await reader(loadXlsx());
    const wb = X.read(await f.arrayBuffer(), { type: 'array', cellDates: exact });
    const ws = wb.Sheets[wb.SheetNames[0]];
    // the spreadsheet importer reads cell values (sheetRows); the status-file intake keeps the shown text
    if (exact) return sheetRows(X, ws);
    return (X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true }) as unknown[][]).map((r) => r.map((x) => String(x ?? '').trim()));
  }
  return parseCsv(await f.text(), preserveCsvRows);
}

/** Every sheet of a workbook as rows of cell values (#371); a CSV file is one sheet named after the file. */
export async function readFileSheets(f: File): Promise<{ name: string; rows: string[][] }[]> {
  if (/\.(xlsx|xlsm|xls|ods)$/i.test(f.name)) {
    const X = await reader(loadXlsx());
    const wb = X.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
    return wb.SheetNames.map((name) => ({ name, rows: sheetRows(X, wb.Sheets[name]) }));
  }
  return [{ name: f.name.replace(/\.[^.]+$/, ''), rows: parseCsv(await f.text()) }];
}

/** Every sheet of a file for the "Connect your data" reader (#1204): merged cells filled in, date cells as yyyy-mm-dd. */
export async function readTables(f: File, preserveCsvRows = false): Promise<{ name: string; rows: string[][] }[]> {
  if (!/\.(xlsx|xlsm|xls|ods)$/i.test(f.name)) return [{ name: f.name.replace(/\.[^.]+$/, ''), rows: parseCsv(await f.text(), preserveCsvRows) }];
  const [X, { sheetTable }] = await reader(Promise.all([loadXlsx(), import('@/kernel/sheetclean')]));
  const wb = X.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
  return wb.SheetNames.map((name) => ({ name, rows: sheetTable(X, wb.Sheets[name]) }));
}

/** Rows of text cells as an .xlsx file, for sample files. */
export async function rowsToFile(rows: string[][], name: string): Promise<File> {
  const X = await loadXlsx();
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), 'Sheet1');
  const buf = X.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([buf], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function saveFile(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function downloadWorkbook(spec: SheetSpec, now = Date.now()) {
  const X = await loadXlsx();
  const buf = X.write(toWorkbook(X, spec, now), { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  saveFile(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName(spec.title, now));
}

/** "Export to Excel" for a table: the spec is built when clicked, so a big table costs nothing until then. `save` makes the file another way,
 *  or opens a sample made with the same library. */
export function ExportXlsx({ label = 'Export to Excel', kind = 'line', className, onDone, ...make }: ({ spec: () => SheetSpec } | { save: () => Promise<void> }) & { label?: string; kind?: 'line' | 'ghost'; className?: string; /** once the file has been handed to the browser */ onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false); // the writer itself did not load
  const press = async () => {
    setBusy(true);
    setGone(false);
    try {
      try {
        await loadXlsx();
      } catch {
        return setGone(true);
      }
      await ('save' in make ? make.save() : downloadWorkbook(make.spec()));
      onDone?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Btn busy={busy} kind={kind} className={className} disabled={busy} onClick={press}>
        {busy ? 'Preparing…' : label}
      </Btn>
      {gone && (
        <span role="alert" className="text-small text-red print:hidden">
          The Excel file could not be made. Check your connection and press it again.
        </span>
      )}
    </>
  );
}
