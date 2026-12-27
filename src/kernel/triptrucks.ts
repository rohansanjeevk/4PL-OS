// The trucks and the default settings a trip plan starts from, on their own so the kernel can read them without the
// planner (trips.ts), which runs when someone plans trips (#1392).
export interface TripTruck {
  type: string;
  kg: number;
  cbm: number;
  perKm: number;
  min: number;
}
/** The Indian road trucks the load builder uses (kernel/orders.ts ROAD_IN): sample rates. */
export const TRIP_TRUCKS: TripTruck[] = [
  { type: 'Tata 407 (2.5 t)', cbm: 14, kg: 2500, perKm: 28, min: 4500 },
  { type: '20 ft SXL (7 t)', cbm: 32, kg: 7000, perKm: 44, min: 7500 },
  { type: '32 ft MXL (15 t)', cbm: 62, kg: 15000, perKm: 62, min: 11000 },
];
/** Average speed and minutes at each stop unless set: assumptions for Indian highways with stops. */
export const DEFAULT_TRIP_SETTINGS = { speedKmh: 40, serviceMin: 45 };
