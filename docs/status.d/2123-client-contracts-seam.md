---
section: must-know
---
- Do not import `kernel/clientcontract.ts` statically from anything the entry reaches (#2123): read `projectContracts`, `withContractTargets`, `withContractPenalties` and `ContractState` from `kernel/contractseam.ts`, or load the penalty, credit, renewal and review wording from a screen that already loads on demand.
