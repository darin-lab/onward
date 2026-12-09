import { createFileRoute } from "@tanstack/react-router";

// The Morning Lift (6:45 AM email on work days).
//   Vercel cron, twice a day (13:45 and 14:45 UTC): sends once at 6 AM Pacific.
//   Vercel cron in the evening (?check=1): emails Darin if the day's send failed.
//   Darin or Arun, signed in, opening /api/morning-lift?send=1: today's email to
//   everyone now (once per day, so it never doubles up with the scheduled send).
//   Darin or Arun, signed in, opening /api/morning-lift?test=1: a test copy to
//   their own inbox only.

function fromCron(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const auth = request.headers.get("authorization") ?? "";
  if (secret) return auth === `Bearer ${secret}`;
  // Without CRON_SECRET, accept Vercel's cron markers. The send is still limited
  // to 6 AM Pacific on work days and once per day, so a fake call can't spam.
  const agent = request.headers.get("user-agent") ?? "";
  return (
    request.headers.get("x-vercel-cron") === "1" ||
    Boolean(request.headers.get("x-vercel-cron-schedule")) ||
    agent.startsWith("vercel-cron")
  );
}

export const Route = createFileRoute("/api/morning-lift")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("send")) {
          // Darin or Arun, signed in: send today's email to everyone right now.
          // Still once per day: if today already went out, nothing is sent again.
          const { currentViewer } = await import("@/lib/board/darin.server");
          const viewer = await currentViewer().catch(() => null);
          if (viewer?.role !== "owner") {
            return new Response("Sign in to Driven Onward as Darin or Arun first, then open this link again.", {
              status: 403,
            });
          }
          const { runMorningLift } = await import("@/lib/board/morning-lift.server");
          const result = await runMorningLift(new Date(), true).catch((error) => ({ ok: false, reason: String(error) }));
          console.log("[morning-lift] send now", viewer.personId, JSON.stringify(result));
          return Response.json(result, { status: result.ok ? 200 : 500 });
        }
        const preview = url.searchParams.get("preview");
        if (preview === "manager" || preview === "tech") {
          // Darin or Arun, signed in: see today's email in the browser. Nothing is sent.
          const { currentViewer } = await import("@/lib/board/darin.server");
          const viewer = await currentViewer().catch(() => null);
          if (viewer?.role !== "owner") {
            return new Response("Sign in to Driven Onward as Darin or Arun first, then open this link again.", {
              status: 403,
            });
          }
          const { previewMorningLift } = await import("@/lib/board/morning-lift.server");
          const html = await previewMorningLift(preview, url.searchParams.get("who")).catch((error) => `Preview failed: ${String(error)}`);
          return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
        }
        if (url.searchParams.get("owners")) {
          // Darin or Arun, signed in: today's copy to Darin and Arun only.
          const { currentViewer } = await import("@/lib/board/darin.server");
          const viewer = await currentViewer().catch(() => null);
          if (viewer?.role !== "owner") {
            return new Response("Sign in to Driven Onward as Darin or Arun first, then open this link again.", {
              status: 403,
            });
          }
          const { ownersMorningLift } = await import("@/lib/board/morning-lift.server");
          const result = await ownersMorningLift().catch((error) => ({ ok: false, reason: String(error) }));
          console.log("[morning-lift] owners", viewer.personId, JSON.stringify(result));
          return Response.json(result, { status: result.ok ? 200 : 500 });
        }
        if (url.searchParams.get("test")) {
          const { currentViewer } = await import("@/lib/board/darin.server");
          const viewer = await currentViewer().catch(() => null);
          if (viewer?.role !== "owner" || (viewer.personId !== "darin" && viewer.personId !== "arun")) {
            return new Response("Sign in to Driven Onward as Darin or Arun first, then open this link again.", {
              status: 403,
            });
          }
          const { testMorningLift } = await import("@/lib/board/morning-lift.server");
          const result = await testMorningLift(viewer.personId).catch((error) => ({ ok: false, reason: String(error) }));
          return Response.json(result, { status: result.ok ? 200 : 500 });
        }
        if (!fromCron(request)) return new Response("Unauthorized", { status: 401 });
        if (url.searchParams.get("check")) {
          const { morningLiftWatchdog } = await import("@/lib/board/morning-lift.server");
          const checked = await morningLiftWatchdog().catch((error) => ({ ok: false, reason: String(error) }));
          console.log("[morning-lift] check", JSON.stringify(checked));
          return Response.json(checked, { status: checked.ok ? 200 : 500 });
        }
        const { runMorningLift } = await import("@/lib/board/morning-lift.server");
        const result = await runMorningLift().catch((error) => ({ ok: false, reason: String(error) }));
        console.log("[morning-lift]", JSON.stringify(result));
        return Response.json(result, { status: result.ok ? 200 : 500 });
      },
    },
  },
});
