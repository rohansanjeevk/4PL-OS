// Outside resources bundle.html is known to load. Keep this list short and say why each is here.
// Used by scripts/check-bundle.mjs and tests/browser/bundle.spec.ts.
export const ALLOWED_HOSTS = [
  'fonts.googleapis.com', // IBM Plex stylesheet, added at start-up in src/main.tsx
  'fonts.gstatic.com', // the font files that stylesheet points to
  'cdnjs.cloudflare.com', // pdf.js, loaded only when a PDF is read in intake (src/kernel/ai.ts)
];

// Addresses a library sets as a link's href in code but never fetches. check-bundle.mjs cannot tell a link from a
// script source, so it skips these; the browser tests still fail on any request to them.
export const LINK_ONLY_HOSTS = [
  'maplibre.org', // the MapLibre logo's link (src/ui/LaneMap.tsx), a page someone could open, not a request
];
