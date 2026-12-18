import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

/** Download the Arduino sketch: /api/firmware */
export async function GET() {
  const file = path.join(process.cwd(), "arduino", "esp32_nav", "esp32_nav.ino");
  try {
    const body = await readFile(file, "utf8");
    return new Response(body, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": 'attachment; filename="esp32_nav.ino"',
      },
    });
  } catch {
    return new Response("firmware not found", { status: 404 });
  }
}
