export const dynamic = "force-dynamic";

const ENDPOINTS: Record<string, string[]> = {
  car: [
    "https://routing.openstreetmap.de/routed-car/route/v1/driving",
    "https://router.project-osrm.org/route/v1/driving",
  ],
  bike: ["https://routing.openstreetmap.de/routed-bike/route/v1/driving"],
  foot: ["https://routing.openstreetmap.de/routed-foot/route/v1/driving"],
};

/** Proxy to the free OSRM routing servers (turn-by-turn steps, no API key needed). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const profile = u.searchParams.get("profile") ?? "car";
  const from = (u.searchParams.get("from") ?? "").split(",").map(Number);
  const to = (u.searchParams.get("to") ?? "").split(",").map(Number);
  if (from.length !== 2 || to.length !== 2 || [...from, ...to].some((n) => !Number.isFinite(n))) {
    return Response.json({ error: "bad coordinates" }, { status: 400 });
  }
  const bases = ENDPOINTS[profile] ?? ENDPOINTS.car;
  const path = `${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson&steps=true`;

  for (const base of bases) {
    try {
      const res = await fetch(`${base}/${path}`, {
        headers: { "User-Agent": "esp32-voice-nav/1.0" },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data.code === "Ok") return Response.json(data);
      if (data.code === "NoRoute") return Response.json({ error: "No route found" }, { status: 404 });
    } catch {
      /* try next server */
    }
  }
  return Response.json({ error: "Routing service unavailable" }, { status: 502 });
}
