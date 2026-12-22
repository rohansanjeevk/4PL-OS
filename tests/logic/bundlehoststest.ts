// The outside hosts the artifact may load from, and the link-only hosts check:bundle skips
// (scripts/bundle-hosts.mjs). Both checks compare list entries against URL.hostname, so an entry
// with a scheme, port, path or capital letter would never match and would silently stop working.
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { ALLOWED_HOSTS, LINK_ONLY_HOSTS } from '../../scripts/bundle-hosts.mjs';

const plainHostname = (h: string) => h === h.toLowerCase() && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) && new URL(`https://${h}`).hostname === h;
const allowed = new Set(ALLOWED_HOSTS);
const linkOnly = new Set(LINK_ONLY_HOSTS);

ok('both host lists are non-empty', ALLOWED_HOSTS.length > 0 && LINK_ONLY_HOSTS.length > 0);
ok('allowed hosts are plain lowercase hostnames', ALLOWED_HOSTS.every(plainHostname), ALLOWED_HOSTS.join(', '));
ok('link-only hosts are plain lowercase hostnames', LINK_ONLY_HOSTS.every(plainHostname), LINK_ONLY_HOSTS.join(', '));
ok('no host is listed twice', new Set([...ALLOWED_HOSTS, ...LINK_ONLY_HOSTS]).size === ALLOWED_HOSTS.length + LINK_ONLY_HOSTS.length);
ok('no host is both loadable and link-only', !ALLOWED_HOSTS.some((h) => linkOnly.has(h)));
ok('the font hosts stay allowed', allowed.has('fonts.googleapis.com') && allowed.has('fonts.gstatic.com'));
ok('the credit and logo links stay link-only', linkOnly.has('maplibre.org') && linkOnly.has('open-meteo.com'));

const decl = readFileSync('scripts/bundle-hosts.d.mts', 'utf8');
ok('both lists are declared for TypeScript importers', /export declare const ALLOWED_HOSTS/.test(decl) && /export declare const LINK_ONLY_HOSTS/.test(decl));

done();
