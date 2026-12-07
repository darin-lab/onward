import { owners } from "@/lib/board/owners";
import { levelWord, weekRangeLabel, type Category, type Tech, type WeekLog } from "@/lib/board/model";

/** Shop inboxes, used when a manager has no email of their own on the board. */
const SHOP_EMAILS: Record<string, string> = {
  "san-ramon": "sanramon@drivenautocare.com",
  "castro-valley": "castrovalley@drivenautocare.com",
  fremont: "fremont@drivenautocare.com",
  campbell: "campbell@drivenautocare.com",
  "san-jose": "sanjose@drivenautocare.com",
};

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const num = (value: number | null | undefined, places = 2) =>
  value == null ? "—" : String(Math.round(value * 10 ** places) / 10 ** places);
const money = (value: number | null | undefined) =>
  value == null ? "—" : value.toLocaleString("en-US", { style: "currency", currency: "USD" });

/**
 * A technician review the manager just locked ("Are you sure?" → Yes), emailed at
 * that moment to Darin, Arun, the manager who sent it, and the technician when
 * the board has an email for them.
 */
export async function mailTechReview({
  week,
  tech,
  sender,
  shopName,
  categories,
}: {
  week: WeekLog;
  tech: Tech;
  sender: Tech | null;
  shopName: string;
  categories: Category[];
}) {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.trim();
  if (!user || !pass) return { ok: false as const, reason: "not-configured" as const };

  const managerEmail = sender ? sender.email?.trim() || SHOP_EMAILS[sender.shopId] || "" : SHOP_EMAILS[tech.shopId] || "";
  const to = [
    ...new Set(
      [...owners.map((owner) => owner.email), managerEmail, tech.email?.trim() ?? ""]
        .map((email) => email.toLowerCase())
        .filter(Boolean),
    ),
  ];

  const week_ = weekRangeLabel(week.weekStart);
  const rows = [
    { label: "Billed hours", value: num(week.billedHours), goal: "Goal 40" },
    { label: "Service hours", value: num(week.serviceHours), goal: "" },
    { label: "Efficiency", value: week.efficiency == null ? "—" : `${num(week.efficiency, 1)}%`, goal: "Goal 100–150%" },
    { label: "BH/RO", value: num(week.hoursPerRepairOrder), goal: "" },
    { label: "Cars", value: week.cars == null ? "—" : String(Math.round(week.cars)), goal: "Goal 14" },
    { label: "Total recommendations", value: money(week.totalRecommendations), goal: "" },
    { label: "Recommendations per vehicle", value: money(week.recsPerVehicle), goal: "Goal $2,500" },
    { label: "Boomerangs", value: String(week.boomerangs?.length ?? 0), goal: "" },
  ];
  const notes = [
    { label: "What can we do to grow billed hours", value: week.billedNote },
    { label: "What can we do to grow cars", value: week.carsNote },
    { label: "What can we do to grow recommendations", value: week.recsNote },
    { label: "Efficiency", value: week.efficiencyNote },
    { label: "What went well", value: week.working },
    { label: "What we need to work on", value: week.practice },
  ].filter((note) => (note.value ?? "").trim());
  const boomerangs = (week.boomerangs ?? []).filter((item) => item.ro?.trim() || item.note?.trim());
  const habits = categories
    .filter((category) => category.kind === "technician")
    .map((category) => ({ name: category.name, word: levelWord(week.scores?.[category.id], "technician") }));

  const text = [
    "Technician Check-In",
    `${tech.name} · ${shopName}`,
    `Week of ${week_}`,
    sender ? `Sent by ${sender.name}` : "",
    "",
    ...rows.map((row) => `${row.label}: ${row.value}${row.goal ? ` (${row.goal})` : ""}`),
    "",
    ...notes.flatMap((note) => [note.label, note.value.trim(), ""]),
    ...(boomerangs.length ? ["Boomerangs", ...boomerangs.map((item) => `RO ${item.ro || "—"}: ${item.note || ""}`), ""] : []),
    ...habits.map((habit) => `${habit.name}: ${habit.word}`),
  ].join("\n");

  const html = `<!doctype html><html><body style="margin:0;background:#f4f1ec;font-family:Arial,Helvetica,sans-serif;color:#1e1a16;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;">
<tr><td style="padding:24px 28px 8px;">
<p style="margin:0;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#c8102e;font-weight:bold;">Technician Check-In</p>
<h1 style="margin:6px 0 0;font-size:24px;">${escapeHtml(tech.name)}</h1>
<p style="margin:4px 0 0;font-size:14px;color:#5c564e;">${escapeHtml(shopName)} · Week of ${escapeHtml(week_)}${sender ? ` · Sent by ${escapeHtml(sender.name)}` : ""}</p>
</td></tr>
<tr><td style="padding:12px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows
  .map(
    (row) =>
      `<tr><td style="padding:8px 0;border-bottom:1px solid #eee;font-size:15px;">${escapeHtml(row.label)}${row.goal ? `<span style="color:#8a847b;font-size:12px;"> · ${escapeHtml(row.goal)}</span>` : ""}</td><td align="right" style="padding:8px 0;border-bottom:1px solid #eee;font-size:15px;font-weight:bold;">${escapeHtml(row.value)}</td></tr>`,
  )
  .join("")}
</table></td></tr>
${notes
  .map(
    (note) =>
      `<tr><td style="padding:8px 28px;"><p style="margin:0;font-size:13px;color:#8a847b;">${escapeHtml(note.label)}</p><p style="margin:4px 0 0;font-size:15px;line-height:1.45;white-space:pre-wrap;">${escapeHtml(note.value.trim())}</p></td></tr>`,
  )
  .join("")}
${
  boomerangs.length
    ? `<tr><td style="padding:8px 28px;"><p style="margin:0;font-size:13px;color:#8a847b;">Boomerangs</p>${boomerangs
        .map((item) => `<p style="margin:4px 0 0;font-size:15px;">RO ${escapeHtml(item.ro || "—")}: ${escapeHtml(item.note || "")}</p>`)
        .join("")}</td></tr>`
    : ""
}
${
  habits.length
    ? `<tr><td style="padding:8px 28px 24px;"><p style="margin:0;font-size:13px;color:#8a847b;">Habits</p>${habits
        .map((habit) => `<p style="margin:4px 0 0;font-size:15px;">${escapeHtml(habit.name)}: <strong>${escapeHtml(habit.word)}</strong></p>`)
        .join("")}</td></tr>`
    : ""
}
</table></td></tr></table></body></html>`;

  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
  await transport.sendMail({
    from: user,
    to: to.join(", "),
    subject: `Technician Check-In — ${tech.name} — ${week_}`,
    text,
    html,
  });
  return { ok: true as const, to };
}
