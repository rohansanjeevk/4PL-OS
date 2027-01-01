---
section: must-know
---
- Do not import `kernel/practicepapers.ts` or `kernel/practicereplies.ts` statically from anything the entry reaches (#2123): the kernel loads them with `await import(...)` inside its sandbox simulator actions and answers effect. They arrive when the sandbox first simulates or answers a paper request.
