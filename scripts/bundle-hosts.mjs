// Outside resources bundle.html is known to load. Keep this list short and say why each is here.
// Used by scripts/check-bundle.mjs and tests/browser/bundle.spec.ts.
export const ALLOWED_HOSTS = [
  'fonts.googleapis.com', // IBM Plex stylesheet, added at start-up in src/main.tsx
  'fonts.gstatic.com', // the font files that stylesheet points to
  'cdnjs.cloudflare.com', // pdf.js, loaded only when a PDF is read in intake (src/kernel/ai.ts)
];
