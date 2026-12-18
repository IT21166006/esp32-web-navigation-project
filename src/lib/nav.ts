export type LatLng = { lat: number; lng: number };
export type Profile = "car" | "bike" | "foot";

/** Maneuver codes shared with the ESP32 firmware (see arduino/esp32_nav). */
export const M = {
  STRAIGHT: 0,
  LEFT: 1,
  RIGHT: 2,
  SLIGHT_LEFT: 3,
  SLIGHT_RIGHT: 4,
  SHARP_LEFT: 5,
  SHARP_RIGHT: 6,
  UTURN: 7,
  ARRIVE: 8,
  DEPART: 9,
  ROUNDABOUT: 10,
} as const;

/** Beep/voice event types shared with the ESP32 firmware. */
export const BEEP = { NONE: 0, PREPARE: 1, NOW: 2, ARRIVE: 3, REROUTE: 4, START: 5 } as const;

export type Step = {
  maneuver: number;
  street: string;
  text: string;
  startIdx: number;
  /** Distance along the route (m) where this maneuver happens. */
  startDist: number;
};

export type Route = {
  coords: LatLng[];
  cum: number[];
  steps: Step[];
  distance: number;
  duration: number;
  profile: Profile;
};

export const ascii = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "")
    .trim();

const toRad = (d: number) => (d * Math.PI) / 180;

export function haversine(a: LatLng, b: LatLng) {
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function bearing(a: LatLng, b: LatLng) {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
const compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8];

function maneuverCode(type: string, modifier?: string): number {
  if (type === "depart") return M.DEPART;
  if (type === "arrive") return M.ARRIVE;
  if (["roundabout", "rotary", "roundabout turn", "exit roundabout", "exit rotary"].includes(type))
    return M.ROUNDABOUT;
  switch (modifier) {
    case "left":
      return M.LEFT;
    case "right":
      return M.RIGHT;
    case "slight left":
      return M.SLIGHT_LEFT;
    case "slight right":
      return M.SLIGHT_RIGHT;
    case "sharp left":
      return M.SHARP_LEFT;
    case "sharp right":
      return M.SHARP_RIGHT;
    case "uturn":
      return M.UTURN;
    default:
      return M.STRAIGHT;
  }
}

function stepText(code: number, street: string, extra: { bearingAfter?: number; exit?: number; modifier?: string }) {
  const on = street ? ` onto ${street}` : "";
  switch (code) {
    case M.LEFT:
      return `Turn left${on}`;
    case M.RIGHT:
      return `Turn right${on}`;
    case M.SLIGHT_LEFT:
      return `Bear left${on}`;
    case M.SLIGHT_RIGHT:
      return `Bear right${on}`;
    case M.SHARP_LEFT:
      return `Sharp left${on}`;
    case M.SHARP_RIGHT:
      return `Sharp right${on}`;
    case M.UTURN:
      return "Make a U-turn";
    case M.ROUNDABOUT:
      return extra.exit ? `At the roundabout take exit ${extra.exit}${on}` : `Enter the roundabout${on}`;
    case M.DEPART:
      return `Head ${compass(extra.bearingAfter ?? 0)}${street ? ` on ${street}` : ""}`;
    case M.ARRIVE:
      if (extra.modifier?.includes("left")) return "You have arrived, destination on the left";
      if (extra.modifier?.includes("right")) return "You have arrived, destination on the right";
      return "You have arrived at your destination";
    default:
      return street ? `Continue onto ${street}` : "Continue straight";
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseRoute(json: any, profile: Profile): Route | null {
  const r = json?.routes?.[0];
  if (!r) return null;
  const coords: LatLng[] = [];
  const steps: Step[] = [];

  for (const leg of r.legs ?? []) {
    for (const s of leg.steps ?? []) {
      const g: [number, number][] = s.geometry?.coordinates ?? [];
      const startIdx = Math.max(0, coords.length - (coords.length ? 1 : 0));
      for (const [lng, lat] of g) {
        const last = coords[coords.length - 1];
        if (!last || last.lat !== lat || last.lng !== lng) coords.push({ lat, lng });
      }
      const street = ascii(String(s.name || s.ref || ""));
      const code = maneuverCode(s.maneuver?.type ?? "", s.maneuver?.modifier);
      steps.push({
        maneuver: code,
        street,
        startIdx: Math.min(startIdx, Math.max(0, coords.length - 1)),
        startDist: 0,
        text: stepText(code, street, {
          bearingAfter: s.maneuver?.bearing_after,
          exit: s.maneuver?.exit,
          modifier: s.maneuver?.modifier,
        }),
      });
    }
  }
  if (coords.length < 2 || steps.length === 0) return null;

  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversine(coords[i - 1], coords[i]));
  for (const s of steps) s.startDist = cum[s.startIdx];
  // the arrive step always sits at the very end
  steps[steps.length - 1].startDist = cum[cum.length - 1];

  return { coords, cum, steps, distance: cum[cum.length - 1], duration: r.duration ?? 0, profile };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export type Snap = { seg: number; progress: number; dist: number; point: LatLng };

function projectOnSeg(route: Route, i: number, p: LatLng): Snap {
  const a = route.coords[i];
  const b = route.coords[i + 1];
  const k = Math.cos(toRad(a.lat)) * 111320;
  const bx = (b.lng - a.lng) * k;
  const by = (b.lat - a.lat) * 110540;
  const px = (p.lng - a.lng) * k;
  const py = (p.lat - a.lat) * 110540;
  const len2 = bx * bx + by * by;
  const t = len2 > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
  const dx = px - t * bx;
  const dy = py - t * by;
  return {
    seg: i,
    progress: route.cum[i] + t * (route.cum[i + 1] - route.cum[i]),
    dist: Math.hypot(dx, dy),
    point: { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) },
  };
}

export function snap(route: Route, p: LatLng, hint: number): Snap {
  const n = route.coords.length - 1;
  const search = (lo: number, hi: number) => {
    let best: Snap | null = null;
    for (let i = lo; i <= hi; i++) {
      const s = projectOnSeg(route, i, p);
      if (!best || s.dist < best.dist) best = s;
    }
    return best as Snap;
  };
  const local = search(Math.max(0, hint - 5), Math.min(n - 1, hint + 80));
  if (local.dist <= 40) return local;
  const global = search(0, n - 1);
  return global.dist < local.dist ? global : local;
}

export function pointAt(route: Route, dist: number): { pos: LatLng; seg: number } {
  const d = Math.max(0, Math.min(route.distance, dist));
  let lo = 0;
  let hi = route.cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (route.cum[mid] <= d) lo = mid;
    else hi = mid - 1;
  }
  const a = route.coords[lo];
  const b = route.coords[lo + 1];
  const segLen = route.cum[lo + 1] - route.cum[lo];
  const t = segLen > 0 ? (d - route.cum[lo]) / segLen : 0;
  return { pos: { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) }, seg: lo };
}

export type NavInfo = {
  snap: Snap;
  remaining: number;
  eta: number;
  nextIdx: number;
  next: Step;
  distToNext: number;
};

export function computeNav(route: Route, pos: LatLng, hint: number): NavInfo {
  const sn = snap(route, pos, hint);
  const remaining = Math.max(0, route.distance - sn.progress);
  let nextIdx = route.steps.findIndex((s) => s.startDist > sn.progress + 1);
  if (nextIdx < 0) nextIdx = route.steps.length - 1;
  const next = route.steps[nextIdx];
  return {
    snap: sn,
    remaining,
    eta: route.distance > 0 ? (route.duration * remaining) / route.distance : 0,
    nextIdx,
    next,
    distToNext: Math.max(0, next.startDist - sn.progress),
  };
}

/**
 * Build the little "map" for the 128x64 OLED: the route ahead, rotated so the
 * travel direction is up, scaled into a 54x64 pixel box. The user sits at (27,52).
 */
export function miniMap(route: Route, sn: Snap): { p: number[]; heading: number } {
  const o = sn.point;
  const k = Math.cos(toRad(o.lat)) * 111320;
  const toXY = (c: LatLng) => ({ x: (c.lng - o.lng) * k, y: (c.lat - o.lat) * 110540 });

  const pts = [{ x: 0, y: 0 }];
  for (let i = sn.seg + 1; i < route.coords.length; i++) {
    pts.push(toXY(route.coords[i]));
    if (route.cum[i] - sn.progress > 500) break;
  }

  // heading = direction of the road segment we are on right now
  const sa = toXY(route.coords[sn.seg]);
  const sb = toXY(route.coords[sn.seg + 1]);
  const hdg = Math.atan2(sb.x - sa.x, sb.y - sa.y);
  const c = Math.cos(hdg);
  const s = Math.sin(hdg);
  const rot = pts.map((q) => ({ x: q.x * c - q.y * s, y: q.x * s + q.y * c }));

  const maxX = Math.max(40, ...rot.map((q) => Math.abs(q.x)));
  const maxY = Math.max(60, ...rot.map((q) => q.y));
  const scale = Math.min(25 / maxX, 50 / maxY);

  const out: number[] = [];
  let lx = -99;
  let ly = -99;
  const clampN = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  rot.forEach((q, i) => {
    const px = clampN(Math.round(27 + q.x * scale), 0, 53);
    const py = clampN(Math.round(52 - q.y * scale), 0, 63);
    if (i === rot.length - 1 || Math.abs(px - lx) + Math.abs(py - ly) >= 3) {
      out.push(px, py);
      lx = px;
      ly = py;
    }
  });
  // cap at 16 points (32 ints) while keeping first/last
  if (out.length > 32) {
    const n = out.length / 2;
    const picked: number[] = [];
    for (let i = 0; i < 16; i++) {
      const idx = Math.round((i * (n - 1)) / 15);
      picked.push(out[idx * 2], out[idx * 2 + 1]);
    }
    return { p: picked, heading: ((hdg * 180) / Math.PI + 360) % 360 };
  }
  return { p: out, heading: ((hdg * 180) / Math.PI + 360) % 360 };
}

export function fmtDist(m: number) {
  if (m < 1000) return `${Math.round(m / 10) * 10 || Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

/** Spoken distance, e.g. "200 meters". */
export function spokenDist(m: number) {
  if (m >= 1000) return `${(m / 1000).toFixed(1)} kilometers`;
  return `${Math.max(10, Math.round(m / 10) * 10)} meters`;
}

export function fmtDuration(s: number) {
  const m = Math.max(1, Math.round(s / 60));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Distances (m) at which to announce an upcoming turn, by travel mode. */
export const announceAt: Record<Profile, { far: number; near: number }> = {
  car: { far: 300, near: 50 },
  bike: { far: 120, near: 25 },
  foot: { far: 60, near: 15 },
};

export const simSpeed: Record<Profile, number> = { car: 18, bike: 7, foot: 3 };
