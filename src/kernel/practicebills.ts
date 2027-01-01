// A practice day of carrier invoices (#1403), sandbox only: the screen checks `k.canSimulate`. They are the simulator's
// own invoices (`simInvoices` in audit.ts) written out as documents and emails, so they arrive in Intake and go through
// the same rule reader as a real one. One is billed as agreed, one above its contract, one names no shipment, one gives only a total,
// and one is sent twice, so every outcome turns up.
import type { ShipmentState } from './types';
import { dateFormat } from './intl';
import { CHARGE_LABEL, conv, simInvoices, type Invoice, type InvoiceState, type LegContract } from './audit';
import type { StagingItem } from './intake';
import { stageText } from './intakedesk';
import { PARTY } from './ref';
import { draftOf, lacking } from './beforepaying';

const NOTE = 'Practice invoice (simulated).';
const PER_DAY = 7;
type NewItem = ReturnType<typeof stageText>;
const dmy = (t: number) => dateFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).format(t).replace(/\//g, '-');

function paper(i: Invoice, s: { ref?: boolean; lines?: boolean } = {}): string {
  const r = i.lines[0]?.ref ?? '';
  const label = /^[A-Z]{4}\d{7}$/.test(r) ? 'Container No' : /^\d{3}-?\d{8}$/.test(r) ? 'AWB No' : 'LR No';
  return [
    'FREIGHT INVOICE  (SAMPLE - SANDBOX ONLY)',
    PARTY[i.partyId]?.name ?? i.partyId,
    `Invoice No: ${i.number}`,
    `Invoice date: ${dmy(i.date)}`,
    ...(s.ref === false ? [] : [`${label}: ${r}`]),
    `Currency: ${i.ccy}`,
    ...(s.lines === false ? [] : i.lines.map((l) => `${l.code === 'OTHER' ? 'Handling surcharge' : CHARGE_LABEL[l.code]}  ${l.amount.toFixed(2)}`)),
    `Total amount: ${i.lines.reduce((a, l) => a + l.amount, 0).toFixed(2)}`,
  ].join('\n');
}
const doc = (i: Invoice, now: number, s?: Parameters<typeof paper>[1]) => stageText('document', paper(i, s), `Freight invoice ${i.number} (practice)`, now, NOTE);

export function practiceDay(ships: Map<string, ShipmentState>, contractFor: (sid: string, seq: number) => LegContract, invoices: InvoiceState[], staging: readonly StagingItem[], now: number): NewItem[] {
  const here = new Set([...invoices.map((i) => i.number), ...staging.map((s) => draftOf(s).number)]);
  const seen = new Set<string>();
  // the simulator's own repeats and any invoice already here are left out; one repeat is added below on purpose
  const day = simInvoices(ships, contractFor, invoices, now, PER_DAY * 3 + staging.length)
    .filter((i) => !here.has(i.number) && !seen.has(i.number) && !!seen.add(i.number) && !lacking({ ...doc(i, now), id: 'x', createdAt: now, createdBy: '', status: 'pending' }).length)
    .slice(0, PER_DAY);
  if (!day.length) return [];
  // the first is billed exactly as the contract says, on a delivery with its proof where there is one, so one agrees
  const legOf = (i: Invoice) => {
    for (const s of ships.values()) for (const l of s.legs) if (l.partyId === i.partyId && [l.details.container, s.plan.refs.MAWB, l.details.lr].includes(i.lines[0].ref)) return { s, l };
  };
  const proved = day.findIndex((i) => legOf(i)?.s.podUploaded);
  if (proved > 0) day.unshift(...day.splice(proved, 1));
  const leg = legOf(day[0]);
  if (leg) {
    const ref = day[0].lines[0].ref;
    const lines = contractFor(leg.s.id, leg.l.seq).expected.filter((e) => e.amount > 0).map((e, k) => ({ n: k + 1, code: e.code, description: CHARGE_LABEL[e.code], ref, amount: +conv(e.amount, e.ccy, day[0].ccy).toFixed(2) }));
    if (lines.length) day[0] = { ...day[0], lines };
  }
  const n = day.length;
  const over = (i: Invoice): Invoice => ({ ...i, lines: i.lines.map((l) => (l.code === 'BASE' ? { ...l, amount: Math.round(l.amount * 112) / 100 } : l)) });
  const out = day.map((i, k) => doc(k === 1 ? over(i) : i, now, n > 3 && k === n - 1 ? { ref: false } : n > 4 && k === n - 2 ? { lines: false } : undefined));
  const again = day[0];
  const who = (PARTY[again.partyId]?.name ?? again.partyId).toLowerCase().replace(/[^a-z0-9]/g, '');
  out.push(stageText('email', `From: Billing <billing@${who}.example>\nSubject: Invoice ${again.number}\n\n${paper(again)}`, `Invoice ${again.number}, sent again (practice)`, now, NOTE));
  return out;
}
