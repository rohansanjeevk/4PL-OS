// Answers to a request for customs papers, in the sandbox only (#1238). Whoever holds a paper answers after a short wait:
// most send it, some send one that is still wrong, some say when it will come and then send it, and a few stay silent
// until they are reminded.
//
//   how          an item in Intake with the papers on it, like the simulated carrier's replies (outreach.ts). Nothing
//                reaches the shipment until a person, or the Intake desk within its limit, posts it
//   when         `PRACTICE_DAY`: a day's wait takes three minutes
//   fixed        what somebody answers is drawn from the request itself, and the item has a fixed id, so two open tabs
//                or a reload never make a second answer
//   for whom     shipments the simulator made, and the Academy's practice cases, which always get the right paper
import type { MilestoneCode, ShipmentState } from './types';
import type { Doc, DocKind } from './docs';
import type { StagingItem } from './intake';
import { DOC_LABEL } from './docs';
import { importLegOf } from './importleg';
import { PRACTICE_DAY, type AskedState } from './customsasked';
import { paper, PAPER_NAME, type PaperFacts, type PaperSet } from './practicepapers';
import { PARTIES } from './ref';
import { hash, rng } from './ids';

const isLesson = (s: ShipmentState) => s.plan.refs['Practice case'] === 'Academy';
type Step = { n: number; at: number; what: 'papers' | 'wrong' | 'later' };
/** What a holder does about one request, and when. `before` counts earlier requests to the same holder: a reminder always works. */
export function answerPlan(ask: Pick<AskedState, 'id' | 'at'>, before: number, lesson: boolean): Step[] {
  if (lesson) return [{ n: 0, at: ask.at + PRACTICE_DAY / 30, what: 'papers' }];
  const r = rng(Number.parseInt(hash(`answer:${ask.id}`).slice(0, 8), 36) >>> 0);
  const at = ask.at + (0.1 + 0.3 * r()) * PRACTICE_DAY;
  const u = r();
  if (before > 0 || u < 0.7) return [{ n: 0, at, what: 'papers' }];
  if (u < 0.8) return [{ n: 0, at, what: 'wrong' }];
  if (u < 0.9) return [{ n: 0, at, what: 'later' }, { n: 1, at: at + 0.5 * PRACTICE_DAY, what: 'papers' }];
  return [];
}

const codesOn = (d?: Doc) => (d?.fields.hsCodes?.value ?? '').split(/[,\s]+/).filter(Boolean);
/** The papers a request is about, and the one each corrects. Worked out from the gaps it named and what is here now. */
function wanted(s: ShipmentState, gaps: string[], docs: Doc[]): { kind: DocKind; old?: Doc }[] {
  const leg = importLegOf(s.legs, s.plan.destination)!;
  const transport: DocKind = leg.mode === 'air' ? 'AWB' : 'BL';
  const out = new Map<DocKind, Doc | undefined>();
  const here = (k: DocKind) => docs.find((d) => d.kind === k);
  const need = (k: DocKind) => !here(k) && out.set(k, undefined);
  for (const g of gaps) {
    const [what, about] = g.split(':');
    if (g === 'none') {
      need('INVOICE');
      need('PACKING_LIST');
      if (leg.mode === 'air' || leg.milestones.some((m) => m.code === ('DEPARTED' as MilestoneCode) && m.act != null)) need(transport);
    } else if (what === 'missing') need(about as DocKind);
    else if (what === 'field') out.set('INVOICE', here('INVOICE'));
    else if (what === 'differs') {
      const odd =
        about === 'pieces' ? docs.find((d) => d.fields.pieces && Number(d.fields.pieces.value) !== s.plan.pieces)
        : about === 'grossWeightKg' ? docs.find((d) => d.fields.grossWeightKg && Number(d.fields.grossWeightKg.value) !== s.plan.weightKg)
        : about === 'hsCodes' ? here(transport)
        : undefined;
      if (odd) out.set(odd.kind, odd);
    }
  }
  return [...out].map(([kind, old]) => ({ kind, ...(old ? { old } : {}) }));
}

export interface AnswersIn {
  asked: ReadonlyMap<string, AskedState[]>;
  ships: ReadonlyMap<string, ShipmentState>;
  docs: ReadonlyMap<string, Doc[]>;
  now: number;
  /** whether an item with this id was ever staged */
  has: (id: string) => boolean;
}
export const answerId = (askId: string, n: number) => `stg_${hash(`answer:${askId}:${n}`)}`;
/** The answers that have come by now, and when the next one will. The caller checks that it may simulate. */
export function answersDue(o: AnswersIn): { items: StagingItem[]; next: number | null } {
  const items: StagingItem[] = [];
  let next: number | null = null;
  for (const [sid, asks] of o.asked) {
    const s = o.ships.get(sid);
    if (!s || !(s.plan.sim || isLesson(s)) || !importLegOf(s.legs, s.plan.destination)) continue;
    const docs = (o.docs.get(sid) ?? []).filter((d) => !d.hsReview);
    asks.forEach((ask, i) => {
      const who = (a: AskedState) => `${a.holder.role}|${a.holder.name ?? ''}`;
      const before = asks.slice(0, i).filter((a) => who(a) === who(ask)).length;
      const steps = answerPlan(ask, before, isLesson(s));
      for (const step of steps) {
        const id = answerId(ask.id, step.n);
        if (o.has(id)) continue;
        if (step.at > o.now) {
          next = Math.min(next ?? Infinity, step.at);
          break; // one after the other
        }
        const papers = wanted(s, ask.gaps, docs);
        if (!papers.length) continue; // somebody settled it, or it is about a bill nobody can send
        items.push(item(s, ask, id, step, papers, docs, steps[step.n + 1]?.at));
        break;
      }
    });
  }
  return { items, next };
}

function item(s: ShipmentState, ask: AskedState, id: string, step: Step, papers: ReturnType<typeof wanted>, docs: Doc[], later?: number): StagingItem {
  const from = ask.holder.name ?? 'the supplier';
  const invoice = docs.find((d) => d.kind === 'INVOICE') ?? docs.find((d) => d.fields.hsCodes);
  const base: PaperFacts = { shipper: docs.map((d) => d.fields.shipper?.value).find(Boolean), consignee: docs.map((d) => d.fields.consignee?.value).find(Boolean), hs: codesOn(invoice) };
  const names = papers.map((p) => PAPER_NAME[p.kind] ?? DOC_LABEL[p.kind].toLowerCase());
  const list = names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const wait = step.what === 'later';
  // a wrong one again: the package count, on the first paper that has one
  const spoil = step.what === 'wrong' && s.plan.pieces > 3 ? papers.find((p) => p.kind !== 'INVOICE' && p.kind !== 'COO')?.kind : undefined;
  const made = wait
    ? []
    : papers.map((p) => {
        const copy = p.old ? 1 + Number(/\(corrected(?: (\d+))?\)$/.exec(p.old.name)?.[1] ?? (/\(corrected\)$/.test(p.old.name) ? 1 : 0)) : undefined;
        const odd: PaperSet['odd'] = p.kind === spoil ? { field: 'pieces', on: p.kind } : undefined;
        return { doc: paper(s.plan, p.kind, odd, { ...base, ...(copy ? { copy } : {}) }), ...(p.old ? { replaces: p.old.id } : {}) };
      });
  const party = ask.holder.role === 'carrier' ? PARTIES.find((p) => p.name === ask.holder.name) : undefined;
  return {
    id,
    source: 'email',
    label: `Reply from ${from} (simulated): ${wait ? 'papers to follow' : list}, ${s.plan.ref}`.slice(0, 120),
    createdAt: step.at,
    createdBy: 'sim',
    status: 'pending',
    candidates: [],
    raw: { snippet: wait ? `We will send the ${list} for ${s.plan.ref} shortly.` : `Please find attached the ${list} for ${s.plan.ref}.`, summary: 'Simulated answer to a request for customs papers.' },
    extracted: { ...(party ? { sender: { kind: 'carrier', partyId: party.id } } : {}) },
    papers: { askId: ask.id, shipmentId: s.id, from, docs: made, ...(wait && later ? { promised: later } : {}) },
  };
}

/** For the practice year's outside world (#1375): the papers a request is about, and one answer to it as an item in
 *  Intake, so a holder there answers in the same words and with the same papers as here. */
export { wanted as papersWanted, item as answerItem };
