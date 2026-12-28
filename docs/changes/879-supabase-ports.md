## The Backend check no longer fails on a taken port (#879)

GitHub's own runner program sometimes held the port the test database needs, and the check failed before any test ran.
In CI the test database now uses ports that outgoing connections never take.
