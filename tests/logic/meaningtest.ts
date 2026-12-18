// Search by meaning (#315): the BERT tokenizer the model was trained with, mean pooling, the texts that are indexed,
// keyword search as the fallback, and the real int8 all-MiniLM-L6-v2 run once here (ONNX Runtime's WebAssembly build
// under Node, from node_modules): a search that shares no word with its target still finds it by meaning.
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ort from 'onnxruntime-web';
import { basicTokens, batchInputs, cosine, corpus, encode, keywordSearch, meaningSearch, meanPool, parseVocab, textKey, wordPiece, MAX_TOKENS, MIN_SIMILARITY, type Doc } from '../../src/kernel/meaning';
import { MODEL_PATHS } from '../../src/kernel/meaningload';
import { VENDOR } from '../../scripts/vendor.mjs';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';
import type { ExceptionState, ShipmentState } from '../../src/kernel/types';
import type { Case } from '../../src/kernel/precedent';

// ---------- the tokenizer ----------
const mini = parseVocab(['[PAD]', '[UNK]', '[CLS]', '[SEP]', 'ship', '##ment', 'held', 'at', 'port', ',', '!', 'na', '##ive', 'un', '##aff', '##able', 'cafe'].join('\n'));
ok('special tokens are read from the vocabulary', mini.pad === 0 && mini.unk === 1 && mini.cls === 2 && mini.sep === 3);
ok('lower-cased, accents stripped, punctuation split', basicTokens('Shipment HELD, naïve Café!').join(' ') === 'shipment held , naive cafe !');
ok('WordPiece takes the longest piece first and marks continuations', wordPiece('shipment', mini).join() === '4,5' && wordPiece('unaffable', mini).join() === '13,14,15');
ok('a word that cannot be split is unknown', wordPiece('xyz', mini).join() === '1');
ok('wrapped in [CLS] … [SEP]', encode('Ship held!', mini).join() === '2,4,6,10,3');
ok('cut to the model’s length', encode('ship '.repeat(400), mini).length === MAX_TOKENS);
const b = batchInputs(['ship', 'ship held at port'], mini);
ok('a batch is padded to its longest text, with a mask', b.len === 6 && b.ids[0 * 6 + 3] === 0n && b.mask[3] === 0n && b.mask[6 + 5] === 1n && b.types.every((x) => x === 0n));
const hidden = new Float32Array([1, 0, 3, 0, 99, 99, /* second */ 0, 2, 0, 2, 0, 2]);
const pooled = meanPool(hidden, 2, 3, 2, [2, 3]);
ok('mean pooling skips padding and scales to length 1', Math.abs(pooled[0][0] - 1) < 1e-6 && pooled[0][1] === 0 && Math.abs(pooled[1][1] - 1) < 1e-6);

// ---------- what is indexed, and keyword search ----------
const ship = { id: 's1', plan: { ref: '4PL-1', clientId: 'KES', origin: 'CNSHA', destination: 'INNSA', refs: {} }, legs: [{ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', milestones: [] }], modes: ['ocean'], status: 'In transit', disruptions: [{ kind: 'PORT_CONGESTION' }], lastEventAt: 5 } as unknown as ShipmentState;
const exc = { id: 'x1', shipmentId: 's1', rule: 'CUSTOMS_DWELL', title: 'Customs hold at destination', detail: 'Bill of entry queried by the officer', severity: 'high', legSeq: 1, openedAt: 1, state: 'open', comments: [{ at: 2, by: 'u', text: 'Broker chasing' }] } as unknown as ExceptionState;
const cs = { id: 'c1', sid: 's1', ref: '4PL-1', rule: 'ETA_DRIFT', place: 'INNSA', carrier: 'MAEU', mode: 'ocean', openedAt: 1, closedAt: 3, action: 'Rerouted or rebooked', hours: 2, delivered: true, saved: true, by: 'u' } as unknown as Case;
const docs = corpus([ship], [exc], [cs]);
ok('shipments, exceptions and past cases are all indexed', docs.map((d) => d.kind).join() === 'shipment,exception,case');
ok('a shipment reads in words: ref, client, route, carrier, disruptions', /4PL-1/.test(docs[0].text) && /port congestion/.test(docs[0].text) && /Maersk/.test(docs[0].text));
ok('an exception carries its notes, a case what was done and how it ended', /Broker chasing/.test(docs[1].text) && /Rerouted/.test(docs[2].text) && /delivered on time/.test(docs[2].text));
ok('no money in what is indexed', !docs.some((d) => /INR|USD|cost|revenue|margin/i.test(d.text + d.sense)));
const late = corpus([{ ...ship, driftH: 30, status: 'At port' } as ShipmentState], [{ ...exc, title: 'Delivery running 2.2 d late' }], []);
ok('what is embedded is the situation: status, lateness, disruptions and open exceptions, without refs, names or places', late[0].sense === 'Waiting at the port. Running late. Disruption: port congestion. Delivery running late.', late[0].sense);
ok('with no hour counts, so its vector does not go stale as hours pass', late[1].sense.startsWith('Delivery running late.') && !/\d/.test(late[0].sense));
const kw = keywordSearch('customs hold', docs);
ok('keyword search finds shared words and says which', kw[0]?.doc.id === 'x1' && kw[0].why.includes('“customs”'));
ok('keyword search ignores filler words', keywordSearch('the of and', docs).length === 0);
ok('a text has a stable key', textKey('abc') === textKey('abc') && textKey('abc') !== textKey('abd'));
const unit = (xs: number[]) => {
  const n = Math.hypot(...xs);
  return new Float32Array(xs.map((x) => x / n));
};
const fake = new Map<string, Float32Array>([['s1', unit([1, 0])], ['x1', unit([1, 1])], ['case:c1', unit([0, 1])]]);
const mh = meaningSearch(unit([1, 0.1]), docs, fake, 'anything');
ok('meaning search ranks by cosine and drops what is not close enough', mh[0].doc.id === 's1' && mh.every((h) => h.score >= MIN_SIMILARITY) && !mh.some((h) => h.doc.id === 'case:c1'));

// ---------- the files ship in the folder, checked against what was published ----------
const shipped = new Map(VENDOR.map(([to, from, sha]) => [to, { from, sha }]));
ok('every file the loader asks for is copied into the folder', Object.values(MODEL_PATHS).every((p) => shipped.has(p)));
ok('the model and vocabulary are pinned by SHA-256', !!shipped.get(MODEL_PATHS.model)?.sha && !!shipped.get(MODEL_PATHS.vocab)?.sha);
ok('licences ship beside them', shipped.has('vendor/onnx/LICENSE.txt') && shipped.has('vendor/minilm/NOTICE.txt'));
const loader = readFileSync('src/kernel/meaningload.ts', 'utf8');
ok('the runtime’s WebAssembly paths are set to the folder, threads off', loader.includes('wasmPaths = { mjs: at(MODEL_PATHS.ortGlue), wasm: at(MODEL_PATHS.ortWasm) }') && loader.includes('numThreads = 1'));
ok('the runtime is imported for types only, so it stays out of the first screen', /import type \* as Ort from 'onnxruntime-web'/.test(loader) && !/^import \* as ort/m.test(loader));
ok('no address outside the page in the loader, and no model hub or CDN allowed', !/https?:\/\//.test(loader) && !/huggingface\.co|jsdelivr|unpkg/i.test(loader) && !ALLOWED_HOSTS.some((h) => /huggingface|jsdelivr|unpkg/.test(h)));
const ortJs = readFileSync('node_modules/onnxruntime-web/dist/ort.wasm.min.js', 'utf8') + readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', 'utf8');
ok('the runtime files name no CDN to fall back to', !/jsdelivr|unpkg|cdnjs/.test(ortJs));

// ---------- the real model ----------
const from = (to: string) => resolve('node_modules', shipped.get(to)!.from);
const vocab = parseVocab(readFileSync(from(MODEL_PATHS.vocab), 'utf8'));
ok('the real vocabulary tokenizes as BERT does', encode('Hello, world!', vocab).join() === '101,7592,1010,2088,999,102');
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = pathToFileURL(resolve('node_modules/onnxruntime-web/dist')).href + '/';
const session = await ort.InferenceSession.create(readFileSync(from(MODEL_PATHS.model)));
ok('the model takes ids, mask and segment, and gives token vectors', session.inputNames.join() === 'input_ids,attention_mask,token_type_ids' && session.outputNames[0] === 'last_hidden_state');
async function embed(texts: string[]) {
  const x = batchInputs(texts, vocab);
  const n = texts.length;
  const r = await session.run({ input_ids: new ort.Tensor('int64', x.ids, [n, x.len]), attention_mask: new ort.Tensor('int64', x.mask, [n, x.len]), token_type_ids: new ort.Tensor('int64', x.types, [n, x.len]) });
  return meanPool(r.last_hidden_state.data as Float32Array, n, x.len, 384, x.lengths);
}
const [a, p, u] = await embed(['Vessel held at the harbour', 'Ship stuck in port', 'Invoice paid on time']);
ok('a paraphrase is far closer than an unrelated sentence', cosine(a, p) > 0.45 && cosine(a, u) < 0.2, `${cosine(a, p).toFixed(2)} vs ${cosine(a, u).toFixed(2)}`);
const target: Doc = { id: 't', kind: 'exception', sid: 's9', title: 'Ship stuck in port', text: 'Ship stuck in port, berth not yet allotted', sense: 'Ship stuck in port, berth not yet allotted' };
const others: Doc[] = ['Invoice paid on time', 'Driver rest stop on the highway', 'Pallets counted at the warehouse'].map((t, i) => ({ id: `o${i}`, kind: 'shipment', sid: `o${i}`, title: t, text: t, sense: t }));
const all = [target, ...others];
const q = 'vessel held at the harbour';
ok('keyword search finds nothing: no shared word', keywordSearch(q, all).length === 0);
const vs = await embed(all.map((d) => d.sense));
const [qv] = await embed([q]);
const hits = meaningSearch(qv, all, new Map(all.map((d, i) => [d.id, vs[i]])), q);
ok('search by meaning finds it first, and says it shares no word', hits[0]?.doc.id === 't' && hits[0].why.includes('no words in common'), JSON.stringify(hits.map((h) => [h.doc.id, h.score.toFixed(2)])));
done();
