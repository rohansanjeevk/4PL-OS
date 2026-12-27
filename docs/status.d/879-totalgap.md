---
section: must-know
---

- **A browser test must not edit the saved data (`fourpl-os-local-v1`) while the app is open (#879).** The app saves what it holds 0.3 seconds after a change and once more as the page closes, over the edit. Do it in `page.addInitScript` just before `page.reload()`, as `totalgap.spec.ts` does.
