export declare const BASE: string;
export declare function startServer(dir: string, port?: number): Promise<{ url: string; requests: string[]; close: () => Promise<void> }>;
