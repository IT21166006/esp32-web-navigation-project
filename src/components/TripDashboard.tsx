"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";

type Trip = {
  id: number;
  startedAt: string;
  endedAt: string | null;
  distanceM: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  pointCount: number;
};

type TripPoint = {
  id: number;
  recordedAt: string;
  lat: number;
  lng: number;
  speedKmh: number;
  accuracyM: number;
};

type TripDetail = { trip: Trip; points: TripPoint[] };

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDistance(meters: number) {
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatDuration(milliseconds: number) {
  const minutes = Math.max(0, Math.round(milliseconds / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes} min`;
}

export default function TripDashboard() {
  const [code, setCode] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [month, setMonth] = useState("");
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loadedRangeKey, setLoadedRangeKey] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<TripDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const now = new Date();
    // Browser timezone and localStorage are only available after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMonth(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
    const queryCode = new URLSearchParams(window.location.search).get("code") ?? "";
    const savedCode = localStorage.getItem("navCode") ?? "";
    const initial = /^[A-Z0-9]{4,12}$/i.test(queryCode) ? queryCode.toUpperCase() : savedCode;
    setCode(initial);
    setCodeInput(initial);
  }, []);

  const range = useMemo(() => {
    if (!/^\d{4}-\d{2}$/.test(month)) return null;
    const [year, monthNumber] = month.split("-").map(Number);
    return {
      from: new Date(year, monthNumber - 1, 1).toISOString(),
      to: new Date(year, monthNumber, 1).toISOString(),
      days: new Date(year, monthNumber, 0).getDate(),
    };
  }, [month]);

  const requestKey = code && range ? `${code}:${range.from}:${range.to}` : "";
  const loading = !!requestKey && loadedRangeKey !== requestKey;
  const visibleTrips = useMemo(() => (loading ? [] : trips), [loading, trips]);
  const selectedTrip = visibleTrips.find((trip) => trip.id === selectedId);
  const detailLoading = !!selectedTrip && detail?.trip.id !== selectedTrip.id;

  useEffect(() => {
    if (!code || !range) return;
    const controller = new AbortController();
    void fetch(
      `/api/trips?code=${encodeURIComponent(code)}&from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not load trips");
        setTrips(data.trips);
        setLoadedRangeKey(requestKey);
        setError("");
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Could not load trips");
        setTrips([]);
        setLoadedRangeKey(requestKey);
      });
    return () => controller.abort();
  }, [code, range, requestKey]);

  useEffect(() => {
    if (!code || selectedId === null || !visibleTrips.some((trip) => trip.id === selectedId)) return;
    const controller = new AbortController();
    void fetch(`/api/trips?code=${encodeURIComponent(code)}&tripId=${selectedId}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not load trip details");
        setDetail(data);
        setError("");
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Could not load trip details");
      });
    return () => controller.abort();
  }, [code, selectedId, visibleTrips]);

  const dailyRows = useMemo(() => {
    if (!range) return [];
    const totals = new Map<string, number>();
    for (const trip of visibleTrips) {
      const key = localDateKey(new Date(trip.startedAt));
      totals.set(key, (totals.get(key) ?? 0) + trip.distanceM);
    }
    const [year, monthNumber] = month.split("-").map(Number);
    return Array.from({ length: range.days }, (_, index) => {
      const date = new Date(year, monthNumber - 1, index + 1);
      const key = localDateKey(date);
      return { key, date, distanceM: totals.get(key) ?? 0 };
    });
  }, [month, range, visibleTrips]);

  const monthlyDistance = visibleTrips.reduce((total, trip) => total + trip.distanceM, 0);
  const monthlyDuration = visibleTrips.reduce((total, trip) => {
    if (!trip.endedAt) return total;
    const end = new Date(trip.endedAt).getTime();
    return total + Math.max(0, end - new Date(trip.startedAt).getTime());
  }, 0);
  const averageSpeed = monthlyDuration > 0 ? (monthlyDistance / (monthlyDuration / 1000)) * 3.6 : 0;
  const maxDailyDistance = Math.max(1, ...dailyRows.map((day) => day.distanceM));
  const tripsByDay = new Map<string, Trip[]>();
  for (const trip of visibleTrips) {
    const key = localDateKey(new Date(trip.startedAt));
    tripsByDay.set(key, [...(tripsByDay.get(key) ?? []), trip]);
  }

  const saveCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = codeInput.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(normalized)) {
      setError("Enter the 4–12 character pairing code.");
      return;
    }
    localStorage.setItem("navCode", normalized);
    setCode(normalized);
    setCodeInput(normalized);
  };

  return (
    <main className="min-h-dvh bg-slate-950 px-4 py-6 text-slate-100 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link href="/" className="text-sm font-medium text-cyan-300 hover:text-cyan-200">← Back to navigation</Link>
            <p className="mt-4 text-xs font-semibold uppercase tracking-[0.25em] text-cyan-300">TDmaxer · ride analytics</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Ride dashboard</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              Trip history, daily distance and point-by-point speed from your phone GPS.
            </p>
          </div>
          <label className="flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm">
            <span className="text-slate-400">Month</span>
            <input
              aria-label="Dashboard month"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="bg-transparent text-slate-100 outline-none"
            />
          </label>
        </header>

        {!code && (
          <form onSubmit={saveCode} className="max-w-xl rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <label htmlFor="trip-code" className="text-sm font-semibold">Enter your ESP32 pairing code</label>
            <div className="mt-3 flex gap-2">
              <input
                id="trip-code"
                value={codeInput}
                onChange={(event) => setCodeInput(event.target.value.toUpperCase())}
                maxLength={12}
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono tracking-widest outline-none focus:border-cyan-400"
                placeholder="ABC123"
              />
              <button className="rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950">Open</button>
            </div>
          </form>
        )}

        {code && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3 text-sm">
              <span className="text-slate-300">Pairing code <strong className="ml-2 font-mono tracking-widest text-white">{code}</strong></span>
              <span className="text-slate-400">Tracking requires the phone app open with location permission.</span>
            </div>

            {error && <p role="alert" className="rounded-xl border border-red-900 bg-red-950/60 p-4 text-sm text-red-200">{error}</p>}

            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Monthly ride totals">
              {[
                { label: "Distance this month", value: formatDistance(monthlyDistance), accent: "text-cyan-300" },
                { label: "Recorded rides", value: String(trips.length), accent: "text-white" },
                { label: "Average speed", value: `${averageSpeed.toFixed(1)} km/h`, accent: "text-white" },
                { label: "Time riding", value: formatDuration(monthlyDuration), accent: "text-white" },
              ].map((metric) => (
                <article key={metric.label} className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
                  <p className="text-sm text-slate-400">{metric.label}</p>
                  <p className={`mt-2 text-3xl font-semibold ${metric.accent}`}>{metric.value}</p>
                </article>
              ))}
            </section>

            <section className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
              <article className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">Daily distance</h2>
                    <p className="mt-1 text-sm text-slate-400">Kilometres travelled each day this month</p>
                  </div>
                  <span className="rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-300">{month || "—"}</span>
                </div>
                <div className="mt-6 grid h-44 grid-flow-col grid-cols-[repeat(31,minmax(0,1fr))] items-end gap-1 overflow-x-auto border-b border-slate-700 pb-2">
                  {dailyRows.map((day) => (
                    <div key={day.key} className="group flex h-full min-w-2 flex-col items-center justify-end gap-1" title={`${day.key}: ${formatDistance(day.distanceM)}`}>
                      <div
                        className={`w-full rounded-t-sm ${day.distanceM ? "bg-cyan-400 group-hover:bg-cyan-300" : "bg-slate-800"}`}
                        style={{ height: `${day.distanceM ? Math.max(5, (day.distanceM / maxDailyDistance) * 100) : 2}%` }}
                      />
                      {day.date.getDate() % 3 === 1 && <span className="text-[9px] text-slate-500">{day.date.getDate()}</span>}
                    </div>
                  ))}
                </div>
                <div className="mt-4 max-h-52 overflow-y-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-slate-900 text-xs uppercase text-slate-500">
                      <tr><th className="py-2">Day</th><th className="py-2 text-right">Trips</th><th className="py-2 text-right">Distance</th></tr>
                    </thead>
                    <tbody>
                      {dailyRows.map((day) => (
                        <tr key={day.key} className="border-t border-slate-800">
                          <td className="py-2 text-slate-300">{day.date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</td>
                          <td className="py-2 text-right text-slate-400">{tripsByDay.get(day.key)?.length ?? 0}</td>
                          <td className="py-2 text-right font-medium text-white">{formatDistance(day.distanceM)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>

              <article className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-lg font-semibold">Trips this month</h2>
                    <p className="mt-1 text-sm text-slate-400">Select a ride to inspect its speed samples</p>
                  </div>
                  {loading && <span className="text-xs text-cyan-300">Loading…</span>}
                </div>
                <div className="mt-4 max-h-[34rem] space-y-4 overflow-y-auto pr-1">
                  {dailyRows.slice().reverse().map((day) => {
                    const dayTrips = tripsByDay.get(day.key) ?? [];
                    if (!dayTrips.length) return null;
                    return (
                      <div key={day.key}>
                        <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
                          <span>{day.date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</span>
                          <span>{formatDistance(day.distanceM)}</span>
                        </div>
                        <div className="space-y-2">
                          {dayTrips.map((trip) => (
                            <button
                              key={trip.id}
                              onClick={() => setSelectedId(trip.id)}
                              className={`w-full rounded-xl border p-3 text-left transition ${
                                selectedId === trip.id ? "border-cyan-400 bg-cyan-950/40" : "border-slate-800 bg-slate-950/60 hover:border-slate-600"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold">{new Date(trip.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                                <span className={`rounded-full px-2 py-0.5 text-[11px] ${trip.endedAt ? "bg-slate-800 text-slate-300" : "bg-emerald-950 text-emerald-300"}`}>
                                  {trip.endedAt ? "Completed" : "Recording"}
                                </span>
                              </div>
                              <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-400">
                                <span>{formatDistance(trip.distanceM)}</span>
                                <span>Avg {trip.avgSpeedKmh.toFixed(1)} km/h</span>
                                <span>Max {trip.maxSpeedKmh.toFixed(1)} km/h</span>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                  {!loading && visibleTrips.length === 0 && (
                    <p className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
                      No rides recorded for this month. Keep the navigation app open with GPS enabled; recording starts when speed reaches 3 km/h.
                    </p>
                  )}
                </div>
              </article>
            </section>

            {selectedTrip && (
              <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">Ride details</h2>
                    <p className="mt-1 text-sm text-slate-400">{new Date(selectedTrip.startedAt).toLocaleString()} · {selectedTrip.pointCount} GPS samples</p>
                  </div>
                  {detailLoading && <span className="text-sm text-cyan-300">Loading samples…</span>}
                </div>
                {detail?.trip.id === selectedTrip.id && (
                  <>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <div className="rounded-xl bg-slate-950 p-4"><span className="text-xs text-slate-500">Distance</span><p className="mt-1 text-xl font-semibold">{formatDistance(detail.trip.distanceM)}</p></div>
                      <div className="rounded-xl bg-slate-950 p-4"><span className="text-xs text-slate-500">Average speed</span><p className="mt-1 text-xl font-semibold">{detail.trip.avgSpeedKmh.toFixed(1)} km/h</p></div>
                      <div className="rounded-xl bg-slate-950 p-4"><span className="text-xs text-slate-500">Peak speed</span><p className="mt-1 text-xl font-semibold">{detail.trip.maxSpeedKmh.toFixed(1)} km/h</p></div>
                    </div>
                    <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950 p-3">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Speed profile · km/h</p>
                      <svg viewBox="0 0 1000 220" role="img" aria-label="Speed profile for selected ride" className="h-52 w-full">
                        <path d="M 0 200 H 1000 M 0 150 H 1000 M 0 100 H 1000 M 0 50 H 1000" stroke="#334155" strokeWidth="1" />
                        {detail.points.length > 1 && (
                          <polyline
                            fill="none"
                            stroke="#22d3ee"
                            strokeWidth="4"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={detail.points.map((point, index) => {
                              const x = (index / (detail.points.length - 1)) * 1000;
                              const y = 200 - (Math.min(point.speedKmh, Math.max(10, detail.trip.maxSpeedKmh)) / Math.max(10, detail.trip.maxSpeedKmh)) * 190;
                              return `${x},${y}`;
                            }).join(" ")}
                          />
                        )}
                      </svg>
                    </div>
                    <div className="mt-5 max-h-96 overflow-auto rounded-xl border border-slate-800">
                      <table className="w-full min-w-[700px] text-left text-xs">
                        <thead className="sticky top-0 bg-slate-950 text-slate-400">
                          <tr>
                            <th className="px-3 py-2">Time</th><th className="px-3 py-2 text-right">Speed</th>
                            <th className="px-3 py-2 text-right">Accuracy</th><th className="px-3 py-2 text-right">Latitude</th>
                            <th className="px-3 py-2 text-right">Longitude</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.points.map((point) => (
                            <tr key={point.id} className="border-t border-slate-800">
                              <td className="px-3 py-2 text-slate-300">{new Date(point.recordedAt).toLocaleTimeString()}</td>
                              <td className="px-3 py-2 text-right text-cyan-200">{point.speedKmh.toFixed(1)} km/h</td>
                              <td className="px-3 py-2 text-right text-slate-400">{point.accuracyM.toFixed(0)} m</td>
                              <td className="px-3 py-2 text-right font-mono text-slate-400">{point.lat.toFixed(5)}</td>
                              <td className="px-3 py-2 text-right font-mono text-slate-400">{point.lng.toFixed(5)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>
            )}

            <p className="text-center text-xs text-slate-500">
              Trips start at 3 km/h and finish after speed remains below 3 km/h for 2 minutes. GPS points are sampled about every 5 seconds.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
