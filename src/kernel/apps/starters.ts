// The three apps that prove the place they run (#1388), written by hand, and practice orders with something missing so the
// second has work to show. Each app is ordinary app code: it has no more reach than one written tomorrow.
import { evtId, hash, rng } from '../ids';
import type { Order } from '../orders';
import { sampleOrders } from '../orders';
import type { AppDef } from './contract';

export interface Starter {
  id: string;
  def: AppDef;
  /** about one client: the person picks which when adding it */
  oneClient?: true;
}

const CUT_OFFS = `// Recorded cut-offs only: a cut-off a person recorded for a leg, never one
// worked out from the plan. A leg with none recorded is not checked, not safe.
function app(data) {
  var span = data.filters.span === '3' ? 3 : 1;
  var client = data.filters.client || '';
  var end = data.dayStart + span * 24 * 3600e3;
  if (span === 1) end = data.dayEnd;
  var due = [];
  data.shipments.forEach(function (s) {
    if (s.delivered) return;
    (s.cutOffs || []).forEach(function (c) {
      if (c.at < data.dayStart || c.at >= end) return;
      if (client && s.client !== client) return;
      due.push({ s: s, c: c, passed: c.at < data.now });
    });
  });
  due.sort(function (a, b) { return a.c.at - b.c.at; });
  var passed = due.filter(function (d) { return d.passed; });
  var names = {};
  data.shipments.forEach(function (s) { names[s.client] = true; });
  return [
    { kind: 'filter', id: 'span', label: 'When', options: [{ value: '1', label: 'Today' }, { value: '3', label: 'Today and the next 2 days' }] },
    { kind: 'filter', id: 'client', label: 'Client', options: [{ value: '', label: 'All clients' }].concat(Object.keys(names).sort().map(function (c) { return { value: c, label: c }; })) },
    { kind: 'figures', items: [
      { label: 'Recorded cut-offs due', value: due.length, note: 'cut-offs a person recorded' },
      { label: 'Still to come', value: { n: due.length - passed.length, tone: due.length - passed.length ? 'ok' : undefined } },
      { label: 'Past the cut-off', value: { n: passed.length, tone: passed.length ? 'red' : undefined } }
    ] },
    { kind: 'timeline', title: 'When each cut-off falls', from: data.dayStart, to: end, empty: 'No recorded cut-off falls in this span.', rows: due.map(function (d) {
      return { label: d.s.ref, open: { shipment: d.s.id }, points: [{ at: d.c.at, label: d.c.label + ' at ' + d.c.place, done: false, tone: d.passed ? 'red' : undefined }] };
    }) },
    { kind: 'table', title: 'In order of time', empty: 'No recorded cut-off falls in this span. A leg with none recorded is not checked, not safe.', columns: [{ label: 'Cut-off' }, { label: 'What' }, { label: 'Shipment' }, { label: 'Client' }, { label: 'Where' }, { label: 'Carrier' }, { label: 'State' }],
      rows: due.map(function (d) {
        return {
          cells: [{ at: d.c.at, as: span === 1 ? 'time' : 'both' }, d.c.label, d.s.ref, d.s.client, d.c.place, d.c.carrier,
            d.passed ? { text: 'Past the cut-off', tone: 'red' } : 'Still to come'],
          open: { shipment: d.s.id },
          button: { label: 'Watch', propose: { do: 'watch', shipment: d.s.id } }
        };
      }) },
    { kind: 'text', tone: 'muted', text: 'Only cut-offs a person recorded are shown. Where the carrier’s own cut-off is not on record, the leg is not checked, not safe: the planned time for goods to be received at the port or airport is not a cut-off and is never shown as one.' }
  ];
}`;

const MISSING = `// Open orders that cannot be planned well yet, and what each still needs.
function app(data) {
  var CHECKS = [
    ['Weight', function (o) { return !(o.weightKg > 0); }],
    ['Volume', function (o) { return !(o.volumeCbm > 0); }],
    ['Incoterm', function (o) { return !o.incoterm; }],
    ['Ready date', function (o) { return !o.readyAt; }],
    ['Date it is needed by', function (o) { return !o.neededBy; }],
    ['Description of the goods', function (o) { return !o.lines.length || o.lines.some(function (l) { return !l.what; }); }],
    ['Quantity', function (o) { return o.lines.some(function (l) { return !(l.qty > 0); }); }],
    ['Dates that fit: needed before it is ready', function (o) { return o.readyAt && o.neededBy && o.neededBy < o.readyAt; }]
  ];
  var open = data.orders.filter(function (o) { return o.status === 'Open'; });
  var rows = open.map(function (o) {
    return { o: o, gaps: CHECKS.filter(function (c) { return c[1](o); }).map(function (c) { return c[0]; }) };
  }).filter(function (r) { return r.gaps.length; });
  var want = data.filters.gap || '';
  var shown = rows.filter(function (r) { return !want || r.gaps.indexOf(want) >= 0; });
  shown.sort(function (a, b) { return (a.o.readyAt || 0) - (b.o.readyAt || 0); });
  var counts = CHECKS.map(function (c) { return { label: c[0], n: rows.filter(function (r) { return r.gaps.indexOf(c[0]) >= 0; }).length }; }).filter(function (c) { return c.n; });
  return [
    { kind: 'figures', items: [
      { label: 'Waiting for a detail', value: { n: rows.length, tone: rows.length ? 'amber' : 'ok' }, note: 'of ' + open.length + ' open orders' },
      { label: 'Ready within 2 days', value: { n: rows.filter(function (r) { return r.o.readyAt && r.o.readyAt < data.now + 48 * 3600e3; }).length }, note: 'and still waiting' }
    ] },
    counts.length ? { kind: 'bars', title: 'What is missing', unit: 'orders', bars: counts } : { kind: 'text', text: 'Every open order has what planning needs.' },
    { kind: 'filter', id: 'gap', label: 'Missing', options: [{ value: '', label: 'Any detail' }].concat(counts.map(function (c) { return { value: c.label, label: c.label }; })) },
    { kind: 'table', title: 'Orders, the first ready at the top', empty: 'No open order is waiting for a detail.', columns: [{ label: 'Order' }, { label: 'Client' }, { label: 'Route' }, { label: 'Ready' }, { label: 'Missing' }],
      rows: shown.map(function (r) {
        return { cells: [r.o.ref, r.o.client, r.o.from + ' to ' + r.o.to, r.o.readyAt ? { at: r.o.readyAt, as: 'date' } : { text: 'Not given', tone: 'amber' }, { text: r.gaps.join(', '), tone: 'amber' }] };
      }) }
  ];
}`;

const WEEK = `// One client's week: what arrived, what is still to come, and what needs somebody.
function app(data) {
  var inWeek = function (t) { return t >= data.weekStart && t < data.weekEnd; };
  var done = data.shipments.filter(function (s) { return s.delivered && inWeek(s.delivered); });
  var onTime = done.filter(function (s) { return s.onTime; }).length;
  var due = data.shipments.filter(function (s) { return !s.delivered && inWeek(s.expected); }).sort(function (a, b) { return a.expected - b.expected; });
  var slipped = data.shipments.filter(function (s) { return !s.delivered && inWeek(s.planned) && s.expected >= data.weekEnd; });
  var open = data.exceptions.filter(function (x) { return x.state === 'open' || x.state === 'acknowledged'; });
  var rank = { critical: 0, high: 1, medium: 2, low: 3 };
  open.sort(function (a, b) { return rank[a.severity] - rank[b.severity] || a.dueAt - b.dueAt; });
  return [
    { kind: 'figures', items: [
      { label: 'Delivered this week', value: done.length, note: done.length ? onTime + ' of ' + done.length + ' on time' : undefined },
      { label: 'Still to arrive this week', value: due.length },
      { label: 'Moved out of this week', value: { n: slipped.length, tone: slipped.length ? 'amber' : undefined }, note: 'planned for it, now later' },
      { label: 'Open exceptions', value: { n: open.length, tone: open.length ? 'amber' : 'ok' } }
    ] },
    { kind: 'timeline', title: 'Arrivals, Monday to Sunday', from: data.weekStart, to: data.weekEnd, empty: 'No arrival falls in this week.', rows: done.concat(due).map(function (s) {
      return { label: s.ref, open: { shipment: s.id }, points: [{ at: s.delivered || s.expected, label: s.delivered ? 'Delivered at ' + s.to : 'Expected at ' + s.to, done: !!s.delivered, tone: s.delivered && !s.onTime ? 'amber' : !s.delivered && s.lateH >= 24 ? 'red' : undefined }] };
    }) },
    { kind: 'table', title: 'Still to arrive this week', empty: 'Nothing more is expected this week.', columns: [{ label: 'Shipment' }, { label: 'To' }, { label: 'Expected' }, { label: 'Against plan', right: true }],
      rows: due.map(function (s) { return { cells: [s.ref, s.to, { at: s.expected, as: 'both' }, s.lateH >= 1 ? { n: Math.round(s.lateH), unit: 'h later', tone: 'amber' } : s.lateH <= -1 ? { n: Math.round(-s.lateH), unit: 'h earlier' } : 'As planned'], open: { shipment: s.id } }; }) },
    { kind: 'list', title: 'What needs somebody', empty: 'No open exception.', items: open.map(function (x) {
      return { text: x.what + ', ' + x.ref, note: x.taken ? (x.mine ? 'With you' : 'With a colleague') : 'Nobody has it', tone: x.dueAt < data.now ? 'red' : undefined, open: { exception: x.id },
        button: x.state === 'open' ? { label: 'Acknowledge', propose: { do: 'acknowledge', exception: x.id } } : x.taken ? undefined : { label: 'Take it', propose: { do: 'take', exception: x.id } } };
    }) }
  ];
}`;

export const STARTERS: Starter[] = [
  { id: 'cut-offs', def: { title: 'Cut-off times today', about: 'The document, VGM and gate cut-offs a person recorded for legs leaving soon, soonest first. A leg with none recorded is not checked, not safe.', reads: ['shipments'], code: CUT_OFFS } },
  { id: 'missing', def: { title: 'Orders waiting for a detail', about: 'Open orders with no weight, volume, incoterm or date, so somebody can ask before planning starts.', reads: ['orders'], code: MISSING } },
  { id: 'week', oneClient: true, def: { title: 'One client’s week', about: 'What was delivered, what is still to arrive and what needs somebody, for one client.', reads: ['shipments', 'exceptions'], code: WEEK } },
];
/** The definition as it is added: for an app about one client, with that client and its name. */
export const starterDef = (s: Starter, client?: { id: string; short: string }): AppDef => (s.oneClient && client ? { ...s.def, title: `${client.short}’s week`, client: client.id } : s.def);

/** Practice orders with one detail missing each. Simulated; the caller checks this is the sandbox (rule 6). */
export function ordersWithGaps(now: number, seed: number): Order[] {
  const r = rng(seed ^ 0x5eed);
  const spoil: ((o: Order) => Order)[] = [
    (o) => ({ ...o, volumeCbm: 0, lines: o.lines.map((l) => ({ ...l, volumeCbm: 0 })) }),
    (o) => ({ ...o, incoterm: '' }),
    (o) => ({ ...o, weightKg: 0, lines: o.lines.map((l) => ({ ...l, weightKg: 0 })) }),
    (o) => ({ ...o, lines: o.lines.map((l, i) => (i ? l : { ...l, description: '' })) }),
    (o) => ({ ...o, requiredAt: o.readyAt - (1 + Math.floor(r() * 3)) * 864e5 }),
  ];
  return sampleOrders(spoil.length + 2, now, seed).map((o, i) => ({ ...(spoil[i]?.(o) ?? o), id: `O${hash(evtId('gap', o.id)).slice(0, 9).toUpperCase()}` }));
}
