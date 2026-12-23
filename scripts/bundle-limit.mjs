// Size limits for the artifact folder (#357, #361).
// - One publish call takes at most 64 MiB (and 256 files). A republish in patch mode keeps the files it does not name,
//   so the folder goes up in several calls: publishPlan() splits it (scripts/publish-plan.mjs).
// - The folder as a whole stays within FOLDER_BUDGET, our own budget, set below the 167 MB that was tested in four calls
//   on a throwaway artifact (#361). scripts/check-bundle.mjs fails a folder over it.
// tests/logic/bundlelimittest.ts checks these functions.

const MiB = 1024 * 1024;
export const PUBLISH_CALL_BYTES = 64 * MiB; // the service's limit for one call
export const BATCH_BYTES = 60 * MiB; // what publishPlan puts in one call, leaving room
export const BATCH_FILES = 256; // the service's limit for one call, not for the artifact
/** Files in the whole folder: our own budget, so code splitting stays sensible. No limit of the service is known for the whole. */
export const FOLDER_FILES = 400;
export const FOLDER_BUDGET = 150 * MiB;
/**
 * What index.html and the files it names may add up to (#1044): everyone downloads this before the first screen. If a change goes over,
 * load the new part on demand (src/ui/screens.tsx) or move the one helper it needs to its own file. Raise the number
 * only for something the first screen shows, and say so in the pull request.
 */
export const FIRST_SCREEN_BUDGET = 1800 * 1024;
/** @deprecated the old name: the folder limit is now FOLDER_BUDGET */
export const MAX_FOLDER_BYTES = FOLDER_BUDGET;

/**
 * Whether a folder's files add up to more than the budget.
 * @param {{ name: string, size: number }[]} files every file in the folder, with its size in bytes
 * @param {number} [limit] bytes allowed in all
 * @param {number} [show] how many of the largest files to name
 */
export function folderOverLimit(files, limit = FOLDER_BUDGET, show = 5) {
  const total = files.reduce((a, f) => a + f.size, 0);
  const largest = [...files].sort((a, b) => b.size - a.size || a.name.localeCompare(b.name)).slice(0, show);
  return { over: total > limit, total, limit, headroom: limit - total, largest };
}

// Parcel's output names carry a content hash (name.1a2b3c4d.js), so a new one never replaces a file the live page uses.
const HASHED = /\.[0-9a-f]{8}\.[a-z0-9]+$/i;
export const isHashed = (name) => HASHED.test(name);

/**
 * Splits a folder into publish calls. Hashed files go first: the live page does not use them yet, so uploading them
 * changes nothing a visitor sees. index.html and the files without a hash go in the last call, so the page switches
 * to the new build in one step. `remove` is every current file the new folder does not have.
 * @param {{ name: string, size: number }[]} files
 * @param {string[]} [current] the paths the live artifact serves now
 * @returns {{ batches: { name: string, size: number }[][], remove: string[], fits: boolean }}
 */
export function publishPlan(files, current = [], maxBytes = BATCH_BYTES, maxFiles = BATCH_FILES) {
  const fits = files.every((f) => f.size <= maxBytes);
  const last = files.filter((f) => f.name === 'index.html' || !isHashed(f.name));
  const early = files.filter((f) => !last.includes(f)).sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  // the last call holds index.html and as many unhashed files as fit; the rest of them move to an earlier call
  const final = [], spill = [];
  let finalBytes = 0;
  for (const f of [...last].sort((a, b) => (a.name === 'index.html' ? -1 : b.name === 'index.html' ? 1 : a.size - b.size))) {
    if (final.length < maxFiles && finalBytes + f.size <= maxBytes) { final.push(f); finalBytes += f.size; }
    else spill.push(f);
  }
  const batches = [];
  for (const f of [...early, ...spill]) {
    // first fit: the largest files first, each into the first call with room
    let b = batches.find((x) => x.length < maxFiles && x.reduce((a, y) => a + y.size, 0) + f.size <= maxBytes);
    if (!b) batches.push((b = []));
    b.push(f);
  }
  batches.push(final);
  const have = new Set(files.map((f) => f.name));
  return { batches, remove: current.filter((p) => !have.has(p)).sort(), fits };
}
