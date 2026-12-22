export function supabaseOrigin(url: string | undefined | null): string | null;
export function tilesOrigin(url: string | undefined | null): string | null;
export function contentSecurityPolicy(supabaseUrl: string | undefined | null, mapTilesUrl?: string | undefined | null): string;
export function headersFile(supabaseUrl: string | undefined | null, mapTilesUrl?: string | undefined | null): string;
export const ENFORCE_CSP: boolean;
