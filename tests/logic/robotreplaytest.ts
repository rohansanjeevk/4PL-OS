// Recorded robot messages replayed in the sandbox (#281): reading a VDA 5050 recording, and replaying it in the
// automated warehouse's simulation.
import { ok, done } from './_ok';
import { observeRecording, readRecording, sampleRecordingText, SAMPLE_MAP, SAMPLE_RECORDING_NAME, REPLAY_MAX_BYTES } from '../../src/kernel/robotreplay';
import { goodsToPersonSpec, replaySim } from '../../src/kernel/flowsim';
import { sources } from '../../src/kernel/sources';

const msg = (o: Record<string, unknown> = {}) => ({ headerId: 1, timestamp: '2026-01-05T09:00:00.000Z', serialNumber: 'R1', agvPosition: { x: 1, y: 2, theta: 0, mapId: 'm', positionInitialized: true }, ...o });
const jl = (...ms: unknown[]) => ms.map((m) => (typeof m === 'string' ? m : JSON.stringify(m))).join('\n');

const sample = readRecording('sandbox', SAMPLE_RECORDING_NAME, sampleRecordingText(), { sample: true });
ok('the sample has four robots, ten minutes at one message a second', sample.vehicles.length === 4 && sample.spanS === 600 && sample.messages.length === 4 * 601, `${sample.vehicles.length} ${sample.spanS} ${sample.messages.length}`);
ok('the sample says it is made up, on its own map', sample.sample && sample.replay && sample.maps.join() === SAMPLE_MAP && sample.messages.every((m) => /simulated/i.test(m.state.manufacturer ?? '')));
ok('the sample is the same every time', sampleRecordingText() === sampleRecordingText());
ok('messages are in time order', sample.messages.every((m, i, a) => i === 0 || a[i - 1].t <= m.t));
ok('the sample robots stay on the floor beside the layout', sample.messages.every((m) => m.state.agvPosition.x <= -9.9 && m.state.agvPosition.x >= -17.1));

let thrown = '';
try { readRecording('live', 'x.jsonl', jl(msg())); } catch (e) { thrown = (e as Error).message; }
ok('the live workspace is refused', /sandbox only/.test(thrown));
thrown = '';
try { readRecording('sandbox', 'big.jsonl', 'x'.repeat(REPLAY_MAX_BYTES + 1)); } catch (e) { thrown = (e as Error).message; }
ok('a file over 5 MB is refused', /5 MB/.test(thrown));
thrown = '';
try { readRecording('sandbox', 'bad.jsonl', jl({ hello: 1 }, 'not json')); } catch (e) { thrown = (e as Error).message; }
ok('a file with nothing to replay says what each message needs', /serial number, a timestamp and a position/.test(thrown));

const mixed = readRecording('sandbox', 'mixed.jsonl', jl(
  msg({ headerId: 2, timestamp: '2026-01-05T09:00:10.000Z' }),
  msg(),
  msg({ headerId: 2, timestamp: '2026-01-05T09:00:11.000Z' }),
  { topic: 'uagv/v2/X/R2/state', payload: JSON.stringify(msg({ serialNumber: 'R2', timestamp: '2026-01-05T09:00:05.000Z' })) },
  { topic: 't', payload: msg({ serialNumber: 'R3', timestamp: '2026-01-05T09:00:06.000Z' }) },
  msg({ serialNumber: 'R4', agvPosition: { x: 1, y: 2, theta: 0, positionInitialized: false } }),
  msg({ serialNumber: 'R5', agvPosition: { x: 'a', y: 2, theta: 0 } }),
  msg({ timestamp: 'yesterday' }),
  'oops',
));
ok('bare messages and MQTT dumps (payload as text or object) are both read', mixed.vehicles.join() === 'R1,R2,R3');
ok('times are seconds from the first message', mixed.messages[0].t === 0 && mixed.messages[mixed.messages.length - 1].t === 10, mixed.messages.map((m) => m.t).join());
ok('a repeated header id from the same robot is dropped', mixed.messages.filter((m) => m.vehicle === 'R1').length === 2 && mixed.rejected['repeated or older header id'] === 1);
ok('each refusal is counted with its reason', mixed.rejected['position not initialised'] === 1 && mixed.rejected['no position'] === 1 && mixed.rejected['no timestamp'] === 1 && mixed.rejected['not JSON'] === 1, JSON.stringify(mixed.rejected));
const brands = readRecording('sandbox', 'brands.jsonl', jl(
  msg({ manufacturer: 'MakerA', serialNumber: 'S1', driving: true }),
  msg({ manufacturer: 'MakerB', serialNumber: 'S1', driving: true }),
  msg({ manufacturer: 'MakerA', serialNumber: 'S1', headerId: 2, timestamp: '2026-01-05T09:00:01.000Z', driving: true, agvPosition: { x: 2, y: 2, theta: 0, mapId: 'm' } }),
  msg({ manufacturer: 'MakerB', serialNumber: 'S1', headerId: 2, timestamp: '2026-01-05T09:00:01.000Z', driving: true, agvPosition: { x: 4, y: 2, theta: 0, mapId: 'm' } }),
));
ok('two manufacturers sharing a serial keep separate messages and header sequences', brands.messages.length === 4 && brands.vehicles.includes('MakerA/S1') && brands.vehicles.includes('MakerB/S1') && !brands.rejected['repeated or older header id']);
const observations = observeRecording('sandbox', brands);
ok('observations remain separate for robots sharing a serial', observations.robots.length === 2 && observations.robots.every(r => r.intervals === 1));
const ambiguous = readRecording('sandbox', 'ambiguous.jsonl', jl(msg({ manufacturer: 'A', serialNumber: 'B/C' }), msg({ manufacturer: 'A/B', serialNumber: 'C' }), msg({ serialNumber: 'safe' })));
ok('different manufacturer and serial pairs that render to the same id are both refused', ambiguous.rejected['ambiguous robot identity'] === 2 && ambiguous.vehicles.join() === 'safe');
let allAmbiguous = false;
try { readRecording('sandbox', 'ambiguous.jsonl', jl(msg({ manufacturer: 'A', serialNumber: 'B/C' }), msg({ manufacturer: 'A/B', serialNumber: 'C' }))); } catch { allAmbiguous = true; }
ok('a file with only ambiguous identities cannot replay', allAmbiguous);
const longMaker = readRecording('sandbox', 'long.jsonl', jl(msg({ manufacturer: 'x'.repeat(81) }), msg({ serialNumber: 'safe' })));
ok('overlong manufacturers are refused rather than truncated into another identity', longMaker.rejected['manufacturer too long'] === 1 && longMaker.vehicles.join() === 'safe');
const arr = readRecording('sandbox', 'a.json', JSON.stringify([msg(), msg({ headerId: 2, timestamp: '2026-01-05T09:00:01.000Z' })]));
ok('a JSON list is read too', arr.messages.length === 2 && arr.spanS === 1);

const spec = goodsToPersonSpec({ stations: 2, bays: 12, levels: 4, skus: 40, ordersPerHour: 60, pickTime: [4, 8], perStation: 3, seed: 1 }, 'test');
const two = replaySim(spec, brands);
while (two.sim.time < 2) two.sim.step();
ok('the rendered fleet uses the same two identities as the parser', two.fleet.vehicles.length === 2 && two.fleet.vehicles.some(v => v.id === 'MakerA/S1') && two.fleet.vehicles.some(v => v.id === 'MakerB/S1'));
const r = replaySim(spec, sample);
ok('every sample message is placed', r.placed === sample.messages.length && r.skipped === 0);
while (r.sim.time < 120) r.sim.step();
ok('after two minutes the four robots are in the view, none stale', r.fleet.vehicles.length === 4 && r.fleet.vehicles.every((v) => !v.stale), String(r.fleet.vehicles.length));
const a1 = r.fleet.vehicles.find((v) => v.id.endsWith('/AMR-01'));
ok('a robot is drawn where it was recorded (map y as world −z)', !!a1 && a1.pos.x <= -9.5 && a1.pos.z >= 0, JSON.stringify(a1?.pos));

const healthRec = readRecording('sandbox', 'health.jsonl', jl(
  msg({ batteryState: { batteryCharge: 80, charging: false }, errors: [{ errorType: 'obstacle', errorLevel: 'WARNING' }] }),
  msg({ headerId: 2, timestamp: '2026-01-05T09:00:01.000Z', paused: true, batteryState: { batteryCharge: 75, charging: true }, errors: [{ errorType: 'obstacle', errorLevel: 'WARNING' }, { errorType: 'motor', errorLevel: 'FATAL' }] }),
  msg({ headerId: 3, timestamp: '2026-01-05T09:00:02.000Z', batteryState: { batteryCharge: 140 }, errors: [] }),
  msg({ headerId: 4, timestamp: '2026-01-05T09:00:03.000Z', batteryState: { batteryCharge: 70 }, errors: [{ errorType: 'obstacle', errorLevel: 'WARNING' }] }),
));
const health = observeRecording('sandbox', healthRec).robots[0].health;
ok('recorded health summarises valid battery readings only', health.messages === 4 && health.battery?.first === 80 && health.battery.last === 70 && health.battery.lowest === 70 && health.battery.readings === 3);
ok('recorded health counts charging, paused and error episodes once per run', health.chargingMessages === 1 && health.pausedMessages === 1 && health.warningEpisodes === 2 && health.fatalEpisodes === 1);
const sampleHealth = observeRecording('sandbox', sample).robots.find(r => r.vehicle.endsWith('/AMR-03'))?.health;
ok('the sample warning is one episode, not twenty messages', sampleHealth?.warningEpisodes === 1 && sampleHealth.pausedMessages === 20 && !!sampleHealth.battery);

const viaSeam = await sources.practiceRobots.sample('sandbox');
ok('the sources seam serves the sample, and no live broker', viaSeam.messages.length === sample.messages.length && sources.practiceRobots.live === false);
let seamRefused = false;
try { await sources.practiceRobots.read('live', 'x', jl(msg())); } catch { seamRefused = true; }
ok('the seam refuses the live workspace too', seamRefused);
done();
