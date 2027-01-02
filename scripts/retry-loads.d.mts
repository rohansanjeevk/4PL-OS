export function loadIds(html: string): Set<string>;
export function retryable(code: string, ids: Set<string>, name?: string): { code: string; found: number };
