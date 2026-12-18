export const dynamic = "force-dynamic";

const descriptions: Record<number, string> = {
  0: "Clear",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Fog",
  51: "Drizzle",
  53: "Drizzle",
  55: "Drizzle",
  56: "Freezing drizzle",
  57: "Freezing drizzle",
  61: "Rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Freezing rain",
  71: "Snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Rain showers",
  81: "Rain showers",
  82: "Heavy showers",
  85: "Snow showers",
  86: "Snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm",
  99: "Thunderstorm",
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return Response.json({ error: "bad coordinates" }, { status: 400 });
  }

  try {
    const response = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code&temperature_unit=celsius&timezone=auto`,
      { signal: AbortSignal.timeout(10000) },
    );
    if (!response.ok) {
      return Response.json({ error: "Weather service unavailable" }, { status: 502 });
    }

    const data = (await response.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const temperatureC = data.current?.temperature_2m;
    const weatherCode = data.current?.weather_code;
    if (typeof temperatureC !== "number" || typeof weatherCode !== "number") {
      return Response.json({ error: "Weather data unavailable" }, { status: 502 });
    }
    return Response.json({
      temperatureC,
      description: descriptions[weatherCode] ?? "Unknown",
      fetchedAt: Date.now(),
    });
  } catch {
    return Response.json({ error: "Weather service unavailable" }, { status: 502 });
  }
}
