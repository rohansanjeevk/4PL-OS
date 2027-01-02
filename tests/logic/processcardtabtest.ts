// Every process card's Open button has a tab of its app to go to (#1431): the button did nothing on eight cards.
import { ok, done } from './_ok';
import * as hub from '../../src/kernel/processhub';
import { ibpCycleCard } from '../../src/kernel/ibpcycle';
import { capaCard } from '../../src/kernel/capa';
import { decarbonCard } from '../../src/kernel/decarbon';
import { soeCard } from '../../src/kernel/soe';
import { stockPolicyCard } from '../../src/kernel/stockpolicy';
import { wmsCard } from '../../src/kernel/wms';
import { dutyFinCard } from '../../src/kernel/dutyfin';
import { APP_TABS, type AppId } from '../../src/kernel/paths';

const own = Object.entries(hub).filter(([n]) => n.endsWith('Card')).map(([, f]) => (f as (h: string, a: boolean) => hub.ProcessCard)('', false));
const cards = [...own, ...[ibpCycleCard, capaCard, decarbonCard, soeCard, stockPolicyCard, wmsCard, dutyFinCard].map((f) => (f as (h: string, a: boolean) => hub.ProcessCard)('', false))];
for (const c of cards) {
  const tabs = APP_TABS[c.route as AppId];
  // a screen with no tabs (the Tower, where recall trace sits under Stock at risk) opens by route alone;
  // a tabbed screen must still name a tab of its app, or its Open button does nothing (#1431)
  if (tabs) ok(`${c.title} opens a tab of ${c.route}`, !!c.click?.length && tabs.includes(hub.CARD_TAB[c.id] ?? ''), String(hub.CARD_TAB[c.id]));
  else ok(`${c.title} opens its tabless screen ${c.route}`, !!c.click?.length && hub.CARD_TAB[c.id] === undefined, String(hub.CARD_TAB[c.id]));
}
ok('no tab is kept for a card that is gone', Object.keys(hub.CARD_TAB).every((id) => cards.some((c) => c.id === id)));
done();
