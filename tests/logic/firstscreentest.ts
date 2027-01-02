// What the first screen must not download (#1165): follows every import that is not on demand from src/main.tsx and
// checks that the Supabase client, which the Claude artifact never uses, is not among them, nor the large kernel files
// that only screens loading on demand need (#1392).
import { ok, done } from './_ok';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = `${process.cwd()}/`; // the repository: `pnpm test` and `pnpm check` both run from it
const find = (base: string) => [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find((f) => existsSync(f) && statSync(f).isFile());

const from = new Map<string, string>(); // file or package → the file that first asked for it
const walk = (file: string) => {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]/gm)) {
    const spec = m[1];
    const local = spec.startsWith('@/') ? join(root, 'src', spec.slice(2)) : spec.startsWith('.') ? join(dirname(file), spec) : null;
    const to = local ? find(local) : spec;
    if (!to || from.has(to)) continue;
    from.set(to, file);
    if (/\.tsx?$/.test(to) && local) walk(to);
  }
};
walk(join(root, 'src/main.tsx'));

const chain = (to: string) => {
  const out = [to];
  for (let f = from.get(to); f && out.length < 30; f = from.get(f)) out.push(f);
  return out.map((f) => f.replace(root, '')).join(' <- ');
};
const reaches = (part: string) => [...from.keys()].filter((f) => f.includes(part)).map(chain).join('; ');

ok('the walk follows the app from its entry', from.has(join(root, 'src/ui/Shell.tsx')) && from.has(join(root, 'src/kernel/kernel.tsx')) && from.has('react'));
ok('the sign-in gate is on the first screen', from.has(join(root, 'src/ui/SignInGate.tsx')));
ok('the Supabase client is not', reaches('@supabase/') === '', reaches('@supabase/'));
ok('nor is its provider', reaches('providers/supabase.ts') === '', reaches('providers/supabase.ts'));
ok('nor is the sign-in page', reaches('ui/SignIn.tsx') === '', reaches('ui/SignIn.tsx'));

// The customs tariff book (#2123) is only shown on customs screens: sources.tariff loads it on demand and
// dutyTable lives in tariff.ts, so no static import may reach it from the entry.
ok('the customs tariff book arrives with its screens', reaches('src/kernel/tariff.ts') === '', reaches('src/kernel/tariff.ts'));

// The Academy glossary (#2123): only the Academy and lesson screens show it, and the lesson checks that read
// it live in academycheck.ts, so no static import may reach the glossary from the entry.
ok('the Academy glossary arrives on demand', reaches('src/kernel/glossary.ts') === '', reaches('src/kernel/glossary.ts'));

// The Evolution controller (#2123) wrapped the shell but is never shown on the first screen: the light
// context carries the autonomous badge, and the controller loads after the first paint at idle.
ok('the Evolution controller arrives on demand', reaches('src/kernel/evolution.tsx') === '', reaches('src/kernel/evolution.tsx'));


// Each of these was once downloaded at the start because something the kernel loads imported it for one small helper.
// If one fails, import the helper from its own file (docs/ARCHITECTURE.md) instead of taking the file off this list.
for (const f of ['metrics', 'aitasks', 'contract', 'docread', 'trips', 'process', 'loading'].map((n) => `src/kernel/${n}.ts`)) {
  ok(`${f} exists`, existsSync(join(root, f)));
  ok(`${f} arrives with the screens that need it`, reaches(f) === '', reaches(f));
}

// The practice EDI readers and samples (#2123) were the largest part of the first screen it never shows:
// sources.practiceEdi loads them on demand, so no static import may reach them from the entry.
ok('the practice EDI readers arrive on demand', reaches('src/kernel/edi/practice.ts') === '', reaches('src/kernel/edi/practice.ts'));

// The other practice readers (#2123) were the next largest part it never shows: every practice seam in
// sources.ts is a load(), so none of their modules may be reached by a static import from the entry.
for (const f of [
  'dynamicspractice', 'fourkitespractice', 'gstpractice/payload', 'netsuitepractice', 'ondcsearchpractice',
  'ondcstatuspractice', 'otmpractice', 'overhaulpractice', 'project44practice', 'railpractice',
  'roaddocpractice', 'sappractice', 'saptmpractice', 'tally', 'tivepractice', 'tracking/airpractice',
  'tracking/practice', 'tracking/rfidpractice', 'ulippractice', 'zohopractice',
].map((n) => `src/kernel/${n}.ts`)) {
  ok(`${f} arrives on demand`, reaches(f) === '', reaches(f));
}

// The know-how case mining and playbook drafts (#2123) are only shown on the Know-how screens: the kernel
// seeds sandbox practice handling from kernel/knowhowpractice.ts, so knowhow.ts itself must not be reached
// by a static import from the entry.
ok('the know-how mining arrives with its screens', reaches('src/kernel/knowhow.ts') === '', reaches('src/kernel/knowhow.ts'));

// The agents' figures (#2123) are only shown on the agents screens: the header chip reads actingAlone
// from kernel/agents/actingalone.ts, so figures.ts and the triage and outreach projections it reads
// must not be reached by a static import from the entry.
for (const f of ['src/kernel/agents/figures.ts', 'src/kernel/triage.ts', 'src/kernel/outreach.ts']) {
  ok(`${f} arrives with its screens`, reaches(f) === '', reaches(f));
}

// The feed list (#2123) is only shown on the Connect screens: sources.feeds is the off seam in
// kernel/feedserver.ts, so datafeeds.ts itself must not be reached by a static import from the entry.
ok('the feed list arrives with its screens', reaches('src/kernel/datafeeds.ts') === '', reaches('src/kernel/datafeeds.ts'));

// The taught-routine lists, validation and projection (#2123) are only shown on the agents screens:
// the kernel and registry read the light seam in kernel/agents/taughtseam.ts, so taughtlist.ts itself
// must not be reached by a static import from the entry.
ok('the taught-routine lists arrive with their screens', reaches('src/kernel/agents/taughtlist.ts') === '', reaches('src/kernel/agents/taughtlist.ts'));

done();

// The team workload projection (#2123) is only shown on the Workload screen: the kernel's sandbox seeding
// credits simulator steps from kernel/workloadseam.ts, so workload.ts itself must not be reached by a
// static import from the entry.
ok('the workload projection arrives with its screen', reaches('src/kernel/workload.ts') === '', reaches('src/kernel/workload.ts'));

// The market rate sources (#2123) are only shown beside contracted rates on lazy screens: they are
// registered in kernel/marketproviders.ts, so market.ts, raterequest.ts and spend.ts must not be
// reached by a static import from the entry.
ok('the market sources arrive with their screens', ['src/kernel/market.ts', 'src/kernel/raterequest.ts', 'src/kernel/spend.ts'].every((f) => reaches(f) === ''), ['src/kernel/market.ts', 'src/kernel/raterequest.ts', 'src/kernel/spend.ts'].map(reaches).join('; '));

// The should-cost inputs (#2123): sources.costInputs is a load() seam, so no static import may
// reach shouldcost.ts from the entry.
ok('the should-cost inputs arrive on demand', reaches('src/kernel/shouldcost.ts') === '', reaches('src/kernel/shouldcost.ts'));

// Trade compliance (#2123) is only shown on the Compliance screens: sources, customs readiness and the
// security pack read the light seam in kernel/deniedlist.ts, so compliance.ts itself must not be
// reached by a static import from the entry.
ok('trade compliance arrives with its screens', reaches('src/kernel/compliance.ts') === '', reaches('src/kernel/compliance.ts'));

// The landed-cost projection (#2123) is only shown on customs and landed-cost screens: sources reads the
// sample duty table from kernel/dutytable.ts, so landed.ts itself must not be reached by a static import
// from the entry.
ok('the landed-cost projection arrives with its screens', reaches('src/kernel/landed.ts') === '', reaches('src/kernel/landed.ts'));

// The network panel (#2123) is only read by the radar, Globe and Twin, and the kernel asks for it
// on a timer after the first paint: sources.network.load() loads panel.ts on demand, so no static
// import may reach it from the entry.
ok('the network panel arrives on demand', reaches('src/kernel/panel.ts') === '', reaches('src/kernel/panel.ts'));

// The road routing module (#2123) is only used by the map and trip screens: roadtime.ts reads the
// class names from kernel/roadclasses.ts, so roads.ts itself must not be reached by a static
// import from the entry.
ok('the road routing arrives with its screens', reaches('src/kernel/roads.ts') === '', reaches('src/kernel/roads.ts'));

// Past-action precedents (#2123) are only shown on the precedents and agents screens: the kernel's
// sandbox seeding loads practiceHistory from precedent.ts on demand, so no static import may reach it.
ok('the past-action precedents arrive on demand', reaches('src/kernel/precedent.ts') === '', reaches('src/kernel/precedent.ts'));

// The simulator's practice papers and their answers (#2123) are only written in the sandbox: the kernel
// loads practicepapers.ts and practicereplies.ts on demand, so no static import may reach them.
ok('the practice papers arrive on demand', ['src/kernel/practicepapers.ts', 'src/kernel/practicereplies.ts'].every((f) => reaches(f) === ''), ['src/kernel/practicepapers.ts', 'src/kernel/practicereplies.ts'].map(reaches).join('; '));

// Practice seeding (#2123) only runs in the sandbox: the kernel loads samplecards.ts,
// mlratepractice.ts and knowhowpractice.ts on demand inside its seeding actions and effect,
// so no static import may reach any of them from the entry.
ok('the practice seeding arrives on demand', ['src/kernel/samplecards.ts', 'src/kernel/mlratepractice.ts', 'src/kernel/knowhowpractice.ts'].every((f) => reaches(f) === ''), ['src/kernel/samplecards.ts', 'src/kernel/mlratepractice.ts', 'src/kernel/knowhowpractice.ts'].map(reaches).join('; '));

// Sample driver photos (#2123) are only attached in the sandbox or read for a damage suggestion:
// the kernel loads samplephotos.ts on demand, so it and the podlink and privacy modules only it
// pulled in must not be reached by a static import from the entry.
ok('the sample driver photos arrive on demand', ['src/kernel/samplephotos.ts', 'src/kernel/podlink.ts', 'src/kernel/privacy.ts'].every((f) => reaches(f) === ''), ['src/kernel/samplephotos.ts', 'src/kernel/podlink.ts', 'src/kernel/privacy.ts'].map(reaches).join('; '));

// Intake (#2123) is only shown on the intake screens and read when a staged item is posted: the kernel
// loads intake.ts on demand inside postStaging, audit matching reads buildIndex from kernel/intakeindex.ts
// and the e-way reader reads zonedToUtc from kernel/zonedtime.ts, so no static import may reach intake.ts.
ok('intake arrives on demand', reaches('src/kernel/intake.ts') === '', reaches('src/kernel/intake.ts'));

// Practice recoveries (#2123) are only seeded in the sandbox: the kernel loads recovery.ts on
// demand inside addPracticeRecoveries, so no static import may reach it from the entry.
ok('the practice recoveries arrive on demand', reaches('src/kernel/recovery.ts') === '', reaches('src/kernel/recovery.ts'));

// The tamper-evident chain (#2123) is only read when histories are sealed or verified: the kernel
// loads chain.ts on demand inside sealHistories, so no static import may reach it from the entry.
ok('the tamper-evident chain arrives on demand', reaches('src/kernel/chain.ts') === '', reaches('src/kernel/chain.ts'));

// The Academy lesson engine (#2123) is only shown on the Academy screens and read when a lesson
// starts: the kernel reads lesson progress from kernel/lessonprogress.ts and loads academy.ts on
// demand inside startLesson, so no static import may reach it from the entry.
ok('the Academy lesson engine arrives with its screens', reaches('src/kernel/academy.ts') === '', reaches('src/kernel/academy.ts'));

// The Carrier desk's counter-offers (#2123) are only shown on the negotiations screen and read when
// a negotiation step is written: the kernel reads isNegotiationEvent from kernel/negotiationseam.ts
// and loads negotiation.ts on demand inside `put` and its negotiation actions, so no static import
// may reach it from the entry.
ok('the counter-offers arrive on demand', reaches('src/kernel/negotiation.ts') === '', reaches('src/kernel/negotiation.ts'));

// Goods returns (#2123) are only shown on the Returns screen and read when a client invoice is
// drafted: the kernel loads returns.ts on demand inside draftClientInvoice, so no static import
// may reach it from the entry.
ok('goods returns arrive with their screen', reaches('src/kernel/returns.ts') === '', reaches('src/kernel/returns.ts'));

// Payment runs (#2123) are only shown on the payables screens and read by the kernel when practice
// findings are seeded in the sandbox: the kernel loads payables.ts on demand inside
// addPracticeFindings, so no static import may reach it from the entry.
ok('the payment runs arrive on demand', reaches('src/kernel/payables.ts') === '', reaches('src/kernel/payables.ts'));

// Compaction (#2123) is only run by an admin: the kernel reads fitDoc from kernel/docfit.ts on every
// write and loads compaction.ts on demand inside compact(), so no static import may reach it.
ok('the compaction plan arrives on demand', reaches('src/kernel/compaction.ts') === '', reaches('src/kernel/compaction.ts'));

// The e-way bill check (#2123) is only read when an e-way bill is recorded: the kernel loads
// eway.ts on demand inside recordEway, so no static import may reach it from the entry.
ok('the e-way bill check arrives on demand', reaches('src/kernel/eway.ts') === '', reaches('src/kernel/eway.ts'));

// The month-end forecast (#2123) is only shown on the month-end screen: the kernel reads the
// kept-forecast projection from kernel/forecastseam.ts and the SLA budget reads monthOf there,
// so no static import may reach monthend.ts from the entry.
ok('the month-end forecast arrives with its screen', reaches('src/kernel/monthend.ts') === '', reaches('src/kernel/monthend.ts'));

// Prediction keeping (#2123) only writes what was predicted once the page is ready: the kernel
// loads predkeep.ts on demand inside that effect, so no static import may reach it from the entry.
ok('prediction keeping arrives on demand', reaches('src/kernel/predkeep.ts') === '', reaches('src/kernel/predkeep.ts'));

// Team plan limits (#2123) are only checked when a live shipment or invoice import is created and
// shown on the team screens: the kernel loads plans.ts on demand inside the plan gate, before the
// limit is checked, so no static import may reach it from the entry.
ok('the team plan limits arrive on demand', reaches('src/kernel/plans.ts') === '', reaches('src/kernel/plans.ts'));

// The Live made-up-price guard (#2123) is only read when a write is checked: the kernel loads
// liveprice.ts on demand inside put, on every write and before the first check, so no static
// import may reach it from the entry.
ok('the Live price guard arrives on demand', reaches('src/kernel/liveprice.ts') === '', reaches('src/kernel/liveprice.ts'));

// The dispute-credit guard (#2123) is only read when a write is checked: the kernel loads
// credit.ts on demand inside put, on every write and before the first check, so no static
// import may reach it from the entry.
ok('the dispute-credit guard arrives on demand', reaches('src/kernel/credit.ts') === '', reaches('src/kernel/credit.ts'));

// The client tracking view, delay notices and weekly summary (#2123) are only shown on the client
// screens: the kernel reads the approved-or-skipped notice projection from kernel/noticeseam.ts,
// so no static import may reach client.ts from the entry.
ok('the client notices arrive with their screens', reaches('src/kernel/client.ts') === '', reaches('src/kernel/client.ts'));

// Client contracts (#2123) are only shown on the contract screens: the kernel reads the
// contract in force and its target/penalty feed from kernel/contractseam.ts, so no
// static import may reach clientcontract.ts from the entry.
ok('client contracts arrive with their screens', reaches('src/kernel/clientcontract.ts') === '', reaches('src/kernel/clientcontract.ts'));

// The learned arrival-time training (#2123) is only run on its screen: the kernel reads the live
// prediction and the check projection from kernel/learnedseam.ts, so no static import may reach
// learneta.ts (the replay, training and final-set check) from the entry.
ok('the learned ETA training arrives with its screen', reaches('src/kernel/learneta.ts') === '', reaches('src/kernel/learneta.ts'));

// The document reader (#2123) is only run when a paper is attached: the kernel reads the
// projection and the booking comparison from kernel/docseam.ts, so no static import may
// reach docs.ts from the entry.
ok('the document reader arrives on demand', reaches('src/kernel/docs.ts') === '', reaches('src/kernel/docs.ts'));

// Supplier risk (#2123) concentration and the sample map are only shown on the Supplier risk
// screens: the kernel reads the supplier map and lines at risk from kernel/supplyseam.ts, so
// no static import may reach suppliers.ts from the entry.
ok('the supplier concentration arrives with its screens', reaches('src/kernel/suppliers.ts') === '', reaches('src/kernel/suppliers.ts'));

// Stock positions (#2123) are read by the kernel for supplier risk, but the move/order
// suggestions, the sample stock and the shipment-impact walk are only shown on the stock
// screens: the kernel reads the projection from kernel/inventoryseam.ts, so no static
// import may reach inventory.ts from the entry.
ok('the stock suggestions arrive with their screens', reaches('src/kernel/inventory.ts') === '', reaches('src/kernel/inventory.ts'));

// Shared-load pooling (#2123) is only shown on the shared-loads screen: the kernel reads the
// approved-pool projection, step check, booking split and client share from
// kernel/sharedloadseam.ts, so no static import may reach sharedloads.ts from the entry.
ok('the shared-load finder arrives with its screen', reaches('src/kernel/sharedloads.ts') === '', reaches('src/kernel/sharedloads.ts'));

// The weather matching (#2123) is only shown on the Weather and stress screens: the kernel
// and re-planning read the warnings on record, their checks, the places they cover and the
// road delay they are assumed to add from kernel/weatherseam.ts, so no static import may
// reach weather.ts from the entry.
ok('the weather matching arrives with its screens', reaches('src/kernel/weather.ts') === '', reaches('src/kernel/weather.ts'));

// Lane-tender ranking (#2123) is only shown on the tender screens: the kernel reads the
// tender projection, the award checks and the rate cards from kernel/rfqseam.ts, and spot
// and tender analysis read the counter limits there, so no static import may reach rfq.ts.
ok('lane-tender ranking arrives with its screen', reaches('src/kernel/rfq.ts') === '', reaches('src/kernel/rfq.ts'));

// Continuous re-planning (#2123) judging, proposal building and approval are only shown on the
// Re-planning screen and read when a check runs: the kernel reads the thresholds, the projection
// and the open-plan groups from kernel/replanseam.ts and loads replan.ts on demand inside its
// check, so no static import may reach it from the entry.
ok('re-planning judging arrives on demand', reaches('src/kernel/replan.ts') === '', reaches('src/kernel/replan.ts'));
