## Test the recovery terms boundaries (#1039)

`tests/logic/recoverytermstest.ts` now imports `recoveryTermsErrors` directly and checks the service-guarantee and volume-tier boundaries, invalid values, an empty tier list, and both errors together. No behaviour change.
