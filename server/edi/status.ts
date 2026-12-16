// Status messages (issue #105): EDIFACT IFTSTA and X12 214 read into plain reports. Pure. Which status is which
// milestone comes from EDI_CODE in kernel/ref.ts; matching a report to a shipment is done in ./ingest.ts.
import { EDI_CODE } from '../../src/kernel/ref';
import type { MilestoneCode, Mode } from '../../src/kernel/types';
import { el, tag, type Interchange, type Seg } from './envelope';

export interface LocalTime {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  /** 'UTC', an IANA zone, or null when the message gives none (then the place's zone applies) */
  tz: string | null;
}

export interface StatusReport {
  message: string; // control number, for the reason text
  mode: Mode; // the kind of leg these statuses belong to
  carrier: string[]; // what the message says about who sent it, most specific first
  refs: string[]; // container, bill of lading, booking, carrier's reference...
  rawCode: string;
  code?: MilestoneCode;
  info: boolean; // a progress note with no milestone
  empty: boolean; // an empty container move
  classifier: 'ACT' | 'EST';
  time?: LocalTime;
  rawTime: string;
  place?: string;
}

function edifactTime(s: Seg | undefined): LocalTime | undefined {
  if (!s) return undefined;
  const v = el(s, 1, 1);
  const f = el(s, 1, 2) || '203';
  const m = f === '102' ? /^(\d{4})(\d\d)(\d\d)$/.exec(v) : f === '203' || f === '204' ? /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?$/.exec(v) : null;
  if (!m) return undefined;
  return { y: +m[1], mo: +m[2], d: +m[3], h: f === '102' ? 12 : +m[4], mi: f === '102' ? 0 : +m[5], tz: null };
}

/** IFTSTA: one report per STS. Segment usage per the Hapag-Lloyd D99B tracing guide (see EDI_CODE). */
export function iftsta(ic: Interchange): StatusReport[] {
  const map = EDI_CODE.iftsta;
  const out: StatusReport[] = [];
  for (const msg of ic.messages.filter((m) => m.type === 'IFTSTA')) {
    const nadCa = msg.segs.find((s) => tag(s) === 'NAD' && el(s, 1) === 'CA');
    let cniRefs: string[] = [];
    let cniBox: { ref: string; empty: boolean } | null = null;
    let cur: { sts: Seg; segs: Seg[] } | null = null;
    const flush = () => {
      if (!cur) return;
      const g = cur.segs;
      const rff = g.filter((s) => tag(s) === 'RFF' && ['BM', 'BN', 'CN', 'MB', 'BH'].includes(el(s, 1, 0))).map((s) => el(s, 1, 1));
      const eqd = g.find((s) => tag(s) === 'EQD' && el(s, 1) === 'CN');
      const box = eqd ? { ref: el(eqd, 2), empty: el(eqd, 6) === '4' } : cniBox;
      const tdt = g.find((s) => tag(s) === 'TDT');
      const dtm = g.find((s) => tag(s) === 'DTM' && el(s, 1, 0) === '334');
      const loc = g.find((s) => tag(s) === 'LOC' && el(s, 1) === '175');
      const raw = el(cur.sts, 2, 0);
      out.push({
        message: msg.ref,
        mode: map.mode,
        carrier: [nadCa ? el(nadCa, 2, 0) : '', tdt ? el(tdt, 5, 0) : '', ic.sender].filter(Boolean),
        refs: [...(box ? [box.ref] : []), ...cniRefs, ...rff].filter(Boolean),
        rawCode: raw,
        code: map.codes[raw],
        info: map.info.includes(raw),
        empty: !!box?.empty,
        classifier: 'ACT', // IFTSTA reports events that happened
        time: edifactTime(dtm),
        rawTime: dtm ? el(dtm, 1, 1) : '',
        place: loc ? el(loc, 2, 0) : undefined,
      });
      cur = null;
    };
    for (const s of msg.segs) {
      const t = tag(s);
      if (t === 'CNI') {
        flush();
        cniRefs = [];
        cniBox = null;
      } else if (t === 'STS') {
        flush();
        cur = { sts: s, segs: [] };
      } else if (cur) cur.segs.push(s);
      else if (t === 'RFF') cniRefs.push(el(s, 1, 1));
      else if (t === 'EQD' && el(s, 1) === 'CN') cniBox = { ref: el(s, 2), empty: el(s, 6) === '4' };
    }
    flush();
  }
  return out;
}

// X12 time codes (AT7-07) that name a zone; LT (local) or none means the place's zone
const X12_TZ: Record<string, string> = { UT: 'UTC', GM: 'UTC', Z: 'UTC', ET: 'America/New_York', ES: 'America/New_York', ED: 'America/New_York', CT: 'America/Chicago', CS: 'America/Chicago', CD: 'America/Chicago', MT: 'America/Denver', MS: 'America/Denver', MD: 'America/Denver', PT: 'America/Los_Angeles', PS: 'America/Los_Angeles', PD: 'America/Los_Angeles' };

/** X12 214: one report per AT7 with a status code; the place is the MS1 (city) that follows it. */
export function x12_214(ic: Interchange): StatusReport[] {
  const map = EDI_CODE.x12_214;
  const out: StatusReport[] = [];
  for (const msg of ic.messages.filter((m) => m.type === '214')) {
    const b10 = msg.segs.find((s) => tag(s) === 'B10');
    const head = [b10 ? el(b10, 1) : '', b10 ? el(b10, 2) : ''];
    const l11 = msg.segs.filter((s) => tag(s) === 'L11').map((s) => el(s, 1));
    const scac = b10 ? el(b10, 3) : '';
    msg.segs.forEach((s, i) => {
      if (tag(s) !== 'AT7' || !el(s, 1)) return;
      const next = msg.segs.slice(i + 1).find((x) => tag(x) === 'MS1' || tag(x) === 'AT7' || tag(x) === 'LX');
      const ms1 = next && tag(next) === 'MS1' ? next : undefined;
      const date = el(s, 5);
      const time = el(s, 6);
      const m = /^(\d{4})(\d\d)(\d\d)$/.exec(date);
      const tm = /^(\d\d)(\d\d)/.exec(time);
      const raw = el(s, 1);
      out.push({
        message: msg.ref,
        mode: map.mode,
        carrier: [scac, ic.sender].filter(Boolean),
        refs: [...head, ...l11].filter(Boolean),
        rawCode: raw,
        code: map.codes[raw],
        info: map.info.includes(raw),
        empty: false,
        classifier: 'ACT', // AT7-01 is a status that happened; estimates come as appointment codes in AT7-03
        time: m && tm ? { y: +m[1], mo: +m[2], d: +m[3], h: +tm[1], mi: +tm[2], tz: el(s, 7) && el(s, 7) !== 'LT' ? (X12_TZ[el(s, 7)] ?? 'unknown') : null } : undefined,
        rawTime: `${date} ${time} ${el(s, 7)}`.trim(),
        place: ms1 ? el(ms1, 1) : undefined,
      });
    });
  }
  return out;
}
