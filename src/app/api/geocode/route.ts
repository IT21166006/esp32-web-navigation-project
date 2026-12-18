export const dynamic = "force-dynamic";

type Hit = { label: string; lat: number; lng: number };

/** Place search (?q=) and reverse geocoding (?lat=&lng=) through OpenStreetMap Nominatim. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const q = u.searchParams.get("q");
  const lat = u.searchParams.get("lat");
  const lng = u.searchParams.get("lng");
  const headers = { "User-Agent": "esp32-voice-nav/1.0", "Accept-Language": "en" };

  try {
    if (q) {
      const near = lat && lng ? `&viewbox=${+lng - 1},${+lat + 1},${+lng + 1},${+lat - 1}` : "";
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}${near}`,
        { headers, signal: AbortSignal.timeout(10000) },
      );
      const data = (await res.json()) as { display_name: string; lat: string; lon: string }[];
      const hits: Hit[] = data.map((d) => ({ label: d.display_name, lat: +d.lat, lng: +d.lon }));
      return Response.json({ results: hits });
    }
    if (lat && lng) {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
        { headers, signal: AbortSignal.timeout(10000) },
      );
      const d = (await res.json()) as { display_name?: string };
      return Response.json({ label: d.display_name ?? `${(+lat).toFixed(5)}, ${(+lng).toFixed(5)}` });
    }
  } catch {
    return Response.json({ results: [], error: "Search service unavailable" }, { status: 502 });
  }
  return Response.json({ error: "missing q or lat/lng" }, { status: 400 });
}
