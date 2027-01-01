## Practice GST payloads fail closed on unmodelled tax cases (#1731)

The sandbox-only practice GST payload builders now refuse cess, exempt, zero-rated and reverse-charge cases instead of silently dropping them. Ordinary simulated drafts are unchanged; nothing is filed and no provider is contacted.
