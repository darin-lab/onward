// The Morning Lift: the 6:45 AM email on work days (Monday to Thursday).
// Managers, technicians, Darin and Arun each get their own copy:
// - managers (and Darin/Arun, with no shop highlighted): shop sales first, then
//   the technician leaderboards, their shop highlighted everywhere;
// - technicians: their own numbers and the technician leaderboards first (only
//   their row highlighted), then shop sales with their shop highlighted.
// Sales come from the dashboard; technician numbers come from the check-ins
// (week_logs), using the same month math as the home page leaderboard.
import { owners } from "@/lib/board/owners";
import {
  leaderboardMonth,
  monthBilledHours,
  monthName,
  monthPortion,
  monthWeeks,
  weekRangeLabel,
  type Tech,
  type WeekLog,
} from "@/lib/board/model";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const SHOPS: { id: string; name: string }[] = [
  { id: "fremont", name: "Fremont" },
  { id: "campbell", name: "Campbell" },
  { id: "san-ramon", name: "San Ramon" },
  { id: "san-jose", name: "San Jose" },
  { id: "castro-valley", name: "Castro Valley" },
];

/** Shop inboxes, used when a manager has no email of their own on the board. */
const SHOP_EMAILS: Record<string, string> = {
  "san-ramon": "sanramon@drivenautocare.com",
  "castro-valley": "castrovalley@drivenautocare.com",
  fremont: "fremont@drivenautocare.com",
  campbell: "campbell@drivenautocare.com",
  "san-jose": "sanjose@drivenautocare.com",
};

const SUBJECT = "The Morning Lift - Driven Auto Care";
const WORK_DAYS = ["Mon", "Tue", "Wed", "Thu"];
const SEND_HOUR = 6;

// ---------- dates (shop time, Pacific) ----------

function pacificNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const day = `${get("year")}-${get("month")}-${get("day")}`;
  return { day, weekday: get("weekday"), hour: Number(get("hour")) };
}

const asDate = (iso: string) => new Date(`${iso}T12:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
function addDaysISO(day: string, count: number) {
  const date = asDate(day);
  date.setUTCDate(date.getUTCDate() + count);
  return iso(date);
}
function mondayOf(day: string) {
  const back = (asDate(day).getUTCDay() + 6) % 7;
  return addDaysISO(day, -back);
}
const longDate = (day: string) =>
  asDate(day).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDate = (day: string) =>
  asDate(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const weekdayName = (day: string) => asDate(day).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

/** The day the email is about: the last work day before the send day (Monday → Thursday). */
function reportDay(sendDay: string) {
  const weekday = asDate(sendDay).getUTCDay();
  if (weekday === 1) return addDaysISO(sendDay, -4);
  return addDaysISO(sendDay, -1);
}

// ---------- data ----------

export type SalesRow = { id: string; name: string; day: number | null; wtd: number | null; mtd: number | null };
export type TechRow = {
  id: string;
  name: string;
  shopId: string;
  shopName: string;
  lastWeek: number | null;
  month: number | null;
  service: number | null;
  efficiency: number | null;
};

/** Billed hours per technician from Shop-Ware (SW_Tech_Daily). */
export type HoursRow = {
  name: string;
  /** Their home store (board profile, else the shop with the most hours). */
  shopId: string;
  shopName: string;
  /** Every shop they billed hours at in the period. */
  shopIds: string[];
  day: number | null;
  wtd: number | null;
  mtd: number | null;
};

export type Lift = {
  sendDay: string;
  report: string;
  dayLabel: string;
  monthTitle: string;
  lastWeekLabel: string;
  sales: SalesRow[] | null;
  /** Cash/check plus credit card payments (dashboard "cash" + "cc"), managers' copies only. */
  cash: SalesRow[] | null;
  techs: TechRow[];
  /** Shop-Ware billed hours by technician: report day, week to date, month to date. */
  hours: HoursRow[] | null;
};

async function readBoard(sql: Sql) {
  const rows = await sql.query<{ data: string }>("select data from board_state where id = $1", ["main"]);
  const raw = rows[0]?.data;
  const board = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
  const people = ((board.techs ?? []) as Tech[]).map((tech) => ({ ...tech, email: tech.email ?? "" }));
  const shops = (board.shops ?? []) as { id: string; name: string }[];
  const byKey = new Map<string, WeekLog>();
  for (const week of (board.weeks ?? []) as WeekLog[]) byKey.set(`${week.techId}:${week.weekStart}`, week);
  const stored = await sql.query<{ data: string }>("select data from week_logs");
  for (const row of stored) {
    const week = (typeof row.data === "string" ? JSON.parse(row.data) : row.data) as WeekLog;
    const key = `${week.techId}:${week.weekStart}`;
    const previous = byKey.get(key);
    if (!previous || (week.updatedAt ?? "") >= (previous.updatedAt ?? "")) byKey.set(key, { ...previous, ...week });
  }
  return { people, shops, weeks: [...byKey.values()] };
}

async function readSales(report: string): Promise<{ sales: SalesRow[]; cash: SalesRow[] } | null> {
  try {
    const { rangeRows, valueOf } = await import("@/lib/board/dashboard.functions");
    const monthStart = `${report.slice(0, 8)}01`;
    const [day, week, month] = await Promise.all([
      rangeRows(report, report),
      rangeRows(mondayOf(report), report),
      rangeRows(monthStart, report),
    ]);
    const pick = (key: string) =>
      SHOPS.map((shop) => ({
        id: shop.id,
        name: shop.name,
        day: valueOf(day, key, shop.name),
        wtd: valueOf(week, key, shop.name),
        mtd: valueOf(month, key, shop.name),
      }));
    // Cash/Checks/Cards: the dashboard's "Cash/check" plus "Credit card" rows.
    const add = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));
    const cash = pick("cash");
    const cards = pick("cc");
    const payments = cash.map((row, i) => ({
      ...row,
      day: add(row.day, cards[i].day),
      wtd: add(row.wtd, cards[i].wtd),
      mtd: add(row.mtd, cards[i].mtd),
    }));
    return { sales: pick("sales"), cash: payments };
  } catch (error) {
    console.error("[morning-lift] dashboard", error);
    return null;
  }
}

async function readShopWareHours(report: string): Promise<HoursRow[] | null> {
  try {
    const { techHours } = await import("@/lib/board/dashboard.functions");
    const monday = mondayOf(report);
    const monthStart = `${report.slice(0, 8)}01`;
    const rows = await techHours(monday < monthStart ? monday : monthStart, report);
    // One line per technician: hours at every shop they worked are added together.
    const byTech = new Map<string, HoursRow & { perShop: Map<string, number> }>();
    for (const row of rows) {
      const shop = SHOPS.find((item) => item.name === row.shop);
      if (!shop) continue;
      const key = row.tech.toLowerCase().replace(/\s+/g, " ").trim();
      const entry =
        byTech.get(key) ??
        { name: row.tech, shopId: shop.id, shopName: shop.name, shopIds: [], day: null, wtd: null, mtd: null, perShop: new Map<string, number>() };
      const plus = (total: number | null) => Math.round(((total ?? 0) + row.hours) * 100) / 100;
      if (row.date === report) entry.day = plus(entry.day);
      if (row.date >= monday) entry.wtd = plus(entry.wtd);
      if (row.date >= monthStart) entry.mtd = plus(entry.mtd);
      entry.perShop.set(shop.id, (entry.perShop.get(shop.id) ?? 0) + row.hours);
      byTech.set(key, entry);
    }
    for (const entry of byTech.values()) {
      const order = [...entry.perShop.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
      entry.shopIds = order;
      entry.shopId = order[0] ?? entry.shopId;
      entry.shopName = order.map((id) => SHOPS.find((shop) => shop.id === id)?.name ?? id).join(" + ");
    }
    return [...byTech.values()]
      .map(({ perShop: _perShop, ...row }) => row)
      .filter((row) => row.wtd != null || row.mtd != null);
  } catch (error) {
    console.error("[morning-lift] tech hours", error);
    return null;
  }
}

/** The Shop-Ware hours row that is this board technician (full name at any shop, else a unique first name at their shop). */
function hoursRowFor(lift: Lift, tech: Tech) {
  if (!lift.hours) return null;
  const plain = (name: string) => name.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  const want = plain(tech.name);
  const exact = lift.hours.find((row) => plain(row.name) === want);
  if (exact) return exact;
  const atShop = lift.hours.filter((row) => row.shopIds.includes(tech.shopId));
  const first = atShop.filter((row) => plain(row.name).split(" ")[0] === want.split(" ")[0]);
  return first.length === 1 ? first[0] : null;
}

function techRows(people: Tech[], weeks: WeekLog[], shopName: (id: string) => string, lastWeek: string, month: string) {
  return people
    .filter((person) => person.kind === "technician")
    .map((tech): TechRow => {
      const last = weeks.find((week) => week.techId === tech.id && week.weekStart === lastWeek);
      const billed = monthBilledHours(weeks, tech.id, month);
      const serviceParts = monthWeeks(weeks, tech.id, month)
        .map((week) => monthPortion(week, month, "serviceHours"))
        .filter((value): value is number => value != null);
      const service = serviceParts.length ? Math.round(serviceParts.reduce((a, b) => a + b, 0) * 100) / 100 : null;
      return {
        id: tech.id,
        name: tech.name,
        shopId: tech.shopId,
        shopName: shopName(tech.shopId),
        lastWeek: last?.billedHours ?? null,
        month: billed,
        service,
        efficiency: billed != null && service != null && service > 0 ? (billed / service) * 100 : null,
      };
    });
}

async function gather(sql: Sql, now: Date): Promise<{ lift: Lift; people: Tech[] }> {
  const { day: sendDay } = pacificNow(now);
  const report = reportDay(sendDay);
  const { people, shops, weeks } = await readBoard(sql);
  const shopName = (id: string) => shops.find((shop) => shop.id === id)?.name ?? SHOPS.find((s) => s.id === id)?.name ?? id;
  const lastWeek = addDaysISO(mondayOf(sendDay), -7);
  const month = leaderboardMonth(people, weeks, now);
  const [pulled, shopWareHours] = await Promise.all([readSales(report), readShopWareHours(report)]);
  return {
    people,
    lift: {
      sendDay,
      report,
      dayLabel: asDate(sendDay).getUTCDay() === 1 ? weekdayName(report) : "Yesterday",
      monthTitle: `${monthName(month)} to date`,
      lastWeekLabel: weekRangeLabel(lastWeek),
      sales: pulled?.sales ?? null,
      cash: pulled?.cash ?? null,
      techs: techRows(people, weeks, shopName, lastWeek, month),
      hours: shopWareHours ? homeStores(shopWareHours, people, shopName) : null,
    },
  };
}

/**
 * Keep only Shop-Ware techs who are on the board (someone removed from the
 * board, like a tech who has left, drops off), shown by their board name and
 * home store. Hours from every shop are already added together.
 */
function homeStores(rows: HoursRow[], people: Tech[], shopName: (id: string) => string): HoursRow[] {
  const plain = (name: string) => name.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  const techs = people.filter((person) => person.kind === "technician");
  const kept: HoursRow[] = [];
  for (const row of rows) {
    const want = plain(row.name);
    const person =
      techs.find((tech) => plain(tech.name) === want) ??
      (() => {
        const first = techs.filter(
          (tech) => row.shopIds.includes(tech.shopId) && plain(tech.name).split(" ")[0] === want.split(" ")[0],
        );
        return first.length === 1 ? first[0] : null;
      })();
    if (!person) continue;
    kept.push({ ...row, name: person.name, shopId: person.shopId, shopName: shopName(person.shopId) });
  }
  return kept;
}

// ---------- rendering ----------

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const money = (value: number | null) =>
  value == null ? "—" : `$${Math.round(value).toLocaleString("en-US")}`;
const hours = (value: number | null) => (value == null ? "—" : value.toFixed(1));
/** Efficiency to one decimal, the way the dashboard shows it (99.6%, not a rounded 100%). */
const pct = (value: number | null) => (value == null ? "—" : `${(Math.round(value * 10) / 10).toFixed(1)}%`);
/** Efficiency goal: 100% or higher, judged on the same one-decimal number that's shown. */
const metGoal = (value: number) => Math.round(value * 10) / 10 >= 100;
function ordinal(n: number) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

const C = {
  ink: "#17171a",
  muted: "#55555c",
  line: "#ecebe8",
  head: "#f6f5f3",
  red: "#c8102e",
  tint: "#fdf3f4",
  gold: "#8a6100",
  goldBg: "#f5d77a",
  green: "#1d7a3a",
  bad: "#b3261e",
};
const FONT = "Inter,Segoe UI,Helvetica,Arial,sans-serif";

/** Sort with missing values at the bottom, ties by name. */
function rank<T extends { name: string }>(items: T[], value: (item: T) => number | null) {
  return items
    .slice()
    .sort((a, b) => {
      const x = value(a);
      const y = value(b);
      if (x == null && y == null) return a.name.localeCompare(b.name);
      if (x == null) return 1;
      if (y == null) return -1;
      return y - x || a.name.localeCompare(b.name);
    });
}

function badge(position: number | null, mine: boolean) {
  const style =
    position === 1
      ? `background:${C.goldBg};color:#5a3f00`
      : mine
        ? `background:${C.red};color:#ffffff`
        : `background:#efeeec;color:${C.muted}`;
  return `<span style="display:inline-block;width:26px;height:26px;line-height:26px;border-radius:13px;text-align:center;font-size:12px;font-weight:700;${style}">${position ?? "–"}</span>`;
}

function th(label: string, align = "left") {
  return `<th style="padding:9px 10px;background:${C.head};font-size:11px;font-weight:600;color:${C.muted};text-transform:uppercase;letter-spacing:.05em;text-align:${align}">${label}</th>`;
}

function td(content: string, style = "", align = "left") {
  return `<td style="padding:10px;border-top:1px solid ${C.line};text-align:${align};font-size:14px;${style}">${content}</td>`;
}

const rowStyle = (mine: boolean) => (mine ? `background:${C.tint}` : "background:#ffffff");
/** The rank cell; on a highlighted row it carries the red edge (email apps drop box-shadow). */
const rankCell = (position: number | null, mine: boolean) =>
  td(badge(position, mine), `width:34px;${mine ? `border-left:4px solid ${C.red};padding-left:6px` : ""}`);
const dayWord = (lift: Lift) => (lift.dayLabel === "Yesterday" ? "yesterday" : lift.dayLabel);
const numCell = (lead: boolean) => (lead ? `font-weight:700;color:${C.gold}` : `color:${C.ink}`);

function table(head: string, body: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border:1px solid #e3e1de;border-radius:8px;overflow:hidden;font-family:${FONT}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function section(title: string, sub: string) {
  return `<h2 style="margin:26px 0 2px;font-size:18px;font-weight:700;color:${C.ink}">${escapeHtml(title)}</h2>${
    sub ? `<p style="margin:0 0 10px;font-size:13px;color:${C.muted}">${escapeHtml(sub)}</p>` : `<div style="height:10px"></div>`
  }`;
}
const note = (text: string) => `<p style="margin:8px 0 0;font-size:12px;color:${C.muted}">${escapeHtml(text)}</p>`;

function salesBlock(lift: Lift, shopId: string | null) {
  return shopMoneyBlock(lift, shopId, lift.sales, "Sales · all shops", "sales");
}

/** Cash/Checks/Cards for the report day only (managers' copies). */
function cashBlock(lift: Lift, shopId: string | null) {
  const title = "Cash/Checks/Cards · all shops";
  const rows = lift.cash;
  if (!rows) {
    return `${section(title, "")}<p style="margin:0;font-size:14px;color:${C.muted}">The dashboard didn't answer this morning, so cash/check/cards is missing from this copy.</p>`;
  }
  const list = rank(rows, (row) => row.day);
  const lead = Math.max(...rows.map((row) => row.day ?? -Infinity));
  const body = list
    .map((row, index) => {
      const mine = row.id === shopId;
      const name = `<div style="font-weight:600">${escapeHtml(row.name)}</div>${mine ? `<div style="font-size:12px;color:${C.muted}">Your shop</div>` : ""}`;
      const isLead = row.day != null && row.day > 0 && row.day === lead;
      return `<tr style="${rowStyle(mine)}">${rankCell(row.day == null || row.day <= 0 ? null : index + 1, mine)}${td(name)}${td(money(row.day), numCell(isLead), "right")}</tr>`;
    })
    .join("");
  const total = rows.reduce((sum, row) => sum + (row.day ?? 0), 0);
  const totalRow = `<tr style="background:#111113;color:#ffffff;font-weight:700"><td style="padding:11px 10px"></td><td style="padding:11px 10px;font-size:14px">All shops</td><td style="padding:11px 10px;text-align:right;font-size:14px">${money(total)}</td></tr>`;
  return (
    section(title, "") +
    table(th("#") + th("Shop") + th(escapeHtml(lift.dayLabel), "right"), body + totalRow)
  );
}

function shopMoneyBlock(lift: Lift, shopId: string | null, rows: SalesRow[] | null, title: string, noun: string) {
  if (!rows) {
    return `${section(title, "")}<p style="margin:0;font-size:14px;color:${C.muted}">The dashboard didn't answer this morning, so ${noun} is missing from this copy.</p>`;
  }
  const list = rank(rows, (row) => row.mtd);
  const max = (key: "day" | "wtd" | "mtd") => Math.max(...rows.map((row) => row[key] ?? -Infinity));
  const lead = { day: max("day"), wtd: max("wtd"), mtd: max("mtd") };
  const body = list
    .map((row, index) => {
      const mine = row.id === shopId;
      const tag = mine ? "Your shop" : index === 0 && row.mtd != null ? "Top shop this month" : "";
      const name = `<div style="font-weight:600">${escapeHtml(row.name)}</div>${tag ? `<div style="font-size:12px;color:${C.muted}">${tag}</div>` : ""}`;
      return `<tr style="${rowStyle(mine)}">${rankCell(row.mtd == null ? null : index + 1, mine)}${td(name)}${td(money(row.day), numCell(row.day === lead.day), "right")}${td(money(row.wtd), numCell(row.wtd === lead.wtd), "right")}${td(money(row.mtd), numCell(row.mtd === lead.mtd), "right")}</tr>`;
    })
    .join("");
  const sum = (key: "day" | "wtd" | "mtd") => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
  const total = `<tr style="background:#111113;color:#ffffff;font-weight:700"><td style="padding:11px 10px"></td><td style="padding:11px 10px;font-size:14px">All shops</td><td style="padding:11px 10px;text-align:right;font-size:14px">${money(sum("day"))}</td><td style="padding:11px 10px;text-align:right;font-size:14px">${money(sum("wtd"))}</td><td style="padding:11px 10px;text-align:right;font-size:14px">${money(sum("mtd"))}</td></tr>`;
  return (
    section(title, "") +
    table(th("#") + th("Shop") + th(escapeHtml(lift.dayLabel), "right") + th("Week to date", "right") + th("Month to date", "right"), body + total) +
    note(`Ranked by month-to-date ${noun}. Gold marks the leader in each column.`)
  );
}

function hoursBlock(lift: Lift, isMine: (row: HoursRow) => boolean, youMark: boolean) {
  const title = "Billed hours · by technician";
  const rows = lift.hours;
  if (!rows) {
    return `${section(title, "")}<p style="margin:0;font-size:14px;color:${C.muted}">Shop-Ware's technician hours didn't come through this morning.</p>`;
  }
  const list = rank(rows, (row) => row.mtd);
  const lead = (key: "day" | "wtd" | "mtd") => Math.max(...rows.map((row) => row[key] ?? -Infinity));
  const top = { day: lead("day"), wtd: lead("wtd"), mtd: lead("mtd") };
  const body = list
    .map((row, index) => {
      const mine = isMine(row);
      const name = `<div style="font-weight:600">${escapeHtml(row.name)}${mine && youMark ? " (you)" : ""}</div><div style="font-size:12px;color:${C.muted}">${escapeHtml(row.shopName)}</div>`;
      const cell = (key: "day" | "wtd" | "mtd") => td(hours(row[key]), numCell(row[key] != null && row[key] === top[key]), "right");
      return `<tr style="${rowStyle(mine)}">${rankCell(row.mtd == null ? null : index + 1, mine)}${td(name)}${cell("day")}${cell("wtd")}${cell("mtd")}</tr>`;
    })
    .join("");
  return (
    section(title, "") +
    table(th("#") + th("Technician") + th(escapeHtml(lift.dayLabel), "right") + th("Week to date", "right") + th("Month to date", "right"), body)
  );
}

function efficiencyBlock(lift: Lift, isMine: (row: TechRow) => boolean, youMark: boolean) {
  const list = rank(lift.techs, (row) => row.efficiency);
  const body = list
    .map((row, index) => {
      const mine = isMine(row);
      const name = `<div style="font-weight:600">${escapeHtml(row.name)}${mine && youMark ? " (you)" : ""}</div><div style="font-size:12px;color:${C.muted}">${escapeHtml(row.shopName)}</div>`;
      const effStyle = row.efficiency == null ? `color:${C.muted}` : `font-weight:700;color:${metGoal(row.efficiency) ? C.green : C.bad}`;
      return `<tr style="${rowStyle(mine)}">${rankCell(row.efficiency == null ? null : index + 1, mine)}${td(name)}${td(hours(row.month), "", "right")}${td(hours(row.service), "", "right")}${td(pct(row.efficiency), effStyle, "right")}</tr>`;
    })
    .join("");
  return (
    section("Efficiency · by technician", `${lift.monthTitle}: billed hours ÷ service hours, from tech check-ins`) +
    table(th("#") + th("Technician") + th("Billed", "right") + th("Service", "right") + th("Efficiency", "right"), body)
  );
}

function card(label: string, value: string, sub: string, highlight: boolean, color = C.ink) {
  const box = highlight ? `border:1px solid #f0c9cf;background:${C.tint}` : "border:1px solid #e3e1de;background:#ffffff";
  return `<td width="33%" valign="top" style="padding:0 4px"><div style="${box};border-radius:8px;padding:11px 12px"><div style="font-size:11px;font-weight:600;color:${highlight ? "#8f0a20" : C.muted};text-transform:uppercase;letter-spacing:.06em">${escapeHtml(label)}</div><div style="font-size:22px;font-weight:700;color:${color};margin-top:2px">${escapeHtml(value)}</div><div style="font-size:12px;color:${C.muted}">${escapeHtml(sub)}</div></div></td>`;
}
const cards = (cells: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ><tr>${cells}</tr></table>`;

function shopCards(lift: Lift, shopId: string) {
  const sales = lift.sales;
  const row = sales?.find((item) => item.id === shopId);
  if (!sales || !row) return "";
  const place = (key: "day" | "wtd" | "mtd") => {
    if (row[key] == null) return "";
    const position = rank(sales, (item) => item[key]).findIndex((item) => item.id === shopId) + 1;
    return `${ordinal(position)} of ${sales.length} shops`;
  };
  return cards(
    card(`${row.name} ${dayWord(lift)}`, money(row.day), place("day"), true) +
      card("Week to date", money(row.wtd), place("wtd"), false) +
      card("Month to date", money(row.mtd), place("mtd"), false),
  );
}

function techCards(lift: Lift, tech: Tech) {
  const me = lift.techs.find((row) => row.id === tech.id);
  const mine = hoursRowFor(lift, tech);
  const hoursRows = lift.hours ?? [];
  const place = (value: (row: HoursRow) => number | null) => {
    if (!mine || value(mine) == null) return "No hours yet";
    return `${ordinal(rank(hoursRows, value).findIndex((row) => row === mine) + 1)} of ${hoursRows.length} techs`;
  };
  const effPlace = () => {
    if (!me || me.efficiency == null) return "No numbers yet";
    return `${ordinal(rank(lift.techs, (r) => r.efficiency).findIndex((row) => row.id === tech.id) + 1)} of ${lift.techs.length} techs`;
  };
  const eff = me?.efficiency ?? null;
  return cards(
    card(`Your hours ${dayWord(lift)}`, mine?.day == null ? "—" : `${hours(mine.day)} hrs`, place((r) => r.day), true) +
      card("Hours month to date", mine?.mtd == null ? "—" : `${hours(mine.mtd)} hrs`, place((r) => r.mtd), false) +
      card(`Efficiency ${lift.monthTitle.toLowerCase()}`, pct(eff), effPlace(), false, eff == null ? C.ink : metGoal(eff) ? C.green : C.bad),
  );
}

function page(lift: Lift, greeting: string, body: string) {
  const icon = `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="padding-right:12px;vertical-align:bottom"><img src="https://drivenonward.com/morning-lift.png" width="48" height="38" alt="" style="display:block;border:0"></td><td style="vertical-align:bottom"><div style="font-size:32px;line-height:1;font-weight:700;color:#ffffff">The Morning Lift</div></td></tr></table>`;
  return `<!doctype html><html><body style="margin:0;padding:0;background:#e9e7e4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e9e7e4"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:10px;overflow:hidden;font-family:${FONT};color:${C.ink}">
<tr><td style="background:#111113;padding:24px 28px 22px">
<div style="font-size:12px;font-weight:700;letter-spacing:.14em;color:#b9b9c0;margin-bottom:10px"><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:#c8102e;margin-right:8px"></span>drivenonward.com</div>
${icon}
<div style="font-size:14px;color:#b9b9c0;margin-top:8px">${escapeHtml(longDate(lift.sendDay))}</div>
<p style="margin:12px 0 0;padding-top:12px;border-top:1px solid #2c2c31;font-size:15px;line-height:1.5;color:#e6e6ea">${escapeHtml(greeting)}</p>
</td></tr>
<tr><td style="padding:20px 28px 8px">${body}</td></tr>
<tr><td style="padding:18px 28px 22px;background:#f6f5f3;font-size:12px;line-height:1.5;color:${C.muted}"><a href="https://drivenonward.com" style="color:#c8102e">Open Driven Onward</a></td></tr>
</table></td></tr></table></body></html>`;
}

function textVersion(lift: Lift, greeting: string, techFirst: boolean) {
  const sales = lift.sales
    ? ["Sales · all shops", ...rank(lift.sales, (r) => r.mtd).map((r) => `${r.name}: ${money(r.day)} ${dayWord(lift)} · ${money(r.wtd)} week · ${money(r.mtd)} month`)]
    : ["Sales: the dashboard didn't answer this morning."];
  const hrs = lift.hours
    ? [`Billed hours · ${dayWord(lift)} / week / month`, ...rank(lift.hours, (r) => r.mtd).map((r) => `${r.name} (${r.shopName}): ${hours(r.day)} · ${hours(r.wtd)} · ${hours(r.mtd)}`)]
    : ["Billed hours: Shop-Ware's technician hours didn't come through this morning."];
  const eff = [`Efficiency · ${lift.monthTitle}`, ...rank(lift.techs, (r) => r.efficiency).map((r) => `${r.name} (${r.shopName}): ${pct(r.efficiency)}`)];
  const cash = lift.cash
    ? [`Cash/Checks/Cards · ${dayWord(lift)}`, ...rank(lift.cash, (r) => r.day).map((r) => `${r.name}: ${money(r.day)}`)]
    : ["Cash/Checks/Cards: the dashboard didn't answer this morning."];
  const parts = techFirst ? [hrs, eff, sales] : [sales, cash, hrs, eff];
  return ["The Morning Lift", longDate(lift.sendDay), greeting, "", ...parts.map((p) => p.join("\n")).join("\n\n").split("\n"), "", "https://drivenonward.com"].join("\n");
}

function verb(lift: Lift) {
  return lift.dayLabel === "Yesterday" ? "yesterday" : `on ${lift.dayLabel}`;
}

export function managerMail(lift: Lift, name: string, shopId: string | null) {
  const greeting = `Good morning ${firstName(name)}. Here's where every shop and tech finished ${verb(lift)}.`;
  const isMine = (row: { shopId: string }) => shopId != null && row.shopId === shopId;
  const body =
    (shopId ? shopCards(lift, shopId) : "") +
    salesBlock(lift, shopId) +
    cashBlock(lift, shopId) +
    hoursBlock(lift, (row) => shopId != null && row.shopId === shopId, false) +
    efficiencyBlock(lift, isMine, false);
  return { html: page(lift, greeting, body), text: textVersion(lift, greeting, false) };
}

export function techMail(lift: Lift, tech: Tech) {
  const greeting = `Good morning ${firstName(tech.name)}. Here's where every tech and shop finished. You're highlighted on the leaderboards, and so is your shop.`;
  const isMine = (row: TechRow) => row.id === tech.id;
  const mineHours = hoursRowFor(lift, tech);
  const body =
    techCards(lift, tech) + hoursBlock(lift, (row) => row === mineHours, true) + efficiencyBlock(lift, isMine, true) + salesBlock(lift, tech.shopId);
  return { html: page(lift, greeting, body), text: textVersion(lift, greeting, true) };
}

// ---------- sending ----------

type Letter = { to: string; who: string; html: string; text: string };

function letters(lift: Lift, people: Tech[]): Letter[] {
  const out: Letter[] = [];
  const seen = new Set<string>();
  const add = (email: string, who: string, mail: { html: string; text: string }) => {
    const to = email.trim().toLowerCase();
    if (!to || !to.includes("@") || seen.has(to)) return;
    seen.add(to);
    out.push({ to, who, ...mail });
  };
  for (const owner of owners) add(owner.email, owner.name, managerMail(lift, owner.name, null));
  for (const person of people.filter((p) => p.kind === "manager")) {
    add(person.email || SHOP_EMAILS[person.shopId] || "", person.name, managerMail(lift, person.name, person.shopId));
  }
  // Technicians get their copy on Mondays only; managers, Darin and Arun every work day.
  if (asDate(lift.sendDay).getUTCDay() === 1) {
    for (const tech of people.filter((p) => p.kind === "technician")) {
      if (tech.email) add(tech.email, tech.name, techMail(lift, tech));
    }
  }
  return out;
}

async function transport() {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.trim();
  if (!user || !pass) return null;
  const nodemailer = await import("nodemailer");
  return {
    user,
    mailer: nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } }),
  };
}

async function ensureTable(sql: Sql) {
  await sql.query(`create table if not exists morning_lift_runs (
    day text primary key,
    started_at timestamptz not null default now(),
    finished_at timestamptz,
    result text
  )`);
}

/**
 * The scheduled send. Runs from two crons (13:45 and 14:45 UTC) so one of them
 * is 6:45 AM Pacific in both standard and daylight time; the other does nothing.
 * Each work day is claimed once, so a repeat call never sends twice.
 */
export async function runMorningLift(now = new Date(), force = false) {
  const clock = pacificNow(now);
  if (!force && !WORK_DAYS.includes(clock.weekday)) return { ok: true, skipped: "not a work day", day: clock.day };
  if (!force && clock.hour !== SEND_HOUR) return { ok: true, skipped: `hour ${clock.hour} in Pacific`, day: clock.day };
  const mail = await transport();
  if (!mail) return { ok: false, reason: "email not configured" };
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureTable(sql);
  const claimed = await sql.query<{ day: string }>(
    "insert into morning_lift_runs (day) values ($1) on conflict (day) do nothing returning day",
    [clock.day],
  );
  if (claimed.length === 0) return { ok: true, skipped: "already sent today", day: clock.day };

  const { lift, people } = await gather(sql, now);
  const subject = `${SUBJECT} · ${shortDate(lift.sendDay)}`;
  let sent = 0;
  const failed: string[] = [];
  for (const letter of letters(lift, people)) {
    try {
      await mail.mailer.sendMail({ from: `The Morning Lift <${mail.user}>`, to: letter.to, subject, html: letter.html, text: letter.text });
      sent += 1;
    } catch (error) {
      console.error("[morning-lift] send", letter.to, error);
      failed.push(letter.to);
    }
  }
  const result = { sent, failed, sales: lift.sales != null, techs: lift.techs.length };
  await sql.query("update morning_lift_runs set finished_at = now(), result = $2 where day = $1", [clock.day, JSON.stringify(result)]);
  return { ok: failed.length === 0, day: clock.day, ...result };
}

/**
 * A test send for Darin or Arun: their own copy, plus one manager copy and one
 * technician copy, all to their own inbox. Does not count as the day's send.
 */
export async function testMorningLift(ownerId: "darin" | "arun", now = new Date()) {
  const owner = ownerId === "darin" ? owners[0] : owners[1];
  const mail = await transport();
  if (!mail) return { ok: false, reason: "email not configured" };
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const { lift, people } = await gather(sql, now);
  const subject = `[Test] ${SUBJECT} · ${shortDate(lift.sendDay)}`;
  const manager = people.find((p) => p.kind === "manager");
  const tech = people.find((p) => p.kind === "technician" && lift.techs.some((row) => row.id === p.id && row.lastWeek != null)) ??
    people.find((p) => p.kind === "technician");
  const copies: { label: string; mail: { html: string; text: string } }[] = [
    { label: "your copy", mail: managerMail(lift, owner.name, null) },
  ];
  if (manager) copies.push({ label: `${manager.name}'s copy`, mail: managerMail(lift, manager.name, manager.shopId) });
  if (tech) copies.push({ label: `${tech.name}'s copy`, mail: techMail(lift, tech) });
  for (const copy of copies) {
    await mail.mailer.sendMail({ from: `The Morning Lift <${mail.user}>`, to: owner.email, subject: `${subject} (${copy.label})`, html: copy.mail.html, text: copy.mail.text });
  }
  return { ok: true, sent: copies.length, to: owner.email, recipients: letters(lift, people).map((l) => `${l.who} <${l.to}>`) };
}

/**
 * Darin and Arun only: today's owner copy (no shop highlighted) to both of them
 * right now. Does not count as the day's send and goes to no one else.
 */
export async function ownersMorningLift(now = new Date()) {
  const mail = await transport();
  if (!mail) return { ok: false, reason: "email not configured" };
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const { lift } = await gather(sql, now);
  const subject = `${SUBJECT} · ${shortDate(lift.sendDay)}`;
  const sent: string[] = [];
  for (const owner of owners) {
    const copy = managerMail(lift, owner.name, null);
    await mail.mailer.sendMail({ from: `The Morning Lift <${mail.user}>`, to: owner.email, subject, html: copy.html, text: copy.text });
    sent.push(owner.email);
  }
  return { ok: true, sent };
}

/**
 * Owner preview in the browser (nothing is sent): today's email as one person
 * would get it. kind "manager" or "tech"; who = a board person id (optional).
 */
export async function previewMorningLift(kind: "manager" | "tech", who: string | null, now = new Date()) {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const { lift, people } = await gather(sql, now);
  if (kind === "tech") {
    const tech =
      people.find((p) => p.kind === "technician" && p.id === who) ??
      people.find((p) => p.kind === "technician" && hoursRowFor(lift, p)?.mtd != null) ??
      people.find((p) => p.kind === "technician");
    return tech ? techMail(lift, tech).html : "No technicians on the board.";
  }
  const manager = people.find((p) => p.kind === "manager" && p.id === who) ?? people.find((p) => p.kind === "manager");
  return manager ? managerMail(lift, manager.name, manager.shopId).html : "No managers on the board.";
}

/** Evening check (from the nightly cron): tell Darin if today's work-day email never went out. */
export async function morningLiftWatchdog(now = new Date()) {
  const clock = pacificNow(now);
  if (!WORK_DAYS.includes(clock.weekday)) return { ok: true, skipped: "not a work day" };
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureTable(sql);
  const rows = await sql.query<{ finished_at: string | null; result: string | null }>(
    "select finished_at, result from morning_lift_runs where day = $1",
    [clock.day],
  );
  const run = rows[0];
  const failed = run?.result ? ((JSON.parse(run.result) as { failed?: string[] }).failed ?? []) : [];
  if (run?.finished_at && failed.length === 0) return { ok: true, sent: true };
  const mail = await transport();
  if (!mail) return { ok: false, reason: "email not configured" };
  const problem = !run
    ? "The Morning Lift did not go out this morning (the 6:45 AM run never started)."
    : !run.finished_at
      ? "The Morning Lift started this morning but did not finish."
      : `The Morning Lift went out, but these addresses failed: ${failed.join(", ")}.`;
  await mail.mailer.sendMail({
    from: `Driven Onward <${mail.user}>`,
    to: owners[0].email,
    subject: `The Morning Lift needs a look · ${shortDate(clock.day)}`,
    text: `${problem}\n\nThe Vercel logs for /api/morning-lift will say why.`,
  });
  return { ok: true, warned: true };
}
