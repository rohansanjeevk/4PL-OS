// The shared Academy lesson-step helpers (#1015): opening a screen or the practice shipment passes only
// when the learner is really there, `did` counts only the learner's own matching events, and `pick`
// reads the choices a case stored in its facts.
import { ok, done } from './_ok';
import { did, openScreen, openShipment, pick } from '../../src/kernel/lessons/opsteps';
import type { LessonCtx } from '../../src/kernel/academy';
import type { KernelEvent } from '../../src/kernel/types';

const ctx = (over: Partial<LessonCtx> = {}): LessonCtx => ({
  me: 'u1',
  facts: { ref: 'SHP-1', shipmentId: 's1' },
  startedAt: 0,
  since: [],
  ui: { route: 'home', selected: null },
  ...over,
});
const ev = (type: string, actor: string, extra: Record<string, unknown> = {}) =>
  ({ type, actor, ...extra }) as unknown as KernelEvent;

// openScreen
const screen = openScreen('open-road', 'road', 'Road', 'There you are.');
ok('openScreen names the screen in its instruction and hint',
  screen.id === 'open-road' && screen.do === 'Open the Road screen.' && String(screen.hint).includes('“Road”'));
ok('openScreen show-me rings the nav button for that screen',
  screen.show?.target === 'sel:nav[aria-label="Apps"] button[title^="Road"]' && screen.done === 'There you are.');
ok('openScreen passes only on its own route',
  !!screen.check?.(ctx({ ui: { route: 'road', selected: null } })) && !screen.check?.(ctx()));

// openShipment
const ship = openShipment();
const doText = typeof ship.do === 'function' ? ship.do({ ref: 'SHP-9' }) : ship.do;
const hintText = typeof ship.hint === 'function' ? ship.hint({ ref: 'SHP-9' }) : ship.hint;
ok('openShipment defaults its id and names the practice shipment from the facts',
  ship.id === 'open-it' && doText === 'Open your practice shipment SHP-9.' && hintText.includes('SHP-9'));
ok('openShipment show-me goes to Shipments and opens the shipment',
  ship.show?.route === 'shipments' && ship.show?.open === 'shipment');
ok('openShipment passes only when the case shipment is selected',
  !!ship.check?.(ctx({ ui: { route: 'shipments', selected: 's1' } })) &&
  !ship.check?.(ctx({ ui: { route: 'shipments', selected: 'other' } })) &&
  !ship.check?.(ctx({ ui: { route: 'shipments', selected: null } })));
ok('openShipment takes a custom id and done line', openShipment('open-mine', 'Found it.').id === 'open-mine' && openShipment('open-mine', 'Found it.').done === 'Found it.');

// did
const since = [ev('POD_RECORDED', 'u2'), ev('NOTE_ADDED', 'u1'), ev('POD_RECORDED', 'u1', { shipmentId: 's2' })];
ok('did counts the learner’s own event of the type', did(ctx({ since }), 'POD_RECORDED'));
ok('did ignores other people’s events and other types',
  !did(ctx({ since: [ev('POD_RECORDED', 'u2')] }), 'POD_RECORDED') && !did(ctx({ since }), 'INVOICE_SENT'));
ok('did applies the extra predicate to the matching event',
  did(ctx({ since }), 'POD_RECORDED', (e) => e.shipmentId === 's2') &&
  !did(ctx({ since }), 'POD_RECORDED', (e) => e.shipmentId === 's1'));

// pick
ok('pick splits the stored choices', JSON.stringify(pick('opts')({ opts: 'a|b|c' })) === '["a","b","c"]');
ok('pick drops empty choices and reads a missing fact as none',
  JSON.stringify(pick('opts')({ opts: 'a||b|' })) === '["a","b"]' && pick('opts')({}).length === 0 && pick('opts')({ opts: '' }).length === 0);

done();
