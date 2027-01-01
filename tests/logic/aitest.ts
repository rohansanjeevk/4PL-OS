// What the OS keeps from Claude's replies (#352): kernel/ai.ts with a stand-in for Claude (setSampleProvider), so
// these run with no model. An unclear reply is never read as a time that has happened (rule 7), a confidence is
// always a number from 0 to 1, a draft with no body is refused, a rewrite that drops a fact says which, and with
// no Claude at all every call fails with the one "unavailable" code the screens fall back on (rule 3).
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { gradeReply, type GoldenCase } from '../../src/kernel/aibench';
import { AiError, classifyTenderReply, imagesAvailable, sampleJson, setSampleProvider } from '../../src/kernel/ai';
import { briefingProse, draftDispute, extractText, reportSummary, rewriteNotice } from '../../src/kernel/aitasks';

(globalThis as { window?: unknown }).window ??= {}; // ai.ts looks for the artifact's window.claude first

let reply: unknown = null;
let fail: { code: string } | null = null;
let textReply = '  Summary.  ';
let lastOptions: Record<string, unknown> = {};
let lastPrompt = '';
const stand = Object.assign(async (prompt: string, options: Record<string, unknown>) => { lastPrompt = prompt; lastOptions = options; return { text: textReply }; }, {
  json: async (prompt: string, options: Record<string, unknown>) => {
    lastPrompt = prompt; lastOptions = options;
    if (fail) throw fail;
    return reply;
  },
  limits: async () => ({ images: true }),
});
const ask = async <T>(r: unknown, f: () => Promise<T>) => {
  reply = r;
  return f();
};
const code = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return 'none';
  } catch (e) {
    return e instanceof AiError ? e.code : `other: ${String(e)}`;
  }
};

async function main() {
  // ---------- no Claude ----------
  setSampleProvider(null);
  ok('with no Claude, a JSON call fails with the code "unavailable"', (await code(() => sampleJson('x'))) === 'unavailable');
  ok('with no Claude, a text call fails with the code "unavailable"', (await code(() => reportSummary('facts'))) === 'unavailable');
  ok('with no Claude, images are not offered', (await imagesAvailable()) === false);

  setSampleProvider(async () => stand);
  ok('with Claude, images are offered when its limits allow them', (await imagesAvailable()) === true);
  ok('a text reply is trimmed', (await reportSummary('facts')) === 'Summary.');
  fail = { code: 'rate_limited' };
  ok("Claude's own error code reaches the screen", (await code(() => sampleJson('x'))) === 'rate_limited');
  fail = {} as { code: string };
  ok('an error without a code is an upstream error', (await code(() => sampleJson('x'))) === 'upstream_error');
  fail = null;

  // ---------- milestones read from a document ----------
  const ev = (o: Record<string, unknown>) => ({ code: 'DEPARTED', classifier: 'ACT', datetime: '2026-12-10T10:00', location: 'INNSA', confidence: 0.9, evidence: 'Sailed 10 Dec', ...o });
  const ex = await ask(
    {
      docKind: 'BL',
      summary: 's'.repeat(400),
      references: { container: ['MSCU1234567', 'TGHU7654321'], mbl: 'X'.repeat(41), po: 'PO-1' },
      events: [
        ev({}),
        ev({ classifier: 'EST' }),
        ev({ classifier: 'est' }),
        ev({ classifier: 'act' }),
        ev({ classifier: undefined }),
        ev({ classifier: 'forecast' }),
        ev({ confidence: 'high' }),
        ev({ confidence: 7 }),
        ev({ confidence: -1 }),
        ev({ confidence: 0.59 }),
        ev({ code: 'DELIVERED' }),
        ev({ code: 'DELIVERED', classifier: 'EST' }),
        ev({ datetime: 'not a date' }),
        ev({ datetime: '2026-12-10T10:00', utcOffset: '+01:00' }),
      ],
    },
    () => extractText('document', 'Sailed 10 Dec'),
  );
  const c = ex.candidates;
  ok('the first container is the reference', ex.references.container === 'MSCU1234567' && c[0].ref === 'MSCU1234567' && c[0].refType === 'container');
  ok('a reference over 40 characters is dropped', ex.references.mbl === undefined && ex.references.po === 'PO-1');
  ok('the summary is capped', ex.summary.length === 300);
  ok('ACT is an actual time and EST an estimate', c[0].classifier === 'ACT' && c[1].classifier === 'EST');
  ok('the classifier is read in any letter case', c[2].classifier === 'EST' && c[3].classifier === 'ACT' && !c[3].warnings.length);
  ok('a missing or unclear classifier is read as an estimate, never an actual time (rule 7)', c[4].classifier === 'EST' && c[5].classifier === 'EST', `${c[4].classifier} ${c[5].classifier}`);
  ok('an unclear classifier is flagged for the person checking', c[4].warnings.length === 1 && c[5].warnings.length === 1 && !c[0].warnings.length && !c[1].warnings.length);
  ok('a confidence that is not a number counts as 0.5 and is left out', c[6].confidence === 0.5 && c[6].include === false, String(c[6].confidence));
  ok('a confidence is kept between 0 and 1', c[7].confidence === 1 && c[8].confidence === 0);
  ok('only a confidence of 0.6 or more is included by default', c[0].include === true && c[9].include === false);
  ok('an actual delivery is proof of delivery', c[10].pod === true);
  ok('an estimated delivery is not proof of delivery', c[11].pod === undefined);
  ok('an unreadable time is left empty, not made up', c[12].at === undefined && c[12].rawAt === 'not a date');
  ok('a stated UTC offset is applied', c[13].at === Date.parse('2026-12-10T10:00:00+01:00'));
  ok('the time is read in the place’s own time zone when no offset is given (Nhava Sheva, UTC+5:30)', c[0].at === Date.parse('2026-12-10T10:00:00+05:30'), new Date(c[0].at ?? 0).toISOString());

  const unsupported = await ask({ events: [ev({ evidence: 'Arrived 11 Dec' }), ev({ evidence: undefined }), ev({ evidence: 'sailed   10 dec' })] }, () => extractText('email', 'Sailed 10 Dec'));
  ok('an evidence quote in the text supports inclusion, spacing and case aside', unsupported.candidates[2].include === true && !unsupported.candidates[2].warnings.length);
  ok('an invented or missing evidence quote is not included by default (#818)', unsupported.candidates[0].include === false && unsupported.candidates[1].include === false && unsupported.candidates.every((x, i) => i === 2 || x.warnings.some((w) => /Evidence quote not found/.test(w))));

  const many = await ask({ events: Array.from({ length: 80 }, () => ev({})) }, () => extractText('email', 'Sailed 10 Dec'));
  ok('at most 50 events are kept from one document', many.candidates.length === 50);
  const junk = await ask('not an object', () => extractText('email', 'text'));
  ok('a reply that is not an object gives an empty reading, not an error', junk.candidates.length === 0 && junk.docKind === 'OTHER' && junk.injectionDetected === false);
  const inj = await ask({ injectionDetected: 'yes' }, () => extractText('email', 'text'));
  ok('only a literal true marks an injection attempt', inj.injectionDetected === false);

  // ---------- tender replies ----------
  const t = (r: unknown) => ask(r, () => classifyTenderReply('reply', { carrier: 'C', loadRef: 'L1', rate: '₹50,000' }));
  ok('an accepted reply is accepted', (await t({ response: 'accepted', confidence: 0.9 })).response === 'accepted');
  ok('anything other than accepted or rejected is unclear', (await t({ response: 'yes please' })).response === 'unclear');
  ok('a tender reply confidence that is not a number counts as 0.5', (await t({ response: 'accepted', confidence: 'very' })).confidence === 0.5);
  const counter = await t({ response: 'rejected', counterRate: '₹55,000', reason: 'r'.repeat(300) });
  ok('a counter rate is kept and the reason capped', counter.counterRate === '₹55,000' && counter.reason.length === 200);

  // ---------- drafts ----------
  const dispute = { carrier: 'C', invoiceNo: 'INV-1', invoiceDate: '1 Dec 2026', ccy: 'INR', lines: [], total: '₹1,000' };
  ok('a dispute draft with no body is refused', (await code(() => ask({ subject: 'x' }, () => draftDispute(dispute)))) === 'invalid_json');
  ok('a dispute draft with no subject gets one naming the invoice', (await ask({ body: 'Dear C' }, () => draftDispute(dispute))).subject === 'Dispute: invoice INV-1');

  // ---------- client notice rewrites ----------
  const start = { subject: 'Delay on SHP-12345', body: 'Your shipment SHP-12345 now arrives 12 Dec 2026, 2 days late.' };
  const kept = await ask({ subject: 'Update on SHP-12345', body: 'SHP-12345 is now due 12 Dec 2026, 2 days late.' }, () => rewriteNotice(start, 'p'));
  ok('a rewrite that keeps every date, reference and figure lists nothing missing', kept.missing.length === 0, kept.missing.join());
  const lost = await ask({ subject: 'Running late', body: 'Your shipment is a little late.' }, () => rewriteNotice(start, 'p'));
  ok('a rewrite that drops facts lists them', lost.missing.includes('SHP-12345') && lost.missing.includes('12 Dec 2026') && lost.missing.includes('2 days'), lost.missing.join());
  const blank = await ask({ subject: ' ', body: 'Your shipment is a little late.' }, () => rewriteNotice(start, 'p'));
  ok('a rewrite with an empty subject keeps the original subject', blank.subject === start.subject && !blank.missing.includes('SHP-12345') && blank.missing.includes('2 days'), blank.missing.join());
  ok('a rewrite with no body is refused', (await code(() => ask({ subject: 'x' }, () => rewriteNotice(start, 'p')))) === 'invalid_json');

  // Run existing synthetic golden cases through the real helpers and stand-in provider, then grade
  // their outputs. These are contract checks, not a claim about a real model's quality.
  const cases = (name: string) => JSON.parse(readFileSync(`tests/ai/golden/${name}.json`, 'utf8')) as GoldenCase[];
  for (const golden of cases('tender-reply')) {
    reply = JSON.parse(golden.good);
    const got = await classifyTenderReply(golden.facts, { carrier: 'Practice carrier', loadRef: 'LD-0012', rate: 'INR 0' });
    const score = gradeReply(golden, JSON.stringify({ ...got, counterRate: got.counterRate ?? '' }));
    ok(`golden ${golden.id}: tender helper and stand-in meet the case`, score.pass && lastPrompt.includes(golden.facts) && lastOptions.modelTier === 'quick', score.failures.join('; '));
  }
  for (const feature of ['report-summary', 'briefing'] as const) {
    const golden = cases(feature)[0]; textReply = golden.good;
    const got = feature === 'briefing' ? await briefingProse(golden.facts) : await reportSummary(golden.facts);
    const score = gradeReply(golden, got);
    ok(`golden ${golden.id}: text helper and stand-in meet the case`, score.pass && lastPrompt.includes(golden.facts), score.failures.join('; '));
  }
  const notice = cases('notice-rewrite')[0];
  const noticeReply = JSON.parse(notice.good) as { subject: string; body: string };
  reply = noticeReply;
  const noticeResult = await rewriteNotice(noticeReply, notice.facts);
  const noticeScore = gradeReply(notice, JSON.stringify(noticeResult));
  ok('golden notice: the rewrite helper uses the simple tier and keeps its facts', noticeScore.pass && lastOptions.modelTier === 'quick' && lastPrompt.includes(notice.facts), noticeScore.failures.join('; '));

  setSampleProvider(null);
  done();
}

await main();
