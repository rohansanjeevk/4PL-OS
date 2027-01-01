## Rule-read tender replies when Claude is unavailable (#413)

A carrier's tender reply can now be read by rules alone: clear acceptance or decline wording is read as such, a counter-rate is a decline carrying the counter, and conditional, questioning or mixed replies stay unclear for a person to judge. The reply dialog offers "Read without Claude" and falls back to the rule-read when a Claude read fails, with the error still shown. Nothing is recorded until a person confirms, as today. Live-model CI, its key, spend cap and routing remain open on #413.
