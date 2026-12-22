## Backend tests: the fixture goes in one batch at a time (#879)

The worker and alert tests wrote their whole history in one database statement, which ran close to the 8-second limit
and sometimes over it, so the Backend job failed for no fault in the change. They now write one batch per statement.
