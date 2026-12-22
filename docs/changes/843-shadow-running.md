## Evolution: versions run in shadow, and the live check never closes (#843)

- An arrival predictor that passed the held-out test now predicts the shipments under way without being used. Each prediction is recorded before the outcome is known, next to the live version's, and scored on delivery. The approver sees the result beside the tests.
- The live version used to be checked once, at 6 deliveries, and never again. It is now looked at again from 30 deliveries and every 20 more, on the latest 200, and rolled back when it is more than 2% worse than the version it was built on and that is 99% sure.
- In a simulation of nine looks in a row, a version exactly as good as its parent was rolled back 6% of the time, and one 20% worse always was.
- Both run only while someone has the app open. The shadow run covers arrival predictors, not warning rules yet.
