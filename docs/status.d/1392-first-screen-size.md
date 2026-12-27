---
section: must-know
---
- #1392 (artifact session): the first screen is 1,439 KB (was 1,759 KB; limit still 1,800 KB). No event, seam or `KernelApi`
  change; some exports moved so the kernel no longer pulls in screen-only code. **Code the kernel loads must not import:**
  `metrics.ts` (take `wilson` and `medianRange` from `stats.ts`; `metrics.ts` still exports both), `aitasks.ts` (AI tasks and
  their prompts; the gateway `sampleJson`, `getSample`, `AiError`, Gmail and Docs calls stay in `ai.ts`), `contract.ts`
  (`locate` is in `locate.ts`), `docread.ts` (`containerValid` is in `containerno.ts`), `trips.ts` (trucks and default
  settings are in `triptrucks.ts`), `process.ts` (`delayLimitH` is in `sla.ts`) or `loading.ts`. A new AI task goes in
  `aitasks.ts`. Moved: `SOURCE_MAP` to `sourcemap.ts`; the agreement reader to `clientcontractread.ts` and `quarterReview` to
  `clientreview.ts`; `runCheck` to `learnetacheck.ts`; `questionView` to `boardquestion.ts`; `labelsFor` to `cartonlabels.ts`;
  `chooseBox` to `boxcost.ts`; `sharingAllowed` to `datasharing.ts`; the WhatsApp practice functions are imported from
  `whatsapp.ts`. Still in the first download and not needed there: `sheets.ts` (38 KB) and `convene` in `ops.ts` (14 KB),
  left because open pull requests hold the files that would change.
