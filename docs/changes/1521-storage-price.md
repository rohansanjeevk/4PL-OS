## The one plan counts warehouse storage by the pallet (#1521)

A stay in a warehouse on the way was priced for one pallet whatever the load carried, so the plan made routes through a warehouse look
cheaper than they are, and the carrier was then asked at the right, higher price. Storage is now counted by the pallets on the load
(1.6 cbm each), in the plan, in the step-by-step plan it is compared with and in "why not?". Simulated rates.

- **An empty truck no longer counts.** The solver could put a truck with nothing on it towards a carrier's agreed minimum where that was
  cheaper than the penalty. Such a truck was never in the plan shown, but the solver could then settle on a plan that was not the best
  and take it for proven.

On twelve practice books of 48 orders the saving is what it was, 4.5% played out in the simulator. The mistake showed on the sample lane
from the Bhiwandi warehouse to Gurugram.
