// Security headers for the standalone build on Cloudflare Pages (#487). vite.config.ts writes the result to
// dist/_headers, so the policy always names the Supabase project the build talks to. Pages applies _headers to
// static files only; the Claude proxy (functions/api/ai.ts) sets its own headers in server/ai/handler.ts.
//
// What the policy allows, and why:
//   script-src 'self' 'wasm-unsafe-eval'   our own bundles; WebAssembly engines (DuckDB, ONNX, Tesseract, HiGHS,
//                                          the Draco/KTX2 decoders). No inline script, no eval, no outside hosts,
//                                          so code written by the model in the sandbox cannot load anything.
//   worker-src 'self' blob:                our worker files; blob: for the sandbox and the Draco loader
//   connect-src 'self' blob: <supabase> <tiles>
//                                          /api/ai, DuckDB's engine (blob:), Supabase over https and wss, and the
//                                          owner's map tile bucket (#706) when MAP_TILES_URL is set
//   img-src 'self' data: blob: <supabase> <tiles>
//                                          inlined assets, photo previews, signed proof-of-delivery photo links,
//                                          map label icons from the tile bucket
//   style-src 'self' 'unsafe-inline' + Google Fonts stylesheet; inline styles from the link pages and toasts
//   font-src 'self' data: + Google Fonts files
//   frame-ancestors 'none'                 nobody can frame the app (clickjacking)
//   object-src, base-uri, frame-src none   no plugins, no <base> tricks, no embedded frames
// Camera is allowed for QR scanning and proof-of-delivery photos; location only on the delivery page.

const FONT_CSS = 'https://fonts.googleapis.com';
const FONT_FILES = 'https://fonts.gstatic.com';

/** The https origin of a Supabase URL, or null when it is missing or not https. */
export function supabaseOrigin(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost'))) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** The https origin of the map tile bucket (#706), or null when unset or not https. Same rule as the Supabase origin. */
export function tilesOrigin(url) {
  return supabaseOrigin(url);
}

/** The Content-Security-Policy value for a build that talks to `supabaseUrl` (or to nothing), and to the tile bucket when set. */
export function contentSecurityPolicy(supabaseUrl, mapTilesUrl) {
  const sb = supabaseOrigin(supabaseUrl);
  const tiles = tilesOrigin(mapTilesUrl);
  const ws = sb ? sb.replace(/^http/, 'ws') : null;
  const list = (...xs) => xs.filter(Boolean).join(' ');
  return [
    `default-src 'self'`,
    `script-src 'self' 'wasm-unsafe-eval'`,
    `worker-src 'self' blob:`,
    `connect-src ${list("'self'", 'blob:', sb, ws, tiles)}`,
    `img-src ${list("'self'", 'data:', 'blob:', sb, tiles)}`,
    `media-src 'self' blob:`,
    `style-src 'self' 'unsafe-inline' ${FONT_CSS}`,
    `font-src 'self' data: ${FONT_FILES}`,
    `manifest-src 'self'`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'self'`,
    `frame-src 'none'`,
    `frame-ancestors 'none'`,
    `upgrade-insecure-requests`,
  ].join('; ');
}

const PERMISSIONS = 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()';
const PERMISSIONS_POD = 'camera=(self), microphone=(), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()';

/** The policy is enforced. tests/browser/csp.spec.ts walks the build with it in CI (the Security workflow's
 *  "Content-Security-Policy" job); set this to false only to fall back to report-only while a breakage is fixed. */
export const ENFORCE_CSP = true;

/** The full _headers file. */
export function headersFile(supabaseUrl, mapTilesUrl) {
  const common = [
    `${ENFORCE_CSP ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only'}: ${contentSecurityPolicy(supabaseUrl, mapTilesUrl)}`,
    'Strict-Transport-Security: max-age=63072000; includeSubDomains',
    'X-Content-Type-Options: nosniff',
    'X-Frame-Options: DENY',
    'Referrer-Policy: no-referrer',
    'Cross-Origin-Opener-Policy: same-origin',
    'Cross-Origin-Resource-Policy: same-origin',
  ];
  const block = (path, lines) => [path, ...lines.map((l) => `  ${l}`)].join('\n');
  return (
    [
      '# Written by the build (scripts/security-headers.mjs, #487). Do not edit dist/_headers by hand.',
      block('/*', [...common, `Permissions-Policy: ${PERMISSIONS}`]),
      // the delivery page may ask for the phone's location (the driver taps to share it)
      block('/pod', ['! Permissions-Policy', `Permissions-Policy: ${PERMISSIONS_POD}`]),
      block('/pod.html', ['! Permissions-Policy', `Permissions-Policy: ${PERMISSIONS_POD}`]),
      // the backend settings and the delivery page's service worker must never be served stale
      block('/backend-config.js', ['Cache-Control: no-cache']),
      block('/pod-sw.js', ['Cache-Control: no-cache']),
    ].join('\n\n') + '\n'
  );
}
