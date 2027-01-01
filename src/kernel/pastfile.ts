// A tracking history file to rows of text (#1405), away from the page: a large workbook takes seconds to open.
import { parseCsv } from './intake';
import { sheetRows } from './sheets';

/** the largest file taken */
export const MAX_FILE_MB = 60;

export async function pastRows(name: string, bytes: ArrayBuffer): Promise<string[][]> {
  if (!/\.(xlsx|xlsm|xls|ods)$/i.test(name)) return parseCsv(new TextDecoder().decode(bytes), true);
  const X = await import('xlsx');
  const wb = X.read(bytes, { type: 'array', cellDates: true });
  return sheetRows(X, wb.Sheets[wb.SheetNames[0]]);
}
