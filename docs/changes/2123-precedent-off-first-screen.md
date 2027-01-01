## The past-action precedents stay off the first screen (#2123)

`kernel/kernel.tsx` imported only `practiceHistory` from `kernel/precedent.ts`, for the two sandbox seeding actions, so the whole past-action ranking module downloaded with the first screen although only the precedents and agents screens show it. Both actions now load `precedent.ts` on demand; nothing else changes.
