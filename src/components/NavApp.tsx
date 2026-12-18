"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ManeuverIcon from "./ManeuverIcon";
import PlaceInput, { type Place } from "./PlaceInput";
import {
  BEEP,
  M,
  ascii,
  announceAt,
  computeNav,
  fmtDist,
  fmtDuration,
  haversine,
  miniMap,
  parseRoute,
  pointAt,
  simSpeed,
  spokenDist,
  type LatLng,
  type NavInfo,
  type Profile,
  type Route,
} from "@/lib/nav";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 grid place-items-center bg-slate-200 text-slate-500">Loading map…</div>,
});

type GpsPos = LatLng & { acc?: number; speed?: number | null };

const OFF_ROUTE: Record<Profile, number> = { car: 50, bike: 35, foot: 30 };
const ARRIVE_RADIUS: Record<Profile, number> = { car: 25, bike: 15, foot: 12 };
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export default function NavApp() {
  const [code, setCode] = useState("");
  const [profile, setProfile] = useState<Profile>("car");
  const [startPlace, setStartPlace] = useState<Place | null>(null);
  const [startText, setStartText] = useState("");
  const [destPlace, setDestPlace] = useState<Place | null>(null);
  const [destText, setDestText] = useState("");
  const [route, setRoute] = useState<Route | null>(null);
  const [routing, setRouting] = useState(false);
  const [routeErr, setRouteErr] = useState("");
  const [user, setUser] = useState<GpsPos | null>(null);
  const [gpsErr, setGpsErr] = useState("");
  const [simPos, setSimPos] = useState<GpsPos | null>(null);
  const [wantSim, setWantSim] = useState(false);
  const [simMult, setSimMult] = useState(3);
  const [simActive, setSimActive] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [rerouting, setRerouting] = useState(false);
  const [info, setInfo] = useState<NavInfo | null>(null);
  const [heading, setHeading] = useState(0);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [voiceOn, setVoiceOn] = useState(true);
  const [picked, setPicked] = useState<(LatLng & { label?: string }) | null>(null);
  const [deviceOnline, setDeviceOnline] = useState(false);
  const [showDevice, setShowDevice] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [notice, setNotice] = useState("");
  const [fitKey, setFitKey] = useState(0);
  const [centerKey, setCenterKey] = useState(0);

  // refs mirror state for use inside timers / GPS callbacks
  const userRef = useRef<GpsPos | null>(null);
  const routeRef = useRef<Route | null>(null);
  const navRef = useRef(false);
  const simActiveRef = useRef(false);
  const voiceRef = useRef(true);
  const codeRef = useRef("");
  const simDist = useRef(0);
  const simMultRef = useRef(3);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);
  const firstFix = useRef(true);
  const eng = useRef({ hint: 0, off: 0, stepKey: -1, said: 0, bs: 0, bt: 0 as number, rerouting: false, lastPush: 0 });
  const tickRef = useRef<(p: GpsPos) => void>(() => {});

  useEffect(() => {
    routeRef.current = route;
  }, [route]);
  useEffect(() => {
    voiceRef.current = voiceOn;
    if (!voiceOn && typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, [voiceOn]);
  useEffect(() => {
    simMultRef.current = simMult;
  }, [simMult]);

  // pairing code
  useEffect(() => {
    let c = localStorage.getItem("navCode") ?? "";
    if (!/^[A-Z0-9]{4,12}$/.test(c)) {
      c = Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
      localStorage.setItem("navCode", c);
    }
    setCode(c);
    codeRef.current = c;
  }, []);

  // GPS permission + tracking
  const startGps = () => {
    if (!("geolocation" in navigator)) {
      setGpsErr("This browser has no GPS / geolocation support.");
      return () => {};
    }
    setGpsErr("");
    const id = navigator.geolocation.watchPosition(
      (g) => {
        const p: GpsPos = {
          lat: g.coords.latitude,
          lng: g.coords.longitude,
          acc: g.coords.accuracy,
          speed: g.coords.speed,
        };
        userRef.current = p;
        setUser(p);
        setGpsErr("");
        if (firstFix.current) {
          firstFix.current = false;
          setCenterKey((k) => k + 1);
        }
      },
      (err) => {
        setGpsErr(
          err.code === err.PERMISSION_DENIED
            ? "Location permission denied. Allow location access for this site (and use HTTPS)."
            : "Cannot get GPS position. Check that location services are on.",
        );
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  };
  useEffect(() => {
    const stop = startGps();
    return stop;
  }, []);

  // device online status
  useEffect(() => {
    if (!code) return;
    let alive = true;
    const check = async () => {
      try {
        const r = await fetch(`/api/nav/state?code=${code}&web=1`, { cache: "no-store" });
        const d = await r.json();
        if (alive) setDeviceOnline(!!d.deviceOnline);
      } catch {
        /* offline */
      }
    };
    check();
    const t = setInterval(check, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [code]);

  // route calculation
  const hasUser = !!user;
  useEffect(() => {
    if (navRef.current) return;
    if (!destPlace) {
      setRoute(null);
      setRouteErr("");
      return;
    }
    const from: LatLng | null = startPlace ?? userRef.current;
    if (!from) {
      setRoute(null);
      setRouteErr(startPlace ? "" : "Waiting for your GPS position… or choose a start point.");
      return;
    }
    let cancelled = false;
    setRouting(true);
    setRouteErr("");
    (async () => {
      try {
        const r = await fetch(
          `/api/route?profile=${profile}&from=${from.lat},${from.lng}&to=${destPlace.lat},${destPlace.lng}`,
        );
        const data = await r.json();
        if (cancelled) return;
        const parsed = r.ok ? parseRoute(data, profile) : null;
        if (!parsed) {
          setRoute(null);
          setRouteErr(data?.error ?? "No route found between these points.");
        } else {
          setRoute(parsed);
          setFitKey((k) => k + 1);
        }
      } catch {
        if (!cancelled) setRouteErr("Could not reach the routing service.");
      } finally {
        if (!cancelled) setRouting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [startPlace, destPlace, profile, hasUser]);

  const speak = (text: string) => {
    if (!voiceRef.current || typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = 1;
    window.speechSynthesis.speak(u);
  };

  const push = async (payload: Record<string, unknown>) => {
    if (!codeRef.current) return;
    eng.current.lastPush = Date.now();
    try {
      const r = await fetch("/api/nav/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeRef.current, payload: { ...payload, ts: Date.now() } }),
      });
      const d = await r.json();
      setDeviceOnline(!!d.deviceOnline);
    } catch {
      /* ignore transient network errors */
    }
  };

  const pushIdle = () =>
    push({ s: 0, m: 0, d: 0, t: "Waiting for route", st: "", rem: 0, eta: 0, spd: 0, p: [], bs: eng.current.bs, bt: 0 });

  /** Speak on the phone + tell the ESP32 to play a beep pattern. */
  const event = (bt: number, text: string) => {
    eng.current.bs += 1;
    eng.current.bt = bt;
    speak(text);
  };

  const buildPayload = (s: number, ni: NavInfo, p: number[], spd: number) => ({
    s,
    m: ni.next.maneuver,
    d: Math.round(ni.distToNext),
    t: ascii(ni.next.text).slice(0, 44),
    st: ni.next.street.slice(0, 28),
    rem: Math.round(ni.remaining),
    eta: Math.round(ni.eta),
    spd: Math.round(spd),
    p,
    bs: eng.current.bs,
    bt: eng.current.bt,
  });

  const reroute = async (p: GpsPos) => {
    const e = eng.current;
    const dest = destPlace;
    if (!dest) return;
    e.rerouting = true;
    setRerouting(true);
    event(BEEP.REROUTE, "Off route. Recalculating.");
    const cur = routeRef.current;
    if (cur) {
      const ni = computeNav(cur, p, e.hint);
      void push({ ...buildPayload(3, ni, [], 0), t: "Rerouting...", m: M.STRAIGHT });
    }
    try {
      const r = await fetch(`/api/route?profile=${profile}&from=${p.lat},${p.lng}&to=${dest.lat},${dest.lng}`);
      const data = await r.json();
      const parsed = r.ok ? parseRoute(data, profile) : null;
      if (parsed && navRef.current) {
        routeRef.current = parsed;
        setRoute(parsed);
        e.hint = 0;
        e.stepKey = -1;
        e.said = 0;
        speak(`New route found. ${parsed.steps[0].text}`);
      }
    } catch {
      /* try again after the next off-route detection */
    }
    e.off = 0;
    e.rerouting = false;
    setRerouting(false);
  };

  const finishArrival = (ni: NavInfo) => {
    event(BEEP.ARRIVE, "You have arrived at your destination.");
    void push({ ...buildPayload(2, ni, [], 0), m: M.ARRIVE, d: 0, rem: 0, eta: 0, t: "You have arrived" });
    navRef.current = false;
    setNavigating(false);
    setArrived(true);
    releaseWake();
  };

  tickRef.current = (p: GpsPos) => {
    const r = routeRef.current;
    const e = eng.current;
    if (!r || !navRef.current || e.rerouting) return;

    const ni = computeNav(r, p, e.hint);
    e.hint = ni.snap.seg;
    const mm = miniMap(r, ni.snap);
    setInfo(ni);
    setHeading(mm.heading);
    const spd = p.speed != null && p.speed >= 0 ? p.speed * 3.6 : 0;
    setSpeedKmh(spd);

    if (!simActiveRef.current) {
      if (ni.snap.dist > OFF_ROUTE[r.profile]) {
        e.off += 1;
        if (e.off >= 3) {
          void reroute(p);
          return;
        }
      } else e.off = 0;
    }

    if (ni.remaining <= ARRIVE_RADIUS[r.profile]) {
      finishArrival(ni);
      return;
    }

    if (e.stepKey !== ni.nextIdx) {
      e.stepKey = ni.nextIdx;
      e.said = 0;
    }
    const { far, near } = announceAt[r.profile];
    let forced = false;
    if (ni.distToNext <= near && e.said < 2) {
      e.said = 2;
      forced = true;
      event(BEEP.NOW, ni.next.text);
    } else if (ni.distToNext <= far && e.said < 1 && ni.distToNext > near) {
      e.said = 1;
      forced = true;
      event(BEEP.PREPARE, `In ${spokenDist(ni.distToNext)}, ${lower(ni.next.text)}`);
    }

    if (forced || Date.now() - e.lastPush >= 700) {
      void push(buildPayload(1, ni, mm.p, spd));
    }
  };

  // run engine on every new position
  const pos = navigating ? (simActive ? simPos : user) : null;
  useEffect(() => {
    if (pos) tickRef.current(pos);
  }, [pos]);

  // simulated drive
  useEffect(() => {
    if (!navigating || !simActive || !route) return;
    const t = setInterval(() => {
      const r = routeRef.current;
      if (!r) return;
      const v = simSpeed[r.profile] * simMultRef.current;
      simDist.current = Math.min(r.distance, simDist.current + v);
      setSimPos({ ...pointAt(r, simDist.current).pos, speed: v });
    }, 1000);
    return () => clearInterval(t);
  }, [navigating, simActive, route]);

  const requestWake = async () => {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
      wakeLock.current = (await nav.wakeLock?.request("screen")) ?? null;
    } catch {
      /* not supported */
    }
  };
  const releaseWake = () => {
    wakeLock.current?.release().catch(() => {});
    wakeLock.current = null;
  };

  const startNav = async () => {
    if (!route || !destPlace) return;
    setNotice("");
    setArrived(false);
    let r = route;
    let sim = wantSim;
    const here = userRef.current;

    if (!startPlace) {
      if (!here && !sim) {
        setNotice("Waiting for GPS. Allow location access first.");
        return;
      }
      if (here && !sim && haversine(here, r.coords[0]) > 30) {
        // route was computed from an older position – refresh from where we are now
        try {
          const res = await fetch(
            `/api/route?profile=${profile}&from=${here.lat},${here.lng}&to=${destPlace.lat},${destPlace.lng}`,
          );
          const parsed = res.ok ? parseRoute(await res.json(), profile) : null;
          if (parsed) r = parsed;
        } catch {
          /* keep existing route */
        }
      }
    } else if (!sim && (!here || haversine(here, startPlace) > 200)) {
      sim = true;
      setNotice("Your GPS is far from the chosen start point, so a simulated drive from the start point is used.");
    }

    routeRef.current = r;
    setRoute(r);
    eng.current = { hint: 0, off: 0, stepKey: -1, said: 0, bs: eng.current.bs, bt: 0, rerouting: false, lastPush: 0 };
    simDist.current = 0;
    simActiveRef.current = sim;
    setSimActive(sim);
    setSimPos({ ...r.coords[0], speed: 0 });
    navRef.current = true;
    setNavigating(true);
    setPicked(null);
    setShowSteps(false);
    setShowDevice(false);
    void requestWake();

    event(BEEP.START, `Starting navigation. ${r.steps[0].text}`);
    const first = sim ? r.coords[0] : (here ?? r.coords[0]);
    const ni = computeNav(r, first, 0);
    setInfo(ni);
    void push(buildPayload(1, ni, miniMap(r, ni.snap).p, 0));
    setFitKey(0);
  };

  const endNav = () => {
    navRef.current = false;
    setNavigating(false);
    setArrived(false);
    setInfo(null);
    setRerouting(false);
    releaseWake();
    window.speechSynthesis?.cancel();
    void pushIdle();
    setFitKey((k) => k + 1);
  };

  const doneArrival = () => {
    setArrived(false);
    setInfo(null);
    void pushIdle();
  };

  // map click -> picked point
  const onMapClick = async (p: LatLng) => {
    if (navRef.current) return;
    setPicked({ ...p });
    try {
      const r = await fetch(`/api/geocode?lat=${p.lat}&lng=${p.lng}`);
      const d = await r.json();
      setPicked((cur) => (cur && cur.lat === p.lat && cur.lng === p.lng ? { ...p, label: d.label } : cur));
    } catch {
      /* label stays empty */
    }
  };
  const pickedPlace = (): Place | null =>
    picked ? { lat: picked.lat, lng: picked.lng, label: picked.label ?? `${picked.lat.toFixed(5)}, ${picked.lng.toFixed(5)}` } : null;

  const mapUser: LatLng | null = navigating ? (simActive ? simPos : user) : user;
  const startMarker = startPlace ?? (route ? route.coords[0] : null);
  const destMarker = destPlace;
  const bias = user ?? null;

  const eta = info ? new Date(Date.now() + info.eta * 1000) : null;
  const modes: { id: Profile; icon: string; label: string }[] = [
    { id: "car", icon: "🚗", label: "Drive" },
    { id: "bike", icon: "🚴", label: "Bike" },
    { id: "foot", icon: "🚶", label: "Walk" },
  ];

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-slate-200">
      <MapView
        route={route}
        start={navigating ? null : startMarker}
        dest={destMarker}
        picked={picked}
        user={mapUser}
        heading={heading}
        navigating={navigating}
        fitKey={fitKey}
        centerKey={centerKey}
        onMapClick={onMapClick}
      />

      {/* ============ TOP: navigation banner ============ */}
      {navigating && info && (
        <div className="absolute inset-x-0 top-0 z-20 p-2 sm:left-3 sm:right-auto sm:top-3 sm:w-[420px] sm:p-0">
          <div className="overflow-hidden rounded-2xl bg-emerald-700 text-white shadow-2xl">
            <div className="flex items-center gap-4 px-4 py-3">
              <div className="shrink-0">
                <ManeuverIcon code={info.next.maneuver} size={64} />
              </div>
              <div className="min-w-0">
                <div className="text-3xl font-bold leading-none">{fmtDist(info.distToNext)}</div>
                <div className="mt-1 line-clamp-2 text-base leading-tight">{info.next.text}</div>
              </div>
            </div>
            {rerouting && <div className="bg-amber-500 px-4 py-1 text-sm font-medium text-white">Rerouting…</div>}
            {simActive && (
              <div className="flex items-center justify-between bg-emerald-900 px-4 py-1.5 text-xs">
                <span>🧪 Simulated drive</span>
                <span className="flex gap-1">
                  {[1, 3, 6, 12].map((m) => (
                    <button
                      key={m}
                      onClick={() => setSimMult(m)}
                      className={`rounded px-1.5 py-0.5 ${simMult === m ? "bg-white text-emerald-900" : "bg-emerald-700"}`}
                    >
                      {m}×
                    </button>
                  ))}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============ TOP: search / directions panel ============ */}
      {!navigating && !arrived && (
        <div className="absolute inset-x-2 top-2 z-30 sm:inset-x-auto sm:left-3 sm:top-3 sm:w-[420px]">
          <div className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-blue-600 text-sm text-white">➤</span>
                <span className="font-semibold text-slate-800">ESP Navigator</span>
              </div>
              <button
                onClick={() => setShowDevice((v) => !v)}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                  deviceOnline
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                    : "border-slate-300 bg-slate-50 text-slate-600"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${deviceOnline ? "bg-emerald-500" : "bg-slate-400"}`} />
                ESP32 {deviceOnline ? "online" : "offline"}
              </button>
            </div>

            {showDevice && (
              <div className="space-y-2 border-b border-slate-100 bg-slate-50 px-4 py-3 text-sm">
                <label className="block text-xs font-medium text-slate-500">Pairing code (same code goes in the ESP32 sketch)</label>
                <input
                  value={code}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
                    setCode(v);
                    codeRef.current = v;
                    if (v.length >= 4) localStorage.setItem("navCode", v);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-base tracking-widest outline-none focus:border-blue-500"
                />
                <p className="text-xs text-slate-500">
                  The board shows “Pair code” on its OLED while it is waiting. New to this?{" "}
                  <Link href="/setup" className="font-medium text-blue-600 underline">
                    Open the setup guide
                  </Link>
                  .
                </p>
              </div>
            )}

            <div className="space-y-2 px-3 pb-3 pt-3">
              <div className="flex gap-1.5">
                {modes.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setProfile(m.id)}
                    className={`flex-1 rounded-full px-3 py-1.5 text-sm font-medium transition ${
                      profile === m.id ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {m.icon} {m.label}
                  </button>
                ))}
              </div>

              <PlaceInput
                dot="A"
                placeholder={user ? "Your location (current GPS)" : "Start point – or allow GPS"}
                text={startText}
                onText={(t) => {
                  setStartText(t);
                  if (!t) setStartPlace(null);
                }}
                onPick={(p) => {
                  setStartPlace(p);
                  setStartText(p.label);
                }}
                bias={bias}
                extra={{
                  label: "Use my current location",
                  onClick: () => {
                    setStartPlace(null);
                    setStartText("");
                    setCenterKey((k) => k + 1);
                  },
                }}
              />
              <PlaceInput
                dot="B"
                placeholder="Choose destination – or tap the map"
                text={destText}
                onText={(t) => {
                  setDestText(t);
                  if (!t) setDestPlace(null);
                }}
                onPick={(p) => {
                  setDestPlace(p);
                  setDestText(p.label);
                }}
                bias={bias}
              />

              {gpsErr && (
                <div className="flex items-start justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  <span>{gpsErr}</span>
                  <button onClick={() => startGps()} className="shrink-0 font-semibold underline">
                    Retry
                  </button>
                </div>
              )}
              {routeErr && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{routeErr}</div>}
              {routing && <div className="px-1 text-xs text-slate-500">Finding the best route…</div>}
              {!destPlace && !routing && (
                <p className="px-1 text-xs text-slate-500">
                  Tip: tap anywhere on the map to drop a pin and use it as start or destination.
                </p>
              )}

              {route && !routing && (
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-end justify-between">
                    <div>
                      <span className="text-2xl font-semibold text-emerald-700">{fmtDuration(route.duration)}</span>
                      <span className="ml-2 text-slate-500">{fmtDist(route.distance)}</span>
                    </div>
                    <button onClick={() => setShowSteps((v) => !v)} className="text-sm font-medium text-blue-600">
                      {showSteps ? "Hide steps" : "Steps"}
                    </button>
                  </div>
                  <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                    <input type="checkbox" checked={wantSim} onChange={(e) => setWantSim(e.target.checked)} />
                    Test drive – simulate GPS along the route (to try the ESP32 display at your desk)
                  </label>
                  <button
                    onClick={startNav}
                    className="mt-3 w-full rounded-full bg-blue-600 py-2.5 font-semibold text-white shadow hover:bg-blue-700"
                  >
                    ▶ Start navigation
                  </button>
                  {notice && <p className="mt-2 text-xs text-amber-700">{notice}</p>}
                  {showSteps && (
                    <ol className="mt-3 max-h-64 space-y-1 overflow-y-auto border-t border-slate-100 pt-2">
                      {route.steps.map((s, i) => (
                        <li key={i} className="flex items-center gap-3 rounded-lg px-1 py-1.5 text-sm text-slate-700">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-700">
                            <ManeuverIcon code={s.maneuver} size={22} />
                          </span>
                          <span className="flex-1">{s.text}</span>
                          <span className="text-xs text-slate-400">
                            {i < route.steps.length - 1 ? fmtDist(route.steps[i + 1].startDist - s.startDist) : ""}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============ BOTTOM ============ */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-end gap-2 p-2 sm:p-3">
        <button
          onClick={() => setCenterKey((k) => k + 1)}
          aria-label="My location"
          className="pointer-events-auto grid h-11 w-11 place-items-center rounded-full bg-white text-xl text-blue-600 shadow-lg hover:bg-slate-50"
        >
          ◎
        </button>

        {!navigating && picked && (
          <div className="pointer-events-auto w-full rounded-2xl bg-white p-3 shadow-2xl sm:mx-auto sm:max-w-md">
            <div className="flex items-start justify-between gap-2">
              <p className="line-clamp-2 text-sm text-slate-700">
                {picked.label ?? `${picked.lat.toFixed(5)}, ${picked.lng.toFixed(5)}`}
              </p>
              <button onClick={() => setPicked(null)} className="text-slate-400 hover:text-slate-700">
                ✕
              </button>
            </div>
            <div className="mt-2 flex gap-2">
              <button
                onClick={() => {
                  const p = pickedPlace();
                  if (p) {
                    setStartPlace(p);
                    setStartText(p.label);
                    setPicked(null);
                  }
                }}
                className="flex-1 rounded-full border border-green-600 py-1.5 text-sm font-medium text-green-700 hover:bg-green-50"
              >
                Set as start
              </button>
              <button
                onClick={() => {
                  const p = pickedPlace();
                  if (p) {
                    setDestPlace(p);
                    setDestText(p.label);
                    setPicked(null);
                  }
                }}
                className="flex-1 rounded-full bg-red-500 py-1.5 text-sm font-medium text-white hover:bg-red-600"
              >
                Set as destination
              </button>
            </div>
          </div>
        )}

        {navigating && info && (
          <div className="pointer-events-auto w-full rounded-2xl bg-white p-3 shadow-2xl sm:mx-auto sm:max-w-xl">
            <div className="flex items-center justify-between gap-3">
              <div className="grid flex-1 grid-cols-3 text-center">
                <div>
                  <div className="text-xl font-semibold text-emerald-700">
                    {eta?.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                  <div className="text-[11px] uppercase text-slate-500">Arrival</div>
                </div>
                <div>
                  <div className="text-xl font-semibold text-slate-800">{fmtDuration(info.eta)}</div>
                  <div className="text-[11px] uppercase text-slate-500">Time left</div>
                </div>
                <div>
                  <div className="text-xl font-semibold text-slate-800">{fmtDist(info.remaining)}</div>
                  <div className="text-[11px] uppercase text-slate-500">
                    {speedKmh > 0 ? `${Math.round(speedKmh)} km/h` : "Distance"}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setVoiceOn((v) => !v)}
                  aria-label="Toggle voice"
                  className={`grid h-10 w-10 place-items-center rounded-full text-lg ${
                    voiceOn ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {voiceOn ? "🔊" : "🔇"}
                </button>
                <button onClick={endNav} className="rounded-full bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-600">
                  End
                </button>
              </div>
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
              <span className={`h-2 w-2 rounded-full ${deviceOnline ? "bg-emerald-500" : "bg-slate-300"}`} />
              {deviceOnline ? "ESP32 display is receiving live updates" : "ESP32 not connected (navigation still works on this screen)"}
            </div>
          </div>
        )}
      </div>

      {/* ============ ARRIVED ============ */}
      {arrived && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-emerald-600">
              <ManeuverIcon code={M.ARRIVE} size={48} />
            </div>
            <h2 className="mt-4 text-2xl font-semibold text-slate-900">You have arrived</h2>
            <p className="mt-1 line-clamp-2 text-sm text-slate-500">{destPlace?.label}</p>
            <button onClick={doneArrival} className="mt-5 w-full rounded-full bg-blue-600 py-2.5 font-semibold text-white hover:bg-blue-700">
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
