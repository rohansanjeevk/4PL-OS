## Bundle host lists are tested (#921)

A logic test now covers the two outside-host lists the artifact bundle check uses: the hosts the page may
load from and the link-only hosts it skips. Both lists must stay plain lowercase hostnames with no
duplicates and no overlap, so an entry written with a scheme or a capital letter cannot silently stop
matching. The link-only list is also declared for TypeScript importers, which it was not before. No host
was added or removed.
