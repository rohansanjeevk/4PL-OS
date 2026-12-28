## Browser tests in six parts, and a steadier test (#879)

There are a quarter more browser tests than a day ago, so CI now shares them between six machines instead of four. The
test of "How you decide" in the ops room waits until the plan is saved before it reads it.
