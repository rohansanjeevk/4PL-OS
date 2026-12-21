export interface CheckRow {
  t: number;
  test?: boolean;
  pageErrorsLastHour?: number | null;
  [component: string]: unknown;
}
export interface Avail {
  up: number;
  down: number;
  pct: number | null;
}
export const COMPONENTS: { id: string; name: string }[];
export const TARGET: number;
export function parseChecks(text: string): CheckRow[];
export function availability(rows: CheckRow[], id: string, from: number, to: number): Avail;
export function daily(rows: CheckRow[], now: number, days?: number): Record<string, (Avail & { day: number })[]>;
export function monthly(rows: CheckRow[]): ({ month: string } & Record<string, Avail>)[];
export function current(rows: CheckRow[], now: number): { known: boolean; at: number | null; [k: string]: unknown };
export function incidentsFrom(issues: unknown[]): { number: number; opened: number; closed: number | null; notes: string[] }[];
export function render(x: { rows: CheckRow[]; issues: unknown[]; now: number }): string;
