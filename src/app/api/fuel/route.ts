import { haversine, type LatLng } from "@/lib/nav";

export const dynamic = "force-dynamic";

type Element = {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: { name?: string; brand?: string; operator?: string };
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return Response.json({ error: "bad coordinates" }, { status: 400 });
  }

  const query = `[out:json][timeout:12];(node["amenity"="fuel"](around:10000,${lat},${lng});way["amenity"="fuel"](around:10000,${lat},${lng}););out tags center;`;
  try {
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "tdmaxer-bike-navigator/1.0",
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      return Response.json({ error: "Fuel station service unavailable" }, { status: 502 });
    }

    const data = (await response.json()) as { elements?: Element[] };
    const origin: LatLng = { lat, lng };
    const nearest = (data.elements ?? [])
      .map((element) => {
        const point = element.center
          ? { lat: element.center.lat, lng: element.center.lon }
          : element.lat !== undefined && element.lon !== undefined
            ? { lat: element.lat, lng: element.lon }
            : null;
        if (!point) return null;
        const distanceM = Math.round(haversine(origin, { lat: point.lat, lng: point.lng }));
        return {
          name: element.tags?.name ?? element.tags?.brand ?? element.tags?.operator ?? "Fuel station",
          lat: point.lat,
          lng: point.lng,
          distanceM,
        };
      })
      .filter((station): station is NonNullable<typeof station> => station !== null)
      .sort((a, b) => a.distanceM - b.distanceM)[0];

    if (!nearest) {
      return Response.json({ error: "No fuel stations found within 10 km" }, { status: 404 });
    }
    return Response.json(nearest, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Fuel station service unavailable" }, { status: 502 });
  }
}
