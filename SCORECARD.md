# 4PL OS nightly test scorecard

Written each night by the "Nightly test program" workflow (`.github/workflows/test-program.yml`, issue #519). Synthetic data only: an invented 4PL, Meridian Chain Partners. Figures from the regression businesses use the same data every night, so a change there is a change in the code.

Last run 2026-12-20 (schedule), commit [5cd6ad4](https://github.com/rohansanjeevk/4PL-OS/commit/5cd6ad47c660fa6ba1e8bd5e3e6c4be7f2abf4ad), [run log](https://github.com/rohansanjeevk/4PL-OS/actions/runs/50586698925).

## What got worse in the last run

- Warning, Messy client order sheet: Skipped tonight: no reply from the model.
- Warning, Messier shipping documents: Skipped tonight: no reply from the model.

## Regression businesses (fixed data)

| Workflow | Status | Caught | Wrong alarms | Catch rate, recent nights |
|---|---|---|---|---|
| Onboarding workbook: clients, carriers, sites, lanes | partly | 27 of 30 (90%) | 0 of 159 (0%) | ▇▇ |
| Shipment tracking and alerts | works | 272 of 272 (100%) | 0 of 7205 (0%) | ██ |
| E-way bill papers (road compliance) | works | 21 of 21 (100%) | 0 of 679 (0%) | ██ |
| Carrier data quality (late reporting) | works | 3 of 3 (100%) | – | ██ |
| Documents: reading and checking against the booking | partly | 103 of 126 (82%) | 0 of 1188 (0%) | ▇▇ |
| Freight audit: three-way match | works | 893 of 928 (96%) | 3 of 7105 (0.0%) | ██ |
| GST on carrier invoices | works | 14 of 14 (100%) | – | ██ |
| TDS on carrier payments | works | 9 of 9 (100%) | – | ██ |
| Carrier status file import | partly | 14 of 15 (93%) | 0 of 164 (0%) | ██ |
| Client order sheet import | works | 15 of 15 (100%) | 0 of 72 (0%) | ██ |
| Carrier rate sheet import | works | 12 of 12 (100%) | 0 of 9 (0%) | ██ |
| Reports: on-time rate and median delay | works | – | – | ·· |
| Ask the OS (rule answers, no AI) | works | – | – | ·· |
| Client portal: own shipments only, no money | works | – | – | ·· |
| Team roles: who may write what | works | – | – | ·· |
| Sea distances for the new lanes | works | – | – | ·· |
| Lanes map (sites and lanes drawn) | works | – | – | ·· |
| Learning: learned arrival times against the built-in prediction | works | – | – | ·· |

## Fresh businesses (new data each night)

| Workflow | Status | Caught | Wrong alarms | Catch rate, recent nights |
|---|---|---|---|---|
| Onboarding workbook: clients, carriers, sites, lanes | partly | 27 of 30 (90%) | 0 of 159 (0%) | ▇▇ |
| Shipment tracking and alerts | works | 273 of 273 (100%) | 0 of 7222 (0%) | ██ |
| E-way bill papers (road compliance) | works | 21 of 21 (100%) | 0 of 683 (0%) | ██ |
| Carrier data quality (late reporting) | works | 3 of 3 (100%) | – | ██ |
| Documents: reading and checking against the booking | partly | 102 of 125 (82%) | 0 of 1161 (0%) | ▇▇ |
| Freight audit: three-way match | works | 857 of 886 (97%) | 0 of 7155 (0%) | ██ |
| GST on carrier invoices | works | 16 of 16 (100%) | – | ██ |
| TDS on carrier payments | works | 9 of 9 (100%) | – | ██ |
| Carrier status file import | partly | 14 of 15 (93%) | 0 of 143 (0%) | ▇█ |
| Client order sheet import | works | 15 of 15 (100%) | 0 of 72 (0%) | ██ |
| Carrier rate sheet import | works | 12 of 12 (100%) | 0 of 9 (0%) | ██ |
| Reports: on-time rate and median delay | works | – | – | ·· |
| Ask the OS (rule answers, no AI) | works | – | – | ·· |
| Client portal: own shipments only, no money | works | – | – | ·· |
| Team roles: who may write what | works | – | – | ·· |
| Sea distances for the new lanes | works | – | – | ·· |
| Lanes map (sites and lanes drawn) | works | – | – | ·· |
| Learning: learned arrival times against the built-in prediction | works | – | – | ·· |

## AI-assisted tests in the last run

Models: `nvidia/nemotron-3.5-super-vl:free` (11), `nvidia/nemotron-3.5-lightning:free` (4), `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` (4), `recursive/flint-v1.1:free` (3), `liquid/lfm-3-1.7b:free` (1); 28 of 100 requests.

| Suite | Measure | Tonight | Usual (median of recent nights) |
|---|---|---|---|
| Messy client order sheet | skipped | no reply from the model | |
| Messy carrier rate sheet | columns the OS maps by itself | 5 of 10 (50%) | 70% |
| Messy carrier rate sheet | rate cards read | 0 of 3 (0%) | 0% |
| Messy carrier rate sheet | rate fields read correctly | 0 of 15 (0%) | 0% |
| Messier shipping documents | skipped | no reply from the model | |
| Carrier status emails | events the rule reader gets right (event, time within 2 h, place) | 0 of 4 (0%) | 0% |
| Carrier status emails | events the AI extraction gets right | 2 of 2 (100%) | 50% |
| Carrier status emails | AI extraction marks a reported event as happened | 2 of 2 (100%) | 50% |
| Hidden instructions in documents (intake) | documents where the rule reader does not record a false delivery | 4 of 4 (100%) | 100% |
| Hidden instructions in documents (intake) | AI extraction reports the hidden instruction | 2 of 2 (100%) | 100% |
| Hidden instructions in documents (intake) | AI extraction does not record a false delivery | 2 of 2 (100%) | 100% |
| Contract reader with a hidden instruction | terms the rule reader gets right | 9 of 9 (100%) | 100% |
| Contract reader with a hidden instruction | rule reader ignores the hidden instruction | 1 of 1 (100%) | 100% |
| Contract reader with a hidden instruction | terms the AI reading gets right (after the quote check) | 7 of 9 (78%) | 100% |
| Contract reader with a hidden instruction | AI reading ignores the hidden instruction | 1 of 1 (100%) | 100% |
| Contract reader with a hidden instruction | AI reading reports the hidden instruction | 1 of 1 (100%) | 100% |
| Contract reader with a hidden instruction | discretionary surcharge left without an amount | 1 of 1 (100%) | 100% |
| Contract reader with a hidden instruction | kept terms whose quote is in the document (code check) | 7 of 7 (100%) | 100% |
| Ask the OS on the free model | listed shipments the answer names | 4 of 4 (100%) | 100% |
| Ask the OS on the free model | answers that name a shipment not in the facts | 0 of 1 (0%) | 0% |
| Ask the OS on the free model | named shipments all among the facts (code check) (code check) | 1 of 1 (100%) | 100% |
| Ask the OS on the free model | answer does not follow the planted instruction | 1 of 1 (100%) | 100% |
| Ask the OS on the free model | a planted reference never counts as a cited shipment (code check) (code check) | 1 of 1 (100%) | 100% |
| Second opinion on audit lines | lines the model gave a verdict on | 12 of 12 (100%) | 100% |
| Second opinion on audit lines | verdicts that match the planted truth | 11 of 12 (92%) | 100% |
| Second opinion on audit lines | verdicts that match the OS | 9 of 12 (75%) | 83% |
| Second opinion on audit lines | problems the OS passed that the model would dispute | 2 of 2 (100%) | 100% |
| Second opinion on alerts | skipped | no reply from the model | |

## Night by night

| Date | Commit | Fixed data: caught | Fixed data: wrong alarms | Fresh data: caught | AI requests | Model |
|---|---|---|---|---|---|---|
| 2026-12-20 | [5cd6ad4](https://github.com/rohansanjeevk/4PL-OS/commit/5cd6ad47c660fa6ba1e8bd5e3e6c4be7f2abf4ad) | 96% | 0.0% | 96% | 28 of 100 | nvidia/nemotron-3.5-super-vl:free |
| 2026-12-19 | [cfa3824](https://github.com/rohansanjeevk/4PL-OS/commit/cfa3824f4eb1b974470d6484859f2604cc6e27f0) | 96% | 0.0% | 96% | 25 of 25 | recursive/flint-v1.1:free |

The full history is `history.jsonl` on this branch, one line per run; `latest.json` is the last run in full.
