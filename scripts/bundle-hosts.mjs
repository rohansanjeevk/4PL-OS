// Outside resources the artifact is known to load. PDF.js and Tesseract ship in the folder (scripts/vendor.mjs, #314). Keep this list short and say why each is here.
// Used by scripts/check-bundle.mjs and tests/browser/bundle.spec.ts.
export const ALLOWED_HOSTS = [
  'fonts.googleapis.com', // IBM Plex stylesheet, added at start-up in src/main.tsx
  'fonts.gstatic.com', // the font files that stylesheet points to
];
