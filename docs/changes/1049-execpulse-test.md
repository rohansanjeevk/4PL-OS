## Test the executive pulse boundaries (#1049)

Added tests/logic/execpulsetest.ts, direct-import boundary tests for src/kernel/execpulse.ts (changeMark, pulseRow, healthRadial, wedgePath), which had no direct tests/logic coverage. No behaviour change. carbonfactors.ts was checked first and skipped: tests/logic/emissionfactors.ts already imports and covers it. Assertions verified locally against the current-main module (all passed, bundled run); CI on the PR is the check of record.
