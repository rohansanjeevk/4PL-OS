# Made-up Indian freight pages (#1370)

This is a synthetic offline test, not a measure of performance on customer documents. **Made-up pages flatter every reader.** The 100 seed-1370 documents and all identifiers, parties, dates and amounts are fictional.
They cover freight bills, lorry receipts, shipping line and forwarder invoices, CHA, detention and demurrage
bills and credit notes, with CGST/SGST, IGST, reverse charge and no-tax examples. Some pages carry a made-up
stamp. Each clean PDF is rendered as a deliberately degraded scan and a rotated, compressed photo-style image;
these are artificial images, not photographs of actual paperwork. English only; no Hindi or handwriting is
represented, and layouts and noise are limited. No result proves suitability for actual scans.

After installing the repo dependencies, install local `pdftoppm` (Poppler), ImageMagick `convert` and
`identify`, and Tesseract with its English trained data. Run one command:

```sh
pnpm check freightpages
```

It creates 100 clean PDFs, 100 PNG scans, 100 JPEG photo-style images and `answer-key.json` under the ignored
`tests/synth/out/freightpages-1370/pages-100/` directory. It runs PDF.js locally on the clean PDFs and local Tesseract on
the pictures, then scores the document rule reader and the prospect invoice rule reader side by side by input
kind, both overall and by document type. It never calls a model or the network. Native Tesseract is an offline OCR preprocessor and its version
may differ from the app's Tesseract.js; the OCR and rendering utilities are local prerequisites, not new app
dependencies. If a tool or English trained data is missing, the command fails rather than reporting an empty
score as success. For a quick check, `FREIGHT_PAGES_LIMIT=2 pnpm check freightpages` runs two cases in a separate `pages-2/` folder; that is
not the full result. The commercial-document field reader in `kernel/docs.ts` does not extract freight rows or
invoice totals and is therefore not assigned a misleading score for this task. No model reader is run.

The key records the signed amount and name of each charge, invoice total, kind, currency, tax treatment and
synthetic identifiers. An exact one-to-one match of both row name and signed amount counts as right. Every
unmatched expected row is missed; every unmatched returned row is invented (so a wrong amount counts in both).
Totals are checked separately. A refusal or unreadable page contributes missed rows and a missed total; it is
not silently omitted. A person must still review any extracted row before it reaches an audit.

## Future consent and training design — no collection in this slice

A future corrections program would be off by default, separate from benchmark sharing, and need an explicit,
withdrawable team choice with versioned consent. Corrected rows would first be reviewed for names, addresses,
GSTINs, bank details, references and other identifying material; automated redaction would be checked by a
person. Withdrawal needs a traceable deletion process covering copies and future training runs. The owner and a
lawyer must approve wording, retention and the deletion design before any collection or sharing begins.

Training candidates would contain only made-up examples or rows a person confirmed or corrected under that
consent, never a model provider's generated answers. Keep all test documents and derived variants outside
training, with provenance and duplicate checks. Compare any proposed replacement with the current reader on
the held-out set overall and for every document type; do not replace it if a type gets worse. This design does
not authorize data collection, training, model changes or deployment.

## Offline training-data review rules

`kernel/trainingdata.ts` describes a possible future review using metadata only. It reads and stores no pages,
labels, consents or identifying details; `mayCollect` is always false. It does not authenticate an admin or
verify an approval, generator, redaction, provenance or duplicate check. A future implementation must do those
things and must enforce deletion before any real document is collected or shared.

- **What could be reviewed:** independently labelled made-up training pages, or real rows a person confirmed or
  corrected and a person checked for removal of names, addresses, GSTINs, bank details, references and other
  sensitive data. Model-generated answers are excluded even if a person accepts them. The 100 pages in this
  document set, their scans, photos, crops and other derivatives stay held out; a complete lineage and duplicate
  check must establish that separation. The reserved `freight-test-1370` manifest identifies this set and its
  derivatives; unknown provenance is refused.
- **Who agrees:** a team admin must make a separate, current and withdrawable choice specifically for document
  reader training, under the version of the terms approved by both the owner and a lawyer. Consent to pooled
  benchmarks or any other use is not consent to share documents.
- **How long:** there is no default period. The owner and lawyer must approve a maximum retention period; an
  real example's deadline is the earlier of that limit and the team's consent expiry. Withdrawal or expiry stops
  use and flags existing copies for removal. Removing copies, stopping active runs and dealing with a model that
  has already trained on them require a separately approved and implemented process; this review cannot do it.
  A retention schedule for made-up training pages has not been set either.
- **How origin is recorded:** a real page names its team and is marked real. A made-up page is marked simulated,
  visibly labelled made up and tied to a known generator manifest. A file name or a label alone is not proof;
  conflicting or unverified marks are refused. The metadata is an attestation that a future system must verify,
  not proof of origin or de-identification.

No wording, retention period or legal basis has been approved by this code. No live collection, sharing,
training or model promotion is enabled.

## Replacing a reader: the promotion gate

`kernel/readerpromotion.ts` (`readerPromotion`, #1370 part 3) decides from supplied scores only whether a
candidate reader may replace the current one. Both runs must name the same held-out made-up set, cover the
same document types with the same pages and expected rows, and add up from type to overall. The candidate
must be no worse on any document type or measure (amounts right, rows missed, rows invented, totals
right) and strictly better overall on at least one measure with none worse. A missing type, a different
set, real-document scores, or counts that do not add up are refused with reasons, and every decision
carries the caveat that made-up pages flatter every reader. The gate runs no reader, calls no model,
collects nothing and deploys nothing (`deploys: false`); a person still decides whether to replace a
reader, and a pass here does not prove performance on real documents.
