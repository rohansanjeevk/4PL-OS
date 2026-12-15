import { buildPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { LIVE_WORLD as W } from '../../src/kernel/world';
(async () => {
const D=864e5, H=36e5;
const now = Date.now() - 45*D;
const p = await buildPanel(now, 120, 30);
const ix = new ObsIndex(p.ships);
const r = computeRadar(ix, [], now, false);
// the panel used to show an incident at DUS; take it if it is there, else the first incident found
const inc = r.incidents.find(i=>i.loc==='DUS') ?? r.incidents[0];
if (!inc) { console.log('no incident in this panel'); return; }
const at = inc.loc ?? inc.locs[0];
console.log(inc?.title, inc?.excessH, new Date(inc.windowFrom).toISOString(), new Date(inc.windowTo).toISOString(), 'now', new Date(now).toISOString());
for (const key of [`road|${at}|DELIVERED`]) { const slots = ix.due(key, inc.windowFrom, inc.windowTo);
for (const s of slots) console.log(new Date(s.due).toISOString().slice(5,16), new Date(s.due).getUTCDay(), s.party, s.obs.map(o=>`${o.est?'E':'A'}:${o.added.toFixed(1)}`).join(' '), 'roadNL', W.road('NLRTM',at,s.due).toFixed(1), 'roadFRA', W.road('FRA',at,s.due).toFixed(1), 'cm', W.carrier(s.party, s.due).toFixed(2)); }
})();
