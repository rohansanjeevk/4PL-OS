// What a real test of the reading step (#1525) would cost, worked out on made-up files with no call to a model:
// `pnpm check setupreadercost`. It also shows what the checks let through when a reader says yes to everything.
// The findings are in docs/SETUP_CREW.md.
import { costOf, maxCost, MODEL } from '../../server/ai/handler';
import { openItems, runCrew } from '../../src/kernel/setupcrew';
import { MOST_OUT, numbered, questionsOf, readSetup, ROUNDS, setupPrompt } from '../../src/kernel/setupreader';
import { billPacks2 } from '../synth/billclients2';
import { billPacks3 } from '../synth/billclients3';
import { billPacks4 } from '../synth/billclients4';
import { freshPacks } from '../synth/freshclients';
import { heldOutPacks } from '../synth/heldoutclients';
import { lastPacks } from '../synth/lastclients';
import { openPacks } from '../synth/openclients';
import { addUp, crewOn, dropped, gaz, hostileReader, ordersOn, scoreBilled, scoreHeldOut, TODAY, yesReader } from '../synth/scorecrew';

const known = { gaz, now: TODAY };
const packs = [...billPacks2(), ...billPacks3(), ...billPacks4()];
const CLIENTS = 12;
const usd = (micro: number) => `$${(micro / 1e6).toFixed(2)}`;

async function main() {
  const sent = packs.map((p) => {
    const files = dropped(p.files);
    const c = runCrew(files, known);
    return { chars: setupPrompt(numbered(files, c), questionsOf(c)).length, questions: questionsOf(c).length };
  });
  const mean = sent.reduce((a, s) => a + s.chars, 0) / sent.length;
  const most = Math.max(...sent.map((s) => s.chars));
  const asked = sent.reduce((a, s) => a + s.questions, 0) / sent.length;
  console.log(`${packs.length} made-up clients: a prompt is ${Math.round(mean).toLocaleString('en-IN')} characters on average, ${most.toLocaleString('en-IN')} at most, with ${asked.toFixed(0)} questions`);
  // three characters a token is what the proxy reserves by; what is written includes the thinking before the answer
  const inTok = Math.ceil(mean / 3) + 200;
  for (const model of [MODEL, 'claude-sonnet-5-5', 'claude-haiku-5-5']) {
    const likely = CLIENTS * 2 * costOf(model, inTok, 4000);
    const bound = CLIENTS * ROUNDS * maxCost({ prompt: 'x'.repeat(most), maxTokens: MOST_OUT }, model);
    console.log(`${model}: about ${usd(likely)} for ${CLIENTS} clients read once (2 calls each, 4,000 tokens written a call); never more than ${usd(bound)} (${CLIENTS * ROUNDS} calls, each at its limit)`);
  }

  const line = (n: { right: number; wrong: number; asked: number; missed: number }) => `${n.right} right, ${n.wrong} wrong, ${n.asked} asked, ${n.missed} missed`;
  const sets = { 'the 12 with orders to bill, which the checks were worked out on': packs, 'the 36 others, tried once the checks stood': [...heldOutPacks(), ...freshPacks(), ...lastPacks(), ...openPacks()] };
  for (const [name, list] of Object.entries(sets)) {
    const was = [], is = [], billed = [];
    const seen = { said: 0, took: 0, open: 0, left: 0 };
    const wrong: string[] = [];
    for (const p of list) {
      const files = dropped(p.files);
      const run = await readSetup(files, known, {}, yesReader(files, known));
      const before = crewOn(p.files);
      const now = scoreHeldOut(p, run.crew);
      was.push(scoreHeldOut(p, before).n);
      is.push(now.n);
      if ('billed' in p.key) billed.push(scoreBilled(p as never, ordersOn(run.crew)).n);
      seen.said += run.checked.length;
      seen.took += run.checked.filter((c) => c.ok).length;
      seen.open += openItems(before).length;
      seen.left += openItems(run.crew).length;
      wrong.push(...now.misses.filter((m) => m.kind === 'wrong').map((m) => `  wrong: ${p.id} ${m.what}, wants ${m.want}, got ${m.got}`));
    }
    console.log(`\nA reader that says yes to everything, on ${name}: ${seen.said} answers, ${seen.took} taken; questions ${seen.open} -> ${seen.left}`);
    console.log(`  values: ${line(addUp(was))} -> ${line(addUp(is))}`);
    if (billed.length) console.log(`  orders billed after it: ${line(addUp(billed))}`);
    for (const w of wrong) console.log(w);
    const all = list.map((p) => hostileReader(p as never));
    console.log(`  a hostile reader, every choice and figure against every line: ${all.reduce((a, r) => a + r.tried, 0).toLocaleString('en-IN')} answers tried, ${all.reduce((a, r) => a + r.past, 0)} pass, ${all.reduce((a, r) => a + r.wrong.length, 0)} of them wrong`);
    for (const w of all.flatMap((r) => r.wrong)) console.log(`  wrong: ${w}`);
  }
}
void main();
