## ML bench: keep a question running as a watch (#937, part of #935)

A result on the ML bench can be kept as a watch. Each time the bench opens, every watch is worked out again on that
day's data and says what is new since it was last marked as seen: shipments newly at high risk, invoices newly standing
out, or a changed forecast and how the finished weeks turned out. It uses the trained model only where the past check
supports it, otherwise the simple rule, and is not offered when neither beats picking at random. Watches are personal,
at most 6, and run only while the app is open; nobody is alerted. The log holds the question, its score and what it
said, never the model. Tests: `mlwatchtest`, `mlbench.spec.ts`.
