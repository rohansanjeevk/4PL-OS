var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};

// src/kernel/ids.ts
function hash(s) {
  let h1 = 3735928559 ^ s.length, h2 = 1103547991 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
var H, D;
var init_ids = __esm({
  "src/kernel/ids.ts"() {
    H = 36e5;
    D = 24 * H;
  }
});

// src/kernel/sensors.ts
function cleanLimits(l) {
  if (!l || typeof l !== "object") return null;
  const x = l;
  const out = {};
  if (num(x.tempMinC, -100, 100)) out.tempMinC = x.tempMinC;
  if (num(x.tempMaxC, -100, 100)) out.tempMaxC = x.tempMaxC;
  if (out.tempMinC != null && out.tempMaxC != null && out.tempMinC >= out.tempMaxC) return null;
  if (num(x.humidityMaxPct, 0, 100)) out.humidityMaxPct = x.humidityMaxPct;
  if (num(x.shockMaxG, 0, 1e3)) out.shockMaxG = x.shockMaxG;
  if (num(x.lightMaxLux, 0, 2e5)) out.lightMaxLux = x.lightMaxLux;
  if (x.doorAlarm === true) out.doorAlarm = true;
  if (num(x.graceMin, 0, 24 * 60)) out.graceMin = x.graceMin;
  const judged = ["tempMinC", "tempMaxC", "humidityMaxPct", "shockMaxG", "lightMaxLux", "doorAlarm"].some((k) => k in out);
  return judged ? out : null;
}
function applySensorLimits(events) {
  for (const k of Object.keys(CLIENT_SENSOR_LIMITS)) delete CLIENT_SENSOR_LIMITS[k];
  for (const e0 of events) {
    if (e0.type !== "SENSOR_LIMITS_SET") continue;
    const e = e0;
    if (e.scope !== "client" || !e.key) continue;
    const l = cleanLimits(e.limits);
    if (l) CLIENT_SENSOR_LIMITS[e.key] = l;
    else delete CLIENT_SENSOR_LIMITS[e.key];
  }
}
function limitsOf(s) {
  let own;
  for (const e of s.events) {
    if (e.type !== "SENSOR_LIMITS_SET" || e.scope !== "shipment" || e.key !== s.id) continue;
    own = cleanLimits(e.limits);
  }
  if (own) return { limits: own, from: "shipment" };
  const c = CLIENT_SENSOR_LIMITS[s.plan.clientId];
  return c ? { limits: c, from: "client" } : null;
}
function readingsOf(s, now = Infinity) {
  const seen = /* @__PURE__ */ new Map();
  for (const e of s.events) {
    if (e.type !== "SENSOR_READINGS") continue;
    const c = e.readings;
    if (!c || !Array.isArray(c.t)) continue;
    for (let i = 0; i < c.t.length; i++) {
      const t = c.t[i];
      if (!Number.isFinite(t) || t > now) continue;
      const r = { t, deviceId: e.deviceId };
      for (const k of COLUMNS) {
        const v = c[k]?.[i];
        if (v != null && Number.isFinite(v)) r[k] = v;
      }
      seen.set(`${e.deviceId}|${t}`, r);
    }
  }
  return [...seen.values()].sort((a, b) => a.t - b.t || (a.deviceId < b.deviceId ? -1 : 1));
}
function legAt(s, t) {
  let seq = s.legs[0]?.seq ?? 1;
  for (const l of s.legs) {
    const first = l.milestones[0]?.act;
    if (first != null && first <= t) seq = l.seq;
  }
  return seq;
}
function journeyOf(s, now = Infinity) {
  const from = s.legs[0]?.milestones[0]?.act ?? s.legs.flatMap((l) => l.milestones).find((m) => m.act != null)?.act;
  if (from == null) return null;
  return { from, to: Math.min(now, s.actualDelivery ?? Infinity) };
}
function journeyReadings(s, now) {
  const j = journeyOf(s, now);
  if (!j) return [];
  const by = /* @__PURE__ */ new Map();
  for (const r of readingsOf(s, now)) {
    if (r.t < j.from || r.t > j.to) continue;
    let a = by.get(r.deviceId);
    if (!a) by.set(r.deviceId, a = []);
    a.push(r);
  }
  return [...by.values()];
}
function underWay(s, t) {
  const l = s.legs.find((x) => x.seq === legAt(s, t));
  if (!l) return false;
  const first = l.milestones[0]?.act;
  const last = l.milestones[l.milestones.length - 1]?.act;
  return first != null && first < t && (last == null || t < last);
}
function excursions(s, now = Infinity) {
  const lim = limitsOf(s)?.limits;
  if (!lim) return [];
  const out = [];
  for (const rs of journeyReadings(s, now)) scan(s, lim, rs, out);
  return out.sort((a, b) => a.from - b.from || (a.deviceId < b.deviceId ? -1 : 1));
}
function scan(s, lim, rs, out) {
  const grace2 = (lim.graceMin ?? DEFAULT_GRACE_MIN) * MIN;
  const band2 = (metric, val, lo, hi, label) => {
    if (lo == null && hi == null) return;
    const outside = (v) => lo != null && v < lo || hi != null && v > hi;
    const dist = (v) => lo != null && v < lo ? lo - v : hi != null && v > hi ? v - hi : 0;
    let run = [];
    const close = (back) => {
      if (!run.length) return;
      const from = run[0].t;
      const to = back?.t ?? run[run.length - 1].t;
      if (to - from >= grace2) {
        const worst = run.reduce((a, b) => dist(val(b)) > dist(val(a)) ? b : a);
        out.push({ metric, legSeq: legAt(s, from), from, to, ongoing: !back, peak: r1(val(worst)), limit: label, readings: run.length, deviceId: run[0].deviceId });
      }
      run = [];
    };
    for (const r of rs) {
      const v = val(r);
      if (v == null) continue;
      if (outside(v)) run.push(r);
      else close(r);
    }
    close(null);
  };
  band2("temp", (r) => r.tempC, lim.tempMinC, lim.tempMaxC, lim.tempMinC != null && lim.tempMaxC != null ? `${lim.tempMinC}\u2013${lim.tempMaxC} \xB0C` : lim.tempMaxC != null ? `at most ${lim.tempMaxC} \xB0C` : `at least ${lim.tempMinC} \xB0C`);
  band2("humidity", (r) => r.humidityPct, void 0, lim.humidityMaxPct, `at most ${lim.humidityMaxPct} %`);
  if (lim.shockMaxG != null) {
    for (const r of rs)
      if (r.shockG != null && r.shockG > lim.shockMaxG)
        out.push({ metric: "shock", legSeq: legAt(s, r.t), from: r.t, to: r.t, ongoing: false, peak: r1(r.shockG), limit: `at most ${lim.shockMaxG} g`, readings: 1, deviceId: r.deviceId });
  }
  if (lim.doorAlarm || lim.lightMaxLux != null) {
    let run = [];
    const opened = (r) => lim.doorAlarm && r.door === 1 || lim.lightMaxLux != null && r.lux != null && r.lux > lim.lightMaxLux;
    const known = (r) => lim.doorAlarm && r.door != null || lim.lightMaxLux != null && r.lux != null;
    const close = (back) => {
      if (!run.length) return;
      out.push({ metric: "door", legSeq: legAt(s, run[0].t), from: run[0].t, to: back?.t ?? run[run.length - 1].t, ongoing: !back, peak: run.length, limit: lim.doorAlarm ? "door closed in transit" : `light at most ${lim.lightMaxLux} lux`, readings: run.length, deviceId: run[0].deviceId });
      run = [];
    };
    for (const r of rs) {
      if (!known(r)) continue;
      if (opened(r) && underWay(s, r.t)) run.push(r);
      else close(r);
    }
    close(null);
  }
}
function describe(x) {
  if (x.metric === "shock") return `Shock of ${x.peak} g at ${fmtT(x.from)} (limit ${x.limit})`;
  if (x.metric === "door") return `Opened in transit at ${fmtT(x.from)}${x.to > x.from ? ` for ${fmtDur(x.to - x.from)}` : ""} (${x.readings} reading${x.readings === 1 ? "" : "s"})`;
  const what = x.metric === "temp" ? "Temperature" : "Humidity";
  return `${what} reached ${x.peak} ${UNIT[x.metric]} at ${fmtT(x.from)}, outside ${x.limit} for ${fmtDur(x.to - x.from)}${x.ongoing ? " and still outside" : ""} (${x.readings} readings)`;
}
function sensorHits(s, metric, now) {
  const xs = excursions(s, now).filter((x) => x.metric === metric);
  if (!xs.length) return [];
  const lim = limitsOf(s).limits;
  const grace2 = metric === "temp" || metric === "humidity" ? (lim.graceMin ?? DEFAULT_GRACE_MIN) * MIN : 0;
  const byLeg = /* @__PURE__ */ new Map();
  for (const x of xs) byLeg.set(x.legSeq, [...byLeg.get(x.legSeq) ?? [], x]);
  const hits = [];
  for (const [legSeq, list] of byLeg) {
    const longest = Math.max(...list.map((x) => x.to - x.from));
    const dev = metric === "temp" ? Math.max(...list.map((x) => Math.max((lim.tempMinC ?? x.peak) - x.peak, x.peak - (lim.tempMaxC ?? x.peak)))) : 0;
    const severity = metric === "humidity" ? "medium" : metric === "temp" && (longest >= 2 * H2 || dev >= 5) ? "critical" : "high";
    const first = list[0];
    const title = metric === "temp" ? `Temperature outside ${first.limit} on leg ${legSeq}` : metric === "humidity" ? `Humidity above ${lim.humidityMaxPct} % on leg ${legSeq}` : metric === "shock" ? `Shock over ${lim.shockMaxG} g on leg ${legSeq}` : `Opened in transit on leg ${legSeq}`;
    const more = list.length > 3 ? ` And ${list.length - 3} more.` : "";
    hits.push({ legSeq, openedAt: first.from + grace2, severity, title, detail: `${list.slice(0, 3).map(describe).join(". ")}.${more} Readings from device ${first.deviceId}.` });
  }
  return hits;
}
var MIN, H2, SENSOR_RULE, SENSOR_RULE_NAME, COLUMNS, DEFAULT_GRACE_MIN, CLIENT_SENSOR_LIMITS, num, UNIT, r1, fmtDur, fmtT;
var init_sensors = __esm({
  "src/kernel/sensors.ts"() {
    init_ids();
    MIN = 6e4;
    H2 = 36e5;
    SENSOR_RULE = { temp: "SENSOR_TEMP", humidity: "SENSOR_HUMIDITY", shock: "SENSOR_SHOCK", door: "SENSOR_DOOR" };
    SENSOR_RULE_NAME = {
      temp: "Temperature outside its limits",
      humidity: "Humidity above its limit",
      shock: "Shock above its limit",
      door: "Opened in transit"
    };
    COLUMNS = ["tempC", "humidityPct", "shockG", "lux", "door", "lat", "lon"];
    DEFAULT_GRACE_MIN = 15;
    CLIENT_SENSOR_LIMITS = {};
    num = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
    UNIT = { temp: "\xB0C", humidity: "%", shock: "g", door: "" };
    r1 = (v) => Math.round(v * 10) / 10;
    fmtDur = (ms) => ms >= 2 * H2 ? `${r1(ms / H2)} h` : `${Math.max(1, Math.round(ms / MIN))} min`;
    fmtT = (t) => new Date(t).toUTCString().slice(5, 22) + " UTC";
  }
});

// src/kernel/sla.ts
function legSla(l) {
  const o = LANE_SLA[laneSlaKey(l.mode, l.from, l.to)];
  return o ? { ...MODE_SLA[l.mode], ...o } : MODE_SLA[l.mode];
}
function shipLaneOverride(s) {
  const m = mainMode(s.modes ?? []);
  const l = s.legs?.find((x) => x.mode === m);
  return l ? LANE_SLA[laneSlaKey(l.mode, l.from, l.to)] : void 0;
}
function cleanClocks(terms) {
  const out = {};
  for (const key of ["ackH", "resolveH"]) {
    for (const severity of SEVERITIES) {
      const h = terms?.[key]?.[severity];
      if (typeof h === "number" && h >= 0.01 && okH(h)) (out[key] ??= {})[severity] = h;
    }
  }
  return out;
}
function clientLateH(s) {
  const c = s.plan && CLIENT_SLA[s.plan.clientId];
  return c?.late?.[mainMode(s.modes ?? [])];
}
function cleanMode(v) {
  const out = {};
  for (const k of ["etaDriftH", "milestoneGraceH", "silenceH", "customsH"]) if (okH(v[k])) out[k] = v[k];
  return out;
}
function cleanProfile(v) {
  const out = {};
  for (const k of ["ackH", "resolveH"]) {
    const r = v[k];
    if (r && ["critical", "high", "medium", "low"].every((s) => okH(r[s]))) out[k] = { ...r };
  }
  if (okH(v.podH)) out.podH = v.podH;
  return out;
}
function applySla(events) {
  for (const m of Object.keys(DEFAULT_MODE)) MODE_SLA[m] = clone(DEFAULT_MODE[m]);
  for (const k of Object.keys(CLIENT_PROFILES)) if (!DEFAULT_PROFILES[k]) delete CLIENT_PROFILES[k];
  for (const k of Object.keys(DEFAULT_PROFILES)) CLIENT_PROFILES[k] = clone(DEFAULT_PROFILES[k]);
  for (const k of Object.keys(LANE_SLA)) delete LANE_SLA[k];
  for (const k of Object.keys(CLIENT_SLA)) delete CLIENT_SLA[k];
  applySensorLimits(events);
  const log = [];
  for (const e0 of events) {
    if (e0.type === "CLIENT_CONTRACT_SET") {
      const c = e0;
      if (!c.clientId) continue;
      delete CLIENT_SLA[c.clientId];
      const late = {};
      for (const m of Object.keys(DEFAULT_MODE)) if (okH(c.terms?.late?.[m])) late[m] = c.terms.late[m];
      const podH = okH(c.terms?.podH) ? c.terms.podH : void 0;
      const clocks = cleanClocks(c.terms);
      if (Object.keys(clocks).length || Object.keys(late).length || podH != null) CLIENT_SLA[c.clientId] = { ...clocks, ...Object.keys(late).length ? { late } : {}, ...podH != null ? { podH } : {} };
      continue;
    }
    if (e0.type !== "SLA_SET") continue;
    const e = e0;
    if (e.scope === "mode" && DEFAULT_MODE[e.key]) MODE_SLA[e.key] = e.values ? { ...MODE_SLA[e.key], ...cleanMode(e.values) } : clone(DEFAULT_MODE[e.key]);
    else if (e.scope === "lane" && /^(ocean|air|road|warehouse)\|[^|]+\|[^|]+$/.test(e.key)) {
      const v = e.values ? cleanMode(e.values) : null;
      if (v && Object.keys(v).length) LANE_SLA[e.key] = { ...LANE_SLA[e.key] ?? {}, ...v };
      else delete LANE_SLA[e.key];
    } else if (e.scope === "tier" && DEFAULT_PROFILES[e.key]) CLIENT_PROFILES[e.key] = e.values ? { ...CLIENT_PROFILES[e.key], ...cleanProfile(e.values) } : clone(DEFAULT_PROFILES[e.key]);
    else continue;
    log.push({ scope: e.scope, key: e.key, at: e.recordedAt, actor: e.actor, reset: !e.values });
  }
  return log;
}
var MODE_SLA, LANE_SLA, laneSlaKey, mainMode, SEVERITIES, CLIENT_SLA, podHours, CLIENT_PROFILES, clone, DEFAULT_MODE, DEFAULT_PROFILES, MAX_H, okH;
var init_sla = __esm({
  "src/kernel/sla.ts"() {
    init_sensors();
    MODE_SLA = {
      ocean: { etaDriftH: 24, milestoneGraceH: 12, customsH: 48 },
      air: { etaDriftH: 6, milestoneGraceH: 3, customsH: 24 },
      road: { etaDriftH: 4, milestoneGraceH: 2, silenceH: 6 },
      warehouse: { etaDriftH: 24, milestoneGraceH: 24 }
    };
    LANE_SLA = {};
    laneSlaKey = (mode, from, to) => `${mode}|${from}|${to}`;
    mainMode = (modes) => modes.includes("ocean") ? "ocean" : modes.includes("air") ? "air" : modes.includes("road") ? "road" : "warehouse";
    SEVERITIES = ["critical", "high", "medium", "low"];
    CLIENT_SLA = {};
    podHours = (clientId, tier) => CLIENT_SLA[clientId]?.podH ?? (CLIENT_PROFILES[tier] ?? CLIENT_PROFILES.standard).podH;
    CLIENT_PROFILES = {
      standard: {
        ackH: { critical: 1, high: 2, medium: 4, low: 8 },
        resolveH: { critical: 12, high: 24, medium: 48, low: 72 },
        podH: 24
      },
      premium: {
        ackH: { critical: 0.5, high: 1, medium: 2, low: 4 },
        resolveH: { critical: 6, high: 12, medium: 24, low: 48 },
        podH: 12
      }
    };
    clone = (x) => JSON.parse(JSON.stringify(x));
    DEFAULT_MODE = clone(MODE_SLA);
    DEFAULT_PROFILES = clone(CLIENT_PROFILES);
    MAX_H = 24 * 90;
    okH = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= MAX_H;
  }
});

// src/kernel/config.ts
var DEFAULT_CONFIG, BOUNDS, ACTIVE, active;
var init_config = __esm({
  "src/kernel/config.ts"() {
    init_sla();
    DEFAULT_CONFIG = {
      eta: { version: 0, laneDelayH: {} },
      rules: { version: 0, etaDriftH: { ocean: MODE_SLA.ocean.etaDriftH, air: MODE_SLA.air.etaDriftH, road: MODE_SLA.road.etaDriftH, warehouse: MODE_SLA.warehouse.etaDriftH } },
      aliases: { version: 0, status: {}, location: {} },
      weights: { version: 0, cost: 0.5, onTime: 0.3, accept: 0.2 }
    };
    BOUNDS = {
      etaDelayMaxH: 7 * 24,
      ruleMultMin: 0.5,
      ruleMultMax: 3,
      weightMin: 0.1
    };
    ACTIVE = structuredClone(DEFAULT_CONFIG);
    active = () => ACTIVE;
  }
});

// src/kernel/practiceshipper.ts
var PRACTICE_COMPANY, PRACTICE_PLANTS, PRACTICE_PLANT_IDS, PRACTICE_SKUS, PLANT_SET, practiceShipperNote;
var init_practiceshipper = __esm({
  "src/kernel/practiceshipper.ts"() {
    init_ids();
    PRACTICE_COMPANY = { name: "Halden Pumps and Motors", short: "Halden", refPrefix: "HAL" };
    PRACTICE_PLANTS = [
      { id: "BU-PNQ", name: "Halden Pune plant", short: "Pune plant", sla: "standard" },
      { id: "BU-CHN", name: "Halden Sriperumbudur plant", short: "Sriperumbudur plant", sla: "standard" },
      { id: "BU-MSR", name: "Halden Manesar plant", short: "Manesar plant", sla: "standard" }
    ];
    PRACTICE_PLANT_IDS = PRACTICE_PLANTS.map((p) => p.id);
    PRACTICE_SKUS = {
      "BU-PNQ": [["HAL-CP-15", "Centrifugal pump 15 kW"], ["HAL-CP-30", "Centrifugal pump 30 kW"], ["HAL-SP-KIT", "Pump spares kit"]],
      "BU-CHN": [["HAL-MT-11", "Induction motor 11 kW"], ["HAL-MT-22", "Induction motor 22 kW"], ["HAL-VFD-22", "Variable speed drive 22 kW"]],
      "BU-MSR": [["HAL-SUB-5", "Submersible pump 5 kW"], ["HAL-SUB-7", "Submersible pump 7.5 kW"], ["HAL-PNL-01", "Pump control panel"]]
    };
    PLANT_SET = new Set(PRACTICE_PLANT_IDS);
    practiceShipperNote = `Practising as a shipper on simulated data: ${PRACTICE_COMPANY.name} (fictional), with its ${PRACTICE_PLANTS.map((p) => p.short).join(", ").replace(/, ([^,]*)$/, " and $1")} as business units and its own carriers. Shipments and sample orders made now are theirs; any made while practising as a 4PL are hidden here and come back when you practise as a 4PL again. 4PL screens such as client billing, margin, quotes and client updates are hidden.`;
  }
});

// src/kernel/ref.ts
function refill(list, map, builtin, listBuiltin, custom) {
  list.length = 0;
  for (const k of Object.keys(map)) delete map[k];
  for (const b of builtin) {
    map[b.id] = b;
    if (typeof listBuiltin === "function" ? listBuiltin(b) : listBuiltin) list.push(b);
  }
  for (const c of custom) {
    const { removed, ...rest } = c;
    const v = rest;
    map[v.id] = v;
    const i = list.findIndex((x) => x.id === v.id);
    if (i >= 0) list.splice(i, 1);
    if (!removed) list.push(v);
  }
}
function canonicalRef(kind, id) {
  let cur = id;
  const seen = /* @__PURE__ */ new Set([cur]);
  for (; ; ) {
    const next = ALIASES[kind].get(cur);
    if (!next || seen.has(next)) return cur;
    cur = next;
    seen.add(cur);
  }
}
function applyReference(custom, sampleClients) {
  refill(LOCATIONS, LOC, BUILTIN.locations, true, custom.locations);
  refill(PARTIES, PARTY, BUILTIN.parties, true, custom.parties);
  const plants = new Set(PRACTICE_PLANTS.map((p) => p.id));
  refill(CLIENTS, CLIENT, [...BUILTIN.clients, ...PRACTICE_PLANTS], (c) => sampleClients === "shipper" ? plants.has(c.id) : !!sampleClients && !plants.has(c.id), custom.clients);
  for (const m of Object.values(ALIASES)) m.clear();
  const lists = { party: [PARTIES, PARTY], client: [CLIENTS, CLIENT], location: [LOCATIONS, LOC] };
  for (const merge of custom.merges ?? []) ALIASES[merge.kind].set(merge.fromId, merge.toId);
  for (const merge of custom.merges ?? []) {
    const [list, map] = lists[merge.kind];
    const canonical = map[canonicalRef(merge.kind, merge.fromId)];
    const i = list.findIndex((x) => x.id === merge.fromId);
    if (i >= 0) list.splice(i, 1);
    if (canonical) map[merge.fromId] = canonical;
  }
  for (const r of custom.retired ?? []) {
    const [list] = lists[r.kind];
    const i = list.findIndex((x) => x.id === r.id);
    if (i >= 0) list.splice(i, 1);
  }
}
var LOCATIONS, LOC, PARTIES, PARTY, CLIENTS, CLIENT, MILESTONE_LABEL, STD_CODE, MODE_LABEL, BUILTIN, ALIASES, SAMPLE_SKUS;
var init_ref = __esm({
  "src/kernel/ref.ts"() {
    init_practiceshipper();
    LOCATIONS = [
      { id: "INNSA", name: "Nhava Sheva (JNPT)", code: "INNSA", kind: "port", country: "IN", lat: 18.95, lon: 72.95, tz: "Asia/Kolkata" },
      { id: "INMUN", name: "Mundra", code: "INMUN", kind: "port", country: "IN", lat: 22.74, lon: 69.7, tz: "Asia/Kolkata" },
      { id: "INMAA", name: "Chennai port", code: "INMAA", kind: "port", country: "IN", lat: 13.1, lon: 80.3, tz: "Asia/Kolkata" },
      { id: "CNSHA", name: "Shanghai", code: "CNSHA", kind: "port", country: "CN", lat: 31.23, lon: 121.47, tz: "Asia/Shanghai" },
      { id: "SGSIN", name: "Singapore", code: "SGSIN", kind: "port", country: "SG", lat: 1.26, lon: 103.84, tz: "Asia/Singapore" },
      { id: "AEJEA", name: "Jebel Ali", code: "AEJEA", kind: "port", country: "AE", lat: 25.01, lon: 55.06, tz: "Asia/Dubai" },
      { id: "NLRTM", name: "Rotterdam", code: "NLRTM", kind: "port", country: "NL", lat: 51.95, lon: 4.14, tz: "Europe/Amsterdam" },
      { id: "DEHAM", name: "Hamburg", code: "DEHAM", kind: "port", country: "DE", lat: 53.54, lon: 9.97, tz: "Europe/Berlin" },
      { id: "BOM", name: "Mumbai airport", code: "BOM", kind: "airport", country: "IN", lat: 19.09, lon: 72.87, tz: "Asia/Kolkata" },
      { id: "DEL", name: "Delhi airport", code: "DEL", kind: "airport", country: "IN", lat: 28.56, lon: 77.1, tz: "Asia/Kolkata" },
      { id: "MAA", name: "Chennai airport", code: "MAA", kind: "airport", country: "IN", lat: 12.99, lon: 80.17, tz: "Asia/Kolkata" },
      { id: "FRA", name: "Frankfurt airport", code: "FRA", kind: "airport", country: "DE", lat: 50.03, lon: 8.56, tz: "Europe/Berlin" },
      { id: "DXB", name: "Dubai airport", code: "DXB", kind: "airport", country: "AE", lat: 25.25, lon: 55.36, tz: "Asia/Dubai" },
      { id: "JFK", name: "New York JFK", code: "JFK", kind: "airport", country: "US", lat: 40.64, lon: -73.78, tz: "America/New_York" },
      { id: "BHW", name: "Bhiwandi DC", code: "IN-BHW-01", kind: "dc", country: "IN", lat: 19.3, lon: 73.06, tz: "Asia/Kolkata" },
      { id: "GGN", name: "Gurugram DC", code: "IN-GGN-01", kind: "dc", country: "IN", lat: 28.46, lon: 77.03, tz: "Asia/Kolkata" },
      { id: "BLR", name: "Bengaluru DC", code: "IN-BLR-02", kind: "dc", country: "IN", lat: 13.03, lon: 77.6, tz: "Asia/Kolkata" },
      { id: "PNQ", name: "Pune plant", code: "IN-PNQ-P1", kind: "plant", country: "IN", lat: 18.62, lon: 73.8, tz: "Asia/Kolkata" },
      { id: "CHN", name: "Sriperumbudur plant", code: "IN-CHN-P2", kind: "plant", country: "IN", lat: 12.97, lon: 79.95, tz: "Asia/Kolkata" },
      { id: "DUS", name: "Duisburg consignee", code: "DE-DUS-C1", kind: "customer", country: "DE", lat: 51.43, lon: 6.76, tz: "Europe/Berlin" },
      { id: "NWK", name: "Newark consignee", code: "US-NWK-C1", kind: "customer", country: "US", lat: 40.73, lon: -74.17, tz: "America/New_York" }
    ];
    LOC = Object.fromEntries(LOCATIONS.map((l) => [l.id, l]));
    PARTIES = [
      { id: "MAEU", name: "Maersk", kind: "ocean", code: "MAEU", feed: "DCSA T&T 2.2" },
      { id: "HLCU", name: "Hapag-Lloyd", kind: "ocean", code: "HLCU", feed: "DCSA T&T 2.2" },
      { id: "CMDU", name: "CMA CGM", kind: "ocean", code: "CMDU", feed: "DCSA T&T 2.2" },
      { id: "ONEY", name: "Ocean Network Express", kind: "ocean", code: "ONEY", feed: "DCSA T&T 2.2" },
      { id: "EK", name: "Emirates SkyCargo", kind: "air", code: "176", feed: "IATA Cargo-IMP FSU" },
      { id: "LH", name: "Lufthansa Cargo", kind: "air", code: "020", feed: "IATA Cargo-IMP FSU" },
      { id: "AI", name: "Air India Cargo", kind: "air", code: "098", feed: "IATA Cargo-IMP FSU" },
      { id: "DLV", name: "Delhivery", kind: "road", code: "DLV", feed: "CSV status export" },
      { id: "TCI", name: "TCI Freight", kind: "road", code: "TCI", feed: "Email status" },
      { id: "VRL", name: "VRL Logistics", kind: "road", code: "VRL", feed: "Email status" },
      { id: "EUR", name: "Rhine Haulage GmbH", kind: "road", code: "RHG", feed: "CSV status export" },
      { id: "USR", name: "Liberty Drayage", kind: "road", code: "LBD", feed: "Email status" },
      { id: "W3PL", name: "Bhiwandi 3PL (contract)", kind: "warehouse", code: "W3PL", feed: "WMS CSV" }
    ];
    PARTY = Object.fromEntries(PARTIES.map((p) => [p.id, p]));
    CLIENTS = [
      { id: "KES", name: "Kestrel Home Appliances", short: "Kestrel", sla: "standard" },
      { id: "AUR", name: "Aurum Pharma", short: "Aurum", sla: "premium" },
      { id: "NWA", name: "Northwind Apparel", short: "Northwind", sla: "standard" },
      { id: "VEL", name: "Velo Auto Parts", short: "Velo", sla: "standard" }
    ];
    CLIENT = Object.fromEntries(CLIENTS.map((c) => [c.id, c]));
    MILESTONE_LABEL = {
      BOOKED: "Booked",
      PICKED_UP: "Picked up",
      RECEIVED: "Received at origin",
      LOADED: "Loaded",
      DEPARTED: "Departed",
      ARRIVED: "Arrived",
      DISCHARGED: "Discharged",
      CUSTOMS_CLEARED: "Customs cleared",
      AVAILABLE: "Available",
      DELIVERED: "Delivered",
      WH_IN: "Warehouse in",
      WH_OUT: "Warehouse out"
    };
    STD_CODE = {
      ocean: {
        RECEIVED: "DCSA EQ GTIN",
        LOADED: "DCSA EQ LOAD",
        DEPARTED: "DCSA TR DEPA",
        ARRIVED: "DCSA TR ARRI",
        DISCHARGED: "DCSA EQ DISC",
        CUSTOMS_CLEARED: "DCSA SH (customs)",
        AVAILABLE: "DCSA EQ GTOT"
      },
      air: {
        RECEIVED: "IATA RCS",
        LOADED: "IATA MAN",
        DEPARTED: "IATA DEP",
        ARRIVED: "IATA ARR",
        DISCHARGED: "IATA RCF",
        AVAILABLE: "IATA NFD",
        DELIVERED: "IATA DLV"
      }
    };
    MODE_LABEL = {
      ocean: "Ocean",
      air: "Air",
      road: "Road",
      warehouse: "Warehouse"
    };
    BUILTIN = { locations: [...LOCATIONS], parties: [...PARTIES], clients: [...CLIENTS] };
    ALIASES = { party: /* @__PURE__ */ new Map(), client: /* @__PURE__ */ new Map(), location: /* @__PURE__ */ new Map() };
    SAMPLE_SKUS = {
      KES: [["KES-RF-340", "Refrigerator 340 L"], ["KES-WM-7", "Washing machine 7 kg"], ["KES-AC-15", "Split AC 1.5 t"], ["KES-MW-25", "Microwave 25 L"]],
      AUR: [["AUR-API-22", "API drums (cold chain)"], ["AUR-TAB-500", "Tablets, blister packs"], ["AUR-INJ-10", "Injectables, vials"]],
      NWA: [["NWA-DNM-32", "Denim jeans, cartons"], ["NWA-TEE-M", "Cotton tees, cartons"], ["NWA-JKT-L", "Jackets, hanging garments"]],
      VEL: [["VEL-BRK-01", "Brake assemblies"], ["VEL-ALT-12", "Alternators"], ["VEL-CLU-06", "Clutch kits"]],
      ...PRACTICE_SKUS
      // the practice shipper's plants (#494)
    };
  }
});

// src/kernel/roadkm.gen.ts
var ROAD_KM;
var init_roadkm_gen = __esm({
  "src/kernel/roadkm.gen.ts"() {
    ROAD_KM = {
      "AEJEA|DXB": 48.6,
      "BHW|BLR": 991.3,
      "BHW|BOM": 40.2,
      "BHW|CHN": 1228.4,
      "BHW|DEL": 1279.5,
      "BHW|GGN": 1264.1,
      "BHW|INMAA": 1240.3,
      "BHW|INMUN": 848.6,
      "BHW|INNSA": 61.7,
      "BHW|MAA": 1256.4,
      "BHW|PNQ": 139,
      "BLR|BOM": 986.7,
      "BLR|CHN": 291.9,
      "BLR|DEL": 2039,
      "BLR|GGN": 2023.6,
      "BLR|INMAA": 353.8,
      "BLR|INMUN": 1798.5,
      "BLR|INNSA": 974,
      "BLR|MAA": 320.8,
      "BLR|PNQ": 862,
      "BOM|CHN": 1223.8,
      "BOM|DEL": 1323.7,
      "BOM|GGN": 1308.4,
      "BOM|INMAA": 1235.6,
      "BOM|INMUN": 865.6,
      "BOM|INNSA": 49.1,
      "BOM|MAA": 1251.8,
      "BOM|PNQ": 134.3,
      "CHN|DEL": 2172,
      "CHN|GGN": 2156.6,
      "CHN|INMAA": 47.9,
      "CHN|INMUN": 2031.9,
      "CHN|INNSA": 1211.1,
      "CHN|MAA": 38.2,
      "CHN|PNQ": 1096.4,
      "DEHAM|DUS": 377.1,
      "DEHAM|FRA": 496.7,
      "DEHAM|NLRTM": 530.1,
      "DEL|GGN": 19.1,
      "DEL|INMAA": 2153.8,
      "DEL|INMUN": 1131.9,
      "DEL|INNSA": 1343.7,
      "DEL|MAA": 2172.1,
      "DEL|PNQ": 1330.2,
      "DUS|FRA": 237.3,
      "DUS|NLRTM": 228,
      "FRA|NLRTM": 463.6,
      "GGN|INMAA": 2138.4,
      "GGN|INMUN": 1113.8,
      "GGN|INNSA": 1328.3,
      "GGN|MAA": 2156.7,
      "GGN|PNQ": 1314.8,
      "INMAA|INMUN": 2043.7,
      "INMAA|INNSA": 1222.9,
      "INMAA|MAA": 25.6,
      "INMAA|PNQ": 1108.2,
      "INMUN|INNSA": 908.4,
      "INMUN|MAA": 2059.9,
      "INMUN|PNQ": 981.7,
      "INNSA|MAA": 1239.1,
      "INNSA|PNQ": 121.6,
      "JFK|NWK": 45,
      "MAA|PNQ": 1124.4
    };
  }
});

// src/kernel/samplelanes.ts
var km, roadH, PROFILES;
var init_samplelanes = __esm({
  "src/kernel/samplelanes.ts"() {
    init_roadkm_gen();
    init_ref();
    km = (a, b) => {
      if (a === b) return 0;
      const routed = ROAD_KM[a < b ? `${a}|${b}` : `${b}|${a}`];
      if (routed != null) return routed;
      const A = LOC[a], B = LOC[b];
      const r = Math.PI / 180;
      const x = Math.sin((B.lat - A.lat) * r / 2) ** 2 + Math.cos(A.lat * r) * Math.cos(B.lat * r) * Math.sin((B.lon - A.lon) * r / 2) ** 2;
      return 6371 * 2 * Math.asin(Math.sqrt(x)) * 1.3;
    };
    roadH = (a, b) => Math.max(5, km(a, b) / 420 * 24);
    PROFILES = [
      { id: "IMP_OCEAN_CN", label: "Import ocean CN\u2192IN", weight: 16, shippers: ["KES", "VEL"], legs: [
        { mode: "ocean", from: "CNSHA", to: "INNSA", transitH: 15 * 24, customs: true },
        { mode: "road", from: "INNSA", to: "BHW", transitH: roadH("INNSA", "BHW") }
      ] },
      { id: "EXP_OCEAN_EU", label: "Export ocean IN\u2192EU", weight: 14, shippers: ["VEL", "NWA", "KES"], legs: [
        { mode: "road", from: "PNQ", to: "INNSA", transitH: roadH("PNQ", "INNSA") },
        { mode: "ocean", from: "INNSA", to: "NLRTM", transitH: 24 * 24, customs: true },
        { mode: "road", from: "NLRTM", to: "DUS", transitH: 7 }
      ] },
      { id: "EXP_AIR_EU", label: "Export air IN\u2192EU", weight: 10, shippers: ["AUR", "NWA"], legs: [
        { mode: "road", from: "CHN", to: "MAA", transitH: 5 },
        { mode: "air", from: "MAA", to: "FRA", transitH: 30, customs: true },
        { mode: "road", from: "FRA", to: "DUS", transitH: 6 }
      ] },
      { id: "EXP_AIR_US", label: "Export air IN\u2192US", weight: 8, shippers: ["AUR"], legs: [
        { mode: "road", from: "PNQ", to: "BOM", transitH: 6 },
        { mode: "air", from: "BOM", to: "JFK", transitH: 40, customs: true },
        { mode: "road", from: "JFK", to: "NWK", transitH: 5 }
      ] },
      { id: "IMP_OCEAN_AE", label: "Import ocean AE\u2192IN", weight: 8, shippers: ["KES", "VEL"], legs: [
        { mode: "ocean", from: "AEJEA", to: "INMUN", transitH: 5 * 24, customs: true },
        { mode: "road", from: "INMUN", to: "GGN", transitH: roadH("INMUN", "GGN") }
      ] },
      { id: "IMP_OCEAN_SG", label: "Import ocean SG\u2192IN", weight: 8, shippers: ["KES", "NWA"], legs: [
        { mode: "ocean", from: "SGSIN", to: "INMAA", transitH: 6 * 24, customs: true },
        { mode: "road", from: "INMAA", to: "BLR", transitH: roadH("INMAA", "BLR") }
      ] },
      { id: "DOM_FTL_N", label: "Domestic FTL west\u2192north", weight: 14, shippers: ["KES", "NWA", "VEL"], legs: [
        { mode: "road", from: "BHW", to: "GGN", transitH: roadH("BHW", "GGN") }
      ] },
      { id: "DOM_FTL_S", label: "Domestic FTL south", weight: 10, shippers: ["KES", "VEL", "AUR"], legs: [
        { mode: "road", from: "CHN", to: "BLR", transitH: roadH("CHN", "BLR") }
      ] },
      { id: "DC_FLOW", label: "DC stock \u2192 north DC", weight: 8, shippers: ["NWA", "KES"], legs: [
        { mode: "warehouse", from: "BHW", to: "BHW", transitH: 0, dwellH: 4 * 24 },
        { mode: "road", from: "BHW", to: "GGN", transitH: roadH("BHW", "GGN") }
      ] }
    ];
  }
});

// src/kernel/lanes.ts
function legMilestones(t, start, isLast) {
  const ms = [];
  const add = (code, at, loc) => ms.push({ code, plannedAt: Math.round(at), locationId: loc });
  if (t.mode === "ocean") {
    const dep = start + 48 * H;
    add("RECEIVED", start, t.from);
    add("LOADED", dep - 8 * H, t.from);
    add("DEPARTED", dep, t.from);
    const arr = dep + t.transitH * H;
    add("ARRIVED", arr, t.to);
    add("DISCHARGED", arr + 14 * H, t.to);
    let end = arr + 14 * H;
    if (t.customs) {
      add("CUSTOMS_CLEARED", end + 36 * H, t.to);
      end += 36 * H;
    }
    add("AVAILABLE", end + 8 * H, t.to);
    return { ms, end: end + 8 * H };
  }
  if (t.mode === "air") {
    const dep = start + 10 * H;
    add("RECEIVED", start, t.from);
    add("DEPARTED", dep, t.from);
    const arr = dep + t.transitH * H;
    add("ARRIVED", arr, t.to);
    let end = arr;
    if (t.customs) {
      add("CUSTOMS_CLEARED", arr + 14 * H, t.to);
      end = arr + 14 * H;
    }
    add("AVAILABLE", end + 4 * H, t.to);
    return { ms, end: end + 4 * H };
  }
  if (t.mode === "warehouse") {
    add("WH_IN", start, t.from);
    add("WH_OUT", start + (t.dwellH ?? 72) * H, t.from);
    return { ms, end: start + (t.dwellH ?? 72) * H };
  }
  add("PICKED_UP", start, t.from);
  add(isLast ? "DELIVERED" : "ARRIVED", start + t.transitH * H, t.to);
  return { ms, end: start + t.transitH * H };
}
function applyLanes(team, sandbox) {
  LANES.length = 0;
  for (const k of Object.keys(LANE)) delete LANE[k];
  for (const l of SAMPLE) {
    LANE[l.id] = l;
    if (sandbox) LANES.push(l);
  }
  teamIds = /* @__PURE__ */ new Set();
  for (const t of team) {
    const { removed, ...lane } = t;
    LANE[lane.id] = lane;
    const i = LANES.findIndex((x) => x.id === lane.id);
    if (i >= 0) LANES.splice(i, 1);
    if (!removed) {
      LANES.push(lane);
      teamIds.add(lane.id);
    }
  }
}
function laneLegTemplates(id) {
  return (LANE[id]?.legs ?? []).map((l, i) => ({ seq: i + 1, mode: l.mode, from: l.from, to: l.to, transitH: l.transitH }));
}
function laneDuration(id) {
  const lane = LANE[id];
  if (!lane) return 0;
  let t = 0;
  lane.legs.forEach((l, i) => {
    const { end } = legMilestones(l, t, i === lane.legs.length - 1);
    t = end + 12 * H;
  });
  return t - 12 * H;
}
var SAMPLE, LANES, LANE, teamIds;
var init_lanes = __esm({
  "src/kernel/lanes.ts"() {
    init_ref();
    init_ids();
    init_samplelanes();
    SAMPLE = PROFILES;
    LANES = [...SAMPLE];
    LANE = Object.fromEntries(SAMPLE.map((l) => [l.id, l]));
    teamIds = /* @__PURE__ */ new Set();
  }
});

// src/kernel/carbonfactors.ts
function factorLabel(r) {
  const selectors = [r.vehicle, r.loadPct && r.loadPct + "% load", r.trade, r.vesselTeu && r.vesselTeu + " TEU", r.equipment, r.aircraft].filter(Boolean);
  return [r.partyId || "GLEC", "v" + r.version, r.month, selectors.join(", ") || r.mode + " average", r.source].join(" \xB7 ");
}
function matchFactor(mode, partyId, trade, d) {
  let selected;
  let score = -1;
  let distance = Infinity;
  for (const r of rows) {
    if (r.mode !== mode || r.partyId && partyId !== r.partyId) continue;
    if (r.vehicle && norm(r.vehicle) !== norm(d.vehicleClass ?? d.truckType ?? d.truckSize ?? d.equipment)) continue;
    if (r.equipment && norm(r.equipment) !== norm(d.equipment)) continue;
    if (r.trade && norm(r.trade) !== norm(trade)) continue;
    if (r.aircraft && norm(r.aircraft) !== norm(d.aircraftType ?? d.cargoType)) continue;
    const target = r.loadPct ?? r.vesselTeu;
    const observed = mode === "road" ? d.loadFactorPct : d.vesselTeu;
    const n = typeof observed === "boolean" ? NaN : Number(observed);
    if (target && (!positive(n) || mode === "road" && n > 100)) continue;
    const rank = (r.partyId ? 10 : 0) + [r.vehicle, r.trade, r.equipment, r.aircraft, target].filter(Boolean).length;
    const diff = target ? Math.abs(target - n) : 0;
    if (rank > score || rank === score && diff <= distance) {
      selected = r;
      score = rank;
      distance = diff;
    }
  }
  return selected;
}
var norm, positive, rows;
var init_carbonfactors = __esm({
  "src/kernel/carbonfactors.ts"() {
    norm = (s) => typeof s === "string" ? s.trim().toUpperCase() : "";
    positive = (n) => Number.isFinite(n) && n > 0;
    rows = [];
  }
});

// src/assets/seakm.ts
var SEA_PORTS, SEA_KM, SEA_CAPE_KM;
var init_seakm = __esm({
  "src/assets/seakm.ts"() {
    SEA_PORTS = [["AEJEA", 25.01, 55.06], ["AUMEL", -37.8333, 144.9667], ["AUSYD", -33.8667, 151.2], ["BDCGP", 22.3167, 91.8167], ["BEANR", 51.2167, 4.4], ["BRSSZ", -23.95, -46.3], ["CNNGB", 29.93, 121.85], ["CNQIN", 36.0333, 120.2667], ["CNSHA", 31.23, 121.47], ["CNYTN", 22.5833, 114.2667], ["DEHAM", 53.54, 9.97], ["EGPSD", 31.2667, 32.3], ["ESALG", 36.1333, -5.4333], ["ESVLC", 39.45, -0.3167], ["FRLEH", 49.4833, 0.1167], ["GBFXT", 51.95, 1.3167], ["GRPIR", 37.9333, 23.65], ["HKHKG", 22.2667, 114.2], ["IDJKT", -6.1, 106.8833], ["INCCU", 22.55, 88.3333], ["INCOK", 9.97, 76.26], ["INHZA", 21.0833, 72.6333], ["INKDL", 23, 70.22], ["INKTP", 13.3, 80.34], ["INMAA", 13.1, 80.3], ["INMUN", 22.74, 69.7], ["INNSA", 18.95, 72.95], ["INPAV", 20.9167, 71.5167], ["INTUT", 8.8, 78.1667], ["INVTZ", 17.69, 83.29], ["ITGOA", 44.398, 8.922], ["JPYOK", 35.45, 139.5833], ["KEMBA", -4.0667, 39.6667], ["KRPUS", 35.1, 129.0333], ["LKCMB", 6.95, 79.85], ["MYPKG", 3, 101.4], ["MYTPP", 1.35, 103.55], ["NLRTM", 51.95, 4.14], ["OMSLL", 16.9511, 54.0292], ["OMSOH", 24.5167, 56.6333], ["PKKHI", 24.7833, 66.9833], ["QAHMD", 25, 51.62], ["SAJED", 21.4833, 39.1833], ["SGSIN", 1.26, 103.84], ["THLCH", 13.0833, 100.8833], ["TWKHH", 22.6167, 120.25], ["TZDAR", -6.8167, 39.3], ["USLAX", 33.75, -118.25], ["USNYC", 40.7, -74.0167], ["USSAV", 32.0833, -81.0833], ["VNSGN", 10.7667, 106.7167], ["ZADUR", -29.8667, 31.0667]];
    SEA_KM = [12174, 13012, 5936, 11550, 15208, 10521, 11012, 10528, 9227, 12040, 5455, 9003, 8542, 11212, 11435, 6543, 9141, 7064, 5800, 2990, 2113, 1759, 4682, 4662, 1691, 2138, 2019, 3402, 7399, 8076, 11853, 4567, 11123, 3538, 6155, 6513, 11541, 1872, 427, 1372, 347, 4180, 6516, 8018, 9501, 4816, 20846, 14909, 15868, 7704, 7488, 1123, 10551, 20621, 14729, 9408, 9999, 9544, 9284, 21110, 14525, 18073, 17612, 20282, 20506, 15613, 9263, 6481, 10180, 9350, 10684, 10969, 9583, 9577, 10909, 10379, 10552, 8973, 9615, 17146, 9143, 11198, 9591, 8708, 7708, 7236, 20612, 11622, 11967, 11326, 12473, 13251, 7211, 8619, 9094, 11110, 13141, 18596, 17822, 8216, 10142, 11390, 21459, 14501, 8303, 8894, 8439, 8180, 21949, 15364, 18911, 18450, 21121, 21344, 16451, 8158, 7112, 10546, 10189, 11522, 11807, 10421, 10416, 11748, 11218, 11391, 9811, 10450, 17985, 8038, 12024, 8487, 9546, 8061, 7581, 21450, 12460, 12805, 12165, 13311, 14089, 7549, 8859, 7990, 11936, 12294, 18180, 17405, 8043, 10967, 14929, 16593, 7111, 7602, 7117, 5817, 15419, 8834, 12381, 11920, 14591, 14814, 9921, 5731, 4237, 598, 3106, 4440, 4724, 1574, 1592, 4665, 4135, 4308, 2709, 1028, 11454, 8443, 6948, 7713, 2444, 2745, 3102, 14920, 5408, 5728, 4930, 6232, 7559, 3106, 4608, 6091, 7123, 17436, 18288, 19246, 4294, 8943, 10119, 19488, 19980, 19495, 18194, 647, 6077, 2541, 3315, 435, 228, 5313, 18109, 15980, 14767, 12078, 11766, 11593, 13649, 13630, 11532, 11747, 11687, 12395, 16366, 4116, 20821, 11748, 20090, 12531, 15122, 15480, 121, 9840, 11324, 11391, 11828, 7398, 15484, 16986, 18469, 11997, 14437, 6073, 7178, 16672, 13119, 20397, 20889, 20404, 19134, 10612, 11755, 8219, 8994, 9784, 10007, 10992, 19045, 15949, 16457, 14542, 15016, 15233, 15339, 15320, 15171, 14849, 14937, 14786, 17371, 9794, 21072, 10988, 20995, 14593, 16677, 16704, 10113, 13553, 14996, 15053, 15500, 13076, 16679, 18086, 19316, 10800, 14008, 9391, 9328, 17684, 7774, 762, 229, 1616, 20002, 13417, 16965, 16504, 19174, 19397, 14505, 1484, 4590, 7008, 7690, 9023, 9308, 6977, 6973, 9249, 8719, 8892, 7292, 6925, 16038, 1832, 11509, 885, 7027, 4535, 4065, 19504, 9992, 10311, 9513, 10815, 12142, 4069, 4052, 1221, 11608, 10784, 19773, 18999, 3078, 12862, 713, 2108, 20494, 13909, 17456, 16995, 19666, 19889, 14996, 1975, 5081, 7499, 8181, 9515, 9800, 7468, 7465, 9741, 9210, 9383, 7784, 7416, 16530, 2024, 12e3, 867, 7519, 5027, 4556, 19995, 10483, 10803, 10005, 11307, 12634, 4560, 4543, 1713, 12099, 10794, 19777, 19003, 3570, 13354, 1623, 20009, 13424, 16972, 16511, 19181, 19404, 14512, 1491, 4597, 7015, 7697, 9030, 9315, 6984, 6980, 9256, 8725, 8899, 7299, 6932, 16045, 1858, 11515, 825, 7034, 4542, 4072, 19510, 9999, 10318, 9520, 10822, 12149, 4075, 4059, 1228, 11615, 10810, 19799, 19025, 3085, 12869, 18663, 12078, 15625, 15164, 17835, 18058, 13165, 36, 3312, 5668, 6350, 7684, 7969, 5637, 5634, 7909, 7379, 7552, 5953, 5585, 14699, 3025, 10169, 2214, 5688, 3196, 2725, 18164, 8652, 8972, 8174, 9476, 10803, 2729, 2709, 655, 10268, 11993, 20976, 20201, 1736, 11569, 6574, 3038, 3812, 931, 647, 5810, 18606, 16477, 15264, 12575, 12263, 12089, 14146, 14126, 12029, 12244, 12184, 12892, 16863, 4613, 21318, 12245, 20587, 13027, 15619, 15977, 548, 10337, 11821, 11888, 12325, 7895, 15981, 17483, 18965, 12494, 14920, 6393, 7498, 17169, 13616, 3538, 3077, 5748, 5971, 1089, 12023, 9894, 8681, 5992, 5680, 5507, 7563, 7544, 5446, 5661, 5601, 6309, 10280, 2603, 14735, 5662, 14004, 6445, 9036, 9394, 6077, 3754, 5238, 5305, 5742, 1312, 9398, 10900, 12383, 5911, 17115, 9445, 10403, 10586, 8595, 775, 2212, 2435, 2775, 15570, 13441, 12229, 9539, 9227, 9054, 11111, 11091, 8994, 9208, 9148, 9857, 13827, 1576, 18282, 9210, 17552, 9992, 12584, 12941, 2541, 7301, 8785, 8852, 9290, 4859, 12945, 14447, 15930, 9458, 13579, 5909, 6867, 14133, 11095, 2986, 3209, 2314, 15109, 12981, 11768, 9078, 8766, 8593, 10650, 10630, 8533, 8747, 8687, 9396, 13367, 984, 17821, 8749, 17091, 9531, 12123, 12481, 3315, 6840, 8325, 8391, 8829, 4398, 12484, 13986, 15469, 8998, 14354, 6683, 7641, 13672, 11682, 296, 4979, 17775, 15646, 14433, 11744, 11432, 11259, 13315, 13296, 11198, 11413, 11353, 12061, 16032, 3782, 20487, 11414, 19756, 12197, 14788, 15146, 413, 9506, 10990, 11057, 11494, 7064, 15150, 16652, 18135, 11663, 14102, 5736, 6841, 16338, 12785, 5188, 17984, 15855, 14642, 11952, 11641, 11467, 13524, 13504, 11407, 11622, 11562, 12270, 16241, 3991, 20696, 11623, 19965, 12405, 14997, 15355, 193, 9715, 11199, 11266, 11703, 7273, 15359, 16861, 18343, 11872, 14311, 5946, 7052, 16547, 12994, 13112, 10984, 9771, 7081, 6769, 6596, 8653, 8633, 6536, 6751, 6690, 7399, 11370, 1655, 15824, 6752, 15094, 7534, 10126, 10484, 5314, 4843, 6328, 6394, 6832, 2401, 10487, 11989, 13472, 7001, 16352, 8682, 9640, 11675, 9685, 3253, 5631, 6313, 7647, 7931, 5600, 5597, 7872, 7342, 7515, 5915, 5548, 14661, 2893, 10132, 2082, 5650, 3158, 2688, 18127, 8615, 8934, 8137, 9439, 10766, 2692, 2672, 623, 10231, 11861, 20843, 20069, 1699, 11530, 3861, 4234, 5568, 5853, 3830, 3826, 5794, 5263, 5436, 3837, 3778, 12515, 6115, 7685, 5305, 3572, 1388, 916, 15981, 6536, 6856, 6058, 7360, 8620, 892, 2299, 3540, 7662, 14766, 19349, 20307, 1897, 8434, 2970, 4304, 4589, 1342, 1362, 4529, 3999, 4172, 2573, 3900, 11318, 8340, 6562, 7610, 2308, 2656, 3e3, 14784, 5272, 5592, 4794, 6096, 7423, 3003, 4506, 5988, 6749, 17333, 18152, 19110, 4191, 8807, 1458, 1780, 1852, 1832, 1689, 1096, 1365, 575, 4569, 8613, 9023, 4344, 8293, 924, 3325, 3683, 12078, 2524, 2777, 1960, 3278, 4717, 3686, 5189, 6671, 4530, 18016, 15446, 16404, 4874, 6747, 752, 3045, 3025, 653, 291, 117, 1768, 5761, 8301, 10216, 4596, 9486, 1901, 4518, 4875, 11766, 2107, 1769, 933, 2384, 4405, 4879, 6381, 7864, 4782, 19209, 15134, 16092, 6067, 7319, 3471, 3451, 61, 1064, 944, 2194, 6187, 8127, 10642, 4486, 9912, 2543, 4944, 5301, 11593, 1925, 1414, 516, 2012, 4232, 5305, 6807, 8290, 4749, 19635, 14961, 15919, 6493, 7350, 23, 3411, 2881, 3054, 1455, 582, 10200, 8310, 5694, 7580, 1190, 2612, 2970, 13666, 4154, 4474, 3676, 4978, 6305, 2973, 4476, 5958, 5869, 17303, 17034, 17992, 4161, 7689, 3391, 2861, 3034, 1435, 603, 10181, 8307, 5674, 7577, 1170, 2609, 2966, 13646, 4134, 4454, 3656, 4958, 6285, 2970, 4472, 5955, 5849, 17300, 17014, 17972, 4158, 7669, 1004, 884, 2400, 6394, 8067, 10849, 4418, 10119, 2533, 5151, 5508, 11533, 1864, 1345, 558, 1940, 4171, 5512, 7014, 8497, 4681, 19842, 14901, 15859, 6700, 7277, 265, 1529, 5523, 8282, 9978, 4483, 9247, 1662, 4279, 4637, 11747, 2095, 1794, 989, 2410, 4386, 4641, 6143, 7626, 4670, 18970, 15115, 16073, 5829, 7155, 1777, 5771, 8231, 10225, 4493, 9495, 2126, 4527, 4885, 11696, 1995, 1676, 840, 2291, 4335, 4888, 6391, 7873, 4680, 19218, 15064, 16022, 6076, 7235, 4171, 8930, 8626, 4542, 7896, 277, 2928, 3285, 12396, 2884, 3187, 2399, 3689, 5035, 3289, 4791, 6274, 4729, 17619, 15764, 16722, 4477, 6865, 10661, 8259, 6155, 7529, 1650, 2563, 2919, 14126, 4614, 4934, 4136, 5438, 6765, 2922, 4425, 5907, 6329, 17252, 17494, 18452, 4110, 8688, 17345, 8273, 16615, 9055, 11647, 12005, 4116, 6364, 7849, 7915, 8353, 3922, 12008, 13510, 14993, 8522, 15155, 7484, 8442, 13196, 11206, 12835, 1225, 8353, 5861, 5391, 20830, 11318, 11637, 10840, 12142, 13469, 5395, 5470, 2638, 12934, 9100, 18083, 17309, 4497, 14183, 12115, 4637, 7147, 7505, 11749, 2900, 4350, 4370, 4854, 4387, 7508, 9010, 10493, 308, 21838, 15117, 16075, 8696, 3268, 7632, 5140, 4669, 20108, 10596, 10916, 10118, 11420, 12747, 4673, 4652, 1819, 12212, 9925, 18908, 18133, 3679, 13466, 2663, 3020, 12547, 3016, 3323, 2525, 3825, 5186, 3024, 4526, 6009, 4814, 17354, 15915, 16873, 4212, 6960, 527, 15139, 5627, 5947, 5149, 6451, 7778, 531, 2033, 3516, 7243, 14860, 18507, 19465, 1719, 8927, 15495, 5984, 6303, 5505, 6807, 8134, 34, 1563, 3045, 7600, 14390, 18864, 19822, 1248, 9188, 9832, 11317, 11383, 11821, 7391, 15476, 16979, 18461, 11990, 14429, 6064, 7170, 16664, 13112, 1655, 1722, 2159, 2479, 5988, 7491, 8973, 3149, 20318, 13208, 14166, 7176, 5833, 1046, 714, 3837, 6175, 7677, 9160, 4473, 20504, 14566, 15524, 7363, 7145, 1631, 4030, 5503, 7006, 8488, 4620, 19833, 14759, 15717, 6691, 7266, 4467, 6803, 8306, 9788, 5103, 21133, 15197, 16155, 7991, 7776, 8123, 9625, 11108, 4636, 18436, 10766, 11724, 9311, 7321, 1566, 3049, 7603, 14394, 18867, 19825, 1252, 9164, 3051, 9106, 14371, 20369, 21327, 1187, 10571, 10588, 11590, 20579, 19805, 2078, 11813, 22012, 15365, 16324, 8815, 3099, 9216, 8441, 13381, 19086, 1324, 20039, 14183, 20950, 14373, 10169];
    SEA_CAPE_KM = { "3": 20405, "9": 20895, "10": 21943, "11": 18407, "12": 19182, "13": 20067, "14": 20290, "15": 21180, "29": 19982, "36": 20396, "47": 21531, "48": 21710, "53": 22258, "59": 22748, "60": 23796, "61": 20260, "62": 21035, "63": 21920, "64": 22143, "65": 23033, "79": 21835, "86": 22249, "102": 23420, "108": 23910, "109": 24201, "110": 20665, "111": 21440, "112": 23081, "113": 23290, "114": 23438, "128": 22241, "135": 23408, "150": 21790, "156": 22280, "157": 23328, "158": 19792, "159": 20567, "160": 21452, "161": 21675, "162": 22565, "176": 21368, "183": 21781, "194": 22916, "195": 23095, "199": 25010, "200": 25173, "201": 25036, "202": 24356, "210": 24268, "211": 21172, "212": 21682, "213": 19759, "214": 20233, "215": 20450, "216": 20564, "217": 20545, "218": 20388, "219": 20066, "220": 20154, "221": 20003, "222": 22596, "224": 23311, "225": 16205, "226": 24303, "227": 19817, "228": 21902, "229": 21926, "231": 18770, "232": 20213, "233": 20270, "234": 20717, "235": 20258, "236": 21902, "237": 23309, "238": 24539, "239": 16017, "243": 22907, "281": 15040, "294": 25503, "295": 27113, "296": 23576, "297": 24351, "298": 24675, "299": 24884, "300": 26349, "314": 25152, "321": 25002, "338": 25507, "339": 27604, "340": 24068, "341": 24843, "342": 24679, "343": 24888, "344": 26841, "358": 25644, "365": 25006, "381": 25529, "382": 27120, "383": 23583, "384": 24358, "385": 24701, "386": 24910, "387": 26356, "401": 25159, "408": 25028, "423": 24771, "424": 25820, "425": 22284, "426": 23058, "427": 23943, "428": 24167, "429": 25056, "443": 23859, "450": 24273, "471": 24765, "472": 21669, "473": 22179, "474": 20256, "475": 20730, "476": 20947, "477": 21061, "478": 21041, "479": 20885, "480": 20563, "481": 20651, "482": 20500, "483": 23093, "485": 23794, "486": 16702, "487": 24786, "488": 20314, "489": 22399, "490": 22423, "492": 19267, "493": 20710, "494": 20767, "495": 21214, "496": 20754, "497": 22399, "498": 23806, "499": 25036, "500": 16514, "504": 23404, "511": 25780, "512": 22684, "513": 23194, "514": 21271, "515": 21745, "516": 21962, "517": 22076, "518": 22057, "519": 21900, "520": 21579, "521": 21666, "522": 21515, "523": 24108, "525": 25989, "526": 17717, "527": 26981, "528": 21329, "529": 23414, "530": 23438, "532": 20282, "533": 21725, "534": 21782, "535": 22229, "536": 21770, "537": 23414, "538": 24821, "539": 26051, "540": 17529, "544": 24419, "545": 14631, "550": 22244, "551": 19148, "552": 19658, "553": 17735, "554": 18209, "555": 18426, "556": 18540, "557": 18520, "558": 18364, "559": 18042, "560": 18130, "561": 17979, "562": 20572, "564": 22453, "565": 14181, "566": 23445, "567": 17793, "568": 19878, "569": 19902, "571": 16746, "572": 18189, "573": 18246, "574": 18693, "575": 18234, "576": 19878, "577": 21285, "578": 22515, "579": 13993, "583": 20883, "588": 23018, "589": 19922, "590": 20433, "591": 18509, "592": 18983, "593": 19200, "594": 19315, "595": 19295, "596": 19139, "597": 18817, "598": 18904, "599": 18753, "600": 21346, "602": 23227, "603": 14955, "604": 24219, "605": 18567, "606": 20653, "607": 20677, "609": 17521, "610": 18963, "611": 19020, "612": 19467, "613": 19008, "614": 20652, "615": 22060, "616": 23289, "617": 14767, "621": 21657, "622": 11870, "625": 23934, "626": 20838, "627": 21348, "628": 19425, "629": 19899, "630": 20116, "631": 20230, "632": 20211, "633": 20054, "634": 19732, "635": 19820, "636": 19669, "637": 22262, "639": 22976, "640": 15871, "641": 23968, "642": 19483, "643": 21568, "644": 21592, "646": 18436, "647": 19879, "648": 19936, "649": 20383, "650": 19924, "651": 21568, "652": 22975, "653": 24205, "654": 15683, "658": 22573, "661": 24143, "662": 21047, "663": 21557, "664": 19634, "665": 20108, "666": 20324, "667": 20439, "668": 20419, "669": 20263, "670": 19941, "671": 20028, "672": 19878, "673": 22471, "675": 23185, "676": 16080, "677": 24177, "678": 19692, "679": 21777, "680": 21801, "682": 18645, "683": 20088, "684": 20145, "685": 20592, "686": 20132, "687": 21777, "688": 23184, "689": 24414, "690": 15892, "694": 22782, "696": 25016, "697": 21921, "698": 22431, "699": 20508, "700": 20982, "701": 21198, "702": 21313, "703": 21293, "704": 21137, "705": 20815, "706": 20902, "707": 20752, "708": 23345, "710": 25226, "711": 16953, "712": 26218, "713": 20566, "714": 22651, "715": 22675, "717": 19519, "718": 20961, "719": 21018, "720": 21466, "721": 21006, "722": 22651, "723": 24058, "724": 25287, "725": 16765, "729": 23655, "730": 13868, "743": 23819, "750": 24233, "776": 20723, "783": 21137, "794": 22272, "795": 22451, "808": 21232, "815": 21645, "826": 22780, "827": 22959, "839": 19241, "846": 19655, "857": 20790, "858": 20969, "869": 19813, "876": 20227, "887": 21362, "888": 21541, "898": 19844, "905": 20257, "916": 21392, "917": 21571, "926": 20114, "933": 20527, "944": 21662, "945": 21841, "953": 20094, "960": 20507, "971": 21643, "972": 21822, "979": 19771, "986": 20185, "997": 21320, "998": 21499, "1004": 19649, "1011": 20063, "1022": 21198, "1023": 21377, "1028": 19729, "1035": 20143, "1046": 21278, "1047": 21457, "1051": 19359, "1058": 19772, "1069": 20907, "1070": 21086, "1073": 21068, "1080": 21481, "1091": 22616, "1092": 22795, "1095": 24028, "1096": 15756, "1097": 25020, "1098": 19368, "1099": 21454, "1100": 21478, "1102": 18322, "1103": 19764, "1104": 19821, "1105": 20268, "1106": 19809, "1107": 21453, "1108": 22861, "1109": 24090, "1110": 15568, "1114": 22458, "1115": 12671, "1121": 23312, "1140": 16176, "1151": 17311, "1152": 17490, "1158": 24136, "1175": 19781, "1186": 20916, "1187": 21095, "1191": 21720, "1202": 22855, "1203": 23071, "1206": 21892, "1217": 23027, "1218": 22601, "1221": 18763, "1222": 20206, "1223": 20263, "1224": 20710, "1225": 20250, "1226": 21895, "1227": 23302, "1228": 24532, "1229": 16010, "1233": 22899, "1244": 19876, "1245": 20055, "1256": 21188, "1257": 21367, "1267": 21308, "1268": 21487, "1277": 21818, "1278": 21997, "1285": 22453, "1286": 21363, "1287": 21542, "1294": 23002, "1295": 22605, "1301": 23353, "1302": 22579, "1312": 17141, "1313": 17320, "1321": 22444, "1323": 21668 };
  }
});

// src/kernel/searoutes.ts
function seaCode(id) {
  const l = LOC[id];
  if (!l || l.kind !== "port") return null;
  if (IDX.has(l.code)) return l.code;
  return IDX.has(id) ? id : null;
}
function seaKey(from, to) {
  const a = seaCode(from), b = seaCode(to);
  if (!a || !b || a === b) return null;
  const reverse = a > b;
  const [x, y] = reverse ? [b, a] : [a, b];
  const at = pairAt(IDX.get(x), IDX.get(y));
  return SEA_KM[at] > 0 ? { key: `${x}>${y}`, reverse, at } : null;
}
function drawnWay(from, to) {
  const fwd = SEA_DRAWN[`${from}>${to}`];
  if (fwd) return fwd;
  const rev = SEA_DRAWN[`${to}>${from}`];
  return rev ? [...rev].reverse() : null;
}
function seaLeg(from, to, opts = {}) {
  const A = LOC[from], B = LOC[to];
  if (!A || !B || from === to) return { km: 0, source: "straight", suez: null, cape: false };
  const k = seaKey(from, to);
  if (k) {
    const capeKm = SEA_CAPE_KM[k.at];
    const suez = capeKm != null;
    if (opts.avoidSuez && suez) return { km: capeKm, source: "network", suez: false, cape: true };
    return { km: SEA_KM[k.at], source: "network", suez, cape: false };
  }
  const way = drawnWay(from, to);
  if (way) {
    const pts = [[A.lat, A.lon], ...way, [B.lat, B.lon]];
    let km2 = 0;
    for (let i = 1; i < pts.length; i++) km2 += gcKm(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    return { km: Math.round(km2), source: "drawn", suez: null, cape: false };
  }
  return { km: Math.round(gcKm(A.lat, A.lon, B.lat, B.lon)), source: "straight", suez: null, cape: false };
}
var SEA_DRAWN, IDX, N, pairAt, R, gcKm;
var init_searoutes = __esm({
  "src/kernel/searoutes.ts"() {
    init_ref();
    init_seakm();
    SEA_DRAWN = {
      "CNSHA>INNSA": [[30.5, 122.8], [25, 120], [21, 116.5], [13, 112], [6, 107], [1.3, 104.3], [2.5, 101.3], [5.8, 97], [5.6, 88], [5.5, 80.5], [7.5, 76.5], [13, 73.5], [18.5, 72.3]],
      "INNSA>NLRTM": [[18.5, 72], [15, 62], [12.8, 51.5], [12.3, 45], [12.6, 43.4], [16, 41.2], [21, 38], [27, 34.3], [29.9, 32.55], [31.4, 32.3], [33.5, 28], [35.5, 20], [37.3, 11.2], [37.8, 5], [36.5, -1.5], [35.95, -5.6], [36.7, -9.6], [42.6, -10.2], [47.5, -7], [49.6, -3.5], [51, 1.5], [51.95, 3.4]],
      "AEJEA>INMUN": [[25.6, 55], [26.5, 56.5], [25, 58.5], [23.5, 63], [22.6, 68.6]],
      "SGSIN>INMAA": [[1.2, 103.6], [2.5, 101.3], [5.8, 97], [8, 92], [11.5, 84], [13, 80.7]]
    };
    IDX = new Map(SEA_PORTS.map(([code], i) => [code, i]));
    N = SEA_PORTS.length;
    pairAt = (i, j) => i * N - i * (i + 1) / 2 + (j - i - 1);
    R = Math.PI / 180;
    gcKm = (aLat, aLon, bLat, bLon) => {
      const x = Math.sin((bLat - aLat) * R / 2) ** 2 + Math.cos(aLat * R) * Math.cos(bLat * R) * Math.sin((bLon - aLon) * R / 2) ** 2;
      return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
    };
  }
});

// src/kernel/world.ts
function mix(a, b, c, d) {
  let h = Math.imul(a ^ 2654435769, 2246822507) ^ Math.imul(b + 2135587861, 3266489909) ^ Math.imul(c ^ 374761393, 668265263) ^ Math.imul(d + 1640531527, 2654435761);
  h ^= h >>> 15;
  h = Math.imul(h, 739982445);
  h ^= h >>> 12;
  h = Math.imul(h, 695872825);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
var DEFAULT_WORLD, strInt, sid, dayOfYear, season, World, LIVE_WORLD;
var init_world = __esm({
  "src/kernel/world.ts"() {
    init_ids();
    init_ref();
    DEFAULT_WORLD = { seed: 2026, monsoon: true, cny: true, peak: true, shocks: true, drift: true, volatility: 1 };
    strInt = /* @__PURE__ */ new Map();
    sid = (s) => {
      let v = strInt.get(s);
      if (v == null) {
        v = 2166136261;
        for (let i = 0; i < s.length; i++) v = Math.imul(v ^ s.charCodeAt(i), 16777619);
        v >>>= 0;
        strInt.set(s, v);
      }
      return v;
    };
    dayOfYear = (t) => {
      const d = new Date(t);
      return Math.floor((t - Date.UTC(d.getUTCFullYear(), 0, 1)) / D);
    };
    season = (doy, a, b) => doy < a || doy > b ? 0 : Math.sin(Math.PI * (doy - a) / (b - a));
    World = class {
      o;
      anchor;
      overlays = [];
      s;
      constructor(o, anchor = Date.UTC(2026, 11, 1)) {
        this.o = o;
        this.anchor = anchor;
        this.s = o.seed >>> 0;
      }
      u(key, i, j = 0) {
        return mix(this.s, sid(key), i, j);
      }
      /** autocorrelated noise in 0..1 with roughly `periodDays` memory */
      smooth(key, t, periodDays) {
        const x = t / D / periodDays + this.u(key, -1) * 7;
        const i = Math.floor(x), f = x - i;
        const a = this.u(key, i), b = this.u(key, i + 1);
        return a + (b - a) * ((1 - Math.cos(Math.PI * f)) / 2);
      }
      shockAt(kind, loc, t, blockDays, p, minD, maxD, minH, maxH) {
        if (!this.o.shocks) return null;
        const day = t / D;
        const blk = Math.floor(day / blockDays);
        for (const b of [blk, blk - 1]) {
          const key = `${kind}:${loc}`;
          if (this.u(key, b, 1) > p * this.o.volatility) continue;
          const start = (b * blockDays + this.u(key, b, 2) * blockDays) * D;
          const end = start + (minD + this.u(key, b, 3) * (maxD - minD)) * D;
          if (t >= start && t < end) return { kind, loc, start, end, magnitudeH: minH + this.u(key, b, 4) * (maxH - minH) };
        }
        return null;
      }
      /** the triggered event bearing on this place and kind of step at time t, if any */
      overlayAt(kinds, loc, t) {
        for (const o of this.overlays) if (o.loc === loc && t >= o.start && t < o.end && kinds.includes(o.kind)) return o;
        return null;
      }
      overlayH(kinds, loc, t) {
        const o = this.overlayAt(kinds, loc, t);
        if (!o) return 0;
        const f = (t - o.start) / (o.end - o.start);
        return o.magnitudeH * (f > 0.75 ? (1 - f) / 0.25 : 1);
      }
      shockShape(s, t) {
        const f = (t - s.start) / (s.end - s.start);
        return s.magnitudeH * Math.min(1, f * 4) * (f > 0.7 ? (1 - f) / 0.3 : 1);
      }
      /** expected extra hours of berth/yard congestion at a port at time t */
      port(loc, t) {
        const v = this.o.volatility;
        const base = 4 + this.u(`base:${loc}`, 0) * 22;
        let h = base * (0.35 + 1.3 * this.smooth(`port:${loc}`, t, 21)) * v + 10 * v * this.smooth(`portf:${loc}`, t, 4);
        const doy = dayOfYear(t);
        const c = LOC[loc]?.country;
        if (this.o.monsoon && c === "IN") h += 24 * season(doy, 152, 270);
        if (this.o.peak) h += 14 * season(doy, 244, 335);
        if (this.o.cny && c === "CN") h += 30 * season(doy, 26, 58);
        const s1 = this.shockAt("Port strike", loc, t, 60, 0.18, 3, 10, 50, 140);
        const s2 = this.shockAt("Typhoon / storm", loc, t, 45, c === "CN" || c === "SG" || c === "IN" ? 0.2 : 0.08, 2, 5, 24, 72);
        if (s1) h += this.shockShape(s1, t);
        if (s2) h += this.shockShape(s2, t);
        return h + this.overlayH(["Port strike", "Typhoon / storm"], loc, t);
      }
      /** probability that a container is rolled to the next weekly sailing */
      rollProb(loc, t) {
        let p = 0.015 + 0.15 * Math.min(1, this.port(loc, t) / 100);
        if (this.o.cny && LOC[loc]?.country === "CN") p += 0.35 * season(dayOfYear(t), 18, 45);
        if (this.o.peak) p += 0.08 * season(dayOfYear(t), 244, 320);
        return Math.min(0.7, p);
      }
      /** expected extra customs dwell hours */
      customs(loc, t) {
        const base = 4 + this.u(`cbase:${loc}`, 0) * 14;
        let h = base * (0.4 + 1.2 * this.smooth(`cust:${loc}`, t, 14)) * this.o.volatility;
        const dom = new Date(t).getUTCDate();
        if (dom >= 27 || dom <= 2) h += 9;
        const s = this.shockAt("Customs system outage", loc, t, 50, 0.14, 1, 4, 30, 70);
        if (s) h += this.shockShape(s, t);
        return h + this.overlayH(["Customs system outage"], loc, t);
      }
      /** probability that air cargo is offloaded at the origin station */
      offloadProb(loc, t) {
        let p = 0.015 + 0.12 * this.smooth(`air:${loc}`, t, 10) * this.o.volatility;
        if (this.o.peak) p += 0.07 * season(dayOfYear(t), 250, 345);
        const s = this.shockAt("Airport capacity crunch", loc, t, 40, 0.15, 2, 6, 1, 1);
        if (s) p += 0.35;
        if (this.overlayAt(["Airport capacity crunch"], loc, t)) p += 0.45;
        return Math.min(0.85, p);
      }
      /** extra road hours from season, weekday and corridor conditions */
      road(from, to, t) {
        const india = LOC[from]?.country === "IN";
        const doy = dayOfYear(t);
        let h = 3 * this.smooth(`road:${from}:${to}`, t, 7) * this.o.volatility;
        if (india && this.o.monsoon) h += 9 * season(doy, 180, 245);
        if (india && this.o.peak) h += 11 * season(doy, 290, 322);
        const wd = new Date(t).getUTCDay();
        if (wd === 0) h += india ? 6 : 10;
        return h;
      }
      /** multiplier on delay for a carrier (1 = average); drifts, and one carrier deteriorates if drift is on */
      carrier(party, t) {
        let m = 0.7 + this.u(`carrier:${party}`, 0) * 0.75;
        m *= 0.85 + 0.3 * this.smooth(`carrierT:${party}`, t, 45);
        if (this.o.drift && party === this.decliner()) {
          const f = Math.max(0, Math.min(1, (t - (this.anchor - 120 * D)) / (60 * D)));
          m *= 1 + 0.8 * f;
        }
        return m;
      }
      /** share of a delay a carrier admits in its ETAs (1 = honest, 0.5 = reports half) */
      honesty(party) {
        return 0.45 + this.u(`honest:${party}`, 0) * 0.55;
      }
      decliner() {
        const pool = PARTIES.filter((p) => p.kind === "ocean" || p.kind === "road");
        return pool[Math.floor(this.u("decliner", 0) * pool.length)].id;
      }
      /** document quality by client: multiplies customs time and inspection risk */
      docRisk(clientId) {
        return { KES: 1, AUR: 0.6, NWA: 1.15, VEL: 1.7 }[clientId] ?? 1;
      }
      /** shocks active over a window, for display */
      shocks(from, to) {
        const out = /* @__PURE__ */ new Map();
        for (let t = from; t <= to; t += D)
          for (const l of Object.values(LOC)) {
            const c = l.country;
            const list = [
              l.kind === "port" ? this.shockAt("Port strike", l.id, t, 60, 0.18, 3, 10, 50, 140) : null,
              l.kind === "port" ? this.shockAt("Typhoon / storm", l.id, t, 45, c === "CN" || c === "SG" || c === "IN" ? 0.2 : 0.08, 2, 5, 24, 72) : null,
              l.kind === "port" || l.kind === "airport" ? this.shockAt("Customs system outage", l.id, t, 50, 0.14, 1, 4, 30, 70) : null,
              l.kind === "airport" ? this.shockAt("Airport capacity crunch", l.id, t, 40, 0.15, 2, 6, 1, 1) : null
            ];
            for (const s of list) if (s) out.set(`${s.kind}:${s.loc}:${s.start}`, s);
          }
        for (const o of this.overlays) if (o.end >= from && o.start <= to) out.set(`ov:${o.id}`, { kind: o.kind, loc: o.loc, start: o.start, end: o.end, magnitudeH: o.magnitudeH });
        return [...out.values()].sort((a, b) => a.start - b.start);
      }
    };
    LIVE_WORLD = new World(DEFAULT_WORLD);
  }
});

// src/kernel/mitigate.ts
var LEVER;
var init_mitigate = __esm({
  "src/kernel/mitigate.ts"() {
    init_sim();
    init_ref();
    init_carbon();
    LEVER = {
      PRIORITY_CUSTOMS: { label: "Priority customs clearance", what: "Broker fast-tracks the filing: cuts about 70% of any customs delay", desk: "customs" },
      HOT_BOX: { label: "Priority discharge", what: "Terminal moves the container first off the vessel: cuts about 60% of any discharge delay", desk: "carrier" },
      EXPRESS_ROAD: { label: "Express final leg", what: "Team drivers, no stops: about 35% off the remaining road transit", desk: "carrier" }
    };
  }
});

// src/kernel/sim.ts
function distanceKm(a, b) {
  return km(a, b);
}
var init_sim = __esm({
  "src/kernel/sim.ts"() {
    init_ref();
    init_ids();
    init_world();
    init_mitigate();
    init_lanes();
    init_samplelanes();
  }
});

// src/kernel/carbon.ts
function carrierIndex(partyId) {
  const u = parseInt(hash(`co2|${partyId}`).slice(0, 6), 36) % 1e3 / 1e3;
  return +(0.86 + u * 0.3).toFixed(2);
}
function legKm(mode, from, to) {
  if (mode === "warehouse" || from === to) return 0;
  if (mode === "ocean") return seaLeg(from, to).km;
  if (mode === "air") {
    const A = LOC[from], B = LOC[to];
    const r = Math.PI / 180;
    const x = Math.sin((B.lat - A.lat) * r / 2) ** 2 + Math.cos(A.lat * r) * Math.cos(B.lat * r) * Math.sin((B.lon - A.lon) * r / 2) ** 2;
    return EARTH_KM * 2 * Math.asin(Math.sqrt(x)) + 95;
  }
  return distanceKm(from, to);
}
function quoteCo2(partyId, mode, from, to, weightKg, dwellDays = 0, express = false, details = {}) {
  const t = weightKg / 1e3;
  const km2 = legKm(mode, from, to);
  const tkm = t * km2;
  const trade = LOC[from]?.country + "-" + LOC[to]?.country;
  const row = matchFactor(mode, partyId, trade, details);
  const grams = row?.grams ?? (mode === "warehouse" ? 0 : INTENSITY[mode] * carrierIndex(partyId) * (express ? 1 + EXPRESS_UPLIFT : 1));
  const transportKg = tkm * grams / 1e3;
  const publicMethod = row ? (row.partyId ? "Carrier" : "GLEC") + " v" + row.version + " \xB7 " + row.month : "Simulated carrier index and indicative " + mode + " factor" + (express ? " with express uplift" : "");
  const factor = mode === "warehouse" ? void 0 : { grams, label: row ? factorLabel(row) : publicMethod, publicMethod, simulated: !row };
  const hubKg = mode === "warehouse" ? t * WAREHOUSE_KG_PER_T_DAY * dwellDays : mode === "road" ? 0 : t * HUB_KG_PER_T * 2;
  const out = { factor, km: Math.round(km2), tkm: Math.round(tkm), kg: +(transportKg + hubKg).toFixed(1), transportKg: +transportKg.toFixed(1), hubKg: +hubKg.toFixed(1) };
  return mode === "ocean" && from !== to ? { ...out, seaSource: seaLeg(from, to).source } : out;
}
function legCo2(s, l) {
  const dwell = l.mode === "warehouse" ? Math.max(0, (l.milestones[l.milestones.length - 1].plannedAt - l.milestones[0].plannedAt) / 864e5) : 0;
  const express = (s.mitigations ?? []).some((g) => g.kind === "EXPRESS_ROAD" && g.legSeq === l.seq);
  return { seq: l.seq, mode: l.mode, ...quoteCo2(l.partyId, l.mode, l.from, l.to, s.plan.weightKg, dwell, express, l.details) };
}
var INTENSITY, HUB_KG_PER_T, WAREHOUSE_KG_PER_T_DAY, EXPRESS_UPLIFT, EARTH_KM, isSourced, chainKg;
var init_carbon = __esm({
  "src/kernel/carbon.ts"() {
    init_carbonfactors();
    init_ref();
    init_searoutes();
    init_sim();
    init_lanes();
    init_ids();
    INTENSITY = { ocean: 13, air: 640, road: 92 };
    HUB_KG_PER_T = 1.1;
    WAREHOUSE_KG_PER_T_DAY = 0.45;
    EXPRESS_UPLIFT = 0.12;
    EARTH_KM = 6371;
    isSourced = (c) => !!c.factor && !c.factor.simulated;
    chainKg = (c) => c.estimatedKg + c.measuredKg;
  }
});

// src/kernel/orders.ts
function setFx(r) {
  Object.assign(FX, FX_SAMPLE, r);
}
function fxFromEvents(events) {
  const m = {};
  for (const e of events) if (e.type === "FX_RATE_SET") {
    const x = e;
    if (x.rate > 0) m[x.ccy] = x.rate;
  }
  return m;
}
function projectOrders(events, shipments, now) {
  const orders = /* @__PURE__ */ new Map();
  const loads = /* @__PURE__ */ new Map();
  const tenders = /* @__PURE__ */ new Map();
  const pools = /* @__PURE__ */ new Map();
  for (const e of events) {
    switch (e.type) {
      case "SHARED_LOAD_APPROVED": {
        const p = e.pool;
        if (p?.id && Array.isArray(p.orderIds) && !pools.has(p.id)) pools.set(p.id, { orderIds: p.orderIds, delivery: p.delivery });
        break;
      }
      case "SHARED_LOAD_CANCELLED":
        pools.delete(e.poolId);
        break;
      case "ORDER_CREATED": {
        const o = e.order;
        orders.set(o.id, { ...o, createdAt: e.recordedAt, createdBy: e.actor, source: e.source, status: "Open" });
        break;
      }
      case "ORDER_CANCELLED": {
        const o = orders.get(e.orderId);
        if (o) o.status = "Cancelled";
        break;
      }
      case "ORDER_PICKUP_MOVED": {
        const x = e;
        const o = orders.get(x.orderId);
        if (o && o.status !== "Cancelled" && Number.isFinite(x.readyAt)) {
          o.pickupMoved = { was: o.pickupMoved?.was ?? o.readyAt, at: e.recordedAt, by: e.actor };
          o.readyAt = x.readyAt;
        }
        break;
      }
      case "LOAD_PLANNED": {
        const l = e.load;
        const legs = laneLegTemplates(l.laneId).map((t) => ({ seq: t.seq, mode: t.mode, from: t.from, to: t.to, tenders: [] }));
        loads.set(l.id, { ...l, createdAt: e.recordedAt, createdBy: e.actor, status: "Planning", legs, weightKg: 0, volumeCbm: 0, plannedDelivery: l.startAt + laneDuration(l.laneId), requiredAt: Infinity, costInr: 0 });
        break;
      }
      case "LOAD_CANCELLED": {
        const l = loads.get(e.loadId);
        if (l && l.status !== "Booked") l.status = "Cancelled";
        break;
      }
      case "LOAD_EQUIPMENT_SET": {
        const x = e;
        const l = loads.get(x.loadId);
        if (l && l.status === "Planning" && l.legs.every((g) => g.tenders.length === 0) && x.equipment?.mode === l.equipment.mode) {
          l.equipment = x.equipment;
          l.equipmentSet = { by: e.actor, at: e.recordedAt, was: x.was };
        }
        break;
      }
      case "SECURING_TICKED": {
        const x = e;
        const l = loads.get(x.loadId);
        if (l && typeof x.item === "string") {
          const ticks = { ...l.securing ?? {} };
          if (x.done) ticks[x.item] = { by: e.actor, at: e.recordedAt };
          else delete ticks[x.item];
          l.securing = ticks;
        }
        break;
      }
      case "TENDER_SENT": {
        const t = e.tender;
        const ts = { ...t, sentAt: e.recordedAt, sentBy: e.actor, status: "sent" };
        tenders.set(t.id, ts);
        loads.get(t.loadId)?.legs.find((x) => x.seq === t.legSeq)?.tenders.push(ts);
        break;
      }
      case "TENDER_RESPONSE": {
        const r = e;
        const t = tenders.get(r.tenderId);
        if (t && t.status === "sent" && e.recordedAt <= t.expiresAt + 5 * 6e4) {
          t.status = r.response;
          t.respondedAt = e.recordedAt;
          t.reason = r.reason;
          t.via = r.via;
          if (r.vehicle) t.vehicle = r.vehicle;
          if (r.driverPhone) t.driverPhone = r.driverPhone;
        }
        break;
      }
      case "TENDER_WITHDRAWN": {
        const t = tenders.get(e.tenderId);
        if (t && (t.status === "sent" || t.status === "accepted")) t.status = "withdrawn";
        break;
      }
      case "TRIP_APPROVED": {
        const x = e;
        const l = loads.get(x.loadId);
        const ids = new Set(l?.orderIds ?? []);
        if (l && l.status === "Planning" && x.stops.length && x.stops.every((s) => s.orderIds.every((id) => ids.has(id)))) l.trip = { origin: x.origin, stops: x.stops, truck: x.truck, km: x.km, by: e.actor, at: e.recordedAt, ...Number.isFinite(x.departAt) ? { departAt: x.departAt } : {}, ...Number.isFinite(x.serviceMin) ? { serviceMin: x.serviceMin } : {} };
        break;
      }
      case "LOAD_BOOKED": {
        const b = e;
        const l = loads.get(b.loadId);
        if (l) {
          l.status = "Booked";
          l.shipmentId = b.bookedShipmentId;
        }
        break;
      }
      case "BOOKING_MESSAGE_WRITTEN": {
        const m = e;
        const l = loads.get(m.loadId);
        if (l) (l.messages ??= []).push({ legSeq: m.legSeq, partyId: m.partyId, format: m.format, path: m.path, at: m.occurredAt });
        break;
      }
    }
  }
  for (const t of tenders.values()) if (t.status === "sent" && now > t.expiresAt) t.status = "expired";
  for (const l of loads.values()) {
    const os = l.orderIds.map((id) => orders.get(id)).filter(Boolean);
    l.weightKg = os.reduce((a, o) => a + o.weightKg, 0);
    l.volumeCbm = os.reduce((a, o) => a + o.volumeCbm, 0);
    l.requiredAt = Math.min(...os.map((o) => o.requiredAt));
    for (const leg of l.legs) {
      leg.accepted = leg.tenders.find((t) => t.status === "accepted");
      leg.live = leg.tenders.find((t) => t.status === "sent");
    }
    if (l.status !== "Booked" && l.status !== "Cancelled") {
      if (l.legs.every((x) => x.accepted)) l.status = "Covered";
      else if (l.legs.some((x) => x.tenders.length)) l.status = "Tendering";
    }
    const s = l.shipmentId ? shipments.get(l.shipmentId) : void 0;
    if (s) l.plannedDelivery = s.predictedEta;
    for (const o of os) {
      if (o.status === "Cancelled") continue;
      if (l.status === "Cancelled") continue;
      o.loadId = l.id;
      o.status = l.status === "Planning" ? "Planned" : l.status === "Booked" ? "Booked" : l.status;
      o.promisedAt = l.plannedDelivery;
      if (s) {
        o.shipmentId = s.id;
        o.status = s.actualDelivery ? "Delivered" : s.legs.some((x) => x.milestones.some((m) => m.act != null)) ? "In transit" : "Booked";
      }
    }
  }
  for (const [id, p] of pools) {
    const os = p.orderIds.map((x) => orders.get(x));
    if (os.length < 2 || os.some((o) => !o || o.status !== "Open" || o.loadId || o.poolId)) continue;
    for (const o of os) {
      o.status = "Planned";
      o.poolId = id;
      o.promisedAt = p.delivery;
    }
  }
  return { orders, loads, tenders: [...tenders.values()] };
}
var FX_SAMPLE, FX;
var init_orders = __esm({
  "src/kernel/orders.ts"() {
    init_carbon();
    init_ref();
    init_ids();
    init_config();
    init_sim();
    init_lanes();
    FX_SAMPLE = { INR: 1, USD: 84.5, EUR: 91.2 };
    FX = { ...FX_SAMPLE };
  }
});

// src/kernel/radar.ts
var BASE_FROM, BASE_TO;
var init_radar = __esm({
  "src/kernel/radar.ts"() {
    init_ref();
    init_sla();
    init_ids();
    init_sim();
    BASE_FROM = 45 * D;
    BASE_TO = 6 * D;
  }
});

// src/kernel/rules.ts
var fmtH, primaryMode, RULES;
var init_rules = __esm({
  "src/kernel/rules.ts"() {
    init_ref();
    init_sla();
    init_ids();
    init_config();
    init_sensors();
    fmtH = (h) => Math.abs(h) >= 48 ? `${(h / 24).toFixed(1)} d` : `${Math.round(h)} h`;
    primaryMode = (s) => s.modes.includes("ocean") ? "ocean" : s.modes.includes("air") ? "air" : s.modes.includes("road") ? "road" : "warehouse";
    RULES = [
      {
        id: "ETA_DRIFT",
        version: 1,
        name: "Delivery ETA drift",
        evaluate(s) {
          if (s.actualDelivery) return [];
          const lim = clientLateH(s) ?? shipLaneOverride(s)?.etaDriftH ?? active().rules.etaDriftH[primaryMode(s)] ?? MODE_SLA[primaryMode(s)].etaDriftH;
          if (s.driftH <= lim) return [];
          const sev = s.driftH > lim * 6 ? "critical" : s.driftH > lim * 3 ? "high" : "medium";
          return [
            {
              legSeq: 0,
              openedAt: s.lastEventAt,
              severity: sev,
              title: `Delivery running ${fmtH(s.driftH)} late`,
              detail: `Predicted delivery is ${fmtH(s.driftH)} behind plan (threshold ${fmtH(lim)} for ${primaryMode(s)}).`
            }
          ];
        }
      },
      {
        id: "MILESTONE_OVERDUE",
        version: 1,
        name: "Planned milestone not reported",
        evaluate(s, now) {
          if (s.actualDelivery) return [];
          const flat = s.legs.flatMap((l) => l.milestones);
          let lastAct = -1;
          flat.forEach((m, i) => m.act != null && (lastAct = i));
          for (const l of s.legs) {
            for (const m of l.milestones) {
              if (m.act != null) continue;
              if (flat.indexOf(m) < lastAct) continue;
              const grace2 = legSla(l).milestoneGraceH * H;
              if (m.est != null && m.est > now) return [];
              if (now <= m.plannedAt + grace2) return [];
              const lateH = (now - m.plannedAt) / H;
              return [
                {
                  legSeq: l.seq,
                  openedAt: m.plannedAt + grace2,
                  severity: lateH > grace2 / H * 4 ? "high" : "medium",
                  title: `${MILESTONE_LABEL[m.code]} overdue at ${LOC[m.locationId]?.name ?? m.locationId}`,
                  detail: `Planned ${new Date(m.plannedAt).toUTCString().slice(5, 22)} UTC, nothing reported for ${fmtH(lateH)}.`
                }
              ];
            }
          }
          return [];
        }
      },
      {
        id: "SILENT_LEG",
        version: 1,
        name: "Road leg has gone silent",
        evaluate(s, now) {
          const l = s.legs.find((x) => x.seq === s.currentLeg);
          if (!l || l.mode !== "road" || s.actualDelivery) return [];
          const dep = l.milestones.find((m) => m.code === "DEPARTED" || m.code === "PICKED_UP");
          const arr = l.milestones[l.milestones.length - 1];
          if (dep?.act == null || arr.act != null) return [];
          const lim = (MODE_SLA.road.silenceH ?? 6) * H;
          if (now - s.lastEventAt <= lim) return [];
          return [
            {
              legSeq: l.seq,
              openedAt: s.lastEventAt + lim,
              severity: "high",
              title: `No update from truck for ${fmtH((now - s.lastEventAt) / H)}`,
              detail: `Road leg ${LOC[l.from]?.name} \u2192 ${LOC[l.to]?.name} departed but has sent nothing since ${new Date(s.lastEventAt).toUTCString().slice(5, 22)} UTC.`
            }
          ];
        }
      },
      {
        id: "CUSTOMS_DWELL",
        version: 1,
        name: "Customs clearance taking too long",
        evaluate(s, now) {
          const hits = [];
          if (s.actualDelivery) return hits;
          const flat = s.legs.flatMap((l) => l.milestones);
          let lastAct = -1;
          flat.forEach((m, i) => m.act != null && (lastAct = i));
          for (const l of s.legs) {
            const cc = l.milestones.find((m) => m.code === "CUSTOMS_CLEARED");
            if (!cc || cc.act != null) continue;
            if (flat.indexOf(cc) < lastAct) continue;
            const arr = l.milestones.find((m) => m.code === "DISCHARGED" && m.act != null) ?? l.milestones.find((m) => m.code === "ARRIVED" && m.act != null);
            if (!arr?.act) continue;
            const lim = (legSla(l).customsH ?? 48) * H;
            if (now - arr.act <= lim) continue;
            hits.push({
              legSeq: l.seq,
              openedAt: arr.act + lim,
              severity: now - arr.act > lim * 2 ? "critical" : "high",
              title: `In customs for ${fmtH((now - arr.act) / H)} at ${LOC[l.to]?.name}`,
              detail: `Arrived ${new Date(arr.act).toUTCString().slice(5, 22)} UTC; clearance target is ${fmtH(lim / H)}.`
            });
          }
          return hits;
        }
      },
      {
        id: "EWAY_EXPIRY",
        version: 1,
        name: "E-way bill expires before arrival",
        evaluate(s, now) {
          const hits = [];
          for (const l of s.legs) {
            const exp = l.details.ewayExpiresAt;
            if (l.mode !== "road" || typeof exp !== "number") continue;
            const arr = l.milestones[l.milestones.length - 1];
            if (arr.act != null) continue;
            const shift = s.predictedEta - s.plannedEta;
            const eta = arr.est ?? arr.plannedAt + shift;
            if (eta <= exp) continue;
            hits.push({
              legSeq: l.seq,
              openedAt: Math.min(now, Math.max(s.lastEventAt, exp - 24 * H)),
              severity: now > exp ? "high" : "medium",
              title: now > exp ? "E-way bill has expired in transit" : "E-way bill expires before arrival",
              detail: `E-way bill ${l.details.ewayBill ?? ""} valid until ${new Date(exp).toUTCString().slice(5, 22)} UTC; truck expected ${new Date(eta).toUTCString().slice(5, 22)} UTC. Extend it before expiry.`
            });
          }
          return hits;
        }
      },
      {
        id: "MISSING_MILESTONE",
        version: 1,
        name: "Milestone skipped in carrier data",
        evaluate(s, now) {
          if (s.actualDelivery && now - s.actualDelivery > 7 * 24 * H) return [];
          const flat = s.legs.flatMap((l) => l.milestones.map((m) => ({ m, l })));
          let lastAct = -1;
          flat.forEach((x, i) => x.m.act != null && (lastAct = i));
          for (let i = 0; i < lastAct; i++) {
            const { m, l } = flat[i];
            if (m.act != null) continue;
            const later = flat.slice(i + 1).find((x) => x.m.act != null);
            return [
              {
                legSeq: l.seq,
                openedAt: later.m.actRecordedAt ?? later.m.act,
                severity: "low",
                title: `${MILESTONE_LABEL[m.code]} never reported by ${l.mode === "road" ? "the transporter" : "the carrier"}`,
                detail: `${MILESTONE_LABEL[later.m.code]} arrived but ${MILESTONE_LABEL[m.code]} at ${LOC[m.locationId]?.name ?? m.locationId} is missing. Ask the carrier to resend it, or confirm it manually so plan-vs-actual reporting stays complete.`
              }
            ];
          }
          return [];
        }
      },
      {
        id: "POD_MISSING",
        version: 1,
        name: "Proof of delivery missing",
        evaluate(s, now) {
          if (!s.actualDelivery || s.podUploaded) return [];
          const lim = podHours(s.plan.clientId, CLIENT[s.plan.clientId]?.sla ?? "standard") * H;
          if (now - s.actualDelivery <= lim) return [];
          return [
            {
              legSeq: s.legs[s.legs.length - 1].seq,
              openedAt: s.actualDelivery + lim,
              severity: "low",
              title: "Proof of delivery not received",
              detail: `Delivered ${new Date(s.actualDelivery).toUTCString().slice(5, 22)} UTC; no POD after ${fmtH(lim / H)}. Billing is blocked until it arrives.`
            }
          ];
        }
      }
    ];
    RULES.push(
      ...["temp", "humidity", "shock", "door"].map((m) => ({
        id: SENSOR_RULE[m],
        version: 1,
        name: SENSOR_RULE_NAME[m],
        evaluate: (s, now) => sensorHits(s, m, now)
      }))
    );
  }
});

// src/kernel/freetime.ts
var init_freetime = __esm({
  "src/kernel/freetime.ts"() {
    init_ref();
  }
});

// src/kernel/docread.ts
var D2, DATE, REF;
var init_docread = __esm({
  "src/kernel/docread.ts"() {
    init_ref();
    init_intake();
    D2 = String.raw`[\dOolI|]`;
    DATE = String.raw`(${D2}{1,2}[-/.](?:${D2}{1,2}|[A-Za-z]{3})[-/.]${D2}{2,4}(?:[ T,]+${D2}{1,2}[:.]${D2}{2})?|\d{4}-\d\d-\d\d(?:[ T]\d{1,2}:\d\d)?)`;
    REF = String.raw`([A-Z0-9][A-Z0-9/-]{4,24})`;
  }
});

// src/kernel/whatsapp.ts
var init_whatsapp = __esm({
  "src/kernel/whatsapp.ts"() {
    init_docread();
  }
});

// src/kernel/intake.ts
var init_intake = __esm({
  "src/kernel/intake.ts"() {
    init_ids();
    init_ref();
    init_config();
    init_whatsapp();
  }
});

// src/kernel/taxmarkets.ts
var EU_COUNTRIES, EU, ENTITY_COUNTRIES, SAMPLE_SOURCE, SAMPLE_RATES;
var init_taxmarkets = __esm({
  "src/kernel/taxmarkets.ts"() {
    EU_COUNTRIES = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
    EU = new Set(EU_COUNTRIES);
    ENTITY_COUNTRIES = ["GB", ...EU_COUNTRIES, "US"];
    SAMPLE_SOURCE = "Sample figure for practice, not checked against current law";
    SAMPLE_RATES = [
      ...[
        ["DE", 19],
        ["GB", 20],
        ["NL", 21],
        ["FR", 20],
        ["BE", 21],
        ["IE", 23],
        ["IT", 22],
        ["ES", 21],
        ["PL", 23]
      ].map(([country, pct]) => ({ country, pct, source: SAMPLE_SOURCE, asOf: "2026-01-01", sample: true })),
      ...[
        ["NJ", 6.625],
        ["NY", 4],
        ["TX", 6.25],
        ["CA", 7.25],
        ["IL", 6.25],
        ["GA", 4]
      ].map(([region, pct]) => ({ country: "US", region, pct, source: SAMPLE_SOURCE, asOf: "2026-01-01", sample: true }))
    ];
  }
});

// src/kernel/gst.ts
var init_gst = __esm({
  "src/kernel/gst.ts"() {
  }
});

// src/kernel/billing.ts
var init_billing = __esm({
  "src/kernel/billing.ts"() {
    init_audit();
    init_sim();
    init_ref();
    init_taxmarkets();
    init_gst();
  }
});

// src/kernel/sheets.ts
var D3, XL_EPOCH;
var init_sheets = __esm({
  "src/kernel/sheets.ts"() {
    init_orders();
    init_ref();
    init_lanes();
    init_intake();
    init_ids();
    init_metrics();
    init_gst();
    init_taxmarkets();
    D3 = 24 * 36e5;
    XL_EPOCH = Date.UTC(1899, 11, 30);
  }
});

// src/kernel/surcharges.ts
var H3, IST;
var init_surcharges = __esm({
  "src/kernel/surcharges.ts"() {
    init_billing();
    init_audit();
    init_sheets();
    init_ref();
    init_intake();
    H3 = 36e5;
    IST = 5.5 * H3;
  }
});

// src/kernel/audit.ts
var init_audit = __esm({
  "src/kernel/audit.ts"() {
    init_freetime();
    init_ref();
    init_ids();
    init_orders();
    init_sim();
    init_intake();
    init_surcharges();
  }
});

// src/kernel/decisioncheck.ts
var CHECK_DEFINITION;
var init_decisioncheck = __esm({
  "src/kernel/decisioncheck.ts"() {
    CHECK_DEFINITION = {
      name: "Value of checking a recovery move",
      definition: "A move costs C even if a prerequisite fails. It avoids estimated loss B only if the prerequisite holds (chance p). The better immediate choice is worth max(0, pB \u2212 C). A reliable answer before paying is worth p \xD7 max(0, B \u2212 C) before the cost of checking and waiting. Their difference peaks at p = C/B when B exceeds C. For imperfect replies, weight the best choice after each reply by its probability using the assumed true and false confirmation rates. Multiply the gain from a reply by the chance of hearing back before the stop time. Silence leaves the immediate choice available. Checking costs apply either way. Break-even response probability is overhead divided by the gain from a reply. Sensitivity groups adjacent whole percentages with the same choice, holding other inputs fixed. Each move is assessed alone. These are scenarios, not measured savings."
    };
  }
});

// src/kernel/weather.ts
var WEATHER_KINDS, WEATHER_LEVELS, WEATHER_KIND_LABEL, R2, WEATHER_ROAD_SHARE, WEATHER_PORT_H;
var init_weather = __esm({
  "src/kernel/weather.ts"() {
    init_ref();
    init_ids();
    WEATHER_KINDS = ["rain", "flood", "cyclone", "fog", "heat"];
    WEATHER_LEVELS = ["yellow", "orange", "red"];
    WEATHER_KIND_LABEL = { rain: "Heavy rain", flood: "Flood", cyclone: "Cyclone", fog: "Dense fog", heat: "Heat wave" };
    R2 = Math.PI / 180;
    WEATHER_ROAD_SHARE = {
      rain: { yellow: 0.1, orange: 0.25, red: 0.5 },
      flood: { yellow: 0.25, orange: 0.5, red: 1 },
      cyclone: { yellow: 0.25, orange: 0.5, red: 1 },
      fog: { yellow: 0.1, orange: 0.2, red: 0.35 },
      heat: { yellow: 0.05, orange: 0.1, red: 0.15 }
    };
    WEATHER_PORT_H = {
      rain: { yellow: 12, orange: 24, red: 40 },
      flood: { yellow: 12, orange: 24, red: 48 },
      cyclone: { yellow: 24, orange: 48, red: 96 },
      fog: { yellow: 6, orange: 12, red: 24 },
      heat: { yellow: 0, orange: 0, red: 0 }
    };
  }
});

// src/kernel/analytics.ts
var init_analytics = __esm({
  "src/kernel/analytics.ts"() {
    init_audit();
    init_sla();
    init_sim();
    init_lanes();
    init_ids();
    init_ref();
  }
});

// src/kernel/metrics.ts
function wilson(k, n) {
  if (!n) return [NaN, NaN];
  const z = 1.96, p = k / n, d = 1 + z * z / n;
  const c = p + z * z / (2 * n), w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, (c - w) / d), Math.min(1, (c + w) / d)];
}
function medianRange(s) {
  const n = s.length;
  if (n < 6) return null;
  const h = 0.98 * Math.sqrt(n);
  return [s[Math.max(0, Math.floor(n / 2 - h))], s[Math.min(n - 1, Math.ceil(n / 2 + h))]];
}
var rowChainKg, sorted, quant, inr, hrs, grace, MEASURES, MEASURE, RISK_FOUND, INVOICE_FOUND, VOLUME_MISS, RATE_MISS, SHARE_MISS, OTHER_DEFINITIONS, place, weekStart, dayFmt, DIMENSIONS, DIMENSION;
var init_metrics = __esm({
  "src/kernel/metrics.ts"() {
    init_audit();
    init_ref();
    init_decisioncheck();
    init_weather();
    init_sla();
    init_carbon();
    init_analytics();
    rowChainKg = (r) => chainKg({ estimatedKg: r.co2Kg, measuredKg: r.co2MeasuredKg ?? 0 });
    sorted = (a) => [...a].sort((x, y) => x - y);
    quant = (s, p) => {
      if (!s.length) return NaN;
      const i = (s.length - 1) * p;
      const lo = Math.floor(i);
      return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
    };
    inr = (v) => Math.abs(v) >= 1e7 ? `\u20B9${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `\u20B9${(v / 1e5).toFixed(2)} lakh` : `\u20B9${Math.round(v).toLocaleString("en-IN")}`;
    hrs = (v) => {
      const a = Math.abs(v);
      const t = a >= 48 ? `${(a / 24).toFixed(1)} d` : `${a.toFixed(a < 10 ? 1 : 0)} h`;
      return Math.abs(v) < 0.05 ? "on plan" : v > 0 ? `${t} late` : `${t} early`;
    };
    grace = ["ocean", "air", "road"].map((m) => `${MODE_LABEL[m].toLowerCase()} ${MODE_SLA[m].etaDriftH} h`).join(", ");
    MEASURES = [
      {
        id: "shipments",
        name: "Shipments delivered",
        short: "Delivered",
        unit: "shipments",
        kind: "count",
        definition: "Shipments whose final delivery was recorded inside the period. Shipments still in transit are not counted.",
        calc: (r) => ({ value: r.length, n: r.length }),
        format: (v) => v.toLocaleString("en-IN")
      },
      {
        id: "onTime",
        name: "On-time rate",
        short: "On time",
        unit: "%",
        kind: "rate",
        better: "high",
        definition: `Share of delivered shipments that arrived on time. On time means within the mode's grace of the planned delivery (${grace}), or by the order's required date where the shipment came from an order. The range is a 95% Wilson interval: with few shipments it is wide.`,
        calc: (r) => {
          const k = r.filter((x) => x.onTime).length;
          const [lo, hi] = wilson(k, r.length);
          return { value: r.length ? k / r.length : null, n: r.length, lo, hi };
        },
        format: (v) => `${(v * 100).toFixed(v > 0.995 || v < 5e-3 ? 0 : 1)}%`
      },
      {
        id: "delay",
        name: "Median delivery against plan",
        short: "Median vs plan",
        unit: "hours",
        kind: "median",
        better: "low",
        definition: "The middle shipment\u2019s actual delivery minus its planned delivery. Half the shipments did better than this and half worse. A median is used because a few very late shipments would distort an average. The range comes from the shipments ranked around the middle.",
        calc: (r) => {
          const s = sorted(r.map((x) => x.delayH));
          const m = medianRange(s);
          return { value: s.length ? quant(s, 0.5) : null, n: s.length, lo: m?.[0], hi: m?.[1] };
        },
        format: hrs
      },
      {
        id: "cost",
        internal: true,
        name: "Freight cost",
        short: "Cost",
        unit: "INR",
        kind: "sum",
        definition: "Contract cost of the delivered shipments\u2019 legs: the tendered rate where the load was tendered, otherwise the published rate card, plus charges that follow from events (demurrage, storage). Converted to INR at the rates finance has set. Shipments with no applicable rate are left out, and the count shows how many were priced.",
        calc: (r) => {
          const p = r.filter((x) => x.costInr != null);
          return { value: p.length ? p.reduce((a, x) => a + x.costInr, 0) : null, n: p.length };
        },
        format: inr
      },
      {
        id: "costPerKg",
        internal: true,
        name: "Cost per kg shipped",
        short: "Cost / kg",
        unit: "INR per kg",
        kind: "ratio",
        better: "low",
        definition: "Freight cost divided by the gross weight of the same shipments. Only shipments with an applicable rate are included, in both the cost and the weight.",
        calc: (r) => {
          const p = r.filter((x) => x.costInr != null);
          const kg = p.reduce((a, x) => a + x.kg, 0);
          return { value: kg ? p.reduce((a, x) => a + x.costInr, 0) / kg : null, n: p.length };
        },
        testOn: (r) => r.costInr != null && r.kg > 0 ? r.costInr / r.kg : null,
        format: (v) => `\u20B9${v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0)}`
      },
      {
        id: "costPerShipment",
        internal: true,
        name: "Cost per shipment",
        short: "Cost / shipment",
        unit: "INR per shipment",
        kind: "ratio",
        better: "low",
        definition: "Freight cost divided by the number of delivered shipments with an applicable rate (#800). Shipments with no rate are left out of both, and the count shows how many were priced. It moves with the mix of modes and distances, so a change is tested shipment by shipment.",
        calc: (r) => {
          const p = r.filter((x) => x.costInr != null);
          return { value: p.length ? p.reduce((a, x) => a + x.costInr, 0) / p.length : null, n: p.length };
        },
        testOn: (r) => r.costInr,
        format: inr
      },
      {
        id: "revenue",
        internal: true,
        name: "Revenue",
        short: "Revenue",
        unit: "INR",
        kind: "sum",
        definition: "What clients are charged for the delivered shipments, before GST, worked out from the client rates in force at delivery: carrier cost plus a percentage, or agreed amounts per kg, TEU, km or shipment. A shipment with a leg that no client rate covers is left out, and the count shows how many were priced.",
        calc: (r) => {
          const p = r.filter((x) => x.revenueInr != null);
          return { value: p.length ? p.reduce((a, x) => a + x.revenueInr, 0) : null, n: p.length };
        },
        format: inr
      },
      {
        id: "margin",
        internal: true,
        name: "Gross margin",
        short: "Margin",
        unit: "INR",
        kind: "sum",
        better: "high",
        definition: "Revenue minus the contract cost of the same shipments, plus anything recovered from carriers on settled claims. Only shipments with both a revenue and a cost are included. It is a gross figure: it takes no account of staff, systems or overheads.",
        calc: (r) => {
          const p = r.filter((x) => x.revenueInr != null && x.costInr != null);
          return { value: p.length ? p.reduce((a, x) => a + x.revenueInr - x.costInr + (x.recoveredInr ?? 0), 0) : null, n: p.length };
        },
        format: inr
      },
      {
        id: "marginPct",
        internal: true,
        name: "Gross margin rate",
        short: "Margin %",
        unit: "% of revenue",
        kind: "ratio",
        better: "high",
        definition: "Gross margin (with recovered claims) divided by revenue, for shipments that have both a revenue and a cost.",
        calc: (r) => {
          const p = r.filter((x) => x.revenueInr != null && x.costInr != null);
          const rev = p.reduce((a, x) => a + x.revenueInr, 0);
          return { value: rev ? p.reduce((a, x) => a + x.revenueInr - x.costInr + (x.recoveredInr ?? 0), 0) / rev : null, n: p.length };
        },
        format: (v) => `${(v * 100).toFixed(1)}%`
      },
      {
        id: "co2",
        estimate: true,
        name: "Estimated emissions",
        short: "CO2e",
        unit: "kg CO2e",
        kind: "sum",
        better: "low",
        definition: "Well-to-wheel CO2e of the delivered shipments that rests on an estimate: tonne-km of each leg multiplied by a placeholder intensity for its mode with a simulated carrier index, plus all handling at hubs, on the structure of ISO 14083 and the GLEC Framework. Legs on a carrier figure or a team-entered GLEC default are counted under Measured emissions instead; the two are never added.",
        calc: (r) => ({ value: r.length ? r.reduce((a, x) => a + x.co2Kg, 0) : null, n: r.length }),
        format: (v) => v >= 1e3 ? `${(v / 1e3).toFixed(1)} t` : `${Math.round(v)} kg`
      },
      {
        id: "co2Measured",
        name: "Measured emissions",
        short: "CO2e, measured",
        unit: "kg CO2e",
        kind: "sum",
        better: "low",
        definition: "Well-to-wheel CO2e of moving the delivered shipments on legs with a carrier figure or a team-entered GLEC default: tonne-km multiplied by that figure. No value where no leg has one. Never added to Estimated emissions, which holds every other leg and all hub handling.",
        calc: (r) => {
          const kg = r.reduce((a, x) => a + (x.co2MeasuredKg ?? 0), 0);
          return { value: kg > 0 ? kg : null, n: r.filter((x) => (x.co2MeasuredKg ?? 0) > 0).length };
        },
        format: (v) => v >= 1e3 ? `${(v / 1e3).toFixed(1)} t` : `${Math.round(v)} kg`
      },
      {
        id: "intensity",
        estimate: true,
        name: "Emission intensity",
        short: "g CO2e / t-km",
        unit: "g CO2e per tonne-km",
        kind: "ratio",
        better: "low",
        definition: "Everything the shipments emitted, whichever factor each leg used, divided by the tonne-km they moved: a rate for the whole chain, not a tonnage. It allows freight of different sizes and distances to be compared; air freight raises it sharply.",
        calc: (r) => {
          const t = r.reduce((a, x) => a + x.tkm, 0);
          return { value: t ? r.reduce((a, x) => a + rowChainKg(x), 0) * 1e3 / t : null, n: r.length };
        },
        testOn: (r) => r.tkm > 0 ? rowChainKg(r) * 1e3 / r.tkm : null,
        format: (v) => `${v.toFixed(v < 100 ? 1 : 0)} g`
      },
      {
        id: "exceptions",
        name: "Exceptions per shipment",
        short: "Exceptions / shipment",
        unit: "per shipment",
        kind: "ratio",
        better: "low",
        definition: "Exceptions raised on the delivered shipments at any point in their journey, divided by the number of shipments. It counts every rule that fired, whether or not it was later resolved.",
        calc: (r) => ({ value: r.length ? r.reduce((a, x) => a + x.exceptions, 0) / r.length : null, n: r.length }),
        testOn: (r) => r.exceptions,
        format: (v) => v.toFixed(2)
      },
      {
        id: "weight",
        name: "Weight shipped",
        short: "Weight",
        unit: "tonnes",
        kind: "sum",
        definition: "Gross weight of the delivered shipments, in tonnes.",
        calc: (r) => ({ value: r.length ? r.reduce((a, x) => a + x.kg, 0) / 1e3 : null, n: r.length }),
        format: (v) => `${v.toFixed(v < 100 ? 1 : 0)} t`
      }
    ];
    MEASURE = Object.fromEntries(MEASURES.map((m) => [m.id, m]));
    RISK_FOUND = {
      id: "riskFound",
      name: "Late among those ranked riskiest",
      short: "Late among riskiest",
      unit: "%",
      kind: "rate",
      better: "high",
      definition: "Of the fifth of shipments a method ranked most likely to be late, the share that were late, on shipments it had not learned from. Late follows the on-time rule; a shipment past its limit and still not delivered counts as late. The range is a 95% Wilson interval. Two methods are compared on the same shipments, and one is called better only when chance alone would rarely produce the difference.",
      calc: (r) => {
        const k = r.filter((x) => !x.onTime).length;
        const [lo, hi] = wilson(k, r.length);
        return { value: r.length ? k / r.length : null, n: r.length, lo, hi };
      },
      format: (v) => `${Math.round(v * 100)}%`
    };
    INVOICE_FOUND = {
      ...RISK_FOUND,
      id: "invoiceFound",
      name: "Invoices with something found, among the most unusual",
      short: "Found among most unusual",
      definition: "Of the fifth of carrier invoices a method ranked most unusual, the share where the freight audit found an overbilled, unexpected or duplicate line that nobody has accepted, or a person disputed the invoice. The method never sees what the audit found. The range is a 95% Wilson interval. Two methods are compared on the same invoices, and one is called better only when chance alone would rarely produce the difference."
    };
    VOLUME_MISS = {
      id: "volumeMiss",
      name: "Average miss of a volume forecast",
      short: "Average miss",
      unit: "shipments a week",
      kind: "ratio",
      better: "low",
      definition: "The forecast is made again from each of up to 12 past dates, seeing only the weeks before it, for the same 4 weeks ahead as today\u2019s. The miss is how far each week was from its forecast, either way, averaged over the 4 weeks and then over the dates. The range is a 95% interval over the dates. Two ways of forecasting are compared on the same dates by a rank test; the dates overlap, so a small difference should not be read into.",
      testOn: (r) => r.etaMissH ?? null,
      calc: (r) => {
        const xs = r.map((x) => x.etaMissH).filter((v) => v != null);
        if (!xs.length) return { value: null, n: 0 };
        const m = xs.reduce((a, b) => a + b, 0) / xs.length;
        const half = xs.length > 1 ? 1.96 * Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) / xs.length) : 0;
        return { value: m, n: xs.length, lo: Math.max(0, m - half), hi: m + half };
      },
      format: (v) => v.toFixed(1)
    };
    RATE_MISS = {
      ...VOLUME_MISS,
      id: "rateMiss",
      name: "Average miss of a rate forecast",
      unit: "% of the price",
      definition: "The forecast is made again from each of up to 12 past dates, seeing only the weeks before it, for the same 4 weeks ahead as today\u2019s. The miss is how far the week\u2019s middle price was from its forecast, either way, as a share of that price, averaged over the weeks that have enough prices and then over the dates. The range is a 95% interval over the dates. Two ways of forecasting are compared on the same dates by a rank test; the dates overlap, so a small difference should not be read into.",
      format: (v) => `${(v * 100).toFixed(1)}%`
    };
    SHARE_MISS = {
      ...VOLUME_MISS,
      id: "shareMiss",
      name: "Average miss of a carrier outlook",
      unit: "percentage points",
      definition: "The outlook is made again for each carrier from past dates 4 weeks apart, seeing only the weeks before each, for the same 4 weeks ahead as today\u2019s. The miss is how far the share of legs on time in those 4 weeks was from the outlook, either way, in percentage points, averaged over carriers and dates; a period with fewer than 5 finished legs is not scored. The range is a 95% interval. Two ways are compared on the same carriers and dates by a rank test.",
      format: (v) => `${(v * 100).toFixed(1)} points`
    };
    OTHER_DEFINITIONS = {
      agentAgreement: { name: "Agreed with people in shadow", definition: "In shadow mode an agent records what it would have done and shows nobody. Of the cases a person has since decided, the share they decided the same way, with its 95% range. Cases nobody has decided yet are left out. Agreement is not proof that either was right." },
      agentTimeSaved: { name: "Time saved by agents (estimate)", definition: "For the last 30 days: each action an agent proposed that was carried out, times the minutes that kind of action is assumed to take a person. The assumption is stated on each job. The time a person spent deciding is not taken off, so it is the most it could be. An estimate, never added to a measured figure." },
      agentTurnedOut: { name: "Agent choices that turned out well", definition: "Of the actions agents proposed that were carried out and whose outcome is known, the share that turned out well, with its 95% range. Each job says what counts as well, from what the log recorded afterwards. Outcomes not known yet are left out. In the sandbox every case is simulated. What would have happened without the agent is not measured." },
      dayMore: { name: "Cost of one more day (estimate)", definition: "What lateness would cost on a shipment if it landed one day later than it is now predicted to: its own cost of lateness (client penalty, stock-out and line stoppage as entered, up to the cap) at the days it is already past its allowance plus one. Where nothing is agreed or entered, the flat figure per client tier stands in, an assumption. A delivered shipment has none. For several exceptions, each shipment counts once. Not a forecast that the day will be lost. Internal." },
      planPaths: { name: "Total cost of a recovery path (estimate)", definition: "For one set of moves within an ops room plan's candidates: the assumed price of the moves plus the cost of lateness in each of 200 simulated futures of the shipments in the incident's path. Shown as the mean with the 10th to 90th percentile of the futures. On time is the mean share of those shipments that arrive within their allowance, with the 10th to 90th percentile of late deliveries. Moving an assumption rescales the same futures: lateness terms and move prices by a multiple, and the chance the moves come off by mixing in the futures of doing nothing, with the moves still paid for. Which moves are in each path does not change. Internal." },
      longBaseline: { name: "Long-horizon baseline volume (estimate)", definition: "Shipments a month per client and lane family (main mode, and domestic, import, export or cross-trade against India) carried 24 to 36 months forward (kernel/longplan.ts). The level is the mean of the last complete months with shipments, up to six, with an 80% range from their spread (this month to date scaled to a month when none is complete). The yearly trend comes from the demand plan against the same months a year before in its sales history (per day, the median over series-months of the client, or of all series), else a log-linear fit to at least six months of shipments, else 0% with the admin-set spread. Low, middle and high grow at the low, middle and high trend. An estimate: measured history is shown beside it and never added to it." },
      longNewBusiness: { name: "New business, weighted (estimate)", definition: "For each client in the lifecycle pipeline before run (design, proposal, contract, implementation), the shipments a month the team recorded for it, from its first month and ramping up evenly over its ramp-up months, times the admin-set chance of its stage. A pipeline client with no recorded volume adds nothing and is listed. The range is the recorded low and high times the same chance." },
      longLost: { name: "Lost business at renewal (estimate)", definition: "For each contracted client whose renewal falls inside the horizon and that is in renewal or whose lifecycle health is below the admin-set threshold: its baseline volume from the renewal month on, times the admin-set chance of losing it." },
      longCapacityGap: { name: "Capacity gap (estimate)", definition: "For sites, fleet and docks: the net plan (baseline plus weighted new business less lost business) times the share of shipments that use the resource, less the capacity held (docks: doors \xD7 slots a day \xD7 working days from each dock setup; sites and fleet: recorded shipments a month) plus planned investments from the month they come into service. Short when the middle need is above the middle held, at risk when the high need is above the low held. With nothing held on record the gap is not judged. Quarters show the busiest month." },
      longInvestment: { name: "Capacity investment cost (estimate, internal)", definition: "The recorded cost to put a site, fleet or automation investment into service, as low, middle and high in INR with its assumption, counted in the quarter it comes into service. A network design candidate carries the sample yearly fixed cost of the facility it opens. Internal: never shown to a client, never added to measured spend." },
      recoveryRate: { name: "Recovered against freight spend", definition: "Recoveries realised in the period (a credit note received, a deduction from a later payment run, or a refund, with its reference; kernel/recovery.ts) in INR at the rate on the day each came back, as a share of approved carrier spend in the same period (invoices approved or exported, by approval date, at their approved amount). Asked, acknowledged and agreed amounts do not count. The range is a 95% bootstrap interval over the realised recoveries (2,000 resamples, spend held fixed). Prevention is never added." },
      moneyFlow: { name: "Where the money goes", definition: "Every carrier invoice received, at its billed total in INR at the app\u2019s exchange rates (kernel/moneyflow.ts). Each line is split into what the contract supports and what was questioned: the part over contract, already included, with no contract basis or billed twice (these four add up to Overbilling caught), and lines with no evidence or no shipment, in full. Where it stands: in dispute (the disputed amount), credit recovered (adds up to Credits recovered), cut before approval (approved for less with no credit), approved as billed, or still open. A credit, a cut or a dispute is taken from the disputed lines first, then the other questioned ones; more than that is shown as beyond the questioned lines. For recoveries: the amount asked on every case by type, split by the case\u2019s step; a case that came back for less than was asked is split into what came back and the rest. One invoice\u2019s steps: the contract price with passed-through tax, plus the difference on each charge, is the billed total. Sums of recorded amounts, not rates, so no range. Internal." },
      recoveryRealised: { name: "Cases realised", definition: "Of the recovery cases closed in the period (realised, rejected or written off), the share realised. The range is a 95% Wilson interval. Asked against realised compares the amounts asked on the realised cases with what came back; its range is a 95% bootstrap interval over those cases." },
      recoveryTime: { name: "Time to realise", definition: "Days from raising a recovery case to the money coming back, for cases realised in the period: the median with its distribution-free range (none under 6 cases)." },
      recoveryPrevention: { name: "Prevention (overbilling stopped before payment)", definition: "For carrier invoices approved in the period for less than they billed, the difference in INR, split across clients by the flagged lines\u2019 shipments. An invoice any recovery case covers is left out, so nothing is counted both as prevented and recovered. Measured, but never added to recoveries: shown on its own line." },
      gainshareFee: { name: "Gainshare fee", definition: "Per client per month: each recovery realised that month times the share in the client\u2019s gainshare terms for its type (the general share when the type has none), plus, only where the terms charge it, prevention times its share, on its own line. The cap and the minimum are for the terms\u2019 period (month, quarter or year): the fee is cut so the period\u2019s fees stay within the cap, and in the period\u2019s last month topped up to the minimum. Before GST; the share invoice goes through client billing, which adds GST. The client sees its recoveries and the fee." },
      euCarbonBilled: { name: "EU carbon surcharges billed", definition: "The EU ETS and FuelEU Maritime lines on carrier invoices, in INR at the rate on the day, for ocean legs that departed in the period, by client, lane or carrier. What the carriers billed, whether or not the contract allows it. Never added to the estimate beside it." },
      euCarbonEstimate: { name: "EU carbon surcharges estimated", definition: "For ocean legs that departed in the period and load or discharge in the EU or EEA (kernel/eucarbon.ts): the lowest and highest cost of allowances (EU ETS) and of the FuelEU penalty for the cargo, from the leg\u2019s well-to-wheel emissions, the share the rules put in scope for the voyage and year, and the allowance prices on record in the 120 days before departure. The low and high ends are summed on their own, in INR. A leg with no price on record has no ETS estimate and is counted as missing. An estimate, not a figure to pay." },
      recoveryFindings: { name: "Recovery findings (not yet in a case)", definition: "What the rule-based detectors (kernel/findings.ts) find owed back that no recovery case holds yet, in INR at the rate on the day: service failure credits (the guarantee on the rate card times the leg\u2019s contract base freight, when the carrier\u2019s own delay passes its hours), demurrage disputes (days the container was released late, inside the chargeable days, at the card\u2019s daily rate, at most the line), weight corrections (billed kg above our chargeable weight times the billed rate a kg, past 2% or 5 kg), volume tiers (the month\u2019s billed base freight, at most the contract price, above the tier price), index errors (fuel above the clause, or rupees above finance\u2019s rate on the invoice date, past 0.5% and \u20B950), overpayments (a paid invoice paid again, or paid above its approved amount), GST input credit (tax on carrier invoices missing from or short on the imported supplier statement) and the monthly post-payment audit (the prospect audit\u2019s recoverable amount on invoices paid in full). Counts and sums of amounts that could be asked, per type; each invoice line counts in one case at most. Not recovered money: only a realised case counts as recovered. GST input credit is a matching report, not tax advice." },
      dataSharingRows: { name: "Rows that would be shared (data-sharing preview)", definition: "The rows each switched-on use would hand to the pooled data store (kernel/datasharing.ts), from the last 365 days. Records are grouped by lane as regions (a zone of India, or the country elsewhere), mode and ISO week, plus: for benchmarks the source (accepted load tender, or the base freight of an approved carrier invoice, per unit as in the own index) and unit, shown as the middle price rounded to two significant figures; for the marketplace shipments by planned start, with the total weight as a band; for models delivered shipments by delivery week, with the median planned transit (first planned milestone to planned delivery) and median delay (actual less planned delivery), each rounded to half a day; for lessons resolved exceptions by rule, mode and closing reason, with the median hours from opening to resolving. A group is kept only with at least 3 records from at least 2 clients and no client above 75% of them; the rest are counted as held back. Counts and rounded medians, not measures to compare: no range is shown." },
      dataIndices: { name: "Lane rate and reliability indices (simulated)", definition: "Sandbox-only practice indices (kernel/dataindices.ts) from simulated opted-in contributions, by region lane, mode, unit and ISO week. A rate, transit or on-time figure is shown only with at least 5 teams and 20 observations and no team supplying more than 40% of them. Rate is the median rupees for the unit rounded to two significant figures, transit the median actual days rounded to half a day, and on time the share delivered by the planned time rounded to a whole percent; each carries its quarter-point range and team and observation counts. Team, client and carrier names, references, revenue, cost to serve and margin never enter a row. Simulated figures are not market data; a live licensed API is not built in this slice." },
      knowHowGood: { name: "Good outcomes (handled cases)", definition: "Of the cases a person resolved (kernel/knowhow.ts): an exception resolved and not reopened, where reopened means it was resolved again, or acknowledged, handed on or worked on its playbook, after the first resolution; an invoice dispute settled with a credit and disputed once; a claim settled with something recovered. A case counts against whoever wrote its first resolution (in the sandbox the simulator\u2019s steps are credited to practice names by shift). The range is a 95% Wilson interval. Time to resolve is opening to the last resolution, shown as the median with its distribution-free range (none under 6 cases). Recovery cost is the sum of the recovery moves ordered on the shipment while the exception was open, in INR." },
      knowHowExperienced: { name: "Experienced colleague", definition: "Someone with at least 10 resolved cases whose share of good outcomes has a 95% Wilson range starting at 70% or more, and who has not opted out of being used as an example. Comparisons by kind of case set experienced colleagues against everyone else, with case counts; under 5 cases a group is called too small to compare." },
      knowHowDraft: { name: "Playbook draft from experience", definition: "For each kind of case, the steps taken before the first resolution (playbook ticks, notes, hand-offs, escalations, recovery moves, client notices; acknowledging is left out), in the order first taken, are grouped. The commonest group among experienced colleagues\u2019 good cases becomes a draft once at least 5 such cases share it, with each step\u2019s median time from opening and a closing step with their commonest resolution. The share of good outcomes among every case with the same steps is shown with its range. A draft is a suggestion: only a reviewer\u2019s PLAYBOOK_DRAFT_PUBLISHED puts it in the team\u2019s playbook. Built on simulated practice history in the sandbox." },
      prospectRecoverable: { name: "Recoverable on the contract (prospect audit)", definition: "In the free invoice audit of a prospect\u2019s own files (kernel/prospect.ts), the sum over invoice lines of what was billed above what the contract supports: the amount over the rate card on a line billed above it (outside the freight audit\u2019s tolerance), the whole line where it was billed twice (an invoice number already received, the same line twice on one invoice, or a line already billed on an earlier invoice) or has no basis in the rate card, the GST billed above 5, 12 or 18% of the freight or by a carrier under reverse charge, and an invoice total above its lines. In INR at the app\u2019s exchange rates. The part that holds only if the rate sheet lists every charge the contract allows is shown on its own. Invoices that look like another under a new number are listed as worth asking about and never added. Lines the audit could not check are listed with the reason and not counted either way." },
      parcelChargeable: { name: "Parcel chargeable weight", definition: "For a parcel on a parcel service (kernel/parcel.ts): per piece the larger of its actual weight and its volumetric weight (length \xD7 width \xD7 height in cm \xF7 the service\u2019s divisor in cm\xB3 per kg), summed over the pieces and rounded up to the service\u2019s weight step. Sizes come from what was typed, the product master\u2019s package, or the order line\u2019s weight and volume, and each piece says which." },
      parcelPrice: { name: "Parcel price", definition: "The price on the published rate sheet version: the zone from the destination and origin pincode prefixes (the longest matching prefix), the first weight slab that holds the chargeable weight (beyond the last slab, its extra steps), fuel as a percentage of that freight, and COD as a percentage of the cash collected with a minimum. Excludes GST. A sample sheet is made up and says so." },
      parcelOnTime: { name: "Parcel service on time", definition: "Of a service\u2019s parcels with a delivery recorded (typed or imported), the share delivered by the end of the day, India time, the zone\u2019s promised days after booking. Calendar days; holidays are not taken out. The range is a 95% Wilson interval; none is shown with no delivered parcels." },
      parcelOverbilled: { name: "Parcel invoice above the sheet", definition: "For each parcel invoice line matched to a parcel of ours: billed freight, fuel and COD less what the sheet version the parcel was booked on gives for our zone and our chargeable weight, when above \u20B91. Called a zone error when the billed zone differs from ours, else a weight error when the billed weight is above our chargeable weight, else a price above the slab." },
      prospectLineFindings: { name: "Lines with a finding (prospect audit)", definition: "Invoice lines with at least one finding, as a share of the lines checked against the contract; lines that could not be checked are left out. The range is a 95% Wilson interval." },
      sharedLoadSaving: { name: "Shared load saving", definition: "For open orders of two or more clients on one route, ready within 7 days of each other, on a lane that serves every one of them: the cost of moving them as one load (the load planner\u2019s best-ranked quote for each leg, internal) is split between the clients by the rule an admin chose, by weight, by volume or by pallet space (one pallet per 1.6 cbm, rounded up per order). A client\u2019s saving is the cost of its own orders as one load of their own, less its share. A pool is offered only when every client saves and nobody misses a required date. CO2e saved is an estimate: a truck or container emits about the same full or not, so a client saves its own units\u2019 trips less its share of the shared units\u2019 trips. A client is shown only its own share and its saving as a percentage and in CO2e, never a cost or another client. No range: these are quotes, not measurements." },
      hexHeat: { name: "Hexagon heatmap (Lanes map)", definition: "Things counted per H3 hexagon at resolution 3 (about 140 km across). Shipments now: tracked shipments not yet delivered, each placed where it is at the workspace clock, from its milestone times as on the globe (actual, else the carrier\u2019s estimate, else the plan shifted by the carried delay), or where it starts when it has not. Open exceptions: open and acknowledged exceptions, each placed where its shipment is. Colours are five even steps from the emptiest cell shown to the fullest. A count, not a rate: a busy port is bright because more passes through it. Road legs are drawn as straight lines between their ends, so a shipment on a road leg is placed on that line, not on the road." },
      roadTransitTime: { name: "Road transit time (estimate)", definition: "For a truck leg (kernel/roadtime.ts): driving is the km on each class of road on the routed route (motorway, trunk, primary, secondary, and km off the main roads, including the stretch from each place to the nearest junction) divided by a truck speed for that class, set by an admin or, until then, the stated defaults (50, 42, 32 and 25 km/h, and 25 km/h off the main roads: assumptions). A rest stop (30 minutes unless set) follows every 4 hours of driving unless set; a delivery stop counts as a break. With the night rest on, no driving between its hours (India time). A truck reaching a city during a no-entry window for its size (from its payload: light up to 3.5 t, medium up to 10 t, heavy above) waits at the edge until the window ends; the windows are entered by the team with a source and the day checked, not presented as current law. Driving, stops and rest, and waiting are shown apart. An estimate, not a measured time." },
      agentBookingOnTime: { name: "On time, booked by the Carrier desk", definition: "Of the legs the Carrier desk booked (kernel/bookingagent.ts) that have finished, the share whose last step came within the mode\u2019s allowance of plan, by the same rule as every carrier\u2019s legs (legOnTime), with its 95% range. Bookings made alone and those a person approved are counted apart. Cancelled bookings are left out. It books in the sandbox only, so every booking counted is simulated." },
      agentNegotiationGain: { name: "Price fall, negotiated by the Carrier desk", definition: "Of the negotiations the Carrier desk settled (kernel/negotiation.ts), the median of how much lower the last price was than the carrier\u2019s first bid, as a share of that bid, with the lowest and highest. A negotiation settles when the carrier\u2019s best price is between the floor and the ceiling. Those that went to a person or were stopped are counted, not measured. A lower bid is not yet money saved: the bid still has to be awarded. Carriers are simulated, so every figure is." },
      replanGain: { name: "Re-planning gain (estimate)", definition: "For an approved truck trip still being planned (no tender out, departure to come), the trips as approved are timed and priced again on the facts as they stand (orders cancelled left out; orders for the same site, client and day added since the approval each on a truck of their own), and the trip planner plans the same orders afresh, both on the same road km, road speeds, rests, no-entry hours, minutes a stop and sample truck rates as Orders \u2192 Trips. The gain is the approved plan less the new one: late stops (a stop is late when the truck reaches it after the earliest time its orders are needed), trucks, road km and cost (the truck rate per km to the last stop, at least its minimum; the empty run home not priced). A weather warning on a place makes driving to or from it slower by the share assumed for its kind and level (the delay assumed from a weather warning). A change is proposed only when the late stops fall by at least the admin-set number, or, with no more late stops and no higher cost, trucks, km or cost fall by at least theirs (1 late stop, 1 truck, 25 km and \u20B92,000 until an admin sets them: assumptions). Estimates from one plan against another, not measurements, so no range; internal." },
      shouldCost: { name: "Should-cost a trip (estimate)", definition: "What one loaded truck trip on a lane ought to cost, from its inputs (kernel/shouldcost.ts): fuel (road km \xF7 the truck\u2019s km per litre \xD7 the diesel price, the same weekly price the fuel clauses use, or a place\u2019s own price), tolls entered for the lane and truck, the driver\u2019s wage and allowance for the days on the road, maintenance and tyres a km, a share of that running cost for the empty return, and the transporter\u2019s margin. Road km is straight-line distance \xD7 a road factor. Every input is a stated default an admin can change. With any input missing there is no total. The gap is the contracted rate or bid less the estimate, as a share of the estimate, with the largest part of the estimate named. An estimate: shown beside contracted rates, never added to them, and internal." },
      kpiTree: { name: "KPI tree", definition: "The on-time rate, exceptions per shipment, cost per kg (internal) and emission intensity (an estimate) for the period, each broken down by mode and then by carrier or lane; the on-time rate also by journey stage (median hours over plan), and cost per kg also by approved spend per charge type. Every value is the catalogue\u2019s own and every verdict comes from the same test against the period before. The client-safe version leaves out cost and charges." },
      containerFreeTime: { name: "Demurrage and detention", definition: "Started 24-hour periods from discharge to gate-out and gate-out to empty return on import, or receipt to loading and empty release to receipt on export. Skip excluded port dates, then deduct free days and price each band per box. The clocks, forecasts and invoice checks use the same card version and calculation in freetime.ts." },
      yardBacktest: { name: "Yard twin against recorded days", definition: "For each of the last 30 days at a site with at least 3 trucks whose gate arrival, start on the door and release are all recorded: the yard twin runs that day's own appointment starts with the site's arrival spread, handling and yard, 30 runs. Measured waiting is the mean over those trucks of gate arrival to start on the door; measured detention is their time on site beyond the free time, summed in hours. The gap is the simulated middle less the measured figure, shown as the middle daily gap with the 10% to 90% range across days. A day agrees when the measured figure falls inside the simulated 10% to 90% range; the share of days that agree carries its 95% range. Under 5 such days there is not enough to judge. In sample once the site has 30 gate times, since the spread and handling come from the same records. Simulated and measured figures sit side by side and are never added together." },
      yardTwin: { name: "Yard and gate twin", definition: "A simulation of one day of trucks at a site's gate, yard and doors, minute by minute. Doors, slot length, receiving hours and free time are the site's dock setup; yard spots, gate lanes, check-in minutes, yard movers and minutes per move are the site's own where entered, typical figures otherwise (two spots a door, one lane at 5 minutes, one mover at 6 minutes). A peak day books the busiest of the last 30 days plus a quarter (9 in 10 slots where nothing is recorded), spread evenly over the slots, one truck per door and slot; trucks beyond the slots are counted as not booked. Each truck arrives at its slot plus an offset, and stays on the door for a time, drawn from the site's gate times of the last 90 days where there are at least 30, typical figures otherwise. A truck checks in only when a door or a yard spot is free, so a full yard queues trucks at the gate. Waiting is gate arrival to start on the door; detention is time on site beyond the free time, summed in hours; door use is the share of door time in receiving hours spent handling. Each figure is the middle of 30 runs with the 10% to 90% range across them. Simulated, never measured, and never added to the measured waiting and detention." },
      peerRank: { name: "Percentile among peers", definition: "Where a lane, carrier or client stands among like-for-like peers on a measure: the share of the others it does better than (ties count half), from 0, the worst, to 100, the best. Lanes are compared with lanes of the same mode and trade (with the lanes of the same mode when fewer than 3 share the trade), carriers with carriers in the same mode, a carrier on a lane with the other carriers on that lane, clients with all clients. A group needs 3 or more. The range is the 10th to 90th of the percentiles found over 200 sets of values each peer could plausibly have had: for a rate drawn from its successes and failures, so 2 of 2 on time is not a certain 100%; for a median or ratio by drawing its shipments again with replacement." },
      freightSpend: { name: "Freight spend", definition: "What was approved on carrier invoices (approved or exported), in INR at the app\u2019s exchange rates. Each invoice\u2019s approved amount is split over its lines in proportion to what they billed, so the parts add up to the approved amounts. Lines go by carrier, charge type, month of the invoice date, and lane and mode from the shipment the line matched. Internal." },
      freightActual: { name: "Freight actual", definition: "Approved carrier invoices (approved or exported), as matched to the legs they bill, counted in the month the leg was delivered, in INR at the app\u2019s exchange rates. Measured. Never added to the accrued or forecast figures. Internal for a 4PL team." },
      freightAccrued: { name: "Freight accrued", definition: "The contract cost (the rate card in force) of legs delivered in the month that are not yet on an approved invoice. An estimate: the rate card\u2019s price, not a bill. Shown beside the actual, never added to it." },
      freightForecast: { name: "Freight forecast to year end", definition: "The months left in the financial year (April to March) at the run rate of the last three complete months\u2019 contract cost of delivered legs, with a range from the 10th to the 90th percentile of the last six months\u2019 cost times the months left. An estimate, assuming the coming months move like the last six; no forecast with fewer than three months of history." },
      budgetVariance: { name: "Variance against budget", definition: "For one month and scope: approved invoices on fully invoiced shipments less the budget. With budgeted shipments it splits into volume (actual less budget shipments, at the budget\u2019s average cost per shipment), mix (each lane\u2019s actual shipments at its budget cost per shipment, less the same shipments at the budget average) and rate (each lane\u2019s actual cost less its shipments at the budget cost per shipment), which add up to the total exactly. A lane with no budget is costed at the budget average. A month not yet invoiced has no variance; its accruals are shown beside it." },
      planRevenue: { name: "Revenue in the plan", definition: "For a period, client and lane family of the plan in money (#716): the plan\u2019s units (outbound: the consensus demand less what the supply plan cannot meet after the chosen options; inbound: the site\u2019s required inbound shared by outbound share) \xF7 units per shipment \xD7 the client\u2019s average revenue per shipment over its priced delivered shipments in the last 180 days. An estimate, with the plan\u2019s range. Internal only." },
      planCost: { name: "Cost in the plan", definition: "Freight (the same shipments \xD7 the client\u2019s average contract cost per shipment), activity (\xD7 its average cost-to-serve activity estimate per shipment), the estimated cost of each chosen supply gap option, and holding the adopted target stock (units \xD7 unit value \xD7 holding rate a year, for the period\u2019s share of the year). All estimates, so they are added together; never added to measured spend. Internal only." },
      planMargin: { name: "Margin in the plan", definition: "Revenue in the plan less cost in the plan, every part an estimate. Its range follows the plan\u2019s units at the margin per shipment, less the chosen options\u2019 range. Revenue, cost and margin never appear in anything a client sees." },
      planBudgetVariance: { name: "Plan against freight budget", definition: "For one month: freight in the plan less the freight budget (#496) \u2014 the book\u2019s line for the month, or failing that the sum of its client lines. With budget shipments it splits into volume (plan less budget shipments at the budget\u2019s average cost per shipment), mix (each client\u2019s plan shipments at its budget cost per shipment less the same at the budget average) and rate (each client\u2019s plan freight less its shipments at its budget cost per shipment), the arithmetic of the freight budget\u2019s variance, so the three add up to the total exactly. A client with no budget line is costed at the budget average. The plan is an estimate; last year\u2019s measured actual is shown beside it, never added." },
      ownIndex: { name: "Own market index", definition: "Prices on our own lanes from three series kept apart and never added together: tender bids (each carrier\u2019s current bid on a lane tender, per unit), load tenders a carrier accepted (divided by the load\u2019s containers or trucks, or for air its chargeable weight) and invoices paid (the base freight line of approved carrier invoices, scaled as approved, divided by the leg\u2019s units or, for air, the shipment\u2019s weight; fuel and extras left out). Grouped by series, lane, unit (20ft container, 40ft container, kg, or a trip by truck type) and ISO week, in INR at the app\u2019s exchange rates. Each cell shows the median with its range (the median\u2019s range from 6 prices; below that the lowest to highest) and the count of prices and carriers. A cell with fewer than 3 prices or from fewer than 2 carriers is too few prices and is never used for a comparison. Compared with rate cards through the market benchmark, the newest usable week per lane and unit. Live prices only in the live workspace. Internal." },
      spendLeakage: { name: "Leakage", definition: "The part of freight spend with no contract basis: approved lines for charges not on the rate card, and the amount above the contract on lines billed over it that a person accepted. It is part of spend, not added to it." },
      categorySpend: { name: "Spend by category", definition: "Approved carrier spend (the freight spend definition) grouped into sourcing categories: base freight and fuel by mode, port and terminal charges, demurrage and detention, road extras, warehousing, tax passed through, and other or not matched. The categories add up to approved spend exactly. Internal." },
      kraljicRisk: { name: "Supply risk (Kraljic)", definition: "A category\u2019s supply risk from 0 to 1. Derived from the facts: half the weight on the largest carrier\u2019s share of the category, three tenths on how few carriers serve it (five or more counts as plenty), two tenths on leakage (a third of the category leaking is the worst case). A person may override it with a reason; the override, author and reason stay on the record and the derived figure stays beside it. High spend is at or above the median category; high risk is 0.5 or more. The quadrant sets the strategy: strategic, leverage, bottleneck or routine." },
      negotiatedSaving: { name: "Negotiated saving", definition: "For an awarded tender lane: the baseline rate less the awarded rate, times units per shipment, the awarded share of the monthly volume and twelve months, in INR. The baseline is the winning carrier\u2019s previous rate card on the lane where one exists; where none does, it is the average of the bids received and the row says so. A rate agreement, not money yet saved." },
      realisedSaving: { name: "Realised saving", definition: "From approved invoices: base-freight spend per shipment on an awarded lane before the award, less base-freight spend per shipment after it, times the shipments invoiced after the award. Shipment mix can move it, so it is read beside the negotiated saving, never instead of it. Recoveries (money asked back after overbilling) are a different figure and are never added to savings." },
      marketIndex: { name: "Market rate", definition: "A market figure with its source and the date it is for: road truckload per trip by truck type or per tonne, air per kg, ocean per 20ft or 40ft container, typed in or imported from a spreadsheet. Every dated figure is kept, per source and lane; the latest is current. A figure older than the admin's limit (30 days unless changed) is out of date: shown, marked, and not used for the flag. Nothing is fetched until a licensed feed exists. Internal: never shown to a client." },
      marketGap: { name: "Gap to market", definition: "(contract rate \u2212 market figure) \xF7 market figure, both in the figure's currency at finance's rates, like for like: the same lane, mode and basis, and the same box or truck type. A road card with one rate for any truck is compared with a figure for one truck type and says so. A figure per tonne set against a trip rate uses the trip rate over a full load of the truck, an estimate that states the load. In a tender the bid's rate is used; in freight audit the billed base freight against the figure on the invoice date times the units, noted only as context and never a dispute reason." },
      marketTrend: { name: "Rate at today\u2019s market (estimate)", definition: "A trend index (a number against a base period) applied to a contract rate: the rate \xD7 the index's latest figure \xF7 its figure on or before the day the card started. An estimate that assumes the rate moves with the index; it is shown beside the contract, never added to it, and never used for the flag. No estimate when the index has no figure on or before the card started." },
      aboveMarket: { name: "Above market", definition: "A carrier whose current contract rate (a card valid today) sits above the latest up-to-date market figure for the same lane and unit by more than the admin's margin (10% unless changed). Each source is checked on its own. A road card with one rate for any truck is set against a figure for one truck type, and the flag says so. Out-of-date figures, rates worked out per tonne and trend estimates are not used." },
      measureTarget: { name: "Target on a measure", definition: "A value an admin sets for a measure, for the book or a client, lane or carrier: at least it where higher is better, at most it where lower is better. A client's on-time target is the one kept on the SLA budget or in the client's contract. Standing comes from the forecast over the next 4 weeks: likely when the whole 10% to 90% range of their average is on the right side, unlikely when all of it is on the wrong side, uncertain otherwise. When a target turns unlikely it is recorded as at risk once that week, for the alert channels." },
      measureForecast: { name: "Forecast of a measure", definition: "The next 8 weeks of a measure, for the book or a client, lane or carrier. Each past week's value comes from the measure's own definition over the shipments delivered that week (a week with under 8 shipments has none, except for the shipment count). The forecast is the average of the last 6 weeks with a value. Its range comes from how wrong that same method was before at each horizon: the 10th to 90th percentile of past errors, or the 1-week errors widened by the square root of the horizon where there are too few. Coverage is how often past actuals fell inside their range, which should be about 80%. Under 8 weeks with a value there is no forecast." },
      dataQuality: { name: "Data quality score", definition: "How far figures can be trusted, per carrier, message source and client, over the last 28 days. Five checks, each counted against the chances it had to go wrong: a step never reported though a later step was; an actual time recorded more than 6 hours after it happened; a step's actual time earlier than the step before it; an open shipment's step more than 48 hours past plan with no actual time and no estimate in the last 24 hours; and two different actual times for one step. Score = 100 \xD7 (1 \u2212 problems \xF7 chances); under 80 is poor. Each check is a share with a 95% Wilson range. A set of shipments warns when more than 30% of them have a main carrier scoring under 80." },
      whatChanged: { name: "What changed this week", definition: "Each measure that can be tested (on time, median delivery against plan, exceptions per shipment, cost per kg, emission intensity) for the whole book, each client, lane, carrier, mode, origin, destination and each carrier on each lane, comparing shipments delivered in the last 7 days with the 28 days before. A finding needs 8 shipments on each side, a real change by the same test as everywhere else, and must also pass a false discovery control (Benjamini-Hochberg at 10%), since hundreds of slices are tested at once. Ranked by shipments in the slice times the size of the change. A wider finding whose change disappears once a narrower finding's shipments are taken out is shown as explained by it." },
      labourNeed: { name: "People needed per shift", definition: "For each shift of the next 14 days at a site: the day's work at each step (receive, put away, pick, pack, load), as the warehouse twin counts it, scaled each week by the volume forecast for lanes ending at the site (with the forecast's 10% to 90% range) and each day by that weekday's share of recent arrivals at the site (even with under 50 arrivals), split over the site's shifts by their hours, divided by the shift's minutes at 85% of the time on task and rounded up. Planned is the site's roster or the people entered for that day and shift. Short means planned is below the middle; sure to be short means below the low end. With no forecast for the site's lanes there is no range. An estimate." },
      demandForecast: { name: "Statistical demand forecast", definition: "Per SKU, customer and site, by week (Monday to Sunday, UTC) or calendar month, from imported sales rows (a row counts in the period of its date; order lines in the OS count only for a SKU, customer and site with no imported history, as the order\u2019s client, origin and required date). Four methods: the recent average (last 13 weeks or 3 months), seasonal naive (the same period a season before), exponential smoothing (level, trend damped or not and, given a season plus a quarter of one, an additive season; weights with the smallest one-step squared error over a fixed grid) and Croston with the Syntetos-Boylan correction for series with a quarter or more of periods without demand. The last 13 weeks or 6 months are held out, every method that can be fitted forecasts them, and the smallest mean absolute error wins, refitted on the whole series (the simpler method on a tie; under the holdout plus 8 periods the recent average, said so). The range is the 10th to 90th percentile of the chosen method\u2019s own errors at each horizon from every earlier point of the series (one-period errors widened by the square root of the horizon where under 5), so an 80% range, never below zero; the weights are fitted on the whole series, so it is a little narrow. Under 8 periods: no forecast. An estimate." },
      demandConsensus: { name: "Consensus demand plan", definition: "For a planning cycle (the calendar month of the forecast\u2019s first period) and grain: the statistical forecast of the latest recorded run, with any override a person recorded (a new figure, a reason, the team it came from, and who) in its place; an override moves the range with it. Draft until someone finalises it; the final plan is recorded as it stood and is not changed afterwards. Feeds the labour plan (next week at a site against its average week over the last 8, ranges added series by series) and is shown beside the lane volume forecast. An estimate." },
      evoGroupCustoms: { name: "Clearance error by group", definition: "Mean difference in hours, either way, between predicted and actual time from arrival to customs clearance, for the same held-out clearances with the live version and with the proposed one, by mode, lane and client tier. Ranges and verdicts work as for arrival error by group. Nothing is said about a group with fewer than 30 clearances." },
      evoGroupArrival: { name: "Arrival error by group", definition: "Mean difference in hours, either way, between predicted and actual delivery, for the same held-out deliveries with the live version and with the proposed one, by mode, lane and client tier. A group gains or loses only when the 99% bootstrap range of the paired difference (1,000 resamples) does not include zero; 99% because many groups are looked at together. Nothing is said about a group with fewer than 30 deliveries." },
      evoShadow: { name: "Shadow run", definition: "A version that passed the held-out test, and has not failed the final one, is asked once about each shipment under way, before its planned arrival, and so is the live version, at the same moment and with the same facts. Neither answer is used. The mean difference in hours, either way, is compared on the same deliveries. A shipment counts from a week after its planned arrival, not on delivery, so the early ones do not decide; a difference is called only from 30 deliveries, with 95% of those due delivered, when the 99% bootstrap range of the paired difference does not include zero. A new live version starts a new record, and a version is asked about 300 shipments at most. For a person to weigh: it does not replace the tests." },
      evoLiveCheck: { name: "Live check", definition: "The live version against the one it replaced, replayed on deliveries since it went live. The first look is at 6 deliveries; it is rolled back if more than 2% worse. After that it is looked at again from 30 deliveries and every 20 more, on the latest 200 at most, and rolled back when it is more than 2% worse and that is 99.9% sure. In the sandbox a decline is shown and nothing is rolled back at these later looks." },
      evoProgress: { name: "Better or not", definition: "Mean difference in hours, either way, between predicted and actual delivery, for the live arrival predictor and for the one the OS came with, on the same held-out deliveries. Real deliveries are used when 30 or more are held out, otherwise the simulated world. The gain is called only when the 99% bootstrap range of the paired difference does not include zero. Versions are ranked on these same deliveries, so the gain can be a little flattering; what a version delivered once live is in the line of descent." },
      evoWarned: { name: "Late shipments warned about", definition: "Of the held-out deliveries that came later than their late threshold, the share the live warning rule warned about at least once before planned delivery, with its 95% range (Wilson). Beside it, how many of all its warnings were for shipments that did come late." },
      evoWeakSpots: { name: "Where it goes wrong", definition: "For the live version on the learning share of past deliveries: arrival error in hours added up by mode, lane, carrier and stage of the journey, or, for warnings, late shipments missed plus false alarms. For customs it is the error in hours from arrival to clearance, by place of clearance, mode and lane, over past clearances. A group is listed only when the 99% range of its mean per delivery (normal approximation; 99% because many groups are looked at together) lies above the mean of all deliveries, and it has 30 deliveries or more; the biggest total comes first. Groups overlap (a lane has a mode and carriers), so shares do not add up to 100%." },
      evoGroupWarning: { name: "Warnings judged right by group", definition: "Of held-out deliveries, the share the warning rule judged right: late and warned before planned delivery, or on time and not warned. The live version and the proposed one are compared on the same deliveries, by mode, lane and client tier, with the same 99% range and minimum of 30 deliveries as arrival error by group." },
      demandWmape: { name: "Forecast error (weighted MAPE)", definition: "For each SKU, customer and site in each closed period, the plan finalised last before or at the start of that period against what sold: the sum of absolute differences over the sum sold. Lower is better; 0% is perfect. Shown for the final plan and for the statistical forecast alone. The range is a 95% bootstrap interval over the series-periods (2,000 resamples). None when nothing sold." },
      demandBias: { name: "Forecast bias", definition: "Over the same series-periods as the weighted MAPE: the sum of (final plan \u2212 sold) over the sum sold. Above zero the plan was too high, below zero too low. The range is a 95% bootstrap interval over the series-periods." },
      demandFva: { name: "Forecast value added", definition: "The statistical forecast\u2019s weighted MAPE less the final plan\u2019s, over the same series-periods: above zero, the overrides made the plan more accurate; below zero, they made it worse. By planner, only the periods that person overrode count. The range is a 95% bootstrap interval over the series-periods, paired so each period is compared with itself; a range that spans zero means the effect is not clear." },
      supplyConstrained: { name: "Constrained supply plan", definition: "For each site and period of the consensus demand plan (SKUs added over customers): what must arrive (demand less stock carried over, less stock counted at the start, plus any target stock, rounded up to the smallest minimum order) and what can ship, first without limits (unconstrained), then within supplier capacity a week (less the days a disruption on the supplier map touches the supplier, to 14 days after it ends, and no more than a supplier proposed), inbound dock capacity estimated from the dock setup and outbound carrier space held on lanes from the site (both at an assumed number of units a truck). A period that starts before today plus the shortest lead time and its spread is assumed already on order and not limited by suppliers. Demand not met in its period is not carried as a backlog. Run at the middle, low and high end of the demand range. An estimate." },
      planningDesk: { name: "Planning desk options (estimate)", definition: "What each choice would cost over the next 56 days for one item at one site whose demand, supply or stock has left its range (kernel/planningdesk.ts). Day by day: stock on hand from the last count (none counted: no buffer is assumed), what the agreed plan has ordered, within what the suppliers can supply, and demand at the new rate. A sale that finds no stock is lost, not carried over. Changing the plan lands after the quickest supplier\u2019s lead time and its spread; moved or expedited stock lands within its stated days and covers what would otherwise be short. Estimated cost in all is extra spend, the margin lost on units short and the cost of holding stock, from the stock cost and supply plan assumptions. Ranges run over the low, middle and high rate of demand and the early, middle and late arrival. The rate is the total of the last closed weeks (at most four) over the plan for them, with an 80% range from the item\u2019s own week-to-week scatter. Demand has left its range only when the last two weeks are both at least 15% off the plan the same way, the total is outside the plan\u2019s 80% range, and the change is larger than the item\u2019s scatter and the plan\u2019s own past errors explain, at a bar set for about one false alarm in twenty months across everything watched. The cost of waiting is the cheapest choice started at the next monthly meeting less the cheapest started now. All estimates, internal." },
      supplyGap: { name: "Supply gap", definition: "Units a site cannot receive or ship in a period because of one constraint (a supplier for one SKU, the inbound docks, or the outbound carrier space), from the constrained supply plan at the middle of the demand range, with the range from the plan at the low and high end. A gap only at the high end is listed with zero in the middle. Options to close it carry an estimated cost from stated assumptions, never added to measured figures." },
      slotting: { name: "Slotting", definition: "Where each item sits in a site's racks: every bay at two levels, the floor and an upper level for items up to 20 kg a unit (an item whose weight is not known stays on the floor), one item per location. Picks a day are the item's recent dispatch rate at 12 units a line. The proposal puts the busiest items nearest, and an item's most frequent partner (when the two share at least a fifth of its orders) in the next location. Walking per order is out to its furthest item and back, over the site's own orders of the last 90 days: an estimate. Where no slotting is recorded, items are assumed in item-code order from the nearest location." },
      warehouseTwin: { name: "Warehouse twin", definition: "A simulation of one day at a site, minute by minute: trucks unloaded at docks into staging, pallets put away, order lines picked, orders packed and loaded onto outbound trucks by their cut-off. People work a step only while rostered on it; a truck being unloaded or loaded holds a dock; staging holds received pallets until put away and packed orders until loaded, and when full it stops unloading and packing. Handling times are the site's own where entered or adopted by an admin from its measured scan pace, typical figures otherwise, and vary by up to a fifth either way. The day's volume comes from the site's stock records (12 units an order line, 48 units an inbound pallet), or typical volumes where the records give under 200 lines a day. Each figure is the middle of 30 runs with the 10% to 90% range across them. The bottleneck is the step where work piles up most, in hours of that step's work. Simulated, never measured." },
      sitePace: { name: "Site pace from scans", definition: "Minutes per unit at each warehouse step (receive and put away and load per pallet, pick per line, pack per order), measured from the site's WH_SCAN events: one scan stands for one unit done, and the figure is the median time between consecutive scans by the same person on the same step, with its 10% to 90% range and the number of gaps it rests on. Gaps over 30 minutes are breaks and are ignored; sample scans never count. Under 20 gaps at a step there is no measured pace to adopt and the pace in use (typical, unless the site's own was entered) stays. Measured and typical are shown beside each other, never added; the twin uses the measured median only after an admin adopts it into the site setup." },
      excOpened: { name: "Exceptions opened", definition: "Exceptions whose clock started inside the period, on any shipment in scope, delivered or not. The time to resolve is the median from opening to a person marking it resolved." },
      invoicesMatched: { name: "Matched first time", definition: "Share of carrier invoices received whose every line matched the contract and the events on arrival: within tolerance, under the contracted amount, or tax passed through. A line accepted by a person, a duplicate, a charge without evidence or any overbilled line means the invoice was not matched first time. The range is a 95% Wilson interval." },
      overbilled: { name: "Overbilling caught", definition: "The amount by which carrier invoices received in the period exceeded the contracted amount, as found by freight audit. Recovered is the part carriers have since credited or corrected." },
      followedPlan: { name: "Followed the plan", definition: "Delivered shipments on which every planned step was reported, in the planned order, with no further delay announced, no disruption recorded and no intervention made. Proof of delivery arriving after delivery does not count against it. For a carrier, the same test is applied to each leg it carried." },
      delayAnnounced: { name: "Further delay announced", definition: "A revised time for a step that is later than the shipment was already running by more than the standard delay limit for the mode: 24 hours at sea and in a warehouse, 6 hours by air, 4 hours by road. Repeating a delay already known does not count again." },
      stockAtRisk: { name: "Stock at risk", definition: "Order lines on shipments not yet delivered, set against the date the receiving site needs each one. Short: the shipment is predicted to arrive after the need-by date. At risk: it is predicted to arrive within the delay limit for its mode of that date (24 hours at sea and in a warehouse, 6 by air, 4 by road). Checked against the twin instead, short means it is more likely than not to arrive after the date, and at risk means a chance of one in five or more. Shipments with no order lines recorded are not counted, nor are shipments more than three days past planned delivery with no word from the carrier for three days: their delivery is listed as not confirmed." },
      lineOtif: { name: "Order lines on time and in full", definition: "Order lines on shipments delivered in the period. On time: the shipment was delivered on or before the line's need-by date. In full: the quantity counted at the site was at least the quantity ordered. In full, and so on time and in full, is worked out only on lines whose receipt was recorded; a line with no count is never assumed complete." },
      costOfLateness: { name: "Cost of lateness", definition: "What a late delivery costs on one shipment: the client's agreed late-delivery penalty (per late shipment and per day, up to a cap), plus a stock-out cost for each order line needed within 7 days of the planned delivery, plus a line-stoppage cost where lines are needed within 2 days. Each part names who set it. A shipment is charged once it lands past its mode's allowance: the per-shipment amount once, plus the daily amount for each day beyond. Where nothing is set, a flat \u20B918,000 a day (\u20B945,000 for a premium client) is used and labelled as an assumption." },
      monthEnd: { name: "Month-end forecast", definition: "Where the month is landing. Deliveries already made are measured. Each shipment still in flight gets one delivery delay drawn from the twin's forecast in each of 1,000 runs; those that land before the month ends are added, and counted on time if the delay is within the mode's grace. The range is the 10th to 90th percentile of the runs. Draws are independent between shipments, so the range is too narrow when one disruption hits many at once, and the twin is known to be pessimistic in the middle of its range. Exceptions still to come assume the last 28 days' daily rate carries on. Cost is shown as measured so far and estimated for what is still due, never added together." },
      planAccuracy: { name: "How ops room plans turned out", definition: "For each decided plan, once its shipments have delivered (or 21 days after the decision), the chance of a late delivery the plan gave each shipment, with its move if one was approved and carried out and without one otherwise, is added up over the delivered shipments and set against how many were late (past the mode's allowance). Across reviewed plans: late deliveries seen divided by late deliveries expected, with the 95% range of the late share. Above 1 means the plans over-promise. What would have happened without a move is not measured, so no saving is claimed." },
      laneTotalCost: { name: "Stock and transport cost per lane", definition: "A lane is where the stock comes from (the origin's country) to the site that holds it; each option is a main mode on it (air or ocean where a leg uses it, road otherwise). From delivered shipments in the window, measured: door-to-door transit (first leg's first step to the last delivery) as a mean, a standard deviation (sample, from 5 deliveries up) and the 10th to 90th percentile; the median contract cost of a shipment with every leg priced, and per unit carried; and demand, the units the lane carried a day across all modes, from the shipments whose order lines are known. Every option is costed at the same demand, as if all the lane's flow went that way. Estimated: transport a year is demand \xD7 365 \xD7 cost per unit; safety stock is z \xD7 the square root of (mean transit \xD7 demand variability\xB2 + demand\xB2 \xD7 transit standard deviation\xB2), z from the service level; stock in transit is demand \xD7 mean transit; holding either for a year costs units \xD7 the value of a unit \xD7 the yearly holding rate. The value of a unit, the holding rate, the service level and demand variability are assumptions entered per client or item (20% a year, 95% and no demand variability when none is entered). The total adds the estimated transport a year to the estimated holding, so it is an estimate on those assumptions; the measured contract cost of a shipment is shown apart." },
      networkChange: { name: "What-if network change", definition: "Each option is a leg (mode, from, to, and optionally one carrier). From its delivered legs in the window: median transit with the 10th and 90th percentile, the share late past the leg's delay allowance with its 95% range, mean days late among late legs, median contract cost of a leg from the rate cards, and the estimated CO2e of a typical shipment on the lane. Moving a share of the monthly volume mixes the two options in proportion. Contract cost is measured, lateness cost (late days \xD7 the stated cost of a day) and emissions are estimates, and the three are never added together. Legs before and after are assumed unchanged; an option with no history gives no figures." },
      landedCost: { name: "Landed cost", definition: "For a shipment: the declared value read from its commercial invoice or bill of entry; the contract cost of its legs, split at the border into freight to the port of import and freight inside the country; insurance assumed at 1.125% of the goods when none is declared; and, for imports into India, basic customs duty on the assessable value (goods + freight to the port + insurance), a social welfare surcharge on that duty (10% unless the tariff line says otherwise or it does not apply) and IGST on the assessable value plus both, at rates from the duty table: the customs tariff the team imported, looked up at eight digits and then six, four and the chapter, with the level used and the tariff\u2019s own date shown, and an exemption notification applied only when the shipment claims it; without an imported tariff, sample rates by HS chapter that are not used for live shipments. Specific duties, the agriculture cess, anti-dumping and safeguard duties are not included. With several HS codes and no split of the value the highest rate is used. Declared and contract figures are never added to the assumed and estimated ones." },
      landedCompare: { name: "Landed cost comparison", definition: "Before an order, for two to five options of one item (supplier, origin, incoterm, lane): the supplier\u2019s price \xD7 the quantity in rupees; freight on the lane\u2019s legs from one source the buyer picks (contract: the lowest rate card in force on each leg, base rate \xD7 kg, 40 ft containers or trips, before surcharges; market: the newest market figure on each leg; should-cost: a truck trip\u2019s estimate, road lanes only; or a freight quote entered), paid by the buyer only under EXW, FCA and FOB; insurance at 1.125% of the goods where the buyer insures (EXW, FCA, FOB, CFR); duties for an import into India by the landed cost formula on goods plus the international freight and insurance the buyer pays, none under DDP, a trade agreement\u2019s lower basic duty only when the buyer says the goods qualify; landed cost is their sum. Transit is the median door-to-door time with the 10th and 90th percentiles from delivered shipments on the origin country, site and mode, else the lane book\u2019s planned time. Holding in transit is landed cost \xD7 the yearly holding rate \xD7 mean transit days \xF7 365; the safety stock for the transit spread (z \xD7 daily use \xD7 the spread\u2019s standard deviation) is charged to one order by the orders a year, and counted only when every option has it. Every part is a quote, an assumption or an estimate for a future order; nothing measured is added in." },
      quotePrice: { name: "Quoted price per shipment", definition: "For each lane on a quote: the contract freight cost of a shipment (the lowest valid rate card on the lane times the units in a shipment, or a cost a person entered) divided by one minus the target margin. The expected lateness cost of a shipment, the late share of the lane's carriers over 180 days times the mean days late times the cost of a day late on the quote, is an estimate shown with its 95% range on its own line and offered, if chosen, as a separate surcharge; it is never added into the cost." },
      quoteWinRate: { name: "Quote win rate", definition: "Quotes won divided by quotes won or lost, with its 95% range. Withdrawn quotes and quotes still out are not counted." },
      volumeForecast: { name: "Weekly volume forecast and space", definition: "A lane's weekly volume is the legs departing in a week (Monday to Sunday, UTC) by the first step's actual time, else its estimate, else its plan. A coming week's forecast is the mean of the last 8 complete weeks with the 10th to 90th percentile of those weeks as its range, an estimate; legs already booked are measured and shown beside it, never added. The forecast is checked by making it for each past week and counting how often the week fell inside the range. Space held and minimums come from recorded allocations. A finished week short of a minimum incurs (minimum \u2212 used) \xD7 the penalty, measured; for a coming week the volume not yet booked is shared out, minimums first and dearest penalty first, and what the forecast cannot cover is the minimum at risk, an estimate." },
      loadFill: { name: "Fill of a container or truck", definition: "From the packing plan: each order line becomes packages of its SKU's size (sample sizes for the demo SKUs; a standard 1.2 \xD7 0.8 \xD7 1.2 m pallet, two high, where no size is on file), stacked no higher than the package allows and the unit's inside height takes. Volume used is the packages' outside volume over the inside volume, weight used is their weight over the payload, and floor used is the length from the front to the end of the last row over the inside length. Each runs from 0 to 100%. Shown for the load as a whole, with the lowest and highest unit as the range. Volume used reads lower than the planner's figure, which counts usable capacity and not the inside of the box, and a package that cannot be stacked leaves the space above it empty. An estimate: the plan is a floor plan of rows, not a measured load." },
      loadBalance: { name: "Axle loads and balance", definition: "A truck's cargo weight is shared between its front and rear axles by moments about each axle, from the weight and centre of each column of packages; a semi-trailer's between the kingpin and its axle group. Each is set against a cargo allowance (the axle limit less the vehicle's own weight on that axle), sample figures per vehicle type, not a vehicle's certificate. A container is checked instead for the share of cargo weight in each half of its length, which should stay under 60%, and for its centre of gravity across the width, within 5% of the middle. Estimates from the packing plan." },
      loadCostPerPiece: { name: "Cost per package and per cbm", definition: "For a group of orders that could travel together: the cost of moving them separately and as one load at the best-ranked quotes, each divided by the packages in the packing plan and by the orders' volume in cbm. The cost is the finder's; when the group packs into more units than the finder priced, the together figure is too low and is flagged. No range: it rests on one quote per leg at the time it is worked out, and moves when the quotes do." },
      boxCost: { name: "Container option cost", definition: "For orders going by sea, the cost of each container option from the contract rate cards on the lane's sea leg that are valid today, in rupees at finance's exchange rates. 20 ft, 40 ft and 40 ft high cube: the card's rate for that box times the boxes the packing plan needs, plus its per-container charges times the boxes, plus its per-shipment charges. LCL (a share of a consolidator's container): the card's rate per revenue tonne (W/M, the larger of cubic metres and tonnes, at least one) times the W/M, plus its per-shipment charges; per-container charges do not apply. Each option uses the cheapest card that quotes it, and an option no card quotes is not priced. Per package and per cbm divide that cost by the packages in the packing plan and the orders' volume. No range: these are contract rates, not measurements, but the box count rests on the packing plan, which is an estimate." },
      boxLeftover: { name: "Cost of the space left over", definition: "The part of an option's cost paid for room the goods do not use: the cost times one less the share used. For 20 ft, 40 ft and high cube boxes the share used is the larger of volume used and weight used from the packing plan, so a box full by weight has no usable room left even when it looks empty. For LCL it is the goods' own revenue tonnes over the revenue tonnes charged, so it is above zero only when the one W/M minimum applies. An estimate, from the packing plan." },
      securingForce: { name: "Securing force needed", definition: "For each container or truck in the packing plan, the force in kilonewtons that the goods would put on their securing in each direction, by the CTU Code (the IMO/ILO/UNECE code of practice for packing cargo transport units): the cargo mass times 9.81 times the Code's acceleration for that direction, less friction (the friction factor times the paired vertical acceleration times the mass times 9.81) and less what the walls hold (a container's front and doors 0.4 of its payload, each side 0.6; a truck's unrated walls nothing). The worst leg of the route governs each direction: road 0.8 g forward and 0.5 g back and sideways, sea legs taken as the unrestricted area at 0.4 g lengthwise with 0.2 g down and 0.8 g sideways. Friction is 0.3 where the floor material is not on file. Whatever is left is what straps, timber or dunnage bags must take; each line names the rule it comes from. No range: it is a requirement worked out from the Code, not a measurement, but the masses and positions come from the packing plan, an estimate, and the straps, bags and battens are sample ratings." },
      designCost: { name: "Yearly cost of a network layout", definition: "For a layout of gateways and DCs and the route each flow takes: the fixed cost of keeping each open facility for a year (sample figures, stated) plus, for each flow, its shipments a year times its route's cost a shipment. A route's cost is the sum of its legs, each priced at the cheapest carrier in the sample rate catalogue for a typical shipment of the flow (its mean weight, at 250 kg a cbm where no volume is on file). Shipments a year are the window's count scaled to a year; the range uses the 10th and 90th percentile of its weeks. Both parts are estimates, so they may be added. Internal: it never appears in anything a client can see." },
      designOnTime: { name: "On time in a network layout", definition: "For each flow, the chance its route's transit is within the flow's target, which is today's route's 90th percentile transit, so today's route is on time 90% of the time by definition. A route's transit adds its legs' 10th, 50th and 90th percentiles and half a day for each handover: a leg with delivered history uses its own, a leg with none is planned from distance at the pace its mode shows and given its mode's spread. The chance is read off a straight line through the three percentiles. Shown weighted by shipments a year. An estimate; adding percentiles widens the range." },
      designCo2: { name: "Yearly CO2e of a network layout", definition: "Each flow's shipments a year times its route's CO2e a shipment, from kernel/carbon.ts for a typical shipment at the cheapest carrier on each leg. An estimate. The carbon limit is today's layout's figure plus the stated allowance." },
      teamOpen: { name: "Open and expected per person and shift", definition: "Open: exceptions not yet resolved or cleared that a person owns, that is, they are assigned to them; past the clock are those past their acknowledge or resolve time. Exceptions nobody owns sit in the team queue. Shifts run in India Standard Time: morning 6 am to 2 pm, afternoon 2 pm to 10 pm, night 10 pm to 6 am. A person belongs to the shift in which they acknowledged or resolved most in the last 28 days. Expected new a day is an estimate: the mean number of exceptions that opened in that shift on each of the last 28 days, with the 10th to 90th percentile of those days as its range, times the volume forecast for the coming week over the legs a week in the last 4 complete weeks. That assumes exceptions keep the same ratio to shipments. A person's expected share is the shift's figure split evenly among its people. In the sandbox the simulator's steps are credited to practice names, which are not people." },
      teamResponse: { name: "Time to acknowledge and resolve, by person and shift", definition: "For exceptions that opened in the last 28 days: the hours from opening to being acknowledged, and from opening to being marked resolved, as medians with the 95% range of the median from the order statistics (no range under 6). By person: the person who acknowledged or resolved it. By shift: the shift in which the exception opened. People are listed by shift and name, never ranked, and the figures are for team leads; they are never shown to a client." },
      teamStaffing: { name: "People needed on a shift", definition: "Expected new exceptions a day in the shift divided by the pace: the median number one person resolved in a shift they worked, over the last 28 days, or 12 when fewer than 6 such shifts are on record (an assumption, labelled). An estimate with the same range as the expected volume. The pace is what people did, not what they could do, so a shift that kept up with little work reads as needing fewer people than one that was stretched." },
      teamRebalance: { name: "Suggested rebalance", definition: "For the shift now on: each exception in the team queue, most urgent first, goes to whoever on the shift has the fewest open; then, while one person has 3 or more open than another, the least urgent of theirs moves to the one with fewest. Only a suggestion: nothing is assigned until a team lead presses Assign." },
      emissionsDataQuality: { name: "Emissions data quality", definition: "For the shipments in an emissions report, the tonne-km of each leg grouped by the kind of factor its estimate used: a carrier-specific figure (primary data), a GLEC default entered by the team (secondary data), or the indicative placeholder with a simulated carrier index. Each kind is shown as its share of all tonne-km. Warehouse legs have no tonne-km and are left out. A count of records, not a rate: no range is shown." },
      legTransit: { name: "Leg transit time", definition: "For one carrier's legs delivered in the period: days from each leg's first step (the actual time, or the planned time when none was recorded) to its last actual step. Shown per lane as the median with the 10th to 90th percentile, the spread a carrier is asked about in a review. Legs still moving are left out." },
      emissionsReport: { name: "Client emissions report", definition: "For one client, the shipments delivered in the period, on the structure of ISO 14083: each leg is tonne-km times a well-to-wheel intensity for its mode, plus a handling amount at each port, airport or warehouse. Shown by mode, by lane and by carrier, estimated tonnes (an indicative factor, and all hub handling) apart from measured ones (a carrier figure or a team-entered GLEC default) and never added, with the intensity in g CO2e per tonne-km over the whole chain. Estimates use the current matching carrier figure, then a team-entered GLEC default, then a placeholder mode factor with a simulated carrier index. The sensitivity range scales transport by an assumed spread relative to the mode factor (ocean 8 to 20 over 13, air 500 to 800 over 640, road 62 to 120 over 92). Handling is fixed." },
      emissionsTarget: { name: "Emissions target and trend", definition: "A target cuts a client's intensity (g CO2e per tonne-km) by a share of a baseline by a date. The baseline is the client's shipments delivered in the 90 days before the target was set (at least 5), worked out then and kept. The path runs in a straight line from the baseline at the end of that period to the goal on the target date. Each month's intensity is the month's delivered shipments, with its range; a month is on the path when its central estimate is at or under where the path stands at the month's end. The factor range moves the month and the baseline together, so it does not decide the comparison. Intensity also moves with the mix of modes and lanes, so one month above or below the path is not by itself a real change." },
      modalShift: { name: "What moving to another mode would save", definition: "For each lane the client used in the period, the other modes running between the same two regions in the network (a country, except that Europe and North America each count as one). Legs before and after are assumed unchanged. A typical shipment is the client's median weight on the lane; its CO2e on each option uses the same factors as the report, for the carrier that ran most of the client's shipments (or the first carrier on the alternative). Moving a share of the client's monthly shipments (the period's count scaled to 30 days) saves that many times the difference, with the range from the low end of one option against the high end of the other. Transit time and contract cost are the network-change tool's figures from delivered legs in the last 180 days. Emissions are estimated and cost is measured; they are never added together, and cost is internal." },
      decisionCheck: CHECK_DEFINITION,
      weatherDue: { name: "Shipments due through a weather warning", definition: "A count, not a forecast of delay. A warning covers the places named in it and any place inside its area. A shipment counts once when a leg still to run is on the warned stretch inside the warning's window: a road leg either end of which is covered, or whose straight line crosses the area, from its first step to its last; a sea or air leg only at a covered port or airport, over its steps there; a warehouse stay at a covered site. Times are the ones known now: actual, else the carrier's estimate, else planned plus the delay already known. A delivered shipment, or a stretch already passed, does not count. The lanes listed are those in the lane book with a touched leg. The warning itself is what was entered or imported, with its source and issue time; the OS does not forecast weather." },
      weatherDelay: { name: "Delay assumed from a weather warning", definition: `An assumption, not a measurement, used only when a warning is run through the twin as a scenario; it is never added to the radar's measured delay. Road legs: the hours driven inside the window take longer by a share of 0.6 to 1.4 times ${WEATHER_KINDS.map((k) => `${WEATHER_KIND_LABEL[k].toLowerCase()} ${WEATHER_LEVELS.map((l) => `${Math.round(WEATHER_ROAD_SHARE[k][l] * 100)}%`).join(" / ")}`).join("; ")} (yellow / orange / red). Ports: vessels arriving in the window are later by 0.75 to 1.25 times ${WEATHER_KINDS.filter((k) => WEATHER_PORT_H[k].red > 0).map((k) => `${WEATHER_KIND_LABEL[k].toLowerCase()} ${WEATHER_LEVELS.map((l) => `${WEATHER_PORT_H[k][l]} h`).join(" / ")}`).join("; ")} at the peak, and about one sailing in seven rolls a week at the heaviest. Airports: dense fog or a cyclone at orange or red offloads a little under half of departures by a day. Orange heavy rain on the roads and red heavy rain at a port are the monsoon stress preset's figures; the rest are round figures on the same scale. The range is the 10th to 90th percentile across the twin's futures; the warning is taken as right about where and when, and nothing is rerouted.` },
      feedQuiet: { name: "Data feed gone quiet", definition: "For one source of data (kernel/feedhealth.ts): no run with records for longer than its limit. Runs less than an hour apart count as one arrival, and at least 6 arrivals are needed. The usual gap is the median of its last 30 gaps; the limit is the larger of 1.5 times that and 1.25 times their 95th percentile, and never under 2 hours. A feed that sends on four or more days of the week, or has under two weeks of history, is timed only on the days it has sent on, India time. Public holidays are not known." },
      feedRefused: { name: "Data feed refusing more than usual", definition: "For one source of data: the latest run refused at least 5 records, at a rate at least 10 points above that of up to 20 runs before it and above every one of them, with the two 95% Wilson ranges not meeting. At least 6 runs are needed. A feed\u2019s own rate of refused records is shown with its count and range." },
      disruptionDelay: { name: "Delay learned from past disruptions", definition: "For one disruption kind at one lane or place in one calendar month (India time, by the leg\u2019s planned start): the typical delay completed legs added (the delay a leg added, above) where that kind was recorded on the leg, less the same figure for similar legs \u2014 same lane or place, same mode where one is named, same month \u2014 with no disruption recorded on them. Each side is a median with its range; the learned delay\u2019s range runs from the exposed range\u2019s low end less the unexposed range\u2019s high end to the other way round, so it is wider than either. It is shown only with at least 8 legs on each side (the same minimum change() needs) and called real only when change() says the exposed legs really added more; below that, or when it is not real, the fixed assumption stays and the screen says so, with the counts. Above the minimum the learned figure sits beside the assumption and changes nothing until an admin adopts it (DISRUPTION_DELAY_ADOPTED, with its counts and range kept in the event); a scenario then uses the adopted figure for that kind, place and month and says so, and retiring it returns to the assumption. A learned figure is an estimate from past legs, never added to a measured delay; the assumption it sits beside states its own basis. Weather warnings learn from legs with weather recorded on them, whatever the warning\u2019s kind and level, because the log does not record those on a leg; a port strike learns from port congestion recorded at that port, because no strike is recorded on a leg either. Both are said on the screen." },
      shipmentImpact: { name: "Inbound delay impact", definition: "Simulated first stockout over 90 days and peak unit shortfall through the delayed arrival, capped at 90 days. Compare the central arrival estimates with only the selected shipment shifted. Use counted stock less reservations and the current daily rate of use. Candidate sites retain reservations and 30 days of cover. No transfer feasibility or financial loss is assumed." },
      electricTruck: { name: "Electric truck estimates", definition: "Per directed road leg, use the should-cost road distance and diesel mileage. Depart full, stop at the furthest reachable charger, then top up to full or just enough to finish. Extra minutes are energy added divided by effective power \xD7 60. Cost per km is vehicle cost divided by lifetime km plus running cost and energy per km at entered prices. CO2e saved per trip is distance \xD7 (diesel kg per litre divided by km per litre less grid kg per kWh \xD7 kWh per km). Rank reachable legs first, then by CO2e saved per trip. All figures are estimates." },
      carbonPathway: { name: "Pathway to the carbon target", definition: "Starts from the client's shipments delivered in the last 90 days, worked out with the same factors as the emissions report; a month is that period divided by three, and volume, the mix of lanes and tonne-km are held at that level for every month ahead. Four levers apply in order, each on what the levers before it leave, so no tonne is counted twice: moving a share of each lane to the mode that saves the most between the same regions (the modal shift figure); fuller trucks on road lanes, where the same goods need fewer trucks and a fuller truck burns more per km, so half to all of the trucks saved are counted (fill today is the client's planned road loads, or 65% when there are none); electric trucks on reachable road legs within payload, applying the proportional cut in kg CO2e per km with grid intensity varied by 10% each way (only reductions count); and the carrier with the lowest emissions index that has delivered on the same lane (the index is simulated, so lanes with sourced factors are excluded from this switch). Each saving has a range from the factor spread and the lever's own range. From the month after now each chosen lever ramps in to full effect over its stated months (mode shift 3, fuller trucks 2, electric trucks 6, carriers 1), and the projected intensity is the starting point less the savings so far, over the same tonne-km. The pathway meets the target when its central estimate in the last month is at or under the goal. Electric charging time is a trip-weighted mean. Other transit changes are medians from delivered legs in the last 180 days, or not measured where the lever has no history." },
      decarbonProgramme: { name: "Decarbonisation programme", definition: "A science-based target in the SBTi style: an absolute cut in tonnes CO2e from a base year to a target year, per client or for the whole team, along a straight (linear absolute contraction) pathway; the pace is the cut divided by the years, set against the stated 4.2% of base-year emissions a year cross-sector rate for 1.5 \xB0C, which is an assumption here and not an SBTi validation. Measured and estimated are kept apart and never added: a leg is measured only when its factor is a carrier figure or a team-entered GLEC default, while the indicative placeholder with a simulated carrier index and all hub handling are estimated, so the base year, the pathway and progress each carry two series and each series is judged against its own pathway. Progress is the trailing twelve months of delivered shipments, annualised, against where the pathway stands now; calendar years are shown too, the running year part-year. The levers are the carbon pathway\u2019s four (mode shift, fuller trucks, electric trucks, lower-carbon carriers, in that order, each on what the earlier ones leave) plus alternative fuels covering half of what remains at a 65% well-to-wheel cut and network changes cutting 5% of what then remains, both at stated assumed costs per tonne. Each lever shows estimated tonnes saved a year with its range and its internal cost per tonne; sorted cheapest first with cumulative tonnes, that is the marginal abatement cost curve. A lever with no rate on a lane is unpriced and sorts last. Chosen levers are a plan recorded by a person; their estimated saving is set only against the estimated series\u2019 gap to the target year, never against measured tonnes. The saving is worked out at the last 90 days\u2019 pace, so it is applied to the estimated series as a share of that pace: a book with less than a year of deliveries is compared like for like. Each lever builds up in a straight line over its months; volume and lanes are held as they are. Cost is internal and never appears in anything a client can see. In the sandbox, with no recorded target, an example target drawn from the last twelve months of simulated deliveries is shown and labelled simulated." },
      scenarioImpact: { name: "Scenario impact (simulated)", definition: "For a scenario described in the scenario room and confirmed by a person, run through the digital twin against the shipments in flight: extra late deliveries, extra days late and the extra cost of lateness at the assumed rates, each against the same shipments as things stand on the same random draws, with the 10th to 90th percentile across the futures. The recovery moves are the ops room's levers priced under the scenario for the hardest-hit shipments (up to 16), kept by its rule (the cost of lateness avoided covers the move, or a premium client's late chance falls by 20 points) and chosen exactly within the incident budget and the capacity limits. The size and window of the scenario are what was entered, not a forecast; extra freight is an estimate shown apart and never added to the cost of lateness." },
      instructionsMissed: { name: "Handling instructions missed", definition: "For steps that happened in the period (pickup, receipt at origin, loading, customs, warehouse in or out, delivery) where a client handling instruction was in force before the step: the share where no one ticked the instruction as followed by 2 hours after the step happened, with its 95% Wilson range. A site instruction counts only where the step happened at that site. An instruction set after the step does not count against it." },
      instructionsAndSaved: { name: "Saved with instructions followed or missed", definition: "Among the past cases shown in What worked last time: the share delivered on time where every handling instruction on the shipment was followed, and where at least one was missed, each with its Wilson range. Cases on shipments with no instruction in force are left out. A difference between the two is a pattern to look at, not proof that the missed instruction caused the delay." },
      returnRate: { name: "Return rate", definition: "For shipments delivered in the period: by client and by lane (origin to destination), the share of shipments with at least one return that was not refused; by item, the share of the units delivered that came back. Each with its 95% Wilson range. Units are counted as if each came back on its own, so the item range is narrower than the shipment range for the same goods." },
      returnSla: { name: "Returns on time", definition: "For returns disposed of in the period: the share with no step later than its target, with its Wilson range, and the median days from the request to disposal, with its range. The targets run from the step before: 2 days to authorise, 3 to pick up, the trip back at 450 km a day plus a day, 2 to inspect and 3 to dispose of. A refused return is left out." },
      returnCost: { name: "Return cost, estimated", definition: "Internal and estimated. The trip back as a part load on a light truck at \u20B928 per km by road, at least \u20B94,500, plus handling at \u20B9150 a unit inspected and \u20B960 a unit restocked, \u20B9900 repaired or \u20B9120 scrapped. Assumptions from the sample road rates, not invoices. Never added to the charge or to a measured cost." },
      returnCharge: { name: "Return charge", definition: "What the client agreed to pay for a return: its fee per return plus its fee per unit for each unit restocked, repaired or scrapped, at the return rate in force when the return was disposed of, on the quantities recorded. Charged only once a return is disposed of, and billed as a line on the client invoice a person approves." },
      costToServe: { name: "Cost to serve", definition: "For each delivered shipment priced on both sides: revenue from the client rates in force, less the contract cost of its legs, less demurrage and detention accrued on its containers, plus claims recovered from carriers. That is its contribution, measured. A group's margin is its contribution over its revenue, shown with the 25th to 75th percentile of its shipments' own margins. Two estimates sit apart and are never added in: handling (exceptions \xD7 an assumed handling time \xD7 an assumed cost per hour) and late-delivery penalties (the client's agreed terms applied to days late; nothing where only the flat fallback is known). Credit notes are per client invoice and shown by client only. Internal." },
      payablesCash: { name: "Payables, receivables and cash by week", definition: "A payable is an approved carrier invoice at its approved amount, due on the invoice date plus the carrier's payment terms (30 days unless set); disputed invoices are held in full and invoices in review are not payable. A receivable is an approved client invoice, its total less approved credit notes with their GST and less receipts recorded, due on the approval date plus the client's terms (45 days unless set). Ageing groups what is outstanding by days past due. Cash by week places the net of each open payable (its approved amount less TDS) in the week it is due (or the pay date of its approved run), and its TDS in the week of the 7th of the following month, when it is deposited and each receivable in the week it is due, with anything overdue in the first week. Freight delivered but not yet invoiced is an estimate with no due date, shown beside the weeks and never added to them." },
      tds: { name: "TDS on carrier payments", definition: "Tax deducted at source from a payment to a carrier under section 194C. The rate depends on the carrier's recorded details at the run's pay date: no deduction where a transporter declaration for that financial year and the PAN are held; otherwise the individual or HUF rate or the other rate where the PAN is held, and the higher rate where it is not (admin settings, 1%, 2% and 20% unless changed). It is worked on the approved amount less its GST share (TAX lines, in the proportion billed) and rounded to the rupee. A run fixes each invoice's TDS when drafted. Net is the approved amount less TDS. A carrier with no details recorded gets no deduction and is flagged. The quarterly summary adds approved runs by the quarter of their pay date (Q1 April to June)." },
      contractPenalty: { name: "Late-delivery penalty under the contract", definition: "For each recorded delivery later than plan by more than the allowance in the client's contract: the contract's amount per late delivery once, plus its amount per day for the days beyond the allowance, up to its cap per shipment. Measured from recorded deliveries, in rupees. The order's required date plays no part. A penalty reaches the client only as a credit note a person approves; credited so far is the approved credit notes raised for that quarter's penalties." },
      contractRenewal: { name: "Renewal reminder", definition: "The notice deadline is the contract's end date less its notice period. A reminder shows from 60 days before the deadline, then says when the deadline has passed and when the contract has ended." },
      stockOnHand: { name: "Stock on hand", definition: "Per item and site: the latest count, plus receipts and less dispatches recorded after it. Receipts are the quantities counted in on delivered shipments and receipts recorded on the stock screen. With no count on record the figure rests on movements alone and says so; a negative figure means the movements exceed the count and the item needs recounting. Lines delivered with no receipt recorded are listed apart and are not stock." },
      daysOfCover: { name: "Days of cover", definition: "Stock on hand divided by daily use. Daily use is the dispatches over the last whole weeks on record, up to four, per day; the range comes from the slowest and fastest of those weeks. Under a week of history gives no rate. Cover with inbound is an estimate: the days until the item first runs out if dispatches continue at that rate and each inbound order line lands at the middle of its arrival range (the twin's futures where it has run, the predicted ETA otherwise), with a second figure for every line landing at the late end. Capped at 90 days. Under 14 days is low. Suggestions are weighed by cost (see Stock moves weighed by cost); an admin can choose the fixed rule instead: under 14 days of cover, move what a site in the same country holds beyond 30 days of its own use, and order the rest, to reach 30 days or to last until what is on its way lands. Both numbers are settings." },
      transferCost: { name: "Stock moves weighed by cost", definition: "For each item that may run short within the risk window (14 days unless an admin sets another): doing nothing, an expedited replenishment and a transfer from each site holding more than the target cover (30 days unless set) of its own use, in the same country unless an admin allows cross-border transfers. Each brings enough to last the window at the fastest recent weekly use, counting inbound at the middle of its range, less what is on order. Each is run through up to 27 scenarios: daily use at the slowest, average and fastest recent week; inbound at the early end, middle and late end of its range; the option landing at the 10th, 50th and 90th percentile of its transit (weights a quarter, a half, a quarter). A sale that finds the shelf empty is lost. Running short costs units short \xD7 the margin lost a unit plus days with an empty shelf \xD7 a penalty a day; both are assumptions entered per client or item, \u20B9800 a unit and nothing a day where none is entered. A transfer costs the median contract cost of a shipment between the two sites over 180 days (10th to 90th percentile) times the shipments its quantity needs at the median units carried, plus duty on the goods' value from the duty table when it crosses a border; with fewer than 3 priced deliveries, no HS code, no value of a unit or no duty rate it is not costed and never suggested. An expedited replenishment costs an assumed extra \u20B9150 a unit and lands in an assumed 2 to 5 days unless entered. The expected cost is the weighted mean across the scenarios and the range the lowest and highest. A move is suggested only when its expected cost is below doing nothing, and a person approves it; approving records the instruction only. Every cost is an estimate on these assumptions; the measured cost of one shipment on the route is shown apart and never added in. Internal." },
      siteCapacity: { name: "Site capacity used", definition: "Units held at a site against the units it can hold, as entered for the site. What is booked to arrive within 14 days and what would leave at the recent rate are shown beside it and never added to it; a site is marked tight when what it holds and what is booked to arrive do not fit together." },
      dockWaiting: { name: "Waiting at the dock", definition: "For deliveries with a dock appointment: the time from arrival at the gate to the start on the dock, as recorded at the gate. Shown as the median with the range of the values ranked around the middle. On time for the slot means arriving no later than 30 minutes after the slot starts; the share is shown with a 95% Wilson range. Measured." },
      dockDetention: { name: "Detention at the site", definition: "Time on site, from arrival at the gate to release, beyond the free time set for the site (2 hours unless changed), summed in hours over the deliveries that ran over. Hours only: what an hour costs is in the carrier's contract." },
      dockFit: { name: "Appointments that no longer fit", definition: "A booked appointment will be missed when its shipment is now expected more than 30 minutes after the slot starts, by the shipment's predicted arrival. It is missed when the slot ended two hours ago with no arrival at the gate; a missed or cancelled appointment frees its slot." },
      partnerDocs: { name: "Partner documents and blocks", definition: "Insurance, licences and certificates entered for a carrier or supplier, each with its expiry date. Within 30 days of expiry is a warning. A carrier with an expired document cannot be sent a tender or awarded a lane, for people and the autopilot alike, until the document is renewed or an admin lifts the block with a reason for at most 30 days. A document never entered blocks nothing and shows as missing on the onboarding checklist." },
      supplierPerformance: { name: "Supplier performance", definition: "A supplier is the place a client's orders ship from, until orders carry a supplier name. Over delivered shipments that carry order lines: handed over on time is the share whose first planned step happened within the mode's allowance for a step, of those with a recorded time; in full is the share of order lines where the quantity the site counted in was at least the quantity ordered, of the lines with a receipt recorded. Both are shown with a 95% Wilson range. Measured." },
      supplyAtRisk: { name: "Order lines at risk from a supplier disruption", definition: "From each supplier a recorded disruption touches (the one named, or every supplier on the map in its country and region), down the supplier links to the client's tier 1 sites, keeping only the items each link lists (no items listed means all). At risk: order lines from that client and tier 1 site not yet handed over, on shipments not yet picked up and on open orders not yet on a shipment, whose planned hand-over is on or after the disruption starts and no more than 14 days after its last day (an assumption: the time a supplier takes to catch up). Cover from stock is the days of cover at the receiving site from Stock by site (on hand over recent daily use, with its range); under 14 days, or no rate on record, makes the shipment's exception high. A count of lines, not an estimate of loss." },
      supplyConcentration: { name: "Items that depend on one supplier or one country", definition: "Over items on lines not yet handed over and on open orders: those shipped from one tier 1 site only for the client; those where one sub-tier supplier on the map stands behind every tier 1 site the item ships from; and those with more than one tier 1 site, all in one country. Only as complete as the supplier map people have entered." },
      customsLate: { name: "If customs papers come late (estimate)", definition: "Demurrage on an import container if its papers come 3 to 10 days after it arrives and it waits in the port until then: the days counted from the expected arrival, less the free days, at the daily charges in the terms for its leg, for all its containers. The 3 and 10 days are an assumption, not a forecast. Detention is not in it, because that starts only when the container leaves the port. Charges by the port or customs are not in it either. In the sandbox a leg without its own terms uses sample ones; in Live it then has no figure. Internal." },
      billSurrender: { name: "Bills of lading at arrival", definition: "Ocean containers that have reached their discharge port, or are due there within 14 days, and have not left it. Each is not surrendered (a bill is recorded and somebody still holds it), without a recorded bill, surrendered, or on a sea waybill, which needs no surrender. Read from our own record of the bill (kernel/etrade.ts), not from the carrier; a container without a recorded bill is counted apart, because it is not known whether one is outstanding. The demurrage beside it is the container's own clock and may have other causes." },
      tradeCompliance: { name: "Trade compliance checks", definition: "Screening compares the client, the carriers of the legs and the shipper and consignee read from documents with the denied-party list: a name matches when at least three quarters of its words, ignoring company suffixes, are the entry's words. A match is a possible match and holds the shipment until an admin clears it with a reason. The duty saving under a trade agreement is the duty at the normal rate less the duty at the agreement's basic rate on the same assessable value, an estimate, and counts only with a certificate of origin from that country. Road papers: an e-way bill present, unexpired and valid to the expected arrival on unfinished road legs inside India, and an e-invoice reference on an attached commercial invoice." },
      tenderCost: { name: "Estimated cost per shipment in a tender", definition: "For each bid: the quoted rate times the units in a shipment, in rupees, plus an estimate of the lateness it will cost. The estimate is the carrier's share of late legs (past the mode's delay allowance) on the lane in the 180 days before the tender opened, or on all its legs in the mode when the lane has fewer than 8, times the mean days late of those late legs, times the cost of a day late set on the tender. A carrier with no delivered legs takes the average of the bidders in the mode. The range uses the 95% range of the late share. The suggested split fills each lane from the lowest estimated cost, within each bid's capacity and the tender's cap on one carrier." },
      unitCost: { name: "Unit cost by mode", definition: "Contract cost of delivered legs divided by the natural unit of the mode: TEU for ocean, chargeable kg for air, km for road, pallet for warehousing." },
      transit: { name: "Transit time", definition: "For a delivered shipment: delivery minus its first recorded step, the earliest actual time reported on its first leg, in hours. A shipment with no actual time on its first leg has no transit time and is left out." },
      factors: { name: "What explains a measure", definition: "For the delivered shipments in the period, one outcome per shipment (on time or not, transit time in hours, or contract cost in rupees) is fitted by least squares on eight factors at once: main carrier, lane, the port or airport the main sea or air leg leaves from and arrives at (no port for road), weekday of the planned first pick-up (India time), mode, order size by weight (under 1 t, 1 to 5 t, 5 to 15 t, 15 t and over) and booking lead time (booking to planned pick-up: under 2 days, 2 to 7, 7 to 14, 14 days or more). Each value's effect is against the factor's most common value, holding the other factors fixed, with a 95% range from robust (HC1) standard errors. Values with fewer than 8 shipments are pooled as other; a factor left with one value is left out and listed. Where a value always comes with a value of a factor fitted before it (every carrier has one mode, for instance), the two cannot be told apart and no effect is given. A factor's share is the part of the variation between shipments that the fit loses when that factor is taken out. An estimate from a linear model: it shows association holding the other factors fixed, not proof of cause, and factors not in the model (the weather, a shipment's goods) are not accounted for." },
      gstSplit: { name: "GST on a client invoice", definition: "Worked out once, when the invoice is drafted, and kept with it (kernel/gst.ts gstSplit). Each line has a SAC code: 9965 goods transport for a shipment with a leg that moves, 9967 supporting services for warehousing alone and for return charges. Lines are grouped by SAC, and each group is taxed at the rate an admin set for that SAC (18% for 9965, 9967 and 9968 until set; defaults, not tax advice). Place of supply is the client's state: from its GSTIN's first two digits, else the state on its record. When it is the team's state, half the rate is CGST and half SGST (UTGST in a union territory without a legislature), each rounded to the paisa on its own; otherwise the full rate is IGST. A client marked reverse charge with a valid GSTIN pays the tax on road freight itself: lines for shipments that move only by road collect nothing, and the tax the client owes at the reverse-charge rate (5% until set) is stated beside them, never added to the total. The total is the subtotal plus the tax collected. A credit note takes its invoice's split, spread over the invoice's SAC lines by taxable value. Invoices drafted before the split, or when the team's or the client's state is not known, carry one flat GST line at the rate entered, and nothing is guessed about the heads. GST is passed through: it is not revenue." },
      taxByCountry: { name: "VAT or sales tax on a client invoice", definition: "For a client billed by an entity outside India (kernel/taxmarkets.ts marketTax), worked out once when the invoice is drafted and kept with it, in place of the GST split. The entity is the one an admin assigned to the client, else the entity in the client's country; with neither, the home entity bills under GST as before. VAT (an entity in the EU or the UK): a client in another country with a VAT number gets reverse charge, no VAT, and the invoice carries the reverse-charge wording (EU: Article 196 of Directive 2006/112/EC; UK: the customer accounts for the VAT, outside the scope of UK VAT); from the EU to a business outside it, outside the scope (Article 44). Otherwise each line is taxed at the entity country's rate on record, except a transport line for a shipment that starts and ends in different countries, which is zero-rated. US sales tax: each line is not taxed, with the reason, unless an admin set the client's state to tax freight; then that state's rate. Rates are admin-set with their source and the date checked; the sandbox may fall back to sample rates, labelled as samples; a missing rate leaves the line at no tax and the invoice cannot be approved. Credit notes take their invoice's tax pro rata. Amounts in rupees. Carriers paid by such an entity have no withholding." },
      accountingExport: { name: "Accounting export", definition: "Vouchers from approved documents dated in the chosen period, in rupees (kernel/acctexport.ts). A sales voucher per approved client invoice, dated when approved: the client debited the total; income per SAC line and output CGST and SGST (or UTGST), IGST, or one unsplit GST line for an invoice drafted before the split, credited, as gstSplit gives them; nothing for reverse-charge lines, whose tax the client pays. A credit note reverses its share the same way. A purchase voucher per approved carrier invoice, dated on the invoice, at the approved amount: the billed GST scaled to the approved amount and split by the carrier's state against the team's (unsplit when either is unknown), the rest as freight; a reverse-charge carrier adds input tax against the liability at the reverse-charge rate. A payment voucher per carrier in each approved run, dated on the pay date: the carrier debited the gross, the bank credited the net and TDS the deduction where the run fixed one. Debits equal credits in every voucher; paise from rounding go to the round-off ledger. The bank file pays each carrier in an approved run the net of TDS, NEFT below \u20B92,00,000 and RTGS from it. Simulated data is marked in every file. The same vouchers can be written in a QuickBooks Online journal entry layout, a Xero manual journal layout or a generic SAP journal layout (#559), each editable; party lines go to the receivable or payable account with the party's name, and a file is offered only when its debits equal its credits. Invoices billed by an entity outside India book VAT or sales tax to their own ledgers; with entities outside India the export is per entity's books." },
      gstPosition: { name: "GST on approved invoices", definition: "Output tax: for each approved client invoice its GST by head (CGST, SGST or UTGST, IGST) from its split, less the same heads of its approved credit notes. Input tax: for each approved or exported carrier invoice, its billed tax by head as defined under input tax. Draft and void documents are left out. Tax on invoices drafted before the split, or where a state is not known, is shown unsplit. Reverse charge is owed, not collected or billed, and shown apart: what clients pay themselves on road freight, and what the team owes on carriers that bill no GST. Nothing is filed from here. Internal." },
      inputTax: { name: "Input tax on carrier invoices", definition: "For each approved carrier invoice, as billed: the lines charged as tax are the input tax and the other lines its taxable value, in INR at the app's exchange rates. The tax is split by the carrier's state (from its GSTIN, else its record) against the team's: the same state gives CGST and SGST in halves, another state IGST. A carrier marked reverse charge bills no GST; the team owes tax on its freight at the reverse-charge rate, shown apart from billed tax and never added to it. Where either state is not known the billed tax is shown unsplit. Internal." },
      briefing: { name: "Daily briefing", definition: "Counts for one person, from the event log and the state every screen already shows. The period runs from the person's last reading of the briefing, when that was between 2 hours and 3 days ago, else the last 16 hours. What changed: exceptions whose clock started in the period (cleared ones left out), of them high or critical; exceptions resolved in the period; shipments delivered in the period, of them late by the on-time rule of the measures (after the plan by more than the mode's or contract's allowance); shipments booked in the period; shipments given a new arrival estimate in the period. Waiting on a decision today, by role. Operations: open exceptions that are the person's or nobody's and past their acknowledge or resolve clock, or due within 24 hours; ops room plans not decided and under 3 days old; intake items pending; tenders sent and not answered; handovers to the person not yet read. Account manager: client delay updates due (a shipment past the notice threshold for its mode and not yet updated or skipped at that level); shipments not delivered and running later than their allowance, with the number of clients; claims open, with notice given or filed; client invoices in draft. Admin: client invoices and credit notes in draft; carrier invoices in review or disputed; lane tenders open; ops room plans waiting; exceptions past their clock. Done by the OS on its own: events in the period written by the system, not by a person or the simulator, by kind (radar warnings, loads booked and tenders sent on autopilot, reviews of decided plans, other steps), plus ops room plans applied automatically within their limits. Counts, so no range is shown." }
    };
    place = (id) => LOC[id]?.name ?? id;
    weekStart = (t) => {
      const d = new Date(t);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - (d.getDay() + 6) % 7);
      return d.getTime();
    };
    dayFmt = (t) => new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
    DIMENSIONS = [
      { id: "client", name: "Client", key: (r) => r.s.plan.clientId, label: (k) => CLIENT[k]?.short ?? k },
      { id: "lane", name: "Lane", key: (r) => `${r.s.plan.origin}>${r.s.plan.destination}`, label: (k) => k.split(">").map(place).join(" \u2192 ") },
      { id: "trade", name: "Trade (countries)", key: (r) => `${LOC[r.s.plan.origin]?.country ?? "?"}>${LOC[r.s.plan.destination]?.country ?? "?"}`, label: (k) => k.replace(">", " \u2192 ") },
      { id: "carrier", name: "Main carrier", key: (r) => r.carrier, label: (k) => PARTY[k]?.name ?? (k || "Not set") },
      { id: "mode", name: "Mode", key: (r) => r.mode, label: (k) => MODE_LABEL[k] ?? k },
      { id: "origin", name: "Origin", key: (r) => r.s.plan.origin, label: place },
      { id: "destination", name: "Destination", key: (r) => r.s.plan.destination, label: place },
      { id: "week", name: "Week delivered", key: (r) => String(weekStart(r.deliveredAt)), label: (k) => `Week of ${dayFmt(Number(k))}`, ordered: true },
      {
        id: "month",
        name: "Month delivered",
        key: (r) => {
          const d = new Date(r.deliveredAt);
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        },
        label: (k) => (/* @__PURE__ */ new Date(`${k}-01T00:00:00`)).toLocaleDateString("en-GB", { month: "short", year: "numeric" }),
        ordered: true
      }
    ];
    DIMENSION = Object.fromEntries(DIMENSIONS.map((d) => [d.id, d]));
  }
});

// src/kernel/overrides.ts
var init_overrides = __esm({
  "src/kernel/overrides.ts"() {
    init_metrics();
  }
});

// src/kernel/select.ts
var init_select = __esm({
  "src/kernel/select.ts"() {
  }
});

// src/kernel/process.ts
var ACTION_LABEL;
var init_process = __esm({
  "src/kernel/process.ts"() {
    init_ref();
    init_mitigate();
    init_sla();
    init_metrics();
    ACTION_LABEL = {
      REROUTED: "Rerouted",
      DOCS_SUBMITTED: "Documents resubmitted",
      DATA_CORRECTED: "Data corrected",
      ...Object.fromEntries(Object.entries(LEVER).map(([k, v]) => [k, v.label]))
    };
  }
});

// src/kernel/stock.ts
function linesOf(s, ordersByShipment) {
  if (s.plan.lines?.length) return s.plan.lines;
  const os = ordersByShipment?.get(s.id) ?? [];
  return os.flatMap((o) => o.lines.map((l) => ({ sku: l.sku, description: l.description, qty: l.qty, needBy: o.requiredAt, site: o.destination, po: o.ref })));
}
var init_stock = __esm({
  "src/kernel/stock.ts"() {
    init_analytics();
    init_process();
    init_metrics();
  }
});

// src/kernel/lateness.ts
var init_lateness = __esm({
  "src/kernel/lateness.ts"() {
    init_ref();
    init_stock();
  }
});

// src/kernel/twin.ts
var init_twin = __esm({
  "src/kernel/twin.ts"() {
    init_lateness();
    init_ref();
    init_sla();
    init_ids();
    init_radar();
    init_mitigate();
  }
});

// src/kernel/ops.ts
var init_ops = __esm({
  "src/kernel/ops.ts"() {
    init_overrides();
    init_select();
    init_ref();
    init_ids();
    init_twin();
    init_mitigate();
  }
});

// src/kernel/client.ts
var H5, D4;
var init_client = __esm({
  "src/kernel/client.ts"() {
    init_carbon();
    init_ref();
    init_sla();
    init_analytics();
    H5 = 36e5;
    D4 = 24 * H5;
  }
});

// server/ai/handler.ts
async function supa(env, path, init = {}) {
  const { asUser, ...rest } = init;
  const key = asUser ? env.SUPABASE_PUBLISHABLE_KEY : env.SUPABASE_SERVICE_ROLE_KEY;
  return fetch(`${env.SUPABASE_URL}${path}`, {
    ...rest,
    headers: { apikey: key, authorization: `Bearer ${asUser ?? key}`, "content-type": "application/json", ...rest.headers ?? {} }
  });
}

// src/kernel/work.ts
init_ids();

// src/kernel/masterdata.ts
var MASTER_DOMAINS = ["places", "parties", "items", "rates", "contracts"];
var text = (s, max) => typeof s === "string" && s.trim().length > 0 && s.trim().length <= max;
function proposalErrors(p) {
  const e = [];
  if (!text(p.id, 80)) e.push("The proposal needs an id.");
  if (!p.domain || !MASTER_DOMAINS.includes(p.domain)) e.push("Choose a master domain.");
  if (p.kind !== "merge" && p.kind !== "retire") e.push("Say whether this merges a duplicate or retires a record.");
  if (!text(p.recordId, 80)) e.push("Name the record.");
  if (p.kind === "merge") {
    if (!text(p.canonicalId, 80)) e.push("Name the record that stays (the canonical one).");
    else if (p.canonicalId === p.recordId) e.push("A record cannot be merged into itself.");
  }
  if (!text(p.reason, 400)) e.push("Say why: the approver decides on the reason.");
  return e;
}
var retireKey = (domain, id, kind) => domain === "parties" ? `parties:${kind ?? "carrier"}:${id}` : `${domain}:${id}`;
function canonicalMasterId(merges, domain, id, kind) {
  let cur = id;
  const seen = /* @__PURE__ */ new Set([cur]);
  for (; ; ) {
    const m = merges.find((x) => x.domain === domain && x.fromId === cur && (domain !== "parties" || (x.recordKind ?? "carrier") === (kind ?? "carrier")));
    if (!m || seen.has(m.toId)) return cur;
    cur = m.toId;
    seen.add(cur);
  }
}
var DIRECT = {
  REF_CLIENT_SET: (e) => `Client ${e.client?.name ?? ""}`.trim(),
  REF_PARTY_SET: (e) => `Carrier ${e.party?.name ?? ""}`.trim(),
  REF_LOCATION_SET: (e) => `Place ${e.location?.name ?? ""}`.trim(),
  PRODUCT_SET: (e) => `Item ${e.product?.sku ?? ""}`.trim(),
  RATECARD_PUBLISHED: () => "Rate card published",
  CLIENT_CONTRACT_SET: (e) => `Client contract ${e.clientId ?? ""}`.trim(),
  CLIENT_RATE_SET: () => "Client rate set"
};
function projectMasterGovernance(events) {
  const owners = /* @__PURE__ */ new Map();
  const byId = /* @__PURE__ */ new Map();
  const merges = [];
  const retired = /* @__PURE__ */ new Set();
  const refusedDecisions = [];
  const directWrites = [];
  const sorted2 = [...events].sort((x, y) => x.recordedAt - y.recordedAt || x.id.localeCompare(y.id));
  for (const e of sorted2) {
    if (e.type === "MASTER_OWNER_SET") {
      if (!MASTER_DOMAINS.includes(e.domain)) continue;
      if (e.owner && text(e.owner, 120)) owners.set(e.domain, { owner: e.owner.trim(), by: e.actor, at: e.recordedAt });
      else owners.delete(e.domain);
    } else if (e.type === "MASTER_CHANGE_PROPOSED") {
      if (proposalErrors(e.proposal ?? {}).length || byId.has(e.proposal.id)) continue;
      byId.set(e.proposal.id, { proposal: e.proposal, status: "proposed", proposedBy: e.actor, proposedAt: e.recordedAt });
    } else if (e.type === "MASTER_CHANGE_DECIDED") {
      const p = byId.get(e.proposalId);
      const refuse = (why) => refusedDecisions.push({ proposalId: e.proposalId, by: e.actor, at: e.recordedAt, why });
      if (!p) {
        refuse("no such proposal");
        continue;
      }
      if (p.status !== "proposed") {
        refuse("already decided");
        continue;
      }
      if (e.actor === p.proposedBy) {
        refuse("the proposer cannot decide their own proposal");
        continue;
      }
      if (e.decision === "approved" && p.proposal.kind === "merge") {
        const { domain, recordId, canonicalId, recordKind } = p.proposal;
        if (canonicalMasterId(merges, domain, canonicalId, recordKind) === recordId) {
          refuse("the merge would form a cycle");
          continue;
        }
        merges.push({ domain, recordKind, fromId: recordId, toId: canonicalId, proposalId: p.proposal.id, by: e.actor, at: e.recordedAt });
      }
      if (e.decision === "approved" && p.proposal.kind === "retire") retired.add(retireKey(p.proposal.domain, p.proposal.recordId, p.proposal.recordKind));
      p.status = e.decision;
      p.decidedBy = e.actor;
      p.decidedAt = e.recordedAt;
      p.note = e.note;
    } else if (DIRECT[e.type] && e.actor !== "system" && e.actor !== "sim") {
      directWrites.push({ type: e.type, by: e.actor, at: e.recordedAt, what: DIRECT[e.type](e) });
    }
  }
  return {
    owners,
    merges,
    retired,
    refusedDecisions,
    proposals: [...byId.values()].sort((a, b) => b.proposedAt - a.proposedAt),
    directWrites: directWrites.sort((a, b) => b.at - a.at).slice(0, 25)
  };
}

// src/kernel/work.ts
var SHARED = /* @__PURE__ */ new Set(["MODULE_PROPOSED", "MODULE_EVALUATED", "MODULE_PROMOTED", "MODULE_REJECTED", "MODULE_ROLLED_BACK", "WATCH_CLOSED", "STRATEGY_PROPOSED", "STRATEGY_ADOPTED"]);
var inWorkspace = (e, ws) => SHARED.has(e.type) || e.ws === "live" === (ws === "live");
var LIVE_DOC = "live_";
var eventDocId = (e) => e.ws === "live" ? LIVE_DOC + e.id : e.id;
var eventKey = (e) => e.ws === "live" && !SHARED.has(e.type) ? LIVE_DOC + e.id : e.id;
function projectReference(events) {
  const c = /* @__PURE__ */ new Map();
  const p = /* @__PURE__ */ new Map();
  const l = /* @__PURE__ */ new Map();
  const lanes = /* @__PURE__ */ new Map();
  for (const e of events) {
    if (e.type === "REF_CLIENT_SET") c.set(e.client.id, { ...e.client, removed: e.removed });
    else if (e.type === "REF_PARTY_SET") p.set(e.party.id, { ...e.party, removed: e.removed });
    else if (e.type === "REF_LOCATION_SET") l.set(e.location.id, { ...e.location, removed: e.removed });
    else if (e.type === "REF_LANE_SET" && e.lane && typeof e.lane.id === "string" && Array.isArray(e.lane.legs)) lanes.set(e.lane.id, { ...e.lane, removed: e.removed });
  }
  const gov = projectMasterGovernance(events);
  const kindOf2 = (domain, recordKind) => domain === "places" ? "location" : domain === "parties" ? recordKind === "client" ? "client" : "party" : null;
  const merges = gov.merges.flatMap((m) => {
    const kind = kindOf2(m.domain, m.recordKind);
    return kind ? [{ kind, fromId: m.fromId, toId: m.toId }] : [];
  });
  const retired = [...gov.retired].flatMap((key) => {
    const [domain, a, b] = key.split(":");
    const kind = kindOf2(domain, domain === "parties" ? a : void 0);
    return kind ? [{ kind, id: domain === "parties" ? b : a }] : [];
  });
  return { clients: [...c.values()], parties: [...p.values()], locations: [...l.values()], lanes: [...lanes.values()], merges, retired };
}

// src/kernel/projector.ts
init_config();
function flatten(docs) {
  const seen = /* @__PURE__ */ new Map();
  for (const d of docs) {
    const doc = d.data;
    if (!doc || typeof doc !== "object") continue;
    if (doc.kind === "event" && doc.event?.id) seen.set(eventKey(doc.event), doc.event);
    else if (doc.kind === "batch" && Array.isArray(doc.events)) {
      for (const e of doc.events) if (e?.id) seen.set(eventKey(e), e);
    }
  }
  return [...seen.values()].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
}
function project(events, now, asOf = Infinity, cfg) {
  const c = cfg ?? active();
  const out = /* @__PURE__ */ new Map();
  const byShip = /* @__PURE__ */ new Map();
  for (const e of events) {
    if (e.recordedAt > asOf) continue;
    let arr = byShip.get(e.shipmentId);
    if (!arr) byShip.set(e.shipmentId, arr = []);
    arr.push(e);
  }
  const t = Math.min(now, asOf);
  for (const [id, evs] of byShip) {
    const s = foldShipment(id, evs, t, c);
    if (s) out.set(id, s);
  }
  return out;
}
function foldShipment(id, evs, now, cfg) {
  const created = evs.find((e) => e.type === "SHIPMENT_CREATED");
  if (!created || created.type !== "SHIPMENT_CREATED") return null;
  if (evs.some((e) => e.type === "SHIPMENT_WITHDRAWN")) return null;
  const plan = created.plan;
  const legs = plan.legs.map((l) => ({
    ...l,
    milestones: l.milestones.map((m) => ({ ...m })),
    status: "planned"
  }));
  const estAt = /* @__PURE__ */ new Map();
  const disruptions = [];
  const mitigations = [];
  let podUploaded = false;
  let refs = plan.refs;
  let lastEventAt = created.occurredAt;
  for (const e of evs) {
    if (e.type === "MILESTONE") {
      const leg = legs.find((l) => l.seq === e.legSeq);
      const m = leg?.milestones.find((x) => x.code === e.code);
      if (!m) continue;
      if (e.classifier === "ACT") {
        if (!m.actRecordedAt || e.recordedAt >= m.actRecordedAt) {
          m.act = e.at;
          m.actRecordedAt = e.recordedAt;
          if (e.pod) m.pod = true;
        }
      } else if ((estAt.get(m) ?? -1) <= e.recordedAt) {
        m.est = e.at;
        estAt.set(m, e.recordedAt);
      }
      lastEventAt = Math.max(lastEventAt, e.recordedAt);
    } else if (e.type === "POD_UPLOADED") {
      podUploaded = true;
      const leg = legs.find((l) => l.seq === e.legSeq);
      const m = leg?.milestones.find((x) => x.code === "DELIVERED");
      if (m) m.pod = true;
    } else if (e.type === "DISRUPTION") {
      disruptions.push(e);
    } else if (e.type === "SHIPMENT_REF_SET") {
      refs = { ...refs };
      if (e.value.trim()) refs[e.key] = e.value.trim();
      else delete refs[e.key];
    } else if (e.type === "MITIGATION") {
      mitigations.push({ kind: e.kind, legSeq: e.legSeq, at: e.occurredAt, id: e.id });
    }
  }
  for (const l of legs) {
    const done = l.milestones.filter((m) => m.act != null).length;
    l.status = done === l.milestones.length ? "done" : done > 0 ? "active" : "planned";
  }
  const cur = legs.find((l) => l.status !== "done") ?? legs[legs.length - 1];
  const all = legs.flatMap((l) => l.milestones);
  const last = all[all.length - 1];
  const plannedEta = last.plannedAt;
  let carried = 0;
  let lastActIdx = -1;
  all.forEach((m, i) => {
    if (m.act != null) lastActIdx = i;
  });
  if (lastActIdx >= 0) {
    const m = all[lastActIdx];
    const d = m.act - m.plannedAt;
    carried = d > 0 ? d : d * 0.5;
  }
  for (let i = all.length - 1; i > lastActIdx; i--) {
    if (all[i].est != null) {
      carried = all[i].est - all[i].plannedAt;
      break;
    }
  }
  const next = all[lastActIdx + 1];
  if (next && now > next.plannedAt + carried) carried = Math.max(carried, now - next.plannedAt);
  const priorH = cfg.eta.laneDelayH[plan.sim?.profile ?? "Manual"] ?? 0;
  if (priorH > 0 && last.act == null) {
    const remaining = all.filter((m) => m.act == null).length / all.length;
    carried = Math.max(carried, priorH * 36e5 * remaining);
  }
  const delivered = last.act;
  const predictedEta = delivered ?? plannedEta + carried;
  return {
    id,
    plan: refs === plan.refs ? plan : { ...plan, refs },
    createdAt: created.occurredAt,
    legs,
    status: statusOf(legs, cur, !!delivered, now),
    currentLeg: cur.seq,
    plannedEta,
    predictedEta,
    actualDelivery: delivered,
    driftH: (predictedEta - plannedEta) / 36e5,
    lastEventAt,
    modes: [...new Set(legs.map((l) => l.mode))],
    events: evs,
    disruptions,
    mitigations,
    podUploaded: podUploaded || !!last.pod
  };
}
function statusOf(legs, cur, delivered, now) {
  if (delivered) return "Delivered";
  const anyAct = legs.some((l) => l.milestones.some((m) => m.act != null));
  if (!anyAct) return legs[0].milestones[0].plannedAt > now ? "Planned" : "At origin";
  const has = (c) => cur.milestones.some((m) => m.code === c && m.act != null);
  const isLast = cur.seq === legs[legs.length - 1].seq;
  switch (cur.mode) {
    case "ocean":
    case "air":
      if (has("DISCHARGED") || has("ARRIVED")) return has("CUSTOMS_CLEARED") ? "At port" : cur.milestones.some((m) => m.code === "CUSTOMS_CLEARED") ? "In customs" : "At port";
      if (has("DEPARTED")) return "In transit";
      return cur.status === "planned" ? "In transit" : "At port";
    case "road":
      if (has("DEPARTED") || has("PICKED_UP")) return isLast ? "Out for delivery" : "In transit";
      return "In transit";
    case "warehouse":
      return "In warehouse";
  }
}

// server/read/live.ts
init_ref();
init_lanes();
init_sla();
init_orders();
var NO_CUSTOM = { clients: [], parties: [], locations: [], lanes: [] };
function liveEvents(docs) {
  return flatten(docs).filter((e) => inWorkspace(e, "live") && !SHARED_ONLY.has(e.type));
}
var holding = null;
function holdTeam(owner, events) {
  if (holding) throw new Error(`team settings are already held by ${holding}`);
  holding = owner;
  try {
    const ref = projectReference(events);
    applyReference(ref, false);
    applyLanes(ref.lanes, false);
    applySla(events);
    setFx(fxFromEvents(events));
  } catch (e) {
    releaseTeam();
    throw e;
  }
}
function releaseTeam() {
  applyReference(NO_CUSTOM, true);
  applyLanes([], true);
  applySla([]);
  setFx({});
  holding = null;
}
var SHARED_ONLY = /* @__PURE__ */ new Set(["MODULE_PROPOSED", "MODULE_EVALUATED", "MODULE_PROMOTED", "MODULE_REJECTED", "MODULE_ROLLED_BACK", "WATCH_CLOSED", "STRATEGY_PROPOSED", "STRATEGY_ADOPTED"]);
function liveOnly(collection) {
  return collection === "events" ? `&or=(id.like.${LIVE_DOC}*,data->event->>ws.eq.live,data->events->0->>ws.eq.live)` : "&data->events->0->>ws=eq.live";
}

// server/notify/act.ts
init_radar();
init_rules();
init_ops();
init_mitigate();

// server/notify/notify.ts
init_mitigate();
var LINK_TTL_MS = 72 * 36e5;

// server/hooks/hooks.ts
init_analytics();
init_sla();
init_ids();
var denoResolve = globalThis.Deno?.resolveDns;

// src/kernel/worldnews.ts
init_metrics();
var H4 = 36e5;
var DAY = 24 * H4;
var GB = 1e9;
var DEFAULT_SCAN_POLICY = { everyH: 6, maxWindowH: 48, lagH: 1, maxBytesPerScan: 2 * GB, maxBytesPerMonth: 200 * GB, retryH: 2 };
var QUARTER = 15 * 6e4;
var DISRUPTION_WORDS = [
  "strike",
  "strikes",
  "bandh",
  "hartal",
  "protest",
  "protests",
  "blockade",
  "blocked",
  "shutdown",
  "closure",
  "closed",
  "curfew",
  "riot",
  "clash",
  "flood",
  "floods",
  "flooding",
  "cyclone",
  "storm",
  "landslide",
  "earthquake",
  "fire",
  "blaze",
  "explosion",
  "collapse",
  "accident",
  "derail",
  "derailment",
  "congestion",
  "jam",
  "gridlock",
  "truckers",
  "transporters",
  "port",
  "dock",
  "dockworkers",
  "customs",
  "highway",
  "expressway",
  "rail",
  "airport",
  "cargo",
  "freight",
  "shipping",
  "container",
  "vessel",
  "outage",
  "cyberattack",
  "ransomware",
  "fog",
  "heatwave"
];

// server/gdelt/triage.ts
var TRIAGE_WINDOW_MS = 7 * 864e5;

// server/worker/run.ts
init_radar();
init_rules();
init_ops();
init_twin();
init_ids();

// server/carriers/track.ts
init_ref();
init_ids();

// server/carriers/dcsa.ts
init_ref();
init_ids();

// server/carriers/match.ts
init_ref();

// server/carriers/dcsa.ts
var BY_DCSA = /* @__PURE__ */ new Map();
for (const [code, std] of Object.entries(STD_CODE.ocean ?? {})) {
  const m = /^DCSA (EQ|TR) ([A-Z]{4})$/.exec(std ?? "");
  if (m) BY_DCSA.set(`${m[1] === "EQ" ? "EQUIPMENT" : "TRANSPORT"}:${m[2]}`, code);
}

// server/edi/ingest.ts
init_ids();
init_ref();
init_intake();
init_audit();

// server/edi/status.ts
init_ref();

// server/edi/invoice.ts
init_intake();

// server/edi/drop.ts
var MAX_EDI_BYTES = 5 * 1024 * 1024;

// server/edi/booking.ts
init_ref();
init_ids();
init_orders();
var DAY2 = 864e5;
var BOOKING_WINDOW_MS = 14 * DAY2;

// server/worker/run.ts
init_ref();

// server/gdelt/scan.ts
init_ids();
var EVENTS_TABLE = "gdelt-bq.gdeltv2.events_partitioned";
var GKG_TABLE = "gdelt-bq.gdeltv2.gkg_partitioned";
var PARTITIONS = `_PARTITIONTIME >= TIMESTAMP_TRUNC(@from_ts, DAY) AND _PARTITIONTIME < TIMESTAMP_ADD(TIMESTAMP_TRUNC(@to_ts, DAY), INTERVAL 1 DAY)`;
var NEAR = (lat, lon) => `ABS(${lat} - p.lat) < p.km / 100 AND ST_DWITHIN(SAFE.ST_GEOGPOINT(${lon}, ${lat}), ST_GEOGPOINT(p.lon, p.lat), p.km * 1000)`;
var EVENTS_SQL = `
SELECT CAST(e.GLOBALEVENTID AS STRING) AS id, e.DATEADDED AS added, e.EventCode AS code, e.NumArticles AS articles,
  e.AvgTone AS tone, e.SOURCEURL AS url, STRING_AGG(DISTINCT p.k) AS keys
FROM \`${EVENTS_TABLE}\` AS e
JOIN UNNEST(@places) AS p ON ${NEAR("e.ActionGeo_Lat", "e.ActionGeo_Long")}
WHERE e.${PARTITIONS}
  AND e.DATEADDED > @from_n AND e.DATEADDED <= @to_n
  AND e.EventCode IN UNNEST(@codes)
  AND e.ActionGeo_Type IN (3, 4)
GROUP BY id, added, code, articles, tone, url
ORDER BY articles DESC, added DESC
LIMIT @max_rows`;
var GKG_SQL = `
WITH docs AS (
  SELECT GKGRECORDID AS id, DATE AS d, DocumentIdentifier AS url, Locations AS locs, LOWER(IFNULL(Organizations, '')) AS orgs,
    SAFE_CAST(SPLIT(V2Tone, ',')[SAFE_OFFSET(0)] AS FLOAT64) AS tone
  FROM \`${GKG_TABLE}\`
  WHERE ${PARTITIONS} AND DATE > @from_n AND DATE <= @to_n
),
loc AS (
  SELECT id, SPLIT(l, '#') AS f FROM docs, UNNEST(SPLIT(IFNULL(locs, ''), ';')) AS l WHERE l != ''
),
geo AS (
  SELECT DISTINCT loc.id, p.k FROM loc JOIN UNNEST(@places) AS p
    ON loc.f[SAFE_OFFSET(0)] IN ('3', '4')
   AND ${NEAR("SAFE_CAST(loc.f[SAFE_OFFSET(4)] AS FLOAT64)", "SAFE_CAST(loc.f[SAFE_OFFSET(5)] AS FLOAT64)")}
),
org AS (
  SELECT docs.id, n.k FROM docs JOIN UNNEST(@names) AS n ON REGEXP_CONTAINS(docs.orgs, n.pattern)
),
hits AS (
  SELECT id, k FROM geo UNION ALL SELECT id, k FROM org
)
SELECT 'total' AS kind, DIV(d, 1000000) AS day, '' AS k, COUNT(*) AS n, 0.0 AS tone_sum, '' AS id, 0 AS d, '' AS url, '' AS keys
  FROM docs GROUP BY day
UNION ALL
SELECT IF(STARTS_WITH(hits.k, 'p'), 'place', 'name'), DIV(docs.d, 1000000), hits.k, COUNT(*), SUM(IFNULL(docs.tone, 0)), '', 0, '', ''
  FROM hits JOIN docs USING (id) GROUP BY 1, 2, 3
UNION ALL
SELECT * FROM (
  SELECT 'article', DIV(docs.d, 1000000), '', 1, IFNULL(docs.tone, 0), docs.id, docs.d, docs.url, STRING_AGG(DISTINCT hits.k)
  FROM docs JOIN hits USING (id)
  GROUP BY docs.id, docs.d, docs.url, docs.tone
  HAVING LOGICAL_OR(STARTS_WITH(hits.k, 'n')) OR REGEXP_CONTAINS(LOWER(docs.url), @words)
  ORDER BY IFNULL(docs.tone, 0) ASC
  LIMIT @max_rows
)`;
var WORDS_RE = `(^|[^a-z])(${DISRUPTION_WORDS.join("|")})([^a-z]|$)`;

// server/weather/pass.ts
init_ids();

// src/kernel/openmeteo.ts
init_ids();
init_ref();

// server/worker/run.ts
init_weather();

// src/kernel/precedent.ts
init_rules();
init_analytics();
init_mitigate();
init_metrics();
init_ids();

// src/kernel/triage.ts
init_client();
init_analytics();
init_ref();
init_rules();

// server/worker/run.ts
init_client();
var PLAN_EVERY = 3 * D;
var chain = Promise.resolve();

// server/worker/edge.ts
var DOCS_PAGE = 200;
var RETRY_MS = 1e3;
function restStore(env) {
  const ok = async (r, what) => {
    if (!r.ok && r.status !== 206) throw new Error(`${what} ${r.status}`);
    return r;
  };
  return {
    async teams() {
      const r = await ok(await supa(env, "/rest/v1/teams?select=id&order=created_at"), "teams");
      return (await r.json()).map((t) => t.id);
    },
    async docs(teamId, collection) {
      const out = [];
      const page = DOCS_PAGE;
      for (let from = 0; ; from += page) {
        const get = () => supa(env, `/rest/v1/docs?select=id,data&collection=eq.${collection}${liveOnly(collection)}&team_id=eq.${encodeURIComponent(teamId)}&order=id`, { headers: { range: `${from}-${from + page - 1}`, "range-unit": "items" } });
        let res = await get();
        if (res.status >= 500) {
          await new Promise((done) => setTimeout(done, RETRY_MS));
          res = await get();
        }
        const r = await ok(res, collection);
        const rows2 = await r.json();
        out.push(...rows2);
        if (rows2.length < page) return out;
      }
    },
    async insertEvents(teamId, events) {
      const rows2 = events.map((e) => ({ team_id: teamId, collection: "events", id: eventDocId(e), data: { kind: "event", event: e } }));
      await ok(await supa(env, "/rest/v1/docs?on_conflict=team_id,collection,id", { method: "POST", headers: { prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(rows2) }), "docs insert");
    },
    async pruneNews(cutoff, keep) {
      const r = await ok(await supa(env, `/rest/v1/docs?select=data&collection=eq.events&data->event->>type=eq.NEWS_STORY_REVIEWED`), "reviews");
      const ids = keep((await r.json()).map((d) => d.data.event?.review?.storyId ?? "").filter(Boolean));
      const not = ids.length ? `&id=not.in.(${ids.map((x) => `"${x}"`).join(",")})` : "";
      const del = await ok(
        await supa(env, `/rest/v1/docs?collection=eq.events&id=not.like.live_*&data->event->>ws=is.null&data->event->>type=in.(NEWS_SIGNAL,NEWS_ATTENTION,NEWS_TRIAGED)&data->event->>recordedAt=lt.${Math.floor(cutoff)}${not}`, { method: "DELETE", headers: { prefer: "return=minimal,count=exact" } }),
        "news prune"
      );
      return Number((del.headers.get("content-range") ?? "").split("/")[1]) || 0;
    },
    async newsIds(since) {
      const filter = (type) => `collection=eq.events&data->event->>type=eq.${type}&data->event->>recordedAt=gte.${Math.floor(since)}&order=id&limit=1000`;
      const s = await ok(await supa(env, `/rest/v1/docs?select=team_id,id&${filter("NEWS_SIGNAL")}`), "news ids");
      const t = await ok(await supa(env, `/rest/v1/docs?select=id&${filter("NEWS_TRIAGED")}`), "news sorted ids");
      return {
        signals: (await s.json()).map((r) => ({ team: r.team_id, id: r.id })),
        sorted: (await t.json()).map((r) => r.id)
      };
    },
    async signalDocs(ids) {
      if (!ids.length) return [];
      const list = ids.map((x) => `"${x.replace(/"/g, "")}"`).join(",");
      const r = await ok(await supa(env, `/rest/v1/docs?select=team_id,id,data&collection=eq.events&id=in.(${encodeURIComponent(list)})&order=id`), "news docs");
      return (await r.json()).filter((d) => d.data?.event?.type === "NEWS_SIGNAL" && d.data.event.signal).map((d) => ({ team: d.team_id, id: d.id, event: d.data.event }));
    },
    async recordRun(row) {
      await ok(await supa(env, "/rest/v1/worker_runs", { method: "POST", headers: { prefer: "return=minimal" }, body: JSON.stringify(row) }), "worker_runs insert");
    }
  };
}

// src/kernel/chain.ts
function canon(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  const o = v;
  return `{${Object.keys(o).filter((k) => o[k] !== void 0).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(",")}}`;
}
async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
var LINK = 16;
var isSeal = (e) => e.type === "CHAIN_SEALED";
function chainOrder(events) {
  return events.filter((e) => !isSeal(e)).sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
async function chainOf(events, start = "genesis") {
  const out = [];
  let prev = await sha256(start);
  for (const e of chainOrder(events)) {
    prev = await sha256(prev + canon(e));
    out.push({ id: e.id, type: e.type, recordedAt: e.recordedAt, hash: prev });
  }
  return out;
}
var SEAL_GRACE_MS = 15 * 6e4;
async function verify(shipmentId, events) {
  const seals = events.filter(isSeal).map((e) => e.seal).filter((s) => s?.shipmentId === shipmentId).sort((a, b) => a.at - b.at || a.count - b.count);
  const links = await chainOf(events);
  if (!seals.length) return { shipmentId, status: "unsealed", covered: 0, since: links.length, seals: 0 };
  for (let i = 1; i < seals.length; i++)
    if (seals[i].prevSeal !== seals[i - 1].head) return { shipmentId, status: "broken", sealedAt: seals[seals.length - 1].at, covered: 0, since: 0, seals: seals.length, firstBreak: { index: -1, id: "", what: `Seal ${i + 1} does not follow from seal ${i}: a seal was removed or replaced.` } };
  const last = seals[seals.length - 1];
  const n = last.count;
  for (let i = 0; i < n; i++) {
    const l = links[i];
    if (!l) return { shipmentId, status: "broken", sealedAt: last.at, covered: n, since: 0, seals: seals.length, firstBreak: { index: i, id: last.ids[i], what: `Event ${i + 1} (${last.ids[i]}) is missing: the history is shorter than when it was sealed.` } };
    if (l.hash.slice(0, LINK) === last.links[i]) continue;
    const what = l.id !== last.ids[i] ? last.ids.includes(l.id) ? `Event ${i + 1} is out of place: ${l.id} now comes where ${last.ids[i]} stood. Events were removed or reordered.` : `Event ${i + 1} (${l.id}) was not there when the history was sealed: it was added with an earlier date.` : `Event ${i + 1} (${l.id}, ${l.type}) has been changed since it was sealed.`;
    return { shipmentId, status: "broken", sealedAt: last.at, covered: n, since: Math.max(0, links.length - n), seals: seals.length, firstBreak: { index: i, id: l.id, what } };
  }
  return { shipmentId, status: "intact", sealedAt: last.at, covered: n, since: Math.max(0, links.length - n), seals: seals.length };
}
async function proofOf(shipmentId, ref, events) {
  const ordered = chainOrder(events);
  const links = await chainOf(events);
  return {
    kind: "4pl-os/shipment-history-proof",
    version: 1,
    shipment: { id: shipmentId, ref },
    how: 'Events are in chain order (time recorded, then id). Each link is SHA-256 of the previous link (the first starts from SHA-256 of "genesis") followed by the event as canonical JSON (keys sorted, undefined left out). Seals record the links at the time they were made; recompute the links and compare.',
    events: ordered,
    links: links.map((l) => l.hash),
    seals: events.filter(isSeal).map((e) => e.seal),
    exportedAt: Date.now()
  };
}
async function logExport(team, shipments, at = Date.now()) {
  const proofs = [];
  for (const s of [...shipments].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) proofs.push({ ...await proofOf(s.id, s.ref, s.events), exportedAt: at });
  const body = { kind: "4pl-os/log-export", version: 1, team, exportedAt: at, how: 'Each entry is a shipment-history proof (see its "how"). The digest is SHA-256 of the canonical JSON of the entries array; compare it with the digest you were given separately.', shipments: proofs };
  return { ...body, digest: await sha256(canon(proofs)) };
}

// src/kernel/custody.ts
init_carbon();

// src/kernel/carbonreport.ts
init_carbon();
init_ref();

// src/kernel/netchange.ts
init_audit();
init_sla();
init_metrics();
init_carbon();

// src/kernel/carbonreport.ts
var INTENSITY_RANGE = { ocean: [8, 20], air: [500, 800], road: [62, 120] };
var lowOf = (mode) => mode === "warehouse" ? 1 : INTENSITY_RANGE[mode][0] / INTENSITY[mode];
var highOf = (mode) => mode === "warehouse" ? 1 : INTENSITY_RANGE[mode][1] / INTENSITY[mode];
var est = () => ({ kg: 0, lo: 0, hi: 0 });
var addLeg = (e, transportKg, hubKg, mode) => {
  e.kg += transportKg + hubKg;
  e.lo += transportKg * lowOf(mode) + hubKg;
  e.hi += transportKg * highOf(mode) + hubKg;
};
function legEstimate(s, leg) {
  const c = legCo2(s, leg);
  const range = est();
  addLeg(range, c.transportKg, c.hubKg, leg.mode);
  return { kg: c.kg, lo: Math.min(c.kg, range.lo), hi: Math.max(c.kg, range.hi) };
}
var parts = () => ({ estimated: est(), measured: est() });
function addSplit(p, c, mode) {
  addLeg(isSourced(c) ? p.measured : p.estimated, c.transportKg, 0, mode);
  addLeg(p.estimated, 0, c.hubKg, mode);
}
function legSplit(s, leg) {
  const p = parts();
  addSplit(p, legCo2(s, leg), leg.mode);
  return p;
}

// src/kernel/custody.ts
init_ref();
init_sensors();
var METHOD = "ISO 14083 / GLEC structure. Whole shipment on each leg, not allocated to this item. Estimated from tonne-km, the transport method on each leg and hub handling. The range varies the transport factor only. Warehouse handling uses planned dwell.";
function mapping(sku, sandbox) {
  const scope = sandbox && ["NWA-DNM-32", "NWA-TEE-M", "NWA-JKT-L"].includes(sku) ? "Sample apparel. EU textile passport fields await the product-specific delegated act." : "No product-specific passport schema confirmed for this line.";
  return "4PL OS item custody v1. " + scope + " This is supporting evidence only.";
}
var identifier = (s) => s && /^[\p{L}\p{N}._:/-]{1,100}$/u.test(s) && !/(?:margin|revenue|price|cost|(?:USD|EUR|INR|GBP)[-.:]?\d)/i.test(s) ? s : void 0;
var band = (x, low, high) => x == null ? "missing" : low == null && high == null ? "no limit" : low != null && x < low || high != null && x > high ? "outside" : "within";
async function custodyOf(s, lines, index, now, sandbox) {
  const line = lines[index];
  if (!line) throw new Error("Choose an order line recorded on this shipment.");
  const simulated = sandbox || !!s.plan.sim || s.events.some((e) => e.source === "sim" || e.type === "SENSOR_READINGS" && e.provider === "sample");
  const verdict = await verify(s.id, s.events);
  if (verdict.status === "broken") throw new Error("Shipment history does not match its seals. Check the history before exporting.");
  const shipmentReference = identifier(s.plan.ref) ?? "Reference withheld";
  const log = await logExport(simulated ? "Simulated data" : "Live workspace", [{ id: s.id, ref: shipmentReference, events: s.events }], now);
  const proof = log.shipments[0];
  const link = (i) => ({ number: i + 1, hash: proof.links[i], sealed: i < verdict.covered });
  const window = journeyOf(s, now);
  const limits = limitsOf(s);
  const { tempMinC, tempMaxC, shockMaxG } = limits?.limits ?? {};
  const uploads = /* @__PURE__ */ new Map();
  const positions = new Map(proof.events.map((e, i) => [e.id, i]));
  for (const e of s.events) {
    if (e.type === "SENSOR_READINGS") for (const t of e.readings?.t ?? []) uploads.set(e.deviceId + "|" + t, positions.get(e.id));
  }
  const readings = window ? readingsOf(s, now).filter(
    (r) => r.t >= window.from && r.t <= window.to && (r.tempC != null || r.shockG != null)
  ) : [];
  const legs = s.legs.map((l) => {
    const gaps = [];
    const steps = l.milestones.filter((m) => m.code !== "BOOKED");
    const first = steps[0];
    const last = steps[steps.length - 1];
    const from = first?.act;
    const until = last !== first ? last?.act : void 0;
    if (!identifier(l.partyId)) gaps.push("No carrier recorded");
    if (!identifier(l.from) || !identifier(l.to)) gaps.push("Route identifiers incomplete");
    if (from == null) gaps.push("No actual start");
    if (until == null) gaps.push("No actual end");
    const handovers = proof.events.flatMap((e, i) => {
      if (!("legSeq" in e) || e.legSeq !== l.seq) return [];
      if (e.type === "POD_CAPTURED") return [{ kind: e.stage === "pickup" ? "Pickup capture" : "Delivery capture", at: e.capturedAt, link: link(i) }];
      if (e.type === "POD_UPLOADED") return [{ kind: "Delivery proof uploaded", at: e.occurredAt, link: link(i) }];
      if (e.type === "MILESTONE" && e.classifier === "ACT" && e.pod) return [{ kind: "Proof marked on milestone", at: e.at, link: link(i) }];
      return [];
    });
    if (!handovers.length) gaps.push("No handover proof");
    const milestones = steps.flatMap((m) => {
      if (m.act == null) return [];
      const i = proof.events.findIndex((e) => e.type === "MILESTONE" && e.classifier === "ACT" && e.legSeq === l.seq && e.code === m.code && e.at === m.act && e.recordedAt === m.actRecordedAt);
      return [{ code: m.code, at: m.act, link: i < 0 ? null : link(i) }];
    });
    const samples = readings.filter((r) => legAt(s, r.t) === l.seq).map((r) => ({
      at: r.t,
      tempC: r.tempC,
      shockG: r.shockG,
      temperature: band(r.tempC, tempMinC, tempMaxC),
      shock: band(r.shockG, void 0, shockMaxG),
      link: link(uploads.get(r.deviceId + "|" + r.t))
    }));
    if (!samples.some((r) => r.tempC != null)) gaps.push("No temperature readings");
    if (!samples.some((r) => r.shockG != null)) gaps.push("No shock readings");
    const canEstimate = s.plan.weightKg > 0 && !!l.partyId && (l.mode === "warehouse" ? l.milestones.length >= 2 : LOC[l.from] && LOC[l.to]);
    const estimate = canEstimate ? legEstimate(s, l) : null;
    const known = !!estimate && Object.values(estimate).every(Number.isFinite);
    const split = known && isSourced(legCo2(s, l)) ? legSplit(s, l) : null;
    const co2eKg = split ? split.estimated.kg > 0 ? split.estimated : null : known ? estimate : null;
    if (!known) gaps.push("Missing inputs for emissions");
    return {
      sequence: l.seq,
      mode: l.mode,
      origin: identifier(l.from),
      destination: identifier(l.to),
      assignedCarrier: identifier(l.partyId),
      from,
      until,
      milestones,
      handovers,
      samples,
      co2eKg,
      ...split ? { co2eMeasuredKg: split.measured } : {},
      gaps,
      factorMethod: known ? legCo2(s, l).factor?.publicMethod ?? "Warehouse dwell" : null
    };
  });
  const sources = proof.events.flatMap((e, i) => e.type === "SHIPMENT_CREATED" || e.type === "SENSOR_LIMITS_SET" || e.type === "MITIGATION" ? [{ type: e.type, link: link(i) }] : []);
  const record = {
    kind: "4pl-os/item-custody",
    version: 1,
    mapping: mapping(line.sku, sandbox),
    shipmentReference,
    simulated,
    asOf: now,
    item: { line: index + 1, sku: identifier(line.sku), quantity: line.qty, purchaseOrder: identifier(line.po), source: s.plan.lines?.length ? "Shipment booking" : "Linked order outside shipment chain" },
    history: { status: verdict.status, sealedAt: verdict.sealedAt, covered: verdict.covered, unsealed: verdict.since, sources },
    limits: { source: limits?.from ?? "none", tempMinC, tempMaxC, shockMaxG },
    method: METHOD,
    legs
  };
  const client = { record, digest: await sha256(canon(record)) };
  const shipments = [{ ...proof, custody: client }];
  const audit = { ...log, shipments, digest: await sha256(canon(shipments)) };
  return { client, audit };
}

// server/custody/custody.ts
init_orders();
init_stock();
var NOT_YOURS = "No shipment with that reference for your account.";
var chain2 = Promise.resolve();
var exclusive = (fn) => {
  const r = chain2.then(fn, fn);
  chain2 = r.catch(() => void 0);
  return r;
};
function clientLines(s, events, clientId, now) {
  if (s.plan.lines?.length) return s.plan.lines;
  const { orders } = projectOrders(events, /* @__PURE__ */ new Map([[s.id, s]]), now);
  const mine = new Map([...orders].filter(([, o]) => o.clientId === clientId && o.shipmentId === s.id));
  return linesOf(s, /* @__PURE__ */ new Map([[s.id, [...mine.values()]]]));
}
async function custodyFor(store, token, q2, now) {
  const team = typeof q2.team === "string" && /^[0-9a-f-]{36}$/i.test(q2.team) ? q2.team : "";
  const shipment = typeof q2.shipment === "string" && q2.shipment.length <= 120 ? q2.shipment : "";
  if (!team || !shipment) return { status: 400, body: { error: "Say which team and shipment." } };
  const user = token ? await store.user(token) : null;
  if (!user) return { status: 401, body: { error: "Sign in again." } };
  const client = await store.clientOf(team, user);
  if (!client) return { status: 403, body: { error: "This download is for client portal users." } };
  if (await store.shipmentClient(team, shipment) !== client) return { status: 404, body: { error: NOT_YOURS } };
  const [docs, archive] = await Promise.all([store.docs(team, "events"), store.docs(team, "archive")]);
  return exclusive(async () => {
    const events = liveEvents(docs);
    const archived = liveEvents(archive.map((d) => ({ ...d, data: { kind: "batch", ...d.data } })));
    const all = [...new Map([...archived, ...events].map((e) => [e.id, e])).values()].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
    holdTeam(`custody:${team}`, events);
    try {
      const s = project(all.filter((e) => e.shipmentId === shipment), now).get(shipment);
      if (!s || s.plan.clientId !== client) return { status: 404, body: { error: NOT_YOURS } };
      const lines = clientLines(s, all, client, now);
      if (q2.line === void 0 || q2.line === null || q2.line === "") return { status: 200, body: { lines: lines.map((l, i) => ({ line: i + 1, sku: l.sku, ...l.po ? { po: l.po } : {} })) } };
      const n = Number(q2.line);
      if (!Number.isInteger(n) || n < 1 || n > lines.length) return { status: 400, body: { error: "Choose one of the order lines on this shipment." } };
      try {
        const { client: copy } = await custodyOf(s, lines, n - 1, now, false);
        return { status: 200, body: { record: copy.record, digest: copy.digest } };
      } catch (e) {
        return { status: 409, body: { error: e instanceof Error ? e.message : "The shipment history could not be checked." } };
      }
    } finally {
      releaseTeam();
    }
  });
}

// server/custody/edge.ts
var CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info", "access-control-max-age": "86400" };
var reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS } });
var q = encodeURIComponent;
function restCustodyStore(env) {
  const rows2 = async (path) => {
    const r = await supa(env, path);
    if (!r.ok) throw new Error(`read ${r.status}`);
    return await r.json();
  };
  const docs = restStore(env);
  return {
    async user(token) {
      const r = await supa(env, "/auth/v1/user", { asUser: token });
      if (!r.ok) return null;
      const u = await r.json();
      return typeof u.id === "string" ? u.id : null;
    },
    async clientOf(team, user) {
      return (await rows2(`/rest/v1/client_members?select=client_id&team_id=eq.${q(team)}&user_id=eq.${q(user)}`))[0]?.client_id ?? null;
    },
    async shipmentClient(team, shipment) {
      return (await rows2(`/rest/v1/shipment_clients?select=client_id&team_id=eq.${q(team)}&shipment_id=eq.${q(shipment)}`))[0]?.client_id ?? null;
    },
    docs: (team, collection) => docs.docs(team, collection)
  };
}
async function handleCustody(request, rawEnv, now = Date.now(), store) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "Use POST." });
  const env = { ...rawEnv, SUPABASE_PUBLISHABLE_KEY: rawEnv.SUPABASE_PUBLISHABLE_KEY ?? rawEnv.SUPABASE_ANON_KEY };
  if (!store && !(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_PUBLISHABLE_KEY)) return reply(503, { error: "The custody download is not set up on this server." });
  try {
    const body = await request.json().catch(() => ({}));
    const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    const r = await custodyFor(store ?? restCustodyStore(env), token, body, now);
    return reply(r.status, r.body);
  } catch {
    return reply(500, { error: "The record could not be built just now. Try again in a minute." });
  }
}
export {
  handleCustody,
  restCustodyStore
};
