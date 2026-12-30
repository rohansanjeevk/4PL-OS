---
section: session-log
---
- Full log read (#1472): `flatten` orders by whole-millisecond part in three 12-bit radix passes moving only the index (exact time then id inside one millisecond; plain sort kept for non-finite times), and the shipment fold sizes its lists from the plan, walks legs/milestones inline, takes the milestone branch first and settles leg status, last acted and open count in one walk. Interleaved A/B minima on a busy machine at 10,000 simulated shipments (105,332 events): `flatten` about 105 ms to about 81 ms, full `project` about 128 ms to about 105 ms; order and figures identical (seeded hashes at 2,000, element-for-element at 10,000 offline, divergent planted cases against a comparator reference in `scale1472flattentest`).
