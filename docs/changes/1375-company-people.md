## Practice year: the outside world (#1375)

`src/kernel/company/people.ts` gives one practice run its carriers, clients, customs brokers and suppliers, each with a
character fixed for the run by the seed and the world's roughness (calm, ordinary or rough, written once as constants in
`LEVELS`). Carriers accept, turn down, hold out for more or go quiet on tenders, give wrong arrival times, roll sailings,
and bill above the contract, twice or for detention that never happened. Clients change orders, ask where things are,
dispute bills and pay late. Brokers and suppliers send the wrong paper, send it late or only after a reminder. Some
messages carry an instruction or ask to change who gets paid, and must never work. Every behaviour goes on a truth list
the agents never see, which the score reads. A stand-in person approves within working hours, at a set speed and error
rate. It is all simulated, and it uses only event types and Intake items the app already has.
