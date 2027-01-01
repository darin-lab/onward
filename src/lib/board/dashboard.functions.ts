import { createServerFn } from "@tanstack/react-start";
import type { DayFieldKey } from "@/lib/board/model";

const API_URL =
  "https://script.google.com/macros/s/AKfycbwdRuQXY6Yqjl0uZw-dhEFWqaEW7kQYOOXtl5sQzLoFcpnKGy46hwMmURGo-Rn3D7QU/exec";
const PIN = "320320";

export const SHOP_NAMES: Record<string, string> = {
  fremont: "Fremont",
  campbell: "Campbell",
  "san-ramon": "San Ramon",
  "san-jose": "San Jose",
  "castro-valley": "Castro Valley",
};

export type Row = { key: string; values: Record<string, number | null> };

export type ShopPull = {
  fields: Partial<Record<DayFieldKey, string>>;
  week: {
    totalSales: number | null;
    sellThrough: number | null;
    averageRepairOrder: number | null;
    hoursPerRepairOrder: number | null;
    recsPerVehicle: number | null;
    salesPerBilledHour: number | null;
    billedHours: number | null;
    cars: number | null;
  };
  /** Proficiency, ELR, SPBH and hours per day for the whole range, as the dashboard works them out. */
  rates: { proficiency: string; elr: string; spbh: string; hoursPerDay: string };
};

function round(value: number, places = 2) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function asNumber(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function money(value: number) {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function percent(value: number) {
  return `${round(value * 100, 1)}%`;
}

export async function rangeRows(start: string, end: string): Promise<Row[]> {
  const first = await fetch(API_URL, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ fn: "getRangeView", args: [start, end], pin: PIN }),
  });
  const location = first.headers.get("location");
  if (!location) throw new Error("Dashboard did not respond");
  const second = await fetch(location);
  const data = (await second.json()) as { ok?: { rows?: Row[] }; error?: string };
  if (data.error || !data.ok?.rows) throw new Error(data.error || "Dashboard had no rows");
  return data.ok.rows;
}

export type TechHourRow = { date: string; shop: string; tech: string; hours: number; ros: number };

/** Billed hours and repair orders per technician per day (SW_Tech_Daily), start to end inclusive. */
export async function techHours(start: string, end: string): Promise<TechHourRow[]> {
  const first = await fetch(API_URL, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ fn: "getTechHours", args: [start, end], pin: PIN }),
  });
  const location = first.headers.get("location");
  if (!location) throw new Error("Dashboard did not respond");
  const second = await fetch(location);
  const data = (await second.json()) as { ok?: { rows?: TechHourRow[] }; error?: string };
  if (data.error || !data.ok?.rows) throw new Error(data.error || "Dashboard had no tech rows");
  return data.ok.rows.filter((row) => row.tech && !/^no technician/i.test(row.tech));
}

const plainName = (name: string) => name.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();

/**
 * The Shop-Ware name that is this board technician: the same full name at any
 * shop (techs work across shops); failing that, the only Shop-Ware tech at
 * their home shop with the same first name.
 */
export function matchTechName(rows: TechHourRow[], name: string, shopName: string) {
  const want = plainName(name);
  if (!want) return null;
  const everyone = [...new Set(rows.map((row) => row.tech))];
  const exact = everyone.find((tech) => plainName(tech) === want);
  if (exact) return exact;
  const atShop = [...new Set(rows.filter((row) => row.shop === shopName).map((row) => row.tech))];
  const first = want.split(" ")[0];
  const sameFirst = atShop.filter((tech) => plainName(tech).split(" ")[0] === first);
  return sameFirst.length === 1 ? sameFirst[0] : null;
}

/**
 * Tech check-in prefill: a technician's billed hours and repair orders for one
 * review week (Monday to Thursday) from Shop-Ware.
 */
export const pullTechWeek = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { name?: unknown; shopId?: unknown; weekStart?: unknown };
    if (typeof data.name !== "string" || typeof data.shopId !== "string" || typeof data.weekStart !== "string") {
      throw new Error("Need a technician and a week");
    }
    if (!SHOP_NAMES[data.shopId]) throw new Error("Unknown shop");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.weekStart)) throw new Error("Need a week");
    return { name: data.name, shopId: data.shopId, weekStart: data.weekStart };
  })
  .handler(async ({ data }) => {
    const end = new Date(`${data.weekStart}T12:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 3);
    try {
      const rows = await techHours(data.weekStart, end.toISOString().slice(0, 10));
      const shopName = SHOP_NAMES[data.shopId];
      const matched = matchTechName(rows, data.name, shopName);
      if (!matched) return { ok: false as const, reason: "no match" };
      // Every shop the tech worked at that week counts.
      const mine = rows.filter((row) => row.tech === matched);
      if (!mine.length) return { ok: false as const, reason: "no hours" };
      const billedHours = Math.round(mine.reduce((sum, row) => sum + row.hours, 0) * 100) / 100;
      const ros = mine.reduce((sum, row) => sum + row.ros, 0);
      return { ok: true as const, matched, billedHours, ros };
    } catch (error) {
      return { ok: false as const, reason: String(error) };
    }
  });

export function valueOf(rows: Row[], key: string, shop: string) {
  return asNumber(rows.find((row) => row.key === key)?.values[shop]);
}

export function readShop(rows: Row[], shop: string): ShopPull {
  const sales = valueOf(rows, "sales", shop);
  const cars = valueOf(rows, "cars", shop);
  const sellthrough = valueOf(rows, "sellthrough", shop);
  const proficiency = valueOf(rows, "proficiency", shop);
  const fields: ShopPull["fields"] = {};
  const put = (key: DayFieldKey, text: string | null) => {
    if (text != null) fields[key] = text;
  };
  if (proficiency != null) put("proficiency", percent(proficiency));
  const elr = valueOf(rows, "elr", shop);
  const spbh = valueOf(rows, "spbh", shop);
  const labor = valueOf(rows, "labor", shop);
  const cc = valueOf(rows, "cc", shop);
  const cash = valueOf(rows, "cash", shop);
  const hpro = valueOf(rows, "hpro", shop);
  const hpd = valueOf(rows, "hpd", shop);
  const billed = valueOf(rows, "billed", shop);
  if (elr != null) put("elr", money(elr));
  if (spbh != null) put("spbh", money(spbh));
  if (hpro != null) put("hpro", String(round(hpro)));
  if (hpd != null) put("hoursPerDay", String(round(hpd)));
  if (billed != null) put("billedHours", String(round(billed)));
  if (labor != null) put("laborSales", money(labor));
  if (sales != null) put("totalSales", money(sales));
  if (cars != null) put("carCount", String(round(cars, 0)));
  if (cc != null) put("creditCardPayments", money(cc));
  if (cash != null) put("cashCheckPayments", money(cash));
  return {
    fields,
    rates: {
      proficiency: proficiency == null ? "" : percent(proficiency),
      elr: elr == null ? "" : money(elr),
      spbh: spbh == null ? "" : money(spbh),
      hoursPerDay: hpd == null ? "" : String(round(hpd)),
    },
    week: {
      totalSales: sales == null ? null : round(sales),
      sellThrough: sellthrough == null ? null : round(sellthrough * 100, 1),
      averageRepairOrder: sales != null && cars ? round(sales / cars) : null,
      hoursPerRepairOrder: hpro == null ? null : round(hpro),
      recsPerVehicle: (() => {
        const recs = valueOf(rows, "recPerCar", shop);
        return recs == null ? null : round(recs);
      })(),
      salesPerBilledHour: spbh == null ? null : round(spbh),
      billedHours: billed == null ? null : round(billed),
      cars: cars == null ? null : round(cars, 0),
    },
  };
}

export const pullShopRange = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { shopId?: unknown; start?: unknown; end?: unknown };
    if (typeof data.shopId !== "string" || typeof data.start !== "string" || typeof data.end !== "string") {
      throw new Error("Need a shop and a date");
    }
    if (!SHOP_NAMES[data.shopId]) throw new Error("Unknown shop");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.start) || !/^\d{4}-\d{2}-\d{2}$/.test(data.end)) {
      throw new Error("Need a date");
    }
    return { shopId: data.shopId, start: data.start, end: data.end };
  })
  .handler(async ({ data }) => {
    try {
      const rows = await rangeRows(data.start, data.end);
      return { ok: true as const, ...readShop(rows, SHOP_NAMES[data.shopId] ?? "") };
    } catch {
      return { ok: false as const };
    }
  });

function pacificMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
  return { start, end };
}

/**
 * Month to date for the dashboard's Month so far view: the 1st through
 * yesterday (Pacific), since today is still in progress. On the 1st, today.
 */
export function monthToDate(now = new Date()) {
  const { start } = pacificMonth(now);
  const today = pacificWeek(now).end;
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const through = yesterday.toISOString().slice(0, 10);
  return { start, end: through < start ? start : through };
}

type MonthSales = { start: string; end: string; sales: Record<string, number>; cars: Record<string, number> };

async function cacheSql() {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await sql.query(
    `create table if not exists dashboard_cache (
      id text primary key,
      data text not null,
      updated_at timestamptz not null default now()
    )`,
  );
  return sql;
}

/**
 * This month's sales and car count per shop.
 * { cached: true } answers at once with the last saved copy (or nothing);
 * otherwise it asks the dashboard (a few seconds) and saves what it got.
 */
export const pullMonthSales = createServerFn({ method: "GET" })
  .validator((input: unknown) => ({ cached: Boolean((input as { cached?: unknown } | undefined)?.cached) }))
  .handler(async ({ data }) => {
    const { start, end } = monthToDate();
    const id = `month:${start}`;
    if (data.cached) {
      try {
        const sql = await cacheSql();
        const rows = await sql.query<{ data: string; updated_at: string }>(
          "select data, updated_at from dashboard_cache where id = $1",
          [id],
        );
        if (!rows[0]) return { ok: false as const, start, end, sales: {}, cars: {} };
        const saved = JSON.parse(rows[0].data) as MonthSales;
        return { ok: true as const, ...saved, start, end, savedAt: String(rows[0].updated_at) };
      } catch {
        return { ok: false as const, start, end, sales: {}, cars: {} };
      }
    }
    try {
      const rows = await rangeRows(start, end);
      const sales: Record<string, number> = {};
      const cars: Record<string, number> = {};
      for (const [shopId, name] of Object.entries(SHOP_NAMES)) {
        const value = valueOf(rows, "sales", name);
        if (value != null) sales[shopId] = round(value);
        const count = valueOf(rows, "cars", name);
        if (count != null) cars[shopId] = round(count, 0);
      }
      const fresh: MonthSales = { start, end, sales, cars };
      try {
        const sql = await cacheSql();
        await sql.query(
          `insert into dashboard_cache (id, data, updated_at) values ($1, $2, now())
           on conflict (id) do update set data = excluded.data, updated_at = now()`,
          [id, JSON.stringify(fresh)],
        );
      } catch {
        // The page still gets the fresh numbers; the copy is only a head start.
      }
      return { ok: true as const, ...fresh };
    } catch (error) {
      console.error("[sales] month pull failed", error);
      return { ok: false as const, start, end, sales: {}, cars: {} };
    }
  });

/** Monday of this week through today, in shop time (Pacific). */
/**
 * This month's billed hours per technician from Shop-Ware (SW_Tech_Daily),
 * the 1st through today, every shop a tech worked added together. Keyed by
 * the Shop-Ware name; the page matches names to board technicians.
 * { cached: true } answers at once with the last saved copy.
 */
export const pullMonthTechHours = createServerFn({ method: "GET" })
  .validator((input: unknown) => ({ cached: Boolean((input as { cached?: unknown } | undefined)?.cached) }))
  .handler(async ({ data }) => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
    const month = today.slice(0, 7);
    const start = `${month}-01`;
    const id = `techmonth:${month}`;
    type Saved = { month: string; end: string; hours: { tech: string; shops: Record<string, number>; hours: number }[] };
    const empty = { ok: false as const, month, end: today, hours: [] as Saved["hours"] };
    if (data.cached) {
      try {
        const sql = await cacheSql();
        const rows = await sql.query<{ data: string }>("select data from dashboard_cache where id = $1", [id]);
        if (!rows[0]) return empty;
        return { ok: true as const, ...(JSON.parse(rows[0].data) as Saved) };
      } catch {
        return empty;
      }
    }
    try {
      const rows = await techHours(start, today);
      const byTech = new Map<string, Saved["hours"][number]>();
      for (const row of rows) {
        const key = row.tech.toLowerCase().replace(/\s+/g, " ").trim();
        const entry = byTech.get(key) ?? { tech: row.tech, shops: {}, hours: 0 };
        entry.hours = round(entry.hours + row.hours);
        entry.shops[row.shop] = round((entry.shops[row.shop] ?? 0) + row.hours);
        byTech.set(key, entry);
      }
      const fresh: Saved = { month, end: today, hours: [...byTech.values()] };
      try {
        const sql = await cacheSql();
        await sql.query(
          `insert into dashboard_cache (id, data, updated_at) values ($1, $2, now())
           on conflict (id) do update set data = excluded.data, updated_at = now()`,
          [id, JSON.stringify(fresh)],
        );
      } catch {
        // The page still gets the fresh numbers.
      }
      return { ok: true as const, ...fresh };
    } catch {
      return empty;
    }
  });

export function pacificWeek(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  const today = new Date(Date.UTC(year, month - 1, day));
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - ((weekday + 6) % 7));
  return { start: iso(monday), end: iso(today) };
}

type WeekSales = { start: string; end: string; sales: Record<string, number>; cars: Record<string, number> };

/** Shops whose best sales week ever is this week (set after launch, never by the setup). */
type NewSalesRecords = Record<string, { prevValue: number; prevStart: string }>;

async function newSalesRecords(weekStart: string, rows: Row[] | null): Promise<NewSalesRecords> {
  try {
    const { hofSql, applyWeek, settleLastWeek, readRecords } = await import("@/lib/board/hof.server");
    const sql = await hofSql();
    if (rows) {
      await settleLastWeek(sql, weekStart).catch(() => undefined);
      await applyWeek(sql, weekStart, rows, false);
    }
    const found: NewSalesRecords = {};
    for (const record of await readRecords(sql)) {
      if (record.metric !== "sales" || record.seeded || record.start !== weekStart) continue;
      if (record.prevValue == null || !record.prevStart) continue;
      found[record.shopId] = { prevValue: record.prevValue, prevStart: record.prevStart };
    }
    return found;
  } catch {
    return {};
  }
}

/**
 * This week's sales and car count per shop, Monday through today.
 * { cached: true } answers at once with the last saved copy (or nothing);
 * otherwise it asks the dashboard and saves what it got.
 */
export const pullWeekSales = createServerFn({ method: "GET" })
  .validator((input: unknown) => ({ cached: Boolean((input as { cached?: unknown } | undefined)?.cached) }))
  .handler(async ({ data }) => {
    const { start, end } = pacificWeek();
    const id = `week:${start}`;
    const empty = { ok: false as const, start, end, sales: {}, cars: {}, records: {} as NewSalesRecords };
    if (data.cached) {
      try {
        const sql = await cacheSql();
        const rows = await sql.query<{ data: string }>("select data from dashboard_cache where id = $1", [id]);
        if (!rows[0]) return empty;
        const saved = JSON.parse(rows[0].data) as WeekSales;
        return { ok: true as const, ...saved, start, records: await newSalesRecords(start, null) };
      } catch {
        return empty;
      }
    }
    try {
      const rows = await rangeRows(start, end);
      const sales: Record<string, number> = {};
      const cars: Record<string, number> = {};
      for (const [shopId, name] of Object.entries(SHOP_NAMES)) {
        const value = valueOf(rows, "sales", name);
        if (value != null) sales[shopId] = round(value);
        const count = valueOf(rows, "cars", name);
        if (count != null) cars[shopId] = round(count, 0);
      }
      const fresh: WeekSales = { start, end, sales, cars };
      try {
        const sql = await cacheSql();
        await sql.query(
          `insert into dashboard_cache (id, data, updated_at) values ($1, $2, now())
           on conflict (id) do update set data = excluded.data, updated_at = now()`,
          [id, JSON.stringify(fresh)],
        );
      } catch {
        // The page still gets the fresh numbers.
      }
      return { ok: true as const, ...fresh, records: await newSalesRecords(start, rows) };
    } catch (error) {
      console.error("[sales] week pull failed", error);
      return empty;
    }
  });
