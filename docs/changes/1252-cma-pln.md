## CMA CGM tracking reads the carrier's planned arrival as the expected arrival (#1252)

CMA CGM sends a vessel's arrival only as an actual or a planned time (DCSA `PLN`, its `PVA`), never an estimate, so a
ship at sea got no expected arrival from it. A carrier can now be marked `plannedAsExpected` in
`server/carriers/carriers.ts`; only CMA CGM is. For it, the latest planned arrival at a place (by when the carrier
gave it) is recorded as the expected arrival, with a note saying it is the carrier's own schedule and when it was
given. An estimate or actual in the same answer wins, a recorded actual is never overwritten, and our own planned
time is not changed. Other carriers are unchanged. CMA CGM's address and `KeyId` header are now marked confirmed in
the code and README. Tested on an invented fixture; checking it on a real answer for a container at sea remains.
