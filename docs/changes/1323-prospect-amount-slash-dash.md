## Prospect audit reads amounts written with a trailing /- (#1323)

Indian invoice and rate-card exports commonly write a whole amount as "Rs. 12,000/-", where /- means exactly that many rupees and no paise. The sheet number reader refused every such line as not a number. It now reads a trailing /- as part of the number, including inside a parenthesised credit, and still refuses genuinely unreadable amounts. Simulated regression in prospecttest.
