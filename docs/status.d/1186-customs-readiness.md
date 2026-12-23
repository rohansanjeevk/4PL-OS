---
section: must-know
---
- #1186 (artifact session): new event `CUSTOMS_ASKED` (a person says they sent a request for customs papers; family `shipments`, any role that may write). The check is `kernel/customsready.ts` (`customsReadiness`, pure); its duty module is `kernel/agents/customsready.ts` (`customs.readiness`), which reads only the log, so the worker can run it as it is (#1191). `billChecks` in `etrade.ts` takes an optional list of document kinds. New Audit tab `papers`. The document requirements and their sources are in `DOC_RULES` and `SOURCES`: change the read date with any change to them.
