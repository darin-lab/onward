import { createFileRoute } from "@tanstack/react-router";

// Call reflection clips as raw bytes, one piece per request, so a 30-minute
// clip never has to fit in one Vercel request or response (~4.5 MB) and is not
// inflated by a third the way base64 text would be.
//   PUT /api/call-audio?id=…&part=N   body: the piece's bytes (Darin or Arun)
//   GET /api/call-audio?id=…&part=N   the piece's bytes; X-Parts says how many

function piece(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  const part = Number(url.searchParams.get("part") ?? "0");
  return { id, part: Number.isInteger(part) ? part : -1 };
}

const denied = () => new Response("Not allowed", { status: 403 });

export const Route = createFileRoute("/api/call-audio")({
  server: {
    handlers: {
      PUT: async ({ request }) => {
        const { requireViewer } = await import("@/lib/board/darin.server");
        const who = await requireViewer().catch(() => null);
        if (who?.role !== "owner") return denied();
        const { CALL_MAX_PARTS, CALL_PART_BYTES } = await import("@/lib/board/records.functions");
        const { id, part } = piece(request);
        if (!id || part < 0 || part >= CALL_MAX_PARTS) return new Response("Which piece?", { status: 400 });
        const bytes = Buffer.from(await request.arrayBuffer());
        if (bytes.length === 0 || bytes.length > CALL_PART_BYTES) {
          return new Response("That piece of the clip is not valid", { status: 400 });
        }
        const { recordsSql, saveCallAudioPart } = await import("@/lib/board/records.server");
        const sql = await recordsSql();
        const rows = await sql.query<{ ready: boolean }>("select ready from call_reflections where id = $1", [id]);
        if (!rows[0]) return new Response("That call is gone", { status: 404 });
        if (rows[0].ready) return new Response("That call was already sent", { status: 409 });
        await saveCallAudioPart(sql, id, part, bytes);
        return Response.json({ ok: true });
      },
      GET: async ({ request }) => {
        const { requireViewer } = await import("@/lib/board/darin.server");
        const who = await requireViewer().catch(() => null);
        if (!who) return denied();
        const { id, part } = piece(request);
        if (!id || part < 0) return new Response("Which piece?", { status: 400 });
        const { recordsSql, callAudioPart } = await import("@/lib/board/records.server");
        const sql = await recordsSql();
        const rows = await sql.query<{ manager_id: string }>(
          "select manager_id from call_reflections where id = $1",
          [id],
        );
        if (!rows[0]) return new Response("That call is gone", { status: 404 });
        if (who.role !== "owner" && who.personId !== rows[0].manager_id) return denied();
        const found = await callAudioPart(sql, id, part);
        if (!found) return new Response("No clip", { status: 404 });
        return new Response(new Uint8Array(found.bytes), {
          headers: {
            "Content-Type": found.mime,
            "X-Parts": String(found.parts),
            "Cache-Control": "private, no-store",
          },
        });
      },
    },
  },
});
