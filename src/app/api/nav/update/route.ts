import { db } from "@/db";
import { navState } from "@/db/schema";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

const CODE_RE = /^[A-Za-z0-9]{4,12}$/;

/** Web app -> server: publish the latest navigation payload for a pairing code. */
export async function POST(req: Request) {
  let body: { code?: string; payload?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  const code = (body.code ?? "").toUpperCase();
  if (!CODE_RE.test(code) || !body.payload || typeof body.payload !== "object") {
    return Response.json({ ok: false, error: "bad request" }, { status: 400 });
  }

  const [row] = await db
    .insert(navState)
    .values({ code, payload: body.payload })
    .onConflictDoUpdate({
      target: navState.code,
      set: { payload: body.payload, updatedAt: sql`now()` },
    })
    .returning({ deviceSeenAt: navState.deviceSeenAt });

  const seen = row?.deviceSeenAt ? row.deviceSeenAt.getTime() : 0;
  return Response.json({ ok: true, deviceOnline: Date.now() - seen < 15000 });
}
