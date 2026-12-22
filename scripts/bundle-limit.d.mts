export type BundleFile = { name: string; size: number };
export declare const PUBLISH_CALL_BYTES: number;
export declare const BATCH_BYTES: number;
export declare const BATCH_FILES: number;
export declare const FOLDER_BUDGET: number;
export declare const FIRST_SCREEN_BUDGET: number;
export declare function firstScreenOverLimit(
  files: BundleFile[],
  limit?: number,
): { over: boolean; total: number; limit: number; headroom: number; largest: BundleFile[] };
/** @deprecated the folder limit is now FOLDER_BUDGET */
export declare const MAX_FOLDER_BYTES: number;
export declare function folderOverLimit(
  files: BundleFile[],
  limit?: number,
  show?: number,
): { over: boolean; total: number; limit: number; headroom: number; largest: BundleFile[] };
export declare function isHashed(name: string): boolean;
export declare function publishPlan(
  files: BundleFile[],
  current?: string[],
  maxBytes?: number,
  maxFiles?: number,
): { batches: BundleFile[][]; remove: string[]; fits: boolean };
