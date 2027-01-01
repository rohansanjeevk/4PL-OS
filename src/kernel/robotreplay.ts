// Recorded robot messages replayed in the sandbox (#281, the part without a broker). A team can export the VDA 5050
// `state` messages its robots (AGVs and AMRs) sent, or try the sample recording here, and watch them move in the
// automated warehouse's 3D view. Read through the sources seam (sources.practiceRobots) and in the sandbox only: a
// recording is past data, so it never enters the live workspace and writes no event. The live broker (MQTT or
// WebSocket, with credentials as server secrets) stays with the code session.
//
//   accepted   JSON Lines, or a JSON array, of VDA 5050 v2 `state` messages, each either bare or wrapped as an MQTT
//              dump writes it ({ topic, payload }, payload an object or a JSON string). A message needs a
//              serialNumber, an ISO timestamp and a finite agvPosition (x, y, theta); anything else is counted as
//              rejected with its reason, never guessed
//   timing     each message is replayed at its timestamp less the first one's, in seconds; messages are sorted by
//              time, then vehicle, then headerId. A vehicle's repeated or older headerId is dropped
//   limits     5 MB, 50,000 messages, 64 vehicles and 24 hours of recording
import type { Workspace } from './work';

export const REPLAY_MAX_BYTES = 5 * 1024 * 1024;
export const REPLAY_MAX_MESSAGES = 50_000;
export const REPLAY_MAX_VEHICLES = 64;
export const REPLAY_MAX_SPAN_S = 24 * 3600;
/** the floor beside the automated layout where the sample recording's robots drive (map metres) */
export const SAMPLE_MAP = 'sandbox-floor';

export interface ReplayMessage {
  /** seconds after the recording's first message */
  t: number;
  vehicle: string;
  /** the VDA 5050 state message as recorded, with only the fields a view reads */
  state: {
    headerId?: number;
    timestamp: string;
    manufacturer?: string;
    serialNumber: string;
    orderId?: string;
    driving?: boolean;
    paused?: boolean;
    operatingMode?: string;
    agvPosition: { x: number; y: number; theta: number; mapId?: string; positionInitialized?: boolean };
    loads?: unknown[];
    batteryState?: { batteryCharge?: number; charging?: boolean };
    errors?: { errorType?: string; errorLevel?: 'WARNING' | 'FATAL'; errorDescription?: string }[];
  };
}
export interface Recording {
  name: string;
  /** a recording replayed in the sandbox: past messages, never live data */
  replay: true;
  sample: boolean;
  messages: ReplayMessage[];
  vehicles: string[];
  maps: string[];
  spanS: number;
  startedAt: string;
  rejected: Record<string, number>;
}

/** Maximum time between positions used for a movement observation, in seconds. */
export const CALIBRATION_MAX_GAP_S = 5;
/** Keep the displayed list short; the count still includes every distinct recorded ID. */
export const ROBOT_ORDER_EXAMPLES = 5;
export interface RobotObservation {
  vehicle: string;
  intervals: number;
  /** Empirical quartiles of straight-line displacement / elapsed time, in metres per second. */
  speed: { low: number; median: number; high: number } | null;
  excluded: { time: number; gap: number; map: number; driving: number; displacement: number };
  /** Nonblank order ID values read (at most 80 characters each), not completed work. */
  orders: { distinct: number; messages: number; examples: string[] };
  /** Recorded health fields only; invalid battery readings are ignored. Error episodes count consecutive repeats once. */
  health: {
    messages: number;
    battery: { first: number; last: number; lowest: number; readings: number } | null;
    chargingMessages: number;
    pausedMessages: number;
    warningEpisodes: number;
    fatalEpisodes: number;
  };
}
export interface RobotObservations {
  sample: boolean;
  maxGapS: number;
  robots: RobotObservation[];
}

/**
 * Summarise the recorded positions, separately for each robot. A straight-line displacement rate is
 * a lower bound on the average path speed only when the positions are accurate; it cannot reveal the
 * path taken or a speed distribution between readings. No simulation parameters are changed.
 */
export function observeRecording(ws: Workspace, rec: Recording): RobotObservations {
  if (ws !== 'sandbox') throw new Error('Recorded robot observations are available in the sandbox only.');
  const robots = new Map<string, { prev?: ReplayMessage; speeds: number[]; excluded: RobotObservation['excluded']; health: RobotObservation['health']; activeErrors: Set<string>; orderIds: Set<string>; orderMessages: number }>();
  for (const m of rec.messages) {
    let row = robots.get(m.vehicle);
    if (!row) {
      row = { speeds: [], excluded: { time: 0, gap: 0, map: 0, driving: 0, displacement: 0 }, health: { messages: 0, battery: null, chargingMessages: 0, pausedMessages: 0, warningEpisodes: 0, fatalEpisodes: 0 }, activeErrors: new Set(), orderIds: new Set(), orderMessages: 0 };
      robots.set(m.vehicle, row);
    }
    row.health.messages++;
    const order = m.state.orderId?.trim();
    if (order) { row.orderIds.add(order); row.orderMessages++; }
    const charge = m.state.batteryState?.batteryCharge;
    if (typeof charge === 'number' && Number.isFinite(charge) && charge >= 0 && charge <= 100) {
      if (!row.health.battery) row.health.battery = { first: charge, last: charge, lowest: charge, readings: 0 };
      row.health.battery.last = charge;
      row.health.battery.lowest = Math.min(row.health.battery.lowest, charge);
      row.health.battery.readings++;
    }
    if (m.state.batteryState?.charging === true) row.health.chargingMessages++;
    if (m.state.paused === true) row.health.pausedMessages++;
    const errorsNow = new Set<string>();
    for (const e of m.state.errors ?? []) {
      if (e.errorLevel !== 'WARNING' && e.errorLevel !== 'FATAL') continue;
      const key = `${e.errorLevel}\u0000${e.errorType ?? ''}`;
      errorsNow.add(key);
      if (!row.activeErrors.has(key)) {
        if (e.errorLevel === 'WARNING') row.health.warningEpisodes++;
        else row.health.fatalEpisodes++;
      }
    }
    row.activeErrors = errorsNow;
    const prev = row.prev;
    row.prev = m;
    if (!prev) continue;
    const dt = m.t - prev.t;
    if (!Number.isFinite(dt) || dt <= 0) { row.excluded.time++; continue; }
    if (dt > CALIBRATION_MAX_GAP_S) { row.excluded.gap++; continue; }
    const a = prev.state.agvPosition, b = m.state.agvPosition;
    const mapA = a.mapId?.trim(), mapB = b.mapId?.trim();
    if (!mapA || !mapB || mapA !== mapB) { row.excluded.map++; continue; }
    if (prev.state.driving !== true || m.state.driving !== true) { row.excluded.driving++; continue; }
    const speed = Math.hypot(b.x - a.x, b.y - a.y) / dt;
    if (!Number.isFinite(speed)) { row.excluded.displacement++; continue; }
    row.speeds.push(speed);
  }
  const quantile = (sorted: number[], p: number) => {
    const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  };
  return { sample: rec.sample, maxGapS: CALIBRATION_MAX_GAP_S, robots: [...robots].map(([vehicle, row]) => {
    const sorted = row.speeds.sort((a, b) => a - b);
    return { vehicle, intervals: sorted.length, speed: sorted.length >= 3 ? { low: quantile(sorted, 0.25), median: quantile(sorted, 0.5), high: quantile(sorted, 0.75) } : null, excluded: row.excluded, health: row.health, orders: { distinct: row.orderIds.size, messages: row.orderMessages, examples: [...row.orderIds].slice(0, ROBOT_ORDER_EXAMPLES) } };
  }) };
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function unwrap(x: unknown): unknown {
  if (isObj(x) && 'payload' in x && !('agvPosition' in x)) {
    const p = x.payload;
    if (typeof p === 'string') {
      try {
        return JSON.parse(p);
      } catch {
        return null;
      }
    }
    return p;
  }
  return x;
}

/** Why a message cannot be replayed, or null. */
export function replayProblem(m: unknown): string | null {
  if (!isObj(m)) return 'not a message';
  if (typeof m.serialNumber !== 'string' || !m.serialNumber.trim() || m.serialNumber.length > 80) return 'no serial number';
  if (typeof m.timestamp !== 'string' || !Number.isFinite(Date.parse(m.timestamp))) return 'no timestamp';
  if (typeof m.manufacturer === 'string' && m.manufacturer.length > 80) return 'manufacturer too long';
  const p = m.agvPosition;
  if (!isObj(p) || !finite(p.x) || !finite(p.y) || !finite(p.theta)) return 'no position';
  if (p.positionInitialized === false) return 'position not initialised';
  if (m.headerId !== undefined && !finite(m.headerId)) return 'header id not a number';
  return null;
}

/** Reads a recorded file. Throws for the live workspace, a file too large, or one with no message to replay. */
export function readRecording(ws: Workspace, name: string, text: string, o: { sample?: boolean } = {}): Recording {
  if (ws !== 'sandbox') throw new Error('Recorded robot messages are replayed in the sandbox only.');
  if (text.length > REPLAY_MAX_BYTES) throw new Error('The recording is over 5 MB. Trim it to the hour you want to see.');
  let items: unknown[];
  const trimmed = text.trim();
  if (trimmed.startsWith('[')) {
    try {
      const all = JSON.parse(trimmed);
      items = Array.isArray(all) ? all : [];
    } catch {
      throw new Error('The file starts like a JSON list but could not be read.');
    }
  } else {
    items = trimmed.split(/\r?\n/).filter((l) => l.trim()).map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return undefined;
      }
    });
  }
  const rejected: Record<string, number> = {};
  const no = (why: string) => (rejected[why] = (rejected[why] ?? 0) + 1);
  const ok: ReplayMessage['state'][] = [];
  for (const raw of items) {
    if (raw === undefined) { no('not JSON'); continue; }
    const m = unwrap(raw);
    const why = replayProblem(m);
    if (why) { no(why); continue; }
    if (ok.length >= REPLAY_MAX_MESSAGES) { no('over 50,000 messages'); continue; }
    const s = m as Record<string, unknown>;
    const p = s.agvPosition as Record<string, unknown>;
    const bat = isObj(s.batteryState) ? s.batteryState : undefined;
    ok.push({
      ...(finite(s.headerId) ? { headerId: s.headerId } : {}),
      timestamp: s.timestamp as string,
      ...(typeof s.manufacturer === 'string' ? { manufacturer: s.manufacturer.slice(0, 80) } : {}),
      serialNumber: (s.serialNumber as string).trim(),
      ...(typeof s.orderId === 'string' ? { orderId: s.orderId.slice(0, 80) } : {}),
      ...(typeof s.driving === 'boolean' ? { driving: s.driving } : {}),
      ...(typeof s.paused === 'boolean' ? { paused: s.paused } : {}),
      ...(typeof s.operatingMode === 'string' ? { operatingMode: s.operatingMode.slice(0, 40) } : {}),
      agvPosition: { x: p.x as number, y: p.y as number, theta: p.theta as number, ...(typeof p.mapId === 'string' ? { mapId: p.mapId.slice(0, 80) } : {}) },
      ...(Array.isArray(s.loads) ? { loads: s.loads.slice(0, 8) } : {}),
      ...(bat ? { batteryState: { ...(finite(bat.batteryCharge) ? { batteryCharge: bat.batteryCharge } : {}), ...(typeof bat.charging === 'boolean' ? { charging: bat.charging } : {}) } } : {}),
      ...(Array.isArray(s.errors)
        ? { errors: s.errors.filter(isObj).slice(0, 5).map((e) => ({ ...(typeof e.errorType === 'string' ? { errorType: e.errorType.slice(0, 80) } : {}), ...(e.errorLevel === 'WARNING' || e.errorLevel === 'FATAL' ? { errorLevel: e.errorLevel } : {}), ...(typeof e.errorDescription === 'string' ? { errorDescription: e.errorDescription.slice(0, 200) } : {}) })) }
        : {}),
    });
  }
  if (!ok.length) throw new Error(`No message in ${name} can be replayed: each needs a serial number, a timestamp and a position.`);
  const at = (s: ReplayMessage['state']) => Date.parse(s.timestamp);
  ok.sort((a, b) => at(a) - at(b) || a.serialNumber.localeCompare(b.serialNumber) || (a.headerId ?? 0) - (b.headerId ?? 0));
  const t0 = at(ok[0]);
  // Match openflow3d's manufacturer/serial fleet id. Detect ambiguous slash combinations before
  // accepting either identity, so observations and the renderer cannot merge unrelated robots.
  const idFor = (s: ReplayMessage['state']) => s.manufacturer ? `${s.manufacturer}/${s.serialNumber}` : s.serialNumber;
  const identityFor = (s: ReplayMessage['state']) => JSON.stringify([s.manufacturer || null, s.serialNumber]);
  const owners = new Map<string, Set<string>>();
  for (const s of ok) {
    if ((at(s) - t0) / 1000 > REPLAY_MAX_SPAN_S) continue;
    const id = idFor(s), set = owners.get(id) ?? new Set<string>();
    set.add(identityFor(s));
    owners.set(id, set);
  }
  const vehicles: string[] = [];
  const lastHeader = new Map<string, number>();
  const messages: ReplayMessage[] = [];
  for (const s of ok) {
    const t = (at(s) - t0) / 1000;
    if (t > REPLAY_MAX_SPAN_S) { no('over 24 hours after the first message'); continue; }
    const vehicle = idFor(s);
    if ((owners.get(vehicle)?.size ?? 0) > 1) { no('ambiguous robot identity'); continue; }
    if (!vehicles.includes(vehicle)) {
      if (vehicles.length >= REPLAY_MAX_VEHICLES) { no('over 64 vehicles'); continue; }
      vehicles.push(vehicle);
    }
    const prev = lastHeader.get(vehicle);
    if (s.headerId !== undefined) {
      if (prev !== undefined && s.headerId <= prev) { no('repeated or older header id'); continue; }
      lastHeader.set(vehicle, s.headerId);
    }
    messages.push({ t, vehicle, state: s });
  }
  if (!messages.length) throw new Error('No unambiguous robot identity can be replayed from this recording.');
  const maps = [...new Set(messages.map((m) => m.state.agvPosition.mapId).filter((x): x is string => !!x))].sort();
  return { name, replay: true, sample: !!o.sample, messages, vehicles, maps, spanS: messages[messages.length - 1].t, startedAt: ok[0].timestamp, rejected };
}

/** A made-up recording: four robots on the floor beside the automated layout, ten minutes at one message a second.
 *  Invented for practice, and says so in every message's manufacturer. */
export function sampleRecordingText(): string {
  const start = Date.UTC(2026, 0, 5, 9, 0, 0);
  const lines: string[] = [];
  // a loop around a rectangle on the floor west of the return line (map y is drawn as world −z)
  const loop = (x0: number, y0: number, w: number, h: number) => [[x0, y0], [x0, y0 - h], [x0 + w, y0 - h], [x0 + w, y0]] as [number, number][];
  const robots = [
    { id: 'AMR-01', path: loop(-17, -1, 5, 9), speed: 1.2, offset: 0 },
    { id: 'AMR-02', path: loop(-17, -1, 5, 9), speed: 1.2, offset: 14 },
    { id: 'AMR-03', path: loop(-17, -11, 5, 8), speed: 1.0, offset: 3 },
    { id: 'AGV-04', path: loop(-11.5, -1, 1.5, 18), speed: 0.8, offset: 7 },
  ];
  for (const r of robots) {
    const legs = r.path.map((p, i) => [p, r.path[(i + 1) % r.path.length]] as const);
    const lens = legs.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
    const total = lens.reduce((a, b) => a + b, 0);
    for (let s = 0; s <= 600; s++) {
      // a 6-second stop at each corner, to load or unload
      const cycle = total / r.speed + 6 * legs.length;
      let tc = ((s + r.offset) % cycle + cycle) % cycle;
      let x = r.path[0][0], y = r.path[0][1], theta = 0, driving = false, leg = 0;
      for (let i = 0; i < legs.length; i++) {
        const dt = lens[i] / r.speed;
        const [a, b] = legs[i];
        theta = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (tc < 6) { x = a[0]; y = a[1]; driving = false; leg = i; break; }
        tc -= 6;
        if (tc < dt) { const f = tc / dt; x = a[0] + (b[0] - a[0]) * f; y = a[1] + (b[1] - a[1]) * f; driving = true; leg = i; break; }
        tc -= dt;
        x = b[0]; y = b[1];
      }
      const loaded = leg % 2 === 1;
      const warn = r.id === 'AMR-03' && s >= 300 && s < 320;
      lines.push(JSON.stringify({
        headerId: s + 1,
        timestamp: new Date(start + s * 1000).toISOString(),
        version: '2.0.0',
        manufacturer: 'Sample (simulated)',
        serialNumber: r.id,
        orderId: `practice-${r.id.toLowerCase()}`,
        driving: warn ? false : driving,
        paused: warn,
        operatingMode: 'AUTOMATIC',
        agvPosition: { x: +x.toFixed(3), y: +y.toFixed(3), theta: +theta.toFixed(4), mapId: SAMPLE_MAP, positionInitialized: true },
        loads: loaded ? [{ loadType: 'tote' }] : [],
        batteryState: { batteryCharge: Math.round(92 - s / 30 - robots.indexOf(r) * 4), charging: false },
        errors: warn ? [{ errorType: 'obstacleDetected', errorLevel: 'WARNING', errorDescription: 'Sample: path blocked for a moment' }] : [],
      }));
    }
  }
  return lines.join('\n');
}

export const SAMPLE_RECORDING_NAME = 'sample-robots.jsonl';
