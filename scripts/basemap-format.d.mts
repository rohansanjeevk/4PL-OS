export declare const MAGIC: string;
export type BasemapLayerIn = { id: string; type: 'polygon'; geoms: [number, number][][][] } | { id: string; type: 'line'; geoms: [number, number][][] };
export declare function encodeBasemap(layers: BasemapLayerIn[], meta: Record<string, unknown>, q: number): Uint8Array;
