## Test the security headers script (#962)

A logic test now covers `scripts/security-headers.mjs`: which origins the Content-Security-Policy names, that the policy stays enforced, and the hardening, permissions and no-cache headers in the `_headers` file.
