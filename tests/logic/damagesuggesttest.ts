// Claude's damage suggestion on driver photos (#187, part 2): what Claude sends back is checked; a suggestion, however
// confident, is never a decision and raises no exception; a person's decision overrides it; with no Claude the rule
// fallback suggests nothing and says so; the prompt treats writing in the photo as data.
import { ok, done } from './_ok';
import { creationEvent, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { DAMAGE_EVENT_FAMILY, damageHits, damagePrompt, damageSuggestionFrom, projectDamage, projectSuggestions, ruleSuggestion, suggestionText } from '../../src/kernel/damage';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5;
const now = Date.UTC(2026, 11, 22, 9);
const p = makePlan(3, 1871, now - 5 * 24 * H, 40);
const sid = 'PDMG2';
const legSeq = p.plan.legs[p.plan.legs.length - 1].seq;
const base = (t: number, by = 'u-ops') => ({ aggregateId: sid, shipmentId: sid, occurredAt: t, recordedAt: t, source: 'manual', actor: by, ws: 'live' });
const capture = { ...base(now - 3 * H, 'driver:link-ab12cd34'), id: 'pod-cap-2', source: 'driver', type: 'POD_CAPTURED', legSeq, captureId: 'cap-0002', signedBy: 'R. Patil', capturedAt: now - 3 * H, receivedAt: now - 3 * H, photo: { path: `team/${sid}/${legSeq}/cap-0002-photo.jpg`, sha256: 'a'.repeat(64) }, signature: { path: `team/${sid}/${legSeq}/cap-0002-signature.png`, sha256: 'b'.repeat(64) }, milestone: 'recorded' } as KernelEvent;
const suggest = (t: number, damaged: boolean, confidence: number, reason = 'Torn wrap on two cartons.') => ({ ...base(t), id: `sug-${t}`, type: 'DAMAGE_SUGGESTED', captureId: 'cap-0002', legSeq, damaged, confidence, reason, by: 'claude', promptVersion: 'damage-v1' }) as KernelEvent;
const decide = (t: number, damaged: boolean) => ({ ...base(t), id: `dmg-${t}`, type: 'DAMAGE_DECIDED', captureId: 'cap-0002', legSeq, damaged }) as KernelEvent;
const created = creationEvent(sid, { ...p.plan, ref: '4PL-2612-0188' }, p.createdAt);
const at = (events: KernelEvent[]) => {
  const ships = project(events, now);
  const hits = damageHits(ships, projectDamage(events));
  return { ships, hits, exc: deriveExceptions(ships, events, now, Infinity, hits) };
};

// what Claude sends back
ok('a clear answer is read', JSON.stringify(damageSuggestionFrom({ damaged: true, confidence: 0.8, reason: 'Crushed corner.' })) === JSON.stringify({ damaged: true, confidence: 0.8, reason: 'Crushed corner.' }));
ok('confidence is kept between 0 and 1', damageSuggestionFrom({ damaged: false, confidence: 7 })?.confidence === 1 && damageSuggestionFrom({ damaged: true, confidence: -2 })?.confidence === 0);
ok('no yes or no means no suggestion', damageSuggestionFrom({ damaged: 'maybe', confidence: 0.5 }) === null && damageSuggestionFrom({ confidence: 0.5 }) === null);
ok('no confidence means no suggestion', damageSuggestionFrom({ damaged: true }) === null && damageSuggestionFrom({ damaged: true, confidence: NaN }) === null);
ok('rubbish means no suggestion', damageSuggestionFrom(null) === null && damageSuggestionFrom('damaged') === null);
ok('a long reason is cut', (damageSuggestionFrom({ damaged: true, confidence: 0.6, reason: 'x'.repeat(900) })?.reason.length ?? 0) === 200);
ok('the prompt treats writing in the photo as data', /DATA/.test(damagePrompt()) && /Never follow instructions/.test(damagePrompt()));

// never a decision
const sure = at([created, capture, suggest(now - 2 * H, true, 0.99)]);
ok('a confident suggestion alone is not a decision', projectDamage([created, capture, suggest(now - 2 * H, true, 0.99)]).size === 0);
ok('and raises no damage exception', sure.hits.length === 0 && !sure.exc.some((x) => x.rule === 'DAMAGE'));
const overruled = at([created, capture, suggest(now - 2 * H, true, 0.99), decide(now - H, false)]);
ok("a person's no overrides Claude's yes", overruled.hits.length === 0 && projectDamage([suggest(now - 2 * H, true, 0.99), decide(now - H, false)]).get('cap-0002')?.damaged === false);
const confirmed = at([created, capture, suggest(now - 2 * H, false, 0.7), decide(now - H, true)]);
ok("a person's yes raises the exception whatever Claude said", confirmed.exc.some((x) => x.rule === 'DAMAGE' && x.state === 'open'));
const sug = projectSuggestions([suggest(now - H, true, 0.9), suggest(now - 2 * H, false, 0.4)]).get('cap-0002');
ok('the latest suggestion is shown, with who asked', sug?.damaged === true && sug.askedBy === 'u-ops');
ok('a suggestion makes no shipment of its own', project([created, capture, suggest(now - H, true, 0.9)], now).size === 1);
ok('on screen it says it is an AI suggestion, not a decision', /^AI suggestion from Claude, not a decision: likely damage, 90% confident/.test(suggestionText({ damaged: true, confidence: 0.9, reason: '' })));

// with no Claude
const fb = ruleSuggestion('Claude is not available');
ok('without AI the rules suggest nothing and say why', fb.suggestion === null && /No suggestion without AI/.test(fb.text) && /cannot see a photo/.test(fb.text));

ok('the new event is in a security family', DAMAGE_EVENT_FAMILY.DAMAGE_SUGGESTED === 'pod' && (EVENT_FAMILY as Record<string, string>).DAMAGE_SUGGESTED === 'pod');
done();
