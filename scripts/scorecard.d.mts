/* eslint-disable @typescript-eslint/no-explicit-any */
export interface AreaLine { c: number; m: number; f: number; n: number; st: string }
export interface MetricLine { label: string; k: number; n: number; better: 'high' | 'low'; hard?: boolean }
export interface NightLine {
  v: number;
  date: string;
  ranAt: string;
  runId: string;
  runUrl?: string;
  event?: string;
  commit?: string;
  reg: { key?: string; areas: Record<string, AreaLine>; timings: Record<string, number>; ms?: number };
  fresh: { seeds: number[]; areas: Record<string, AreaLine>; timings: Record<string, number> };
  ai: {
    ran: boolean;
    requested?: string;
    used: number;
    budget: number;
    stopped?: string;
    models: { model: string; calls: number }[];
    suites: Record<string, { title?: string; workflow?: string; skipped?: string; ms?: number; calls?: number; models?: string[]; metrics: Record<string, MetricLine> }>;
  };
}
export interface Regression { level: 'issue' | 'warn' | 'note'; part: string; what: string }
export declare const LIMITS: Record<string, number>;
export declare function rate(k: number, n: number): number | null;
export declare function safe(t: unknown, n?: number): string;
export declare function spark(xs: (number | null)[]): string;
export declare function compact(night: any): NightLine;
export declare function parseHistory(text: string): NightLine[];
export declare function regressions(n: NightLine, history: NightLine[]): Regression[];
export declare function nightMarkdown(full: any, n: NightLine, regs: Regression[], history: NightLine[]): string;
export declare function scorecardMarkdown(history: NightLine[], regs: Regression[]): string;
export declare function issueMarkdown(n: NightLine, regs: Regression[]): string;
