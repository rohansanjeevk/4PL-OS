// Cargo sensors in the standalone app (#239, after #186 and #197): admins make and revoke the team's ingest keys, and
// contributors link a tracker to a live shipment, move it, or stop it. Supabase only, through the functions in
// supabase/migrations/…_sensors.sql (create_sensor_key, sensor_keys_list, revoke_sensor_key, link_sensor,
// unlink_sensor). The artifact has no team database, so it shows neither. Readings arrive at the "sensors" Edge
// Function with the key; a device linked to nothing goes to Intake, never onto a guessed shipment.

export interface SensorKey {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt?: number;
  revokedAt?: number;
}
/** The queues the sensor keys list filters by (#1960): the same revoked and last-used facts each row states. */
export type SensorKeyQueue = 'active' | 'never' | 'revoked' | 'all';
export function filterSensorKeys(keys: SensorKey[], queue: SensorKeyQueue): SensorKey[] {
  if (queue === 'all') return keys;
  if (queue === 'revoked') return keys.filter((x) => x.revokedAt);
  if (queue === 'never') return keys.filter((x) => !x.revokedAt && !x.lastUsedAt);
  return keys.filter((x) => !x.revokedAt);
}
export interface LinkedDevice {
  deviceId: string;
  shipmentId: string;
  linkedAt: number;
}

/** The same rule as sensor_devices.device_id in the database. */
export const DEVICE_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
export const deviceErrors = (d: string): string[] => (DEVICE_RE.test(d.trim()) ? [] : ['A device id is 1 to 80 letters, digits, dots, colons, dashes or underscores.']);
export const keyNameErrors = (n: string): string[] => (n.trim().length >= 1 && n.trim().length <= 80 ? [] : ['Name the key after the tracker platform, up to 80 characters.']);
export const SENSOR_KEY_RE = /^sk_[A-Za-z0-9_-]{40,50}$/;
export const SENSOR_KEY_SHOWN_ONCE = 'Copy the key now: it is shown once and never stored here. Paste it into the tracker platform as a bearer token.';
/** Where a tracker platform posts its readings. */
export const sensorIngestUrl = (supabaseUrl: string) => `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/sensors`;

/** What linking does, in words, before a person presses the button: a device on another shipment moves. */
export function linkWords(device: string, shipmentId: string, linked: LinkedDevice[]): string {
  const at = linked.find((l) => l.deviceId === device.trim());
  if (!at) return `Readings from ${device.trim()} will be recorded on this shipment.`;
  if (at.shipmentId === shipmentId) return `${device.trim()} is already linked to this shipment.`;
  return `${device.trim()} is linked to ${at.shipmentId}: linking it here moves it, and its later readings come to this shipment.`;
}
