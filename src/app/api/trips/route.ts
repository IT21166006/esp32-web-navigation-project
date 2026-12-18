import { and, asc, desc, eq, gte, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { navTripPoints, navTrips } from "@/db/schema";

export const dynamic = "force-dynamic";

const CODE_RE = /^[A-Za-z0-9]{4,12}$/;
const START_SPEED_KMH = 3;
const STOP_DURATION_MS = 2 * 60 * 1000;
const MAX_ACCURACY_M = 50;

type TripSample = {
  code?: unknown;
  lat?: unknown;
  lng?: unknown;
  accuracyM?: unknown;
  speedKmh?: unknown;
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const radians = Math.PI / 180;
  const dLat = (b.lat - a.lat) * radians;
  const dLng = (b.lng - a.lng) * radians;
  const lat1 = a.lat * radians;
  const lat2 = b.lat * radians;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const clampedH = Math.max(0, Math.min(1, h));
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(clampedH), Math.sqrt(1 - clampedH));
}

export async function POST(req: Request) {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return Response.json({ error: "bad trip sample" }, { status: 400 });
  }
  const body = parsed as TripSample;

  const code = typeof body.code === "string" ? body.code.toUpperCase() : "";
  const { lat, lng, accuracyM, speedKmh } = body;
  if (
    !CODE_RE.test(code) ||
    !isFiniteNumber(lat) ||
    lat < -90 ||
    lat > 90 ||
    !isFiniteNumber(lng) ||
    lng < -180 ||
    lng > 180 ||
    !isFiniteNumber(accuracyM) ||
    accuracyM < 0 ||
    !isFiniteNumber(speedKmh) ||
    speedKmh < 0 ||
    speedKmh > 300
  ) {
    return Response.json({ error: "bad trip sample" }, { status: 400 });
  }
  if (accuracyM > MAX_ACCURACY_M) {
    return Response.json({ accepted: false, reason: "poor_gps_accuracy" });
  }

  const now = new Date();
  const samplePosition = { lat, lng };
  const result = await db.transaction(async (tx) => {
    const activeTrips = await tx
      .select()
      .from(navTrips)
      .where(and(eq(navTrips.code, code), isNull(navTrips.endedAt)))
      .orderBy(desc(navTrips.startedAt))
      .limit(1)
      .for("update");
    let activeTrip: typeof navTrips.$inferSelect | undefined = activeTrips[0];

    let lastPoint: typeof navTripPoints.$inferSelect | undefined = activeTrip
      ? await tx
          .select()
          .from(navTripPoints)
          .where(eq(navTripPoints.tripId, activeTrip.id))
          .orderBy(desc(navTripPoints.recordedAt))
          .limit(1)
          .then((points) => points[0])
      : undefined;

    if (activeTrip && now.getTime() - (lastPoint?.recordedAt ?? activeTrip.updatedAt).getTime() >= STOP_DURATION_MS) {
      const endedAt = lastPoint?.recordedAt ?? activeTrip.updatedAt;
      await tx
        .update(navTrips)
        .set({ endedAt, updatedAt: now, stopStartedAt: null })
        .where(eq(navTrips.id, activeTrip.id));
      activeTrip = undefined;
      lastPoint = undefined;
    }

    if (!activeTrip) {
      if (speedKmh < START_SPEED_KMH) {
        return { accepted: true, active: false, ended: false };
      }

      const [trip] = await tx
        .insert(navTrips)
        .values({
          code,
          startedAt: now,
          maxSpeedKmh: speedKmh,
          pointCount: 1,
          updatedAt: now,
        })
        .returning({ id: navTrips.id });
      if (!trip) throw new Error("Could not create trip");

      await tx.insert(navTripPoints).values({
        tripId: trip.id,
        recordedAt: now,
        lat,
        lng,
        speedKmh,
        accuracyM,
      });
      return { accepted: true, active: true, ended: false, tripId: trip.id };
    }

    const shouldRecordPoint = !lastPoint || now.getTime() - lastPoint.recordedAt.getTime() >= 4_000;
    let addedDistanceM = 0;
    if (speedKmh >= START_SPEED_KMH && lastPoint) {
      const seconds = (now.getTime() - lastPoint.recordedAt.getTime()) / 1000;
      const delta = distanceMeters(lastPoint, samplePosition);
      const minimumDistance = Math.max(2.5, Math.min(7, accuracyM * 0.15));
      if (seconds > 0 && seconds <= 30 && delta >= minimumDistance && delta / seconds <= 55) {
        addedDistanceM = Math.round(delta);
      }
    }

    const stopStartedAt = speedKmh < START_SPEED_KMH ? activeTrip.stopStartedAt ?? now : null;
    const ended = !!stopStartedAt && now.getTime() - stopStartedAt.getTime() >= STOP_DURATION_MS;
    const endedAt = ended ? stopStartedAt : null;
    const distanceM = activeTrip.distanceM + addedDistanceM;
    const pointCount = activeTrip.pointCount + (shouldRecordPoint ? 1 : 0);
    const durationSeconds = Math.max(
      1,
      ((endedAt ?? now).getTime() - activeTrip.startedAt.getTime()) / 1000,
    );

    if (shouldRecordPoint) {
      await tx.insert(navTripPoints).values({
        tripId: activeTrip.id,
        recordedAt: now,
        lat,
        lng,
        speedKmh,
        accuracyM,
      });
    }

    await tx
      .update(navTrips)
      .set({
        distanceM,
        avgSpeedKmh: (distanceM / durationSeconds) * 3.6,
        maxSpeedKmh: Math.max(activeTrip.maxSpeedKmh, speedKmh),
        pointCount,
        stopStartedAt,
        endedAt,
        updatedAt: now,
      })
      .where(eq(navTrips.id, activeTrip.id));

    return { accepted: true, active: !ended, ended, tripId: activeTrip.id };
  });

  return Response.json(result);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = (url.searchParams.get("code") ?? "").toUpperCase();
  if (!CODE_RE.test(code)) {
    return Response.json({ error: "bad code" }, { status: 400 });
  }

  const tripId = url.searchParams.get("tripId");
  if (tripId !== null) {
    const id = Number(tripId);
    if (!Number.isSafeInteger(id) || id < 1) {
      return Response.json({ error: "bad trip id" }, { status: 400 });
    }
    const [trip] = await db
      .select()
      .from(navTrips)
      .where(and(eq(navTrips.id, id), eq(navTrips.code, code)))
      .limit(1);
    if (!trip) return Response.json({ error: "trip not found" }, { status: 404 });

    const points = await db
      .select()
      .from(navTripPoints)
      .where(eq(navTripPoints.tripId, id))
      .orderBy(asc(navTripPoints.recordedAt))
      .limit(5_000);
    return Response.json({ trip, points }, { headers: { "Cache-Control": "no-store" } });
  }

  const from = new Date(url.searchParams.get("from") ?? Date.now() - 31 * 24 * 60 * 60 * 1000);
  const to = new Date(url.searchParams.get("to") ?? Date.now() + 60_000);
  if (
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(to.getTime()) ||
    from >= to ||
    to.getTime() - from.getTime() > 35 * 24 * 60 * 60 * 1000
  ) {
    return Response.json({ error: "invalid date range" }, { status: 400 });
  }

  const trips = await db
    .select()
    .from(navTrips)
    .where(and(eq(navTrips.code, code), gte(navTrips.startedAt, from), lt(navTrips.startedAt, to)))
    .orderBy(desc(navTrips.startedAt))
    .limit(1_000);
  return Response.json({ trips }, { headers: { "Cache-Control": "no-store" } });
}
