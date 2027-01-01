## The invoice check reads a file's columns once (#2198)

- The page and the readers asked for the same file's columns many times over, and each time the whole file was read again. The reading is now kept with the file's rows, so the made-up company's report comes sooner on a slow phone. The reports are the same.
