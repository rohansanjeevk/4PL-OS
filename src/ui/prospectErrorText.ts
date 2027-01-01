import type { RowError } from '../kernel/sheets';

/** Words shown beside an audit row; this does not change how the file is read. */
export function prospectErrorText(error: RowError): string {
  const { row, msg } = error;
  const at = `Row ${row}: `;
  // what the whole file is, and not a fault in a row
  if (/^This (?:looks like|doesn’t look like)/.test(msg)) return msg;
  if (/^Missing columns: /.test(msg)) return `Column headings: The file is missing these column headings: ${msg.slice('Missing columns: '.length)}. Add the headings to the file or choose the matching columns below.`;
  if (/^no /i.test(msg)) return `${at}The ${msg.slice(3)} is missing. Add it to this row in the file.`;
  const date = /^unreadable (service )?date "(.*)"$/i.exec(msg);
  if (date) return `${at}The ${date[1] ? 'service date' : 'date'}${date[2] ? ` "${date[2]}" cannot be read` : ' is missing'}. Enter a valid date in this row, such as 21 Dec 2026.`;
  const currency = /^currency "(.*)" is not INR, USD or EUR$/i.exec(msg);
  if (currency) return `${at}The currency "${currency[1]}" is not recognised. Enter INR, USD or EUR in the file.`;
  if (/is not a unit the audit knows/i.test(msg)) return `${at}The charging unit in this row is not recognised. Enter container, kg, trip, shipment, day, hour, stop, tonne, pallet-day or clause in the file.`;
  if (/^valid to is not after valid from/i.test(msg)) return `${at}The end date is not after the start date. Change the dates in this row so the end date is later.`;
  if (/ambiguous number separators/i.test(msg)) return `${at}The number uses unclear commas or decimal points. Use a decimal point and complete groups of thousands in the file, such as 1,200.50.`;
  if (/is not a number above zero/i.test(msg)) return `${at}The rate is not a number above zero. Enter a rate above zero in this row of the file.`;
  if (/^free time .* is not a number/i.test(msg)) return `${at}The free time must be a number of days or hours that is zero or more. Enter a valid number in this row of the file.`;
  if (/^".*" is not a number$/i.test(msg)) return `${at}The value in this row must be a number that is zero or more. Enter a valid number in the file.`;
  if (/is not a number/i.test(msg)) {
    const problem = msg.replace(/^weight\b/i, 'Weight in kg').replace(/^./, c => c.toUpperCase());
    return `${at}${problem}. Enter a number in this row of the file.`;
  }
  if (/^More than one possible header row/i.test(msg)) return `Column headings: More than one row could be the column headings. Leave one heading row in the file and choose the file again.`;
  if (/^Repeated column heading/i.test(msg) || /total or subtotal row/i.test(msg)) return `${at}${msg}`;
  const problem = msg.replace(/^./, c => c.toUpperCase()).replace(/[.\s]+$/, '');
  return `${at}${problem}. Check this row in the file and correct the problem shown.`;
}
