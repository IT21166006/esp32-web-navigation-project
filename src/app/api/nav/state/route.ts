import { db } from "@/db";
import { navState } from "@/db/schema";
import { eq, sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

const CODE_RE = /^[A-Za-z0-9]{4,12}$/;

const IDLE = { s: 0, m: 0, d: 0, t: "Waiting for route", st: "", rem: 0, eta: 0, spd: 0, p: [], bs: 0, bt: 0 };

/**
 * ESP32 -> server: poll the latest compact navigation payload.
 *   GET /api/nav/state?code=ABC123            (device poll, marks device online)
 *   GET /api/nav/state?code=ABC123&web=1      (web status check, does not mark device online)
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = (url.searchParams.get("code") ?? "").toUpperCase();
  const isWeb = url.searchParams.get("web") === "1";
  if (!CODE_RE.test(code)) {
    return Response.json({ error: "bad code" }, { status: 400 });
  }

  if (!isWeb) {
    await db
      .insert(navState)
      .values({ code, payload: IDLE })
      .onConflictDoUpdate({ target: navState.code, set: { deviceSeenAt: sql`now()` } });
  }

  const [row] = await db.select().from(navState).where(eq(navState.code, code)).limit(1);
  if (isWeb) {
    const seen = row?.deviceSeenAt ? row.deviceSeenAt.getTime() : 0;
    return Response.json({ deviceOnline: Date.now() - seen < 15000 });
  }
  return Response.json(row?.payload ?? IDLE, { headers: { "Cache-Control": "no-store" } });
}
