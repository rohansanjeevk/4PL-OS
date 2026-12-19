// World pulse into the Radar and the twin (#538): leads waiting for a person, the kind of impact guessed by rules,
// a review checked in code, a confirmed story as a scenario with its assumption stated, and Claude's grouping checked.
import { ok, done } from './_ok';
import { groupStories, guessImpact, IMPACT_DEFAULT, newsDef, newsLeads, projectReviews, reviewErrors, storiesFromAi, type NewsReview, type NewsSignal, type PlaceNews } from '../../src/kernel/worldnews';
import { refused } from '../../src/kernel/roles';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5,
  D = 24 * H;
const now = Date.UTC(2026, 11, 19, 12);
const sig = (key: string, h: number, title: string, places: string[], what?: string): NewsSignal => ({ key, kind: what ? 'event' : 'article', at: now - h * H, url: `https://n.example/${key}`, domain: 'n.example', title, places, parties: [], tone: -4, what, code: what ? '143' : undefined });
const sigs = [sig('a', 5, 'truckers strike blocks jnpt road', ['INNSA']), sig('b', 3, 'jnpt truckers strike enters second day', ['INNSA']), sig('c', 2, 'heavy rain floods chennai port road', ['INMAA']), sig('d', 1, 'man arrested for theft in pune', ['PNQ'])];
const stories = groupStories(sigs);
const strike = stories.find((s) => s.signals.length === 2)!;
ok('the kind of impact is guessed from the headline words', guessImpact(strike) === 'strike' && guessImpact(stories.find((s) => s.places.includes('INMAA'))!) === 'weather' && guessImpact(stories.find((s) => s.places.includes('PNQ'))!) === 'other');

const places: PlaceNews[] = [
  { placeId: 'INNSA', n: 2, stories: stories.filter((s) => s.places.includes('INNSA')) },
  { placeId: 'INMAA', n: 1, stories: stories.filter((s) => s.places.includes('INMAA')) },
];
const review = (storyId: string, decision: NewsReview['decision'], placeId = 'INNSA', extra: Partial<NewsReview> = {}): NewsReview => ({ storyId, decision, title: 'truckers strike blocks jnpt road', placeId, impact: 'strike', hours: 36, days: 3, start: now, urls: ['https://n.example/a'], ...extra });
const ev = (r: NewsReview, at: number, actor = 'u1') => ({ id: `e${at}`, aggregateId: '_news:x', shipmentId: '_news', type: 'NEWS_STORY_REVIEWED', review: r, occurredAt: at, recordedAt: at, source: 'manual', actor }) as unknown as KernelEvent;
const reviews = projectReviews([ev(review(strike.id, 'dismissed'), now - 2 * H), ev(review(strike.id, 'confirmed'), now - H, 'u2')]);
ok('the latest decision on a story wins, with who made it', reviews.get(strike.id)?.decision === 'confirmed' && reviews.get(strike.id)?.by === 'u2');
const leads = newsLeads(places, reviews);
ok('a reviewed story leaves the list; the rest wait, newest first', leads.length === 1 && leads[0].placeId === 'INMAA' && leads[0].impact === 'weather');

ok('a confirmed review needs a sensible delay, length and start', reviewErrors(review('s', 'confirmed', 'INNSA', { hours: 0 }))!.includes('1 and 240') && reviewErrors(review('s', 'confirmed', 'INNSA', { days: 40 }))!.includes('21 days') && reviewErrors(review('s', 'confirmed')) === null);
ok('a dismissal needs no delay', reviewErrors(review('s', 'dismissed', 'INNSA', { hours: 0 })) === null);
ok('a viewer cannot review a story; a contributor can', !!refused('viewer', { kind: 'event', event: { type: 'NEWS_STORY_REVIEWED' } }) && refused('contributor', { kind: 'event', event: { type: 'NEWS_STORY_REVIEWED' } }) === null);
ok('each kind of impact has a stated default assumption', Object.values(IMPACT_DEFAULT).every((d) => d.hours > 0 && d.days > 0));

const loc = (id: string) => ({ INNSA: { name: 'Nhava Sheva', kind: 'port', country: 'IN' }, DEL: { name: 'Delhi airport', kind: 'airport', country: 'IN' }, PNQ: { name: 'Pune DC', kind: 'dc', country: 'IN' } })[id as 'INNSA'];
const port = newsDef(review('s1', 'confirmed'), loc)!;
const e1 = port.effects({ start: 0 })[0];
ok('a confirmed story at a port runs as hours added there, on its own dates', e1.kind === 'port' && e1.loc === 'INNSA' && (e1 as { hours: number }).hours === 36 && e1.start === now && e1.end === now + 3 * D);
ok('the scenario states the delay is the person’s assumption, not measured', port.assumes[0].includes('assumption') && port.assumes[0].includes('not measured') && port.shape.includes('confirmed by a person'));
ok('an airport loses capacity; another site slows road legs in its country', newsDef(review('s2', 'confirmed', 'DEL'), loc)!.effects({ start: 0 })[0].kind === 'aircap' && newsDef(review('s3', 'confirmed', 'PNQ', { hours: 12 }), loc)!.effects({ start: 0 })[0].kind === 'road');
ok('a dismissed story, or one at an unknown place, is no scenario', newsDef(review('s4', 'dismissed'), loc) === null && newsDef(review('s5', 'confirmed', 'NOPE'), loc) === null);

const ai = storiesFromAi(
  { stories: [{ ids: ['article:a', 'article:b', 'article:zzz'], title: 'Truckers strike at JNPT', relevant: true }, { ids: ['article:b', 'article:d'], title: 'Theft in Pune', relevant: false }] },
  sigs,
)!;
ok('Claude’s grouping keeps only ids it was given, each once', ai.stories.some((s) => s.title === 'Truckers strike at JNPT' && s.signals.length === 2 && s.by === 'claude'));
ok('what Claude marks off-topic is set aside, not deleted', ai.offTopic.length === 1 && ai.offTopic[0].signals.map((s) => s.key).join() === 'd');
ok('a report Claude leaves out stays in, grouped by rules', ai.stories.some((s) => s.signals.some((x) => x.key === 'c') && s.by === 'rules'));
ok('an answer that is not the expected shape is refused, so the rules are used', storiesFromAi({ nope: 1 }, sigs) === null && storiesFromAi('text', sigs) === null);

done();
