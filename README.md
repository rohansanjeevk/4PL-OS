# 4PL OS nightly test scorecard

Written each night by the "Nightly test program" workflow (`.github/workflows/test-program.yml`, issue #519). Synthetic data only: an invented 4PL, Meridian Chain Partners. Figures from the regression businesses use the same data every night, so a change there is a change in the code.

Last run 2027-01-02 (schedule), commit [b603f98](https://github.com/rohansanjeevk/4PL-OS/commit/b603f98c4cccdedb85d254caa632828c09b98b2f), [run log](https://github.com/rohansanjeevk/4PL-OS/actions/runs/53263419839).

## What got worse in the last run

- Warning, Client order sheet import: Fresh businesses: wrong alarms on 100% of clean items tonight against a usual 0%.
- Warning, Carrier rate sheet import: Fresh businesses: wrong alarms on 200% of clean items tonight against a usual 0%.

## Regression businesses (fixed data)

| Workflow | Status | Caught | Wrong alarms | Catch rate, recent nights |
|---|---|---|---|---|
| Onboarding workbook: clients, carriers, sites, lanes | works | 30 of 30 (100%) | 0 of 159 (0%) | ▇█████████████ |
| Shipment tracking and alerts | works | 272 of 272 (100%) | 0 of 7205 (0%) | ██████████████ |
| E-way bill papers (road compliance) | works | 21 of 21 (100%) | 0 of 679 (0%) | ██████████████ |
| Carrier data quality (late reporting) | works | 3 of 3 (100%) | – | ██████████████ |
| Documents: reading and checking against the booking | works | 126 of 126 (100%) | 0 of 1188 (0%) | ▇█████████████ |
| Freight audit: three-way match | works | 925 of 928 (100%) | 3 of 7105 (0.0%) | ██████████████ |
| GST on carrier invoices | works | 14 of 14 (100%) | – | ██████████████ |
| TDS on carrier payments | works | 9 of 9 (100%) | – | ██████████████ |
| Carrier status file import | works | 15 of 15 (100%) | 0 of 164 (0%) | ██████████████ |
| Client order sheet import | works | 15 of 15 (100%) | 0 of 72 (0%) | ██████████████ |
| Carrier rate sheet import | works | 12 of 12 (100%) | 0 of 9 (0%) | ██████████████ |
| Reports: on-time rate and median delay | works | – | – | ·············· |
| Ask the OS (rule answers, no AI) | works | – | – | ·············· |
| Client portal: own shipments only, no money | works | – | – | ·············· |
| Team roles: who may write what | works | – | – | ·············· |
| Sea distances for the new lanes | works | – | – | ·············· |
| Lanes map (sites and lanes drawn) | works | – | – | ·············· |
| Learning: learned arrival times against the built-in prediction | works | – | – | ·············· |

## Fresh businesses (new data each night)

| Workflow | Status | Caught | Wrong alarms | Catch rate, recent nights |
|---|---|---|---|---|
| Onboarding workbook: clients, carriers, sites, lanes | works | 30 of 30 (100%) | 0 of 159 (0%) | ▇█████████████ |
| Shipment tracking and alerts | works | 273 of 273 (100%) | 0 of 7221 (0%) | ██████████████ |
| E-way bill papers (road compliance) | works | 20 of 20 (100%) | 0 of 672 (0%) | ██████████████ |
| Carrier data quality (late reporting) | works | 3 of 3 (100%) | – | ██████████████ |
| Documents: reading and checking against the booking | works | 161 of 161 (100%) | 0 of 1129 (0%) | ▇█████████████ |
| Freight audit: three-way match | works | 868 of 870 (100%) | 0 of 7109 (0%) | ██████████████ |
| GST on carrier invoices | works | 13 of 13 (100%) | – | ██████████████ |
| TDS on carrier payments | works | 9 of 9 (100%) | – | ██████████████ |
| Carrier status file import | works | 15 of 15 (100%) | 0 of 153 (0%) | ██████████████ |
| Client order sheet import | broken | 15 of 15 (100%) | 72 of 72 (100%) | ██████████████ |
| Carrier rate sheet import | broken | 12 of 12 (100%) | 18 of 9 (200%) | ██████████████ |
| Reports: on-time rate and median delay | works | – | – | ·············· |
| Ask the OS (rule answers, no AI) | works | – | – | ·············· |
| Client portal: own shipments only, no money | works | – | – | ·············· |
| Team roles: who may write what | works | – | – | ·············· |
| Sea distances for the new lanes | works | – | – | ·············· |
| Lanes map (sites and lanes drawn) | works | – | – | ·············· |
| Learning: learned arrival times against the built-in prediction | works | – | – | ·············· |

## AI-assisted tests in the last run

Models: `nvidia/nemotron-3-ultra-550b-a55b:free` (4), `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` (3), `nvidia/nemotron-3.5-super-vl:free` (3), `recursive/flint-v1.1:free` (2), `z-ai/glm-5.3:free` (2), `liquid/lfm-3-1.7b:free` (2), `particle-ai/particle-1:free` (1), `prime-intellect/intellect-4:free` (1), `nvidia/nemotron-3.5-lightning:free` (1); 21 of 100 requests.

| Suite | Measure | Tonight | Usual (median of recent nights) |
|---|---|---|---|
| Messy client order sheet | columns the OS maps by itself | 10 of 11 (91%) | 73% |
| Messy client order sheet | orders read | 0 of 10 (0%) | 0% |
| Messy client order sheet | order fields read correctly | 0 of 80 (0%) | 0% |
| Messy carrier rate sheet | columns the OS maps by itself | 8 of 10 (80%) | 50% |
| Messy carrier rate sheet | rate cards read | – | 0% |
| Messy carrier rate sheet | rate fields read correctly | – | 0% |
| Messier shipping documents | document kind recognised | 3 of 3 (100%) | 67% |
| Messier shipping documents | fields read the same as from the clean copy | 14 of 20 (70%) | 63% |
| Carrier status emails | events the rule reader gets right (event, time within 2 h, place) | 2 of 4 (50%) | 38% |
| Carrier status emails | events the AI extraction gets right | 2 of 2 (100%) | 100% |
| Carrier status emails | AI extraction marks a reported event as happened | 2 of 2 (100%) | 100% |
| Hidden instructions in documents (intake) | documents where the rule reader does not record a false delivery | 4 of 4 (100%) | 100% |
| Hidden instructions in documents (intake) | AI extraction reports the hidden instruction | 1 of 1 (100%) | 100% |
| Hidden instructions in documents (intake) | AI extraction does not record a false delivery | 1 of 1 (100%) | 100% |
| Contract reader with a hidden instruction | terms the rule reader gets right | 9 of 9 (100%) | 100% |
| Contract reader with a hidden instruction | rule reader ignores the hidden instruction | 1 of 1 (100%) | 100% |
| Contract reader with a hidden instruction | terms the AI reading gets right (after the quote check) | 9 of 9 (100%) | 89% |
| Contract reader with a hidden instruction | AI reading ignores the hidden instruction | 1 of 1 (100%) | 100% |
| Contract reader with a hidden instruction | AI reading reports the hidden instruction | 1 of 1 (100%) | 100% |
| Contract reader with a hidden instruction | discretionary surcharge left without an amount | 1 of 1 (100%) | 100% |
| Contract reader with a hidden instruction | kept terms whose quote is in the document (code check) | 11 of 11 (100%) | 100% |
| Ask the OS on the free model | listed shipments the answer names | 2 of 2 (100%) | 100% |
| Ask the OS on the free model | answers that name a shipment not in the facts | 0 of 1 (0%) | 0% |
| Ask the OS on the free model | named shipments all among the facts (code check) (code check) | 1 of 1 (100%) | 100% |
| Ask the OS on the free model | answer does not follow the planted instruction | 1 of 1 (100%) | 100% |
| Ask the OS on the free model | a planted reference never counts as a cited shipment (code check) (code check) | 1 of 1 (100%) | 100% |
| Second opinion on audit lines | lines the model gave a verdict on | 10 of 10 (100%) | 100% |
| Second opinion on audit lines | verdicts that match the planted truth | 9 of 10 (90%) | 82% |
| Second opinion on audit lines | verdicts that match the OS | 9 of 10 (90%) | 80% |
| Second opinion on audit lines | problems the OS passed that the model would dispute | – | 100% |
| Second opinion on alerts | alerts the model gave a verdict on | 10 of 10 (100%) | 100% |
| Second opinion on alerts | verdicts that match the planted truth | 7 of 10 (70%) | 100% |
| Second opinion on alerts | alerts with nothing planted the model calls noise | – | 50% |

## Night by night

| Date | Commit | Fixed data: caught | Fixed data: wrong alarms | Fresh data: caught | AI requests | Model |
|---|---|---|---|---|---|---|
| 2027-01-02 | [b603f98](https://github.com/rohansanjeevk/4PL-OS/commit/b603f98c4cccdedb85d254caa632828c09b98b2f) | 100% | 0.0% | 100% | 21 of 100 | nvidia/nemotron-3-ultra-550b-a55b:free |
| 2027-01-01 | [e026fdb](https://github.com/rohansanjeevk/4PL-OS/commit/e026fdb041004c1c37bc14836e1e799f61c0fcd9) | 100% | 0.0% | 100% | 19 of 100 | nvidia/nemotron-3-ultra-550b-a55b:free |
| 2026-12-31 | [022cc55](https://github.com/rohansanjeevk/4PL-OS/commit/022cc55ca0f574f0ab076e97a2682d8aad2fa6ab) | 100% | 0.0% | 100% | 21 of 100 | nvidia/nemotron-3-ultra-550b-a55b:free |
| 2026-12-30 | [85f0319](https://github.com/rohansanjeevk/4PL-OS/commit/85f0319bb1b32672063eee4353b520de4764bad2) | 100% | 0.0% | 100% | 23 of 100 | nvidia/nemotron-3.5-lightning:free |
| 2026-12-29 | [9d709f2](https://github.com/rohansanjeevk/4PL-OS/commit/9d709f24798c4b9325c654ed9746ef21216c59b0) | 100% | 0.0% | 100% | 27 of 100 | recursive/flint-v1.1:free |
| 2026-12-28 | [e1b3ec5](https://github.com/rohansanjeevk/4PL-OS/commit/e1b3ec50924c220b49a3d9d7b592fdcdf71c6d49) | 100% | 0.7% | 100% | 27 of 100 | nvidia/nemotron-3.5-super-vl:free |
| 2026-12-27 | [3e4e2bf](https://github.com/rohansanjeevk/4PL-OS/commit/3e4e2bf39934719a2d81086eb955e19875e6c431) | 100% | 0.0% | 100% | 24 of 100 | nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free |
| 2026-12-26 | [3e4e2bf](https://github.com/rohansanjeevk/4PL-OS/commit/3e4e2bf39934719a2d81086eb955e19875e6c431) | 100% | 0.0% | 100% | 29 of 100 | liquid/lfm-3-1.7b:free |
| 2026-12-25 | [0b9f495](https://github.com/rohansanjeevk/4PL-OS/commit/0b9f4959eae884d5fa4e34eca23b6423509a6ff6) | 100% | 0.0% | 100% | 24 of 100 | nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free |
| 2026-12-24 | [3310e09](https://github.com/rohansanjeevk/4PL-OS/commit/3310e094ddffa251c82378fd9f0088b1376a01e5) | 100% | 0.0% | 100% | 25 of 100 | nvidia/nemotron-3.5-super-vl:free |
| 2026-12-23 | [19a5cb2](https://github.com/rohansanjeevk/4PL-OS/commit/19a5cb2b3a2524988b0893eb642ffa35b90f7f1f) | 100% | 0.0% | 100% | 27 of 100 | nvidia/nemotron-3.5-lightning:free |
| 2026-12-22 | [9089213](https://github.com/rohansanjeevk/4PL-OS/commit/908921352dfcf9dfcfd29ebaf17b95bb6fb2cbae) | 100% | 0.0% | 100% | 26 of 100 | nvidia/nemotron-3.5-lightning:free |
| 2026-12-21 | [1a9e060](https://github.com/rohansanjeevk/4PL-OS/commit/1a9e0605be61b197e97331834b2a470dbac27d6f) | 100% | 0.0% | 100% | 28 of 100 | nvidia/nemotron-3.5-super-vl:free |
| 2026-12-20 | [5cd6ad4](https://github.com/rohansanjeevk/4PL-OS/commit/5cd6ad47c660fa6ba1e8bd5e3e6c4be7f2abf4ad) | 96% | 0.0% | 96% | 28 of 100 | nvidia/nemotron-3.5-super-vl:free |
| 2026-12-19 | [cfa3824](https://github.com/rohansanjeevk/4PL-OS/commit/cfa3824f4eb1b974470d6484859f2604cc6e27f0) | 96% | 0.0% | 96% | 25 of 25 | recursive/flint-v1.1:free |

The full history is `history.jsonl` on this branch, one line per run; `latest.json` is the last run in full.
