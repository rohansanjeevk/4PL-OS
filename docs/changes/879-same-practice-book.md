## Browser tests get the same practice shipments every run (#879)

The practice shipments and sample orders were random in every test run, so now and then a test found no invoice in
dispute or no overbilling to check and passed only on a second try. The browser tests now fix the seed. People using
the sandbox still get a new random set each time.
