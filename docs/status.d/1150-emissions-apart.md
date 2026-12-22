---
section: must-know
---
- #1150 (artifact session): `carbon.ts` splits every emission once (`legParts`); `emissions()` and `shipmentCo2()` return
  `estimatedKg` and `measuredKg` in place of `kg`, and `clientReport` rows carry `estimated` and `measured` beside `total`
  (for intensity, pathway shares and BRSR only). `Row.co2Kg` is now the estimated part, with `co2MeasuredKg` beside it;
  new measure `co2Measured`. The feed gains `measured_co2e_kg` and the workbench `co2_measured_kg`. Custody legs and
  battery passport holders on a sourced factor gain `co2eMeasuredKg`; others are unchanged. Factors do not apply to shared storage yet, so the deployed
  functions give the same tonnes until they are next bundled. `LaneMap` takes an optional `selection`.
