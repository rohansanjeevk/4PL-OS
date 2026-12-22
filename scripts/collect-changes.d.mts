export declare const CHANGES_DIR: string;
export declare const STATUS_DIR: string;
export declare const CHANGELOG: string;
export declare const STATUS: string;
export declare const SECTIONS: Record<string, string>;
export declare function parseFragment(text: string): { front: Record<string, string>; body: string };
export declare function foldChangelog(text: string, entries: string[]): string;
export declare function foldStatusSection(text: string, heading: string, notes: string[]): string;
export declare function collectChanges(opts?: {
  root?: string;
  dryRun?: boolean;
  addedAt?: (file: string, front: Record<string, string>) => number;
}): { changelog: string[]; status: string[]; skipped: string[]; removed: string[] };
