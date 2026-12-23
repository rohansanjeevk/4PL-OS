## Replay failed synthetic status checks (#818)

After-merge and nightly status-email checks retain up to two bounded failed synthetic examples per suite run, including the email, expected event, parsed model reply or gateway error, and answering model. The untrusted examples can be replayed offline; oversized cases are counted and omitted.
