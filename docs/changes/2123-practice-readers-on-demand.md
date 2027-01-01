## `/?try` first screen: the other practice readers load on demand (#2123)

After the practice EDI readers (#2168), the next largest part of the first screen it never shows
was the rest of the practice readers behind `src/kernel/sources.ts` — air, rail, NetSuite, GST,
RFID, road documents and tracking, ONDC, Tive, OTM, project44, Tally, ULIP, Overhaul, SAP and
SAP TM, FourKites, Dynamics and Zoho, about 155 KB together in the bundle report. They were
pulled in statically because the kernel reads other seams (network, duty, lanes, market) from the
same file, even though the readers run only from Sim & data → Practice readers, Connect your
data's samples and the road-document check. Every practice seam is now a `load()` like
`practiceEdi`: callers await it (`runPracticeReader`, `runConnectPractice` and `roadPracticeView`
are async now), and each reader arrives in its own file on first use.
`tests/logic/firstscreentest.ts` pins that no static import reaches any of them from the entry.

Measured with a local artifact build before and after, on top of #2168: the first screen goes
from 1,581,533 bytes (1,544 KB: index.html 10,729 + script 1,457,231 + stylesheet 113,573) to
1,496,880 bytes (1,462 KB: 11,550 + 1,371,757 + 113,573), about 83 KB less before the first
paint, inside the 1,800 KB budget either way. `pnpm check:bundle` and the browser tests are
unchanged. The rest of #2123 — a throttled phone-profile timing of the whole first screen, and
the Evolution provider, the next part the first screen carries but never shows — stays open.
