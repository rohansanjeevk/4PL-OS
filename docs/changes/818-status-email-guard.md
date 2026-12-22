## Status email instruction guard (#818)

The rule reader accepts ordinary dated delivery reports headed “Status update” while continuing to refuse tested instructions to mark a delivery. A synthetic golden exercises both the rule reader and the AI gateway with a stand-in; no live model is called.
