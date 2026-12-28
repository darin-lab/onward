import { createFileRoute } from "@tanstack/react-router";

// Tekmetric webhooks (Integrations > Custom Integration, one per shop).
//   POST /api/tekmetric?shop=fremont&key=…   saves the event as it arrived.
//   GET  /api/tekmetric                      Darin or Arun, signed in: what has arrived.
// Nothing on the board reads these events yet.

/** SHA-256 of the key in the webhook URL. The key itself is not kept in the code. */
const KEY_HASH = "444268278be471655aacb9cb421d1d9ad5747413387e50d17bc11e444161b456";
const MAX_BYTES = 2_000_000;

async function keyMatches(key: string) {
  const { createHash, timingSafeEqual } = await import("node:crypto");
  return timingSafeEqual(createHash("sha256").update(key).digest(), Buffer.from(KEY_HASH, "hex"));
}

/** Field names and types only, never values, so customer details stay out of the logs. */
function shape(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return value.length && depth < 7 ? [shape(value[0], depth + 1)] : [];
  if (value && typeof value === "object") {
    if (depth >= 7) return "object";
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, shape(item, depth + 1)]));
  }
  return value === null ? "null" : typeof value;
}

function eventName(body: unknown) {
  const data = (body ?? {}) as Record<string, unknown>;
  for (const name of ["event", "eventType", "type"]) {
    if (typeof data[name] === "string") return (data[name] as string).slice(0, 200);
  }
  return "unknown";
}

export const Route = createFileRoute("/api/tekmetric")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = new URL(request.url);
        if (!(await keyMatches(url.searchParams.get("key") ?? ""))) return new Response("Not allowed", { status: 403 });
        const { SHOP_NAMES } = await import("@/lib/board/dashboard.functions");
        const shop = url.searchParams.get("shop") ?? "";
        if (!Object.hasOwn(SHOP_NAMES, shop)) return new Response("Unknown shop", { status: 400 });
        const text = await request.text();
        if (!text || text.length > MAX_BYTES) return new Response("Bad size", { status: 400 });
        let body: unknown = null;
        try {
          body = JSON.parse(text);
        } catch {
          // Kept as text anyway, so nothing Tekmetric sends is lost.
        }
        const event = eventName(body);
        const { getSql } = await import("@/lib/db");
        const sql = await getSql();
        // Postgres text can't hold a NUL character.
        await sql.query("insert into tekmetric_events (shop_id, event, body) values ($1, $2, $3)", [
          shop,
          event.replaceAll("\0", ""),
          text.replaceAll("\0", ""),
        ]);
        console.log("[tekmetric]", shop, body ? JSON.stringify(shape(body)).slice(0, 12_000) : "not JSON");
        return Response.json({ ok: true });
      },
      GET: async () => {
        const { currentViewer } = await import("@/lib/board/darin.server");
        const viewer = await currentViewer().catch(() => null);
        if (viewer?.role !== "owner") {
          return new Response("Sign in to Driven Onward as Darin or Arun first, then open this link again.", { status: 403 });
        }
        const { getSql } = await import("@/lib/db");
        const sql = await getSql();
        const counts = await sql.query(
          "select shop_id, event, count(*) as total, max(received_at) as latest from tekmetric_events group by shop_id, event order by latest desc limit 200",
        );
        return Response.json({ counts }, { headers: { "Cache-Control": "private, no-store" } });
      },
    },
  },
});
