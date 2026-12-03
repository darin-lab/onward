// Server-only storage for call reflections, cash pickups and End of Day
// reports. Each lives in its own table so none of them is ever part of the
// board_state row or a review save (see migrations/0006_records.sql).
import type { CashTransfer, DayReport, PhoneAnswer, PhoneCall } from "@/lib/board/model";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export async function recordsSql(): Promise<Sql> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await ensureTables(sql);
  await importLegacy(sql);
  return sql;
}

let tablesReady: Promise<void> | null = null;

function ensureTables(sql: Sql) {
  // The 0006 migration creates these on deploy. This is a fallback for a
  // database the migrator has not reached yet.
  tablesReady ??= (async () => {
    await sql.query(`create table if not exists call_reflections (
      id text primary key,
      manager_id text not null,
      data text not null,
      audio text,
      created_at timestamptz not null default now(),
      answered_at timestamptz,
      mailed_at timestamptz
    )`);
    await sql.query(`create table if not exists call_audio_parts (
      call_id text not null,
      part integer not null,
      data bytea not null,
      primary key (call_id, part)
    )`);
    await sql.query(`alter table call_reflections add column if not exists ready boolean not null default true`);
    await sql.query(`create table if not exists cash_transfers (
      id text primary key,
      shop_id text not null,
      data text not null,
      requested_at text not null,
      updated_at timestamptz not null default now()
    )`);
    await sql.query(`create table if not exists feedback (
      id text primary key,
      about text not null,
      author_id text not null,
      week_start text not null,
      data text not null,
      created_at timestamptz not null default now(),
      mailed_at timestamptz
    )`);
    await sql.query(`create table if not exists day_reports (
      shop_id text not null,
      day text not null,
      data text not null,
      updated_at timestamptz not null default now(),
      mailed_at timestamptz,
      primary key (shop_id, day)
    )`);
  })().catch((error) => {
    tablesReady = null;
    throw error;
  });
  return tablesReady;
}

type CallData = {
  question: string;
  audioName: string;
  createdAt: string;
  answers: PhoneAnswer[];
  sample?: boolean;
  /** Clips stored in pieces (call_audio_parts): the type and piece count. */
  mime?: string;
  parts?: number;
};

export type CallRow = {
  id: string;
  manager_id: string;
  data: string;
  has_audio: boolean;
  answered_at: string | null;
  mailed_at: string | null;
};

/** Never selects the clip itself, which can be 15 MB. */
export const CALL_COLUMNS = `id, manager_id, data, answered_at, mailed_at,
  (audio is not null or exists (select 1 from call_audio_parts p where p.call_id = call_reflections.id)) as has_audio`;

export function callFromRow(row: CallRow): PhoneCall & { hasAudio: boolean } {
  const data = JSON.parse(row.data) as CallData;
  return {
    id: row.id,
    managerId: row.manager_id,
    question: data.question,
    audio: "",
    audioName: data.audioName ?? "",
    createdAt: data.createdAt,
    answers: Array.isArray(data.answers) ? data.answers : [],
    sample: data.sample,
    hasAudio: Boolean(row.has_audio),
  };
}

/**
 * One piece of a call's clip as raw bytes, plus the type and how many pieces
 * there are. A clip saved before pieces existed (a data: URL in the audio
 * column) is one piece.
 */
export async function callAudioPart(sql: Sql, id: string, part: number) {
  const rows = await sql.query<{ data: string; audio: string | null }>(
    "select data, audio from call_reflections where id = $1",
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.audio) {
    const match = row.audio.match(/^data:([^;]+);base64,(.*)$/s);
    if (!match || part !== 0) return null;
    return { mime: match[1] ?? "audio/wav", parts: 1, bytes: Buffer.from(match[2] ?? "", "base64") };
  }
  const meta = JSON.parse(row.data) as CallData;
  const pieces = await sql.query<{ data: Uint8Array }>(
    "select data from call_audio_parts where call_id = $1 and part = $2",
    [id, part],
  );
  if (!pieces[0]) return null;
  // pg hands back a Buffer, PGLite a Uint8Array.
  return { mime: meta.mime ?? "audio/wav", parts: meta.parts ?? 1, bytes: Buffer.from(pieces[0].data) };
}

export async function saveCallAudioPart(sql: Sql, id: string, part: number, bytes: Buffer) {
  await sql.query(
    `insert into call_audio_parts (call_id, part, data) values ($1, $2, $3)
     on conflict (call_id, part) do update set data = excluded.data`,
    [id, part, bytes],
  );
}

/** The whole clip as bytes, for the email. Read one piece at a time. */
export async function callAudioBytes(sql: Sql, id: string) {
  const first = await callAudioPart(sql, id, 0);
  if (!first) return null;
  const buffers = [first.bytes];
  for (let part = 1; part < first.parts; part += 1) {
    const piece = await callAudioPart(sql, id, part);
    if (!piece) return null;
    buffers.push(piece.bytes);
  }
  return { mime: first.mime, bytes: Buffer.concat(buffers) };
}

export async function insertCall(sql: Sql, call: PhoneCall) {
  const data: CallData = {
    question: call.question,
    audioName: call.audioName,
    createdAt: call.createdAt,
    answers: call.answers ?? [],
    sample: call.sample,
  };
  const answered = (call.answers ?? []).length > 0;
  await sql.query(
    `insert into call_reflections (id, manager_id, data, audio, answered_at, mailed_at)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (id) do nothing`,
    [
      call.id,
      call.managerId,
      JSON.stringify(data),
      answered ? null : call.audio || null,
      answered ? new Date().toISOString() : null,
      // A call answered under the old storage already had its email sent.
      answered ? new Date().toISOString() : null,
    ],
  );
}

export async function insertCash(sql: Sql, item: CashTransfer) {
  await sql.query(
    `insert into cash_transfers (id, shop_id, data, requested_at)
     values ($1, $2, $3, $4)
     on conflict (id) do nothing`,
    [item.id, item.shopId, JSON.stringify(item), item.requestedAt],
  );
}

export async function saveCash(sql: Sql, item: CashTransfer) {
  await sql.query(
    `update cash_transfers set data = $2, updated_at = now() where id = $1`,
    [item.id, JSON.stringify(item)],
  );
}

export async function insertDayReport(sql: Sql, report: DayReport, overwrite: boolean) {
  await sql.query(
    `insert into day_reports (shop_id, day, data)
     values ($1, $2, $3)
     on conflict (shop_id, day) do ${overwrite ? "update set data = excluded.data, updated_at = now()" : "nothing"}`,
    [report.shopId, report.date, JSON.stringify(report)],
  );
}

/**
 * One-time move: calls, cash and End of Day reports that were saved inside
 * board_state are copied into their own tables, then removed from the row so
 * board_state goes back to being small.
 */
async function importLegacy(sql: Sql) {
  const rows = await sql.query<{ data: string }>("select data from board_state where id = $1", ["main"]);
  const raw = rows[0]?.data;
  if (!raw) return;
  const board = (typeof raw === "string" ? JSON.parse(raw) : raw) as {
    calls?: PhoneCall[];
    cashTransfers?: CashTransfer[];
    dayReports?: DayReport[];
  };
  const calls = Array.isArray(board.calls) ? board.calls : [];
  const cash = Array.isArray(board.cashTransfers) ? board.cashTransfers : [];
  const reports = Array.isArray(board.dayReports) ? board.dayReports : [];
  if (calls.length === 0 && cash.length === 0 && reports.length === 0) return;
  for (const call of calls) {
    if (call?.id && call.managerId && !call.sample) await insertCall(sql, call);
  }
  for (const item of cash) {
    if (item?.id && item.shopId) await insertCash(sql, item);
  }
  for (const report of reports) {
    if (report?.shopId && report.date) await insertDayReport(sql, report, false);
  }
  await sql.query(
    `update board_state set data = $2, updated_at = now() where id = $1`,
    ["main", JSON.stringify({ ...board, calls: [], cashTransfers: [], dayReports: [] })],
  );
}

export const SHOP_NAMES: Record<string, string> = {
  fremont: "Fremont",
  campbell: "Campbell",
  "san-ramon": "San Ramon",
  "san-jose": "San Jose",
  "castro-valley": "Castro Valley",
};

/** Manager names and shops, read from the board, for emails and checks. */
export async function boardPeople(sql: Sql) {
  const rows = await sql.query<{ data: string }>("select data from board_state where id = $1", ["main"]);
  const raw = rows[0]?.data;
  const board = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
  const techs = (board.techs ?? []) as { id: string; name: string; kind: string; shopId: string }[];
  const shops = (board.shops ?? []) as { id: string; name: string }[];
  return {
    person: (id: string) => techs.find((tech) => tech.id === id) ?? null,
    shopName: (id: string) => shops.find((shop) => shop.id === id)?.name ?? SHOP_NAMES[id] ?? id,
  };
}

/** Tech reviews at this shop that Darin or Arun sent and the manager has not finished. */
export async function owedTechReviews(sql: Sql, shopId: string) {
  const rows = await sql.query<{ data: string }>("select data from board_state where id = $1", ["main"]);
  const raw = rows[0]?.data;
  const board = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
  const crew = new Set(
    ((board.techs ?? []) as { id: string; kind: string; shopId: string }[])
      .filter((tech) => tech.kind === "technician" && tech.shopId === shopId)
      .map((tech) => tech.id),
  );
  if (crew.size === 0) return 0;
  const weeks = await sql.query<{ tech_id: string; data: string }>("select tech_id, data from week_logs");
  return weeks.filter((row) => {
    if (!crew.has(row.tech_id)) return false;
    const week = (typeof row.data === "string" ? JSON.parse(row.data) : row.data) as { reviewStage?: string };
    return week.reviewStage === "manager";
  }).length;
}

/** Today in the shops' time zone: the weekday and that week's Monday. */
export function shopToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const weekday = get("weekday");
  const date = new Date(Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day"))));
  const back = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(weekday);
  date.setUTCDate(date.getUTCDate() - Math.max(0, back));
  return { weekday, wednesday: weekday === "Wed", weekStart: date.toISOString().slice(0, 10) };
}

/** Who this person still owes feedback this week (Monday on): Darin, Arun, or both. */
export async function feedbackLeftThisWeek(sql: Sql, personId: string, weekStart = shopToday().weekStart) {
  const rows = await sql.query<{ about: string }>(
    "select distinct about from feedback where author_id = $1 and week_start = $2",
    [personId, weekStart],
  );
  const sent = new Set(rows.map((row) => row.about));
  return (["arun", "darin"] as const).filter((who) => !sent.has(who));
}
