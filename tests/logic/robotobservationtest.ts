import { ok, done } from './_ok';
import { observeRecording, readRecording, sampleRecordingText, type Recording } from '../../src/kernel/robotreplay';
import { sources } from '../../src/kernel/sources';

const at = (n: number) => new Date(Date.UTC(2026, 0, 5, 9, 0, n)).toISOString();
const msg = (headerId: number, t: number, x: number, mapId: string | undefined, driving: boolean | undefined, serialNumber = 'R1') => ({
  headerId, timestamp: at(t), serialNumber, driving, agvPosition: { x, y: 0, theta: 0, mapId, positionInitialized: true },
});
const messages = [msg(1,0,0,'A',true), msg(2,1,1,'A',true), msg(3,2,3,'A',true), msg(4,3,6,'A',true),
  msg(5,10,7,'A',true), msg(6,11,8,'B',true), msg(7,12,9,'B',false), msg(8,12,10,'B',true),
  msg(9,13,11,undefined,true), msg(1,0,0,'A',true,'R2')];
const recording = readRecording('sandbox', 'practice.json', JSON.stringify(messages));
const before = JSON.stringify(recording);
const result = observeRecording('sandbox', recording);
const a = result.robots.find(r => r.vehicle === 'R1')!;
const b = result.robots.find(r => r.vehicle === 'R2')!;
ok('the three valid intervals produce the empirical quartiles', a.intervals === 3 && a.speed?.low === 1.5 && a.speed.median === 2 && a.speed.high === 2.5, JSON.stringify(a));
ok('gaps, changed or missing maps, not-driving and equal timestamps are excluded', a.excluded.gap === 1 && a.excluded.map === 2 && a.excluded.driving === 1 && a.excluded.time === 1, JSON.stringify(a.excluded));
ok('a robot with one position gets no inferred distribution', b.intervals === 0 && b.speed === null);
ok('the calculation does not alter the recording', JSON.stringify(recording) === before);
let refused = false;
try { observeRecording('live', recording); } catch { refused = true; }
ok('the live workspace cannot run practice observations', refused);
const sample = readRecording('sandbox', 'sample.jsonl', sampleRecordingText(), { sample: true });
const sampled = await sources.practiceRobots.observe('sandbox', sample);
ok('the source seam labels synthetic data and reports individual robots', sampled.sample && sampled.robots.length === 4 && sampled.robots.every(r => r.intervals > 3 && r.speed != null));
let seamRefused = false;
try { await sources.practiceRobots.observe('live', recording as Recording); } catch { seamRefused = true; }
ok('the source seam refuses live observations', seamRefused);
done();
