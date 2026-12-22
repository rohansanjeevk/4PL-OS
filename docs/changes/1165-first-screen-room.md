## The first screen downloads about 290 KB less (#1165)

The first screen was at its 1,800 KB budget. It is now 1,513 KB, measured on the same version of `main`. The largest part
it did not need was the Supabase client with the sign-in page and storage provider that use it: every visitor
downloaded them, including in the Claude artifact, which never uses them. They now load only in a standalone build that
carries a Supabase config, behind the same "Checking your sign-in…" card. The Tower's own later files count too: with 100 simulated
shipments, everything it downloads went from 1,964 KB to 1,689 KB. The budget is unchanged. A unit test keeps the
Supabase client out of the first screen.
