export interface StatusRecord {
  v: number;
  at: string;
  runId: string;
  runUrl?: string;
  event: string;
  forced?: boolean;
  intervalMin: number;
  checks: Record<string, 'up' | 'down' | 'skip'>;
  problems: string[];
  pageErrorsLastHour: number | null;
}
export interface Incident {
  number?: number;
  title?: string;
  state?: string;
  created_at?: string;
  closed_at?: string | null;
  html_url?: string;
}
export interface Availability {
  up: number;
  down: number;
  checks: number;
  pct: number | null;
  downMin: number;
}
export declare const COMPONENTS: { id: string; label: string; what: string }[];
export declare const TARGET_PCT: number;
export declare const ALLOWANCE_MIN: number;
export declare const KEEP_DAYS: number;
export declare function escapeHtml(t: unknown): string;
export declare function cleanRecord(r: unknown): StatusRecord;
export declare function parseHistory(text: string): StatusRecord[];
export declare function appendRecord(records: StatusRecord[], record: unknown, now?: number): StatusRecord[];
export declare function availability(records: StatusRecord[], component: string, from: number, to: number): Availability;
export declare function daily(
  records: StatusRecord[],
  component: string,
  now: number,
  days?: number,
): ({ date: string } & Availability)[];
export declare function currentStatus(records: StatusRecord[]): Record<string, { state: string; at: string | null; forced?: boolean }>;
export declare function statusHtml(o: { records: StatusRecord[]; incidents?: Incident[]; now?: number }): string;
