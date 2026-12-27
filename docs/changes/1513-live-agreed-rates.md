## Live loads are offered at agreed rates, not made-up prices (#1513)

Orders and the spot pool now pass the rate cards to `legOffers()` in Live too, as the sandbox has since #1499. A client the team added gets agreed rates only, naming the card; where nobody has one, no price is filled in and a person types the rate or asks for bids, instead of the tender naming a price from the made-up formula. Sample cards never count as agreed. No migration.
