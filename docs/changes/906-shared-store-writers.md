## Several people writing to the shared artifact store at once (#906)

A new test (`tests/logic/sharedwriterstest.ts`) runs two browsers, each its own provider over a stand-in for the
artifact's shared database (whole-document `set`, last writer wins), with interleaved writes: different documents,
the same events written by both, one batch document raced in both orders, the live workspace, and batches just under
and over 256 KB. No event is lost or doubled and both browsers project the same, with one exception it found:
posting a staging item stored each shipment's rows under a key made from the item and shipment, so two people posting
the same item with different rows ticked kept only the later one's rows. Posting now keys each batch by its own event
ids (`postingDocs` in `kernel/intake.ts`), like every other batch, so both are kept and a repeat is still harmless.
A batch over 256 KB is refused by the store and the write queue reports it; nothing stores part of one.
