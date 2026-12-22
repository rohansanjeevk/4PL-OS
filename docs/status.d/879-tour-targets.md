---
section: must-know
---

- **Tour steps are now really checked (#879).** The guide's region carries `data-step` (`looking`, `found`, `empty`, `missing`), and `guide.spec` and `apptours.spec` fail on `missing`. If you rename a control a tour step points at, update the step's `target`. A part that appears only with data also needs `empty`: the text the screen shows until then.
