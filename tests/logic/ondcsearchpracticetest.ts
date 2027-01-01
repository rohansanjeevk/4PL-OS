import { ok, done } from './_ok';
import { sources } from '../../src/kernel/sources';
const practiceOndcSearch = await sources.practiceOndcSearch.load(); // on demand, so the first screen does not carry it (#2123)
import type { OndcPracticeRequest } from '../../src/kernel/ondcsearchpractice';
const sample = practiceOndcSearch.ondcSearchPracticeSample('sandbox'), data = JSON.parse(sample.text), now = Date.UTC(2026, 11, 16, 7);
const request = { id: 'practice-request', sample: true, closed: false, lanes: [{ from: 'Mumbai', to: 'Pune', mode: 'road', volume: 1, unit: 'trips', per: 'once' }] } as OndcPracticeRequest;
const link = { transactionId: 'sim-transaction', requestId: request.id, lane: 0, bppId: 'sim-bpp.example', providerId: 'sim-provider', partyId: 'DLV' };
const read = (b = data, rs = [request], ls = [link]) => practiceOndcSearch.readOndcSearchPractice('sandbox', JSON.stringify(b), rs, ls, now);
const clone = () => JSON.parse(JSON.stringify(data));
const result = read(), c = result.candidates[0];
ok('catalog price maps to an indicative simulated lane candidate', !!c && c.amount === '175.50' && c.currency === 'INR' && c.partyId === 'DLV' && c.requestId === request.id && c.lane === 0 && c.simulated && c.indicative);
ok('candidate id is deterministic', !!c && read().candidates[0]?.id === c.id);
ok('no transit time or quote validity is invented', !!c && !('transitDays' in c) && !('validTo' in c));
let b = clone(); delete b.message.catalog['bpp/providers'][0].items[0].price.value; ok('missing price refused', !read(b).candidates.length && !!read(b).refused.length);
b = clone(); b.message.catalog['bpp/providers'][0].items[0].price.value = '1e3'; ok('nondecimal price refused', !read(b).candidates.length && !!read(b).refused.length);
b = clone(); b.message.catalog['bpp/providers'][0].items[0].price.currency = 'USD'; ok('unsupported currency refused', !read(b).candidates.length);
b = clone(); b.context.timestamp = '2026-02-30T06:00:00Z'; ok('impossible time refused', !read(b).candidates.length);
b = clone(); b.context.transaction_id = 'other'; ok('unmatched transaction refused', !read(b).candidates.length);
b = clone(); b.context.action = 'on_status'; ok('wrong message type refused', !read(b).candidates.length);
ok('ambiguous link refused', !read(data, [request], [link, link]).candidates.length);
ok('live or closed request refused', !read(data, [{ ...request, sample: false }]).candidates.length && !read(data, [{ ...request, closed: true }]).candidates.length);
ok('unknown and nonroad carriers refused', !read(data, [request], [{ ...link, partyId: 'NONE' }]).candidates.length && !read(data, [request], [{ ...link, partyId: 'HLCU' }]).candidates.length);
b = clone(); b.message.catalog['bpp/providers'][0].items.push(b.message.catalog['bpp/providers'][0].items[0]); ok('all duplicate items refused', read(b).candidates.length === 0 && read(b).refused.length === 2);
b = clone(); b.message.catalog['bpp/providers'].push(b.message.catalog['bpp/providers'][0]); ok('duplicate provider refused', !read(b).candidates.length && !!read(b).refused.length);
for (const t of [NaN, Infinity, -Infinity]) { const r = practiceOndcSearch.readOndcSearchPractice('sandbox', sample.text, [request], [link], t); ok(`invalid reference time ${String(t)} is refused`, !r.candidates.length && r.refused.some(x => x.field === 'clock')); }
b = clone(); b.context.timestamp = '2026-12-16T07:00:01Z'; ok('future catalog timestamp refused', !read(b).candidates.length && !!read(b).refused.length);
let denied = 0; try { practiceOndcSearch.ondcSearchPracticeSample('live'); } catch { denied++; } try { practiceOndcSearch.readOndcSearchPractice('live', sample.text, [request], [link], now); } catch { denied++; } ok('live workspace refused', denied === 2);
done();
