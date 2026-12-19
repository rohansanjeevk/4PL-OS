export declare function metres(a: [number, number], b: [number, number]): number;
export declare function buildGraph(
  features: { geometry: { type: string; coordinates: [number, number][] }; properties?: { highway?: string } }[],
  opts?: { snap?: number; classes?: string[]; minPiece?: number },
): { nodes: [number, number][]; edges: [number, number, number, number][]; pieces: number };
