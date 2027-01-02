---
section: must-know
---
- Do not import `kernel/client.ts` statically from anything the entry reaches (#2123): read `projectNotices` and `NoticeRecord` from `kernel/noticeseam.ts`, or load the client tracking view, delay notices and weekly summary from a screen that already loads on demand.
