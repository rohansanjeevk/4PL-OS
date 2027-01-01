// The classes of road the network is reduced to (#458), in speed order. Kept in this light file
// (#2123) so kernel/roadtime.ts, which the kernel loads for every trip estimate, can name the
// classes without downloading the routing module (kernel/roads.ts) with the first screen; the
// routing, decoding and map code arrive with the screens that draw or route on the network.
export const CLASS_NAMES = ['motorway', 'trunk', 'primary', 'secondary'] as const;
