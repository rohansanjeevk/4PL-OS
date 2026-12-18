// The artifact service takes at most 64 MiB in one publish (#357). scripts/check-bundle.mjs fails a folder over it;
// tests/logic/bundlelimittest.ts checks this function.

export const MAX_FOLDER_BYTES = 64 * 1024 * 1024; // 67,108,864 bytes

/**
 * Whether a folder's files add up to more than the publish limit.
 * @param {{ name: string, size: number }[]} files every file the publish sends, with its size in bytes
 * @param {number} [limit] bytes allowed in all
 * @param {number} [show] how many of the largest files to name
 */
export function folderOverLimit(files, limit = MAX_FOLDER_BYTES, show = 5) {
  const total = files.reduce((a, f) => a + f.size, 0);
  const largest = [...files].sort((a, b) => b.size - a.size || a.name.localeCompare(b.name)).slice(0, show);
  return { over: total > limit, total, limit, headroom: limit - total, largest };
}
