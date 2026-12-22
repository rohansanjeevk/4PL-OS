## CI: browser tests in four parallel parts (#858)

The browser tests run as four shards; the required check `Browser tests` passes only when all four do. On `main` a
newer merge no longer cancels the run in progress, so a red `main` shows up and can be traced.
