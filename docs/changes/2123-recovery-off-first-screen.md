## The practice recoveries stay off the first screen (#2123)

`kernel/kernel.tsx` statically imported `practiceRecoveries` and `projectRecoveries` from `kernel/recovery.ts`, although the kernel only reads them when seeding practice recovery cases in the sandbox. That action now loads the module on demand, so the recovery ledger arrives with the screens and actions that need it instead of downloading with `/?try`. No figure, event or timing rule changes: the live workspace still refuses with the same error before anything loads, and the workspace is checked again after the load.
