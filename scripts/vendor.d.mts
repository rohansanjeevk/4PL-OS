/** [served path under the folder, source under node_modules (or under the repository, after "repo:"), SHA-256 it must have] */
export declare const VENDOR: ([string, string] | [string, string, string])[];
export declare function copyVendor(folder: string, root?: string): number;
