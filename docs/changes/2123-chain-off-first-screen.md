## The tamper-evident chain stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `makeSeal` from `kernel/chain.ts`, although the kernel only reads it when sealing shipment histories. That action now loads the module on demand, so the SHA-256 chain and its verification arrive with the screens and actions that need them instead of downloading with `/?try`. No figure, event or timing rule changes: the seal time is still taken when the action starts, before anything loads.
