import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { navDeviceCommands } from "@/db/schema";

export const dynamic = "force-dynamic";

const CODE_RE = /^[A-Za-z0-9]{4,12}$/;
const FUEL_COMMAND = "nearest_fuel";

export async function GET(req: Request) {
  const code = (new URL(req.url).searchParams.get("code") ?? "").toUpperCase();
  if (!CODE_RE.test(code)) {
    return Response.json({ error: "bad code" }, { status: 400 });
  }

  const command = await db.transaction(async (tx) => {
    const [pending] = await tx
      .select({ id: navDeviceCommands.id, command: navDeviceCommands.command })
      .from(navDeviceCommands)
      .where(and(eq(navDeviceCommands.code, code), isNull(navDeviceCommands.consumedAt)))
      .orderBy(asc(navDeviceCommands.createdAt))
      .limit(1)
      .for("update");
    if (!pending) return null;

    await tx
      .update(navDeviceCommands)
      .set({ consumedAt: new Date() })
      .where(eq(navDeviceCommands.id, pending.id));
    return pending.command;
  });

  return Response.json({ command });
}

export async function POST(req: Request) {
  let body: { code?: string; command?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "invalid json" }, { status: 400 });
  }

  const code = (body.code ?? "").toUpperCase();
  if (!CODE_RE.test(code) || body.command !== FUEL_COMMAND) {
    return Response.json({ ok: false, error: "bad request" }, { status: 400 });
  }

  await db.insert(navDeviceCommands).values({ code, command: FUEL_COMMAND });
  return Response.json({ ok: true }, { status: 202 });
}
