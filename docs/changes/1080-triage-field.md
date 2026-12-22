## Exceptions as a field you can triage, and recovery paths you can compare (#1080)

- **Exceptions.** A field above the list places every open exception by the time left on its clock and the cost of one
  more day (an estimate, from the shipment's own cost of lateness). Those one radar warning raised light up together.
  Drag across several, shift-click, use the arrow keys and Space, or press a cause: the list narrows to them, and they are
  acknowledged or assigned together with the commands each exception already had. A table shows the same facts.
- **Ops room.** The trade-off is now a comparison of paths: doing nothing, the room's plan and other budgets, each with
  its total cost (mean, and the 10th to 90th percentile of 200 simulated futures) and chance of arriving on time. Three
  assumptions can be moved, and each says where the lowest-cost path would change. Choosing a path still only records a
  revised plan, which is approved like any other.
- On a phone the Ops room is one page that scrolls, with the open plan first; its parts were three short panes before.
- Two figures added to `metrics.ts`: `dayMore` and `planPaths`. No new event type.
