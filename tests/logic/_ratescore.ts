// Marks what was read from a rate agreement's PDF against what the page says (#1402): each true row is right, right with
// something left to ask, or missed; a row with a value the page does not give is wrong.
import { chargeFromText } from '../../src/kernel/audit';
import { dateOf, normEquipment, placeKey } from '../../src/kernel/prospect';
import { locationChoices } from '../../src/kernel/intake';
import { checkRates, rateCell, type PdfAgreement } from '../../src/kernel/prospectratespdf';

/** A rate the page gives. `lane` is "From>To", or "*" for a charge on every lane; an empty rate is a charge that follows the diesel price. */
export interface TrueRow {
  lane: string;
  charge: string;
  equipment: string;
  rate: number | '';
  currency: string;
  per: string;
  free?: number | '';
  validFrom?: string;
  validTo?: string;
}
export interface Truth {
  validFrom: string;
  validTo: string;
  rows: TrueRow[];
}
export interface Score {
  total: number;
  right: number;
  /** right as far as it goes, with something the screen asks for */
  asked: number;
  missed: string[];
  wrong: string[];
}
const FIELDS = ['lane', 'charge', 'equipment', 'currency', 'per', 'free', 'validFrom', 'validTo'] as const;
const ist = (s: string) => (dateOf(s) != null ? new Date(dateOf(s)! + 5.5 * 3600_000).toISOString().slice(0, 10) : s);

export function scoreRates(a: PdfAgreement, truth: Truth): Score {
  const end = (s: string) => (s ? placeKey(s) : '');
  const checks = checkRates([a])[a.id];
  const got = a.rows.map((r) => {
    const g = (k: Parameters<typeof rateCell>[2]) => rateCell(a, r, k);
    const [o, d] = [g('origin'), g('destination')];
    return { lane: r.needLane && !(o && d) ? `${end(o)}>${end(d)}` : o || d ? `${end(o)}>${end(d)}` : '*', rawPlaces: [o, d], placeAsked: (checks.rows[r.id] ?? []).some(x => /^Confirm the (origin|destination)/.test(x)), charge: g('charge') ? chargeFromText(g('charge')) : 'BASE', equipment: normEquipment(g('equipment')), rate: g('rate').replace(/,/g, ''), currency: g('currency'), per: g('per'), free: g('free'), validFrom: ist(g('validFrom')), validTo: ist(g('validTo')), text: r.text, taken: false };
  });
  const out: Score = { total: truth.rows.length, right: 0, asked: 0, missed: [], wrong: [] };
  // every pair, best agreement first, so one misread row does not take another's place
  const pairs = truth.rows.flatMap((t, i) => {
    const want = { lane: t.lane === '*' ? '*' : t.lane.split('>').map(end).join('>'), charge: t.charge, equipment: normEquipment(t.equipment), currency: t.currency, per: t.per, free: t.free === '' || t.free == null ? '' : String(t.free), validFrom: t.validFrom ?? truth.validFrom, validTo: t.validTo ?? truth.validTo };
    return got.filter((g) => (t.rate === '' ? !g.rate : g.rate !== '' && Number(g.rate.replace('%', '')) === t.rate)).map((g) => {
      const off = FIELDS.filter((f) => g[f] !== want[f]);
      // a blank is asked for; a base rate with no lane at all is one too
      const suggested = g.placeAsked && want.lane !== '*' && want.lane.split('>').every((id, n) => g.lane.split('>')[n] === id || locationChoices(g.rawPlaces[n]).includes(id));
      const blank = off.filter((f) => !g[f] || (f === 'lane' && (suggested || (g.lane === '*' ? t.charge === 'BASE' : g.lane.split('>').some((x, n) => !x && g.lane.split('>')[1 - n] === want.lane.split('>')[1 - n]) || g.lane === '>'))));
      return { i, g, off, bad: off.filter((f) => !blank.includes(f)) };
    });
  });
  const done = new Set<number>();
  for (const p of pairs.sort((x, y) => x.bad.length - y.bad.length || x.off.length - y.off.length)) {
    if (done.has(p.i) || p.g.taken) continue;
    done.add(p.i);
    p.g.taken = true;
    if (!p.off.length) out.right++;
    else if (!p.bad.length) out.asked++;
    else out.wrong.push(`${p.bad.map((f) => `${f} ${p.g[f] || 'empty'}`).join(', ')} | ${p.g.text}`);
  }
  truth.rows.forEach((t, i) => !done.has(i) && out.missed.push(JSON.stringify(t)));
  for (const g of got) if (!g.taken) out.wrong.push(`not on the page: ${JSON.stringify({ ...g, text: undefined, taken: undefined })} | ${g.text}`);
  return out;
}
