export function testLines(out: string): string[];
export function share(lines: string[], part: number, of: number, slow?: Record<string, number>): string[];
export function nameOf(line: string): string;
export function parsePart(arg: string | undefined): { part: number; of: number } | null;
