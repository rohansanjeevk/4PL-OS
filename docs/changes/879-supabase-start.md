## The Backend check tries a failed Supabase start once more (#879)

On about one run in twenty, something on the test machine already held the database's port and the check failed before
any test ran. The start is now tried a second time, and the log names what held the port. The tests are never repeated.
