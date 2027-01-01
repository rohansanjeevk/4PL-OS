## The practice papers stay off the first screen (#2123)

`kernel/kernel.tsx` imported `paperEvents` and `papersFor` from `kernel/practicepapers.ts` and `answersDue` from `kernel/practicereplies.ts`, although only the sandbox simulator writes practice papers and only the sandbox answers requests for them, so both modules downloaded with the first screen. The simulator actions and the answers effect now load them on demand; nothing else changes.
