export declare const MAX_FOLDER_BYTES: number;
export declare function folderOverLimit(
  files: { name: string; size: number }[],
  limit?: number,
  show?: number,
): { over: boolean; total: number; limit: number; headroom: number; largest: { name: string; size: number }[] };
