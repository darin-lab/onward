import { createServerFn } from "@tanstack/react-start";
import {
  DAY_PROMPTS,
  type CashTransfer,
  type DayFieldKey,
  type DayPromptKey,
  type DayReport,
  type PhoneAnswer,
  type PhoneCall,
} from "@/lib/board/model";

// Request and response bodies over ~4.5 MB never reach a Vercel function, so a
// call clip moves in pieces of at most 3,000,000 base64 characters (~2.25 MB).
// 30 minutes at 8 kHz is ~14.4 MB, about 7 pieces; 8 leaves a little room and
// keeps the email under Gmail's 25 MB limit.
const PART_CHARS = 3_000_000;
const MAX_PARTS = 8;
const MIN_NOTE = 13;

async function viewer() {
  const { requireViewer } = await import("@/lib/board/darin.server");
  return requireViewer();
}

async function sqlForRecords() {
  const { recordsSql } = await import("@/lib/board/records.server");
  return recordsSql();
}

/* ---------------- Call reflection ---------------- */

export type CallListItem = PhoneCall & { hasAudio: boolean };

export const listCalls = createServerFn({ method: "GET" }).handler(async (): Promise<CallListItem[]> => {
  const who = await viewer();
  if (who.role === "technician") return [];
  const sql = await sqlForRecords();
  const { callFromRow, CALL_COLUMNS } = await import("@/lib/board/records.server");
  await retryCallMail(sql).catch(() => undefined);
  await dropStalledUploads(sql).catch(() => undefined);
  type Row = import("@/lib/board/records.server").CallRow;
  const rows =
    who.role === "owner"
      ? await sql.query<Row>(
          `select ${CALL_COLUMNS} from call_reflections where ready order by created_at desc limit 40`,
        )
      : await sql.query<Row>(
          `select ${CALL_COLUMNS} from call_reflections
           where manager_id = $1 and answered_at is null and ready
           order by created_at`,
          [who.personId],
        );
  return rows.map((row) => callFromRow(row));
});

/** One piece of the clip. The first answer says how many pieces there are. */
export const getCallAudio = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { id?: unknown; part?: unknown };
    if (typeof data?.id !== "string") throw new Error("Which call?");
    const part = typeof data.part === "number" && Number.isInteger(data.part) ? data.part : 0;
    if (part < 0 || part >= MAX_PARTS) throw new Error("Which piece?");
    return { id: data.id, part };
  })
  .handler(async ({ data }) => {
    const who = await viewer();
    const sql = await sqlForRecords();
    const rows = await sql.query<{ manager_id: string }>(
      "select manager_id from call_reflections where id = $1",
      [data.id],
    );
    const row = rows[0];
    if (!row) return { mime: "", parts: 0, data: "" };
    if (who.role !== "owner" && who.personId !== row.manager_id) throw new Error("Not allowed");
    const { callAudioPart } = await import("@/lib/board/records.server");
    const piece = await callAudioPart(sql, data.id, data.part);
    return piece ?? { mime: "", parts: 0, data: "" };
  });

/**
 * Step 1 of 3: the call itself, hidden from the manager until finishCall.
 * Step 2 is addCallAudio once per piece; step 3 is finishCall.
 */
export const createCall = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as {
      managerId?: unknown;
      question?: unknown;
      audioName?: unknown;
      mime?: unknown;
      parts?: unknown;
    };
    const question = typeof data.question === "string" ? data.question.trim() : "";
    const mime = typeof data.mime === "string" ? data.mime : "";
    const parts = typeof data.parts === "number" && Number.isInteger(data.parts) ? data.parts : 0;
    if (typeof data.managerId !== "string" || !data.managerId) throw new Error("Pick a manager");
    if (!question) throw new Error("Add a question");
    if (!/^audio\/[\w.+-]+$/.test(mime) || parts < 1) throw new Error("Attach a clip");
    if (parts > MAX_PARTS) throw new Error("That clip is too large");
    return {
      managerId: data.managerId,
      question,
      mime,
      parts,
      audioName: typeof data.audioName === "string" ? data.audioName.slice(0, 120) : "call",
    };
  })
  .handler(async ({ data }) => {
    const who = await viewer();
    if (who.role !== "owner") throw new Error("Not allowed");
    const sql = await sqlForRecords();
    const { boardPeople } = await import("@/lib/board/records.server");
    const people = await boardPeople(sql);
    if (people.person(data.managerId)?.kind !== "manager") throw new Error("Pick a manager");
    const id = `call-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await sql.query(
      `insert into call_reflections (id, manager_id, data, audio, ready) values ($1, $2, $3, null, false)`,
      [
        id,
        data.managerId,
        JSON.stringify({
          question: data.question,
          audioName: data.audioName,
          createdAt: new Date().toISOString(),
          answers: [],
          mime: data.mime,
          parts: data.parts,
        }),
      ],
    );
    return { ok: true as const, id };
  });

export const addCallAudio = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { id?: unknown; part?: unknown; data?: unknown };
    const part = typeof data.part === "number" && Number.isInteger(data.part) ? data.part : -1;
    const piece = typeof data.data === "string" ? data.data : "";
    if (typeof data.id !== "string") throw new Error("Which call?");
    if (part < 0 || part >= MAX_PARTS) throw new Error("Which piece?");
    if (!piece || piece.length > PART_CHARS || !/^[A-Za-z0-9+/]*={0,2}$/.test(piece)) {
      throw new Error("That piece of the clip is not valid");
    }
    return { id: data.id, part, data: piece };
  })
  .handler(async ({ data }) => {
    const who = await viewer();
    if (who.role !== "owner") throw new Error("Not allowed");
    const sql = await sqlForRecords();
    const rows = await sql.query<{ ready: boolean }>("select ready from call_reflections where id = $1", [data.id]);
    if (!rows[0]) throw new Error("That call is gone");
    if (rows[0].ready) throw new Error("That call was already sent");
    await sql.query(
      `insert into call_audio_parts (call_id, part, data) values ($1, $2, $3)
       on conflict (call_id, part) do update set data = excluded.data`,
      [data.id, data.part, data.data],
    );
    return { ok: true as const };
  });

export const finishCall = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const id = (input as { id?: unknown })?.id;
    if (typeof id !== "string") throw new Error("Which call?");
    return { id };
  })
  .handler(async ({ data }) => {
    const who = await viewer();
    if (who.role !== "owner") throw new Error("Not allowed");
    const sql = await sqlForRecords();
    const rows = await sql.query<{ data: string }>("select data from call_reflections where id = $1", [data.id]);
    if (!rows[0]) throw new Error("That call is gone");
    const expected = (JSON.parse(rows[0].data) as { parts?: number }).parts ?? 0;
    const have = await sql.query<{ count: number }>(
      "select count(*)::int as count from call_audio_parts where call_id = $1 and part < $2",
      [data.id, expected],
    );
    if (Number(have[0]?.count ?? 0) !== expected) throw new Error("Part of the clip is missing");
    await sql.query("update call_reflections set ready = true where id = $1", [data.id]);
    return { ok: true as const };
  });

/** A send that stopped partway (closed tab, lost signal) is cleared after a day. */
async function dropStalledUploads(sql: Awaited<ReturnType<typeof sqlForRecords>>) {
  const rows = await sql.query<{ id: string }>(
    `select id from call_reflections where not ready and created_at < now() - interval '1 day'`,
  );
  for (const row of rows) {
    await sql.query("delete from call_audio_parts where call_id = $1", [row.id]);
    await sql.query("delete from call_reflections where id = $1 and not ready", [row.id]);
  }
}

export const answerCall = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { id?: unknown; text?: unknown };
    const text = typeof data.text === "string" ? data.text.trim() : "";
    if (typeof data.id !== "string") throw new Error("Which call?");
    if (!text) throw new Error("Write a reply");
    return { id: data.id, text };
  })
  .handler(async ({ data }) => {
    const who = await viewer();
    const sql = await sqlForRecords();
    const { CALL_COLUMNS } = await import("@/lib/board/records.server");
    const rows = await sql.query<import("@/lib/board/records.server").CallRow>(
      `select ${CALL_COLUMNS} from call_reflections where id = $1`,
      [data.id],
    );
    const row = rows[0];
    if (!row) throw new Error("That call is gone");
    if (row.manager_id !== who.personId) throw new Error("Not allowed");
    if (!row.answered_at) {
      const { boardPeople } = await import("@/lib/board/records.server");
      const people = await boardPeople(sql);
      const stored = JSON.parse(row.data) as { answers?: PhoneAnswer[] };
      const answer: PhoneAnswer = {
        personId: who.personId,
        name: who.name,
        shopName: people.shopName(who.shopId),
        text: data.text,
        at: new Date().toISOString(),
      };
      await sql.query(
        `update call_reflections set data = $2, answered_at = now() where id = $1 and answered_at is null`,
        [data.id, JSON.stringify({ ...stored, answers: [...(stored.answers ?? []), answer] })],
      );
    }
    const mailed = await mailOneCall(sql, data.id).catch(() => false);
    return { ok: true as const, mailed };
  });

async function mailOneCall(sql: Awaited<ReturnType<typeof sqlForRecords>>, id: string) {
  const { callFromRow, boardPeople, callAudioBytes, CALL_COLUMNS } = await import("@/lib/board/records.server");
  const rows = await sql.query<import("@/lib/board/records.server").CallRow>(
    `select ${CALL_COLUMNS} from call_reflections
     where id = $1 and answered_at is not null and mailed_at is null`,
    [id],
  );
  const row = rows[0];
  if (!row) return true;
  const call = callFromRow(row);
  const answer = call.answers.at(-1);
  const people = await boardPeople(sql);
  const manager = people.person(call.managerId);
  const audio = row.has_audio ? await callAudioBytes(sql, id) : null;
  const { sendCallMail } = await import("@/lib/board/mail-call.functions");
  const result = await sendCallMail({
    shopId: manager?.shopId ?? "",
    shopName: people.shopName(manager?.shopId ?? ""),
    managerName: manager?.name ?? answer?.name ?? "Manager",
    question: call.question,
    answer: answer?.text ?? "",
    audio: audio ?? undefined,
    audioName: call.audioName,
  });
  if (!result.ok) return false;
  // The clip is only kept until the email with it has gone out.
  await sql.query(`update call_reflections set mailed_at = now(), audio = null where id = $1`, [id]);
  await sql.query(`delete from call_audio_parts where call_id = $1`, [id]);
  return true;
}

async function retryCallMail(sql: Awaited<ReturnType<typeof sqlForRecords>>) {
  const rows = await sql.query<{ id: string }>(
    `select id from call_reflections where answered_at is not null and mailed_at is null order by answered_at limit 5`,
  );
  for (const row of rows) await mailOneCall(sql, row.id);
}

/* ---------------- Cash transfer ---------------- */

export const listCash = createServerFn({ method: "GET" }).handler(async (): Promise<CashTransfer[]> => {
  const who = await viewer();
  if (who.role === "technician") return [];
  const sql = await sqlForRecords();
  const rows =
    who.role === "owner"
      ? await sql.query<{ data: string }>(
          `select data from cash_transfers order by requested_at desc limit 60`,
        )
      : await sql.query<{ data: string }>(
          `select data from cash_transfers where shop_id = $1 order by requested_at desc limit 60`,
          [who.shopId],
        );
  return rows
    .map((row) => JSON.parse(row.data) as CashTransfer)
    .filter((item) => !item.deletedAt)
    .slice(0, 10);
});

function readAmount(value: unknown) {
  const amount = typeof value === "number" ? value : Number(String(value ?? "").replace(/[$,\s]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter an amount");
  return Math.round(amount * 100) / 100;
}

export const requestCash = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { shopId?: unknown; amount?: unknown };
    return { shopId: typeof data.shopId === "string" ? data.shopId : "", amount: readAmount(data.amount) };
  })
  .handler(async ({ data }) => {
    const who = await viewer();
    if (who.role === "technician") throw new Error("Not allowed");
    const shopId = who.role === "manager" ? who.shopId : data.shopId;
    const { SHOP_NAMES } = await import("@/lib/board/records.server");
    if (!SHOP_NAMES[shopId]) throw new Error("Pick a shop");
    const sql = await sqlForRecords();
    const item: CashTransfer = {
      id: `cash-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      shopId,
      managerId: who.personId,
      kind: "pickup",
      requested: data.amount,
      pickedUp: null,
      requestedAt: new Date().toISOString(),
      pickedUpAt: null,
    };
    const { insertCash } = await import("@/lib/board/records.server");
    await insertCash(sql, item);
    return { ok: true as const, item };
  });

async function loadCash(sql: Awaited<ReturnType<typeof sqlForRecords>>, id: string) {
  const rows = await sql.query<{ data: string }>("select data from cash_transfers where id = $1", [id]);
  if (!rows[0]) throw new Error("That entry is gone");
  return JSON.parse(rows[0].data) as CashTransfer;
}

export const recordPickup = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { id?: unknown; amount?: unknown };
    if (typeof data.id !== "string") throw new Error("Which entry?");
    return { id: data.id, amount: readAmount(data.amount) };
  })
  .handler(async ({ data }) => {
    const who = await viewer();
    if (who.role !== "owner") throw new Error("Not allowed");
    const sql = await sqlForRecords();
    const item = await loadCash(sql, data.id);
    const next: CashTransfer = {
      ...item,
      pickedUp: data.amount,
      pickedUpAt: item.pickedUpAt ?? new Date().toISOString(),
      revisedAt: new Date().toISOString(),
    };
    const { saveCash } = await import("@/lib/board/records.server");
    await saveCash(sql, next);
    return { ok: true as const, item: next };
  });

export const deleteCash = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const id = (input as { id?: unknown })?.id;
    if (typeof id !== "string") throw new Error("Which entry?");
    return { id };
  })
  .handler(async ({ data }) => {
    const who = await viewer();
    if (who.role !== "owner") throw new Error("Not allowed");
    const sql = await sqlForRecords();
    const item = await loadCash(sql, data.id);
    const { saveCash } = await import("@/lib/board/records.server");
    await saveCash(sql, { ...item, deletedAt: new Date().toISOString() });
    return { ok: true as const };
  });

/* ---------------- End of Day ---------------- */

async function allowedShop(shopId: string) {
  const who = await viewer();
  if (who.role === "technician") throw new Error("Not allowed");
  if (who.role === "manager" && who.shopId !== shopId) throw new Error("Not allowed");
  return who;
}

export const getDayReport = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { shopId?: unknown; date?: unknown };
    if (typeof data.shopId !== "string" || typeof data.date !== "string") throw new Error("Need a shop and a date");
    return { shopId: data.shopId, date: data.date };
  })
  .handler(async ({ data }): Promise<DayReport | null> => {
    await allowedShop(data.shopId);
    const sql = await sqlForRecords();
    const rows = await sql.query<{ data: string }>(
      "select data from day_reports where shop_id = $1 and day = $2",
      [data.shopId, data.date],
    );
    return rows[0] ? (JSON.parse(rows[0].data) as DayReport) : null;
  });

/** This week's submitted End of Day reports for a shop, before the given day. */
export const getWeekDayReports = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { shopId?: unknown; start?: unknown; before?: unknown };
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    if (typeof data.shopId !== "string" || typeof data.start !== "string" || typeof data.before !== "string") {
      throw new Error("Need a shop and dates");
    }
    if (!iso.test(data.start) || !iso.test(data.before)) throw new Error("Need dates");
    return { shopId: data.shopId, start: data.start, before: data.before };
  })
  .handler(async ({ data }): Promise<DayReport[]> => {
    await allowedShop(data.shopId);
    const sql = await sqlForRecords();
    const rows = await sql.query<{ data: string }>(
      "select data from day_reports where shop_id = $1 and day >= $2 and day < $3 order by day",
      [data.shopId, data.start, data.before],
    );
    return rows
      .map((row) => JSON.parse(row.data) as DayReport)
      .filter((report) => report.submitted !== false);
  });

type DayInput = {
  shopId: string;
  date: string;
  values: Partial<Record<DayFieldKey, string>>;
  notes: Partial<Record<DayFieldKey, string>>;
  answers: Partial<Record<DayPromptKey, string>>;
};

function textMap<K extends string>(value: unknown): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  if (!value || typeof value !== "object") return out;
  for (const [key, text] of Object.entries(value as Record<string, unknown>)) {
    if (typeof text === "string") out[key as K] = text.slice(0, 4000);
  }
  return out;
}

export const submitDayReport = createServerFn({ method: "POST" })
  .validator((input: unknown): DayInput => {
    const data = input as Partial<DayInput>;
    if (typeof data.shopId !== "string" || typeof data.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
      throw new Error("Need a shop and a date");
    }
    const answers = textMap<DayPromptKey>(data.answers);
    for (const prompt of DAY_PROMPTS) {
      if ((answers[prompt.key]?.trim().length ?? 0) < MIN_NOTE) throw new Error("Each answer needs 13 characters");
    }
    return {
      shopId: data.shopId,
      date: data.date,
      values: textMap<DayFieldKey>(data.values),
      notes: textMap<DayFieldKey>(data.notes),
      answers,
    };
  })
  .handler(async ({ data }) => {
    const { endOfDayOpen, END_OF_DAY_WAIT } = await import("@/lib/board/model");
    if (!endOfDayOpen(data.date)) throw new Error(END_OF_DAY_WAIT);
    const who = await allowedShop(data.shopId);
    const sql = await sqlForRecords();
    const { insertDayReport, boardPeople, owedTechReviews } = await import("@/lib/board/records.server");
    if (who.role === "manager" && (await owedTechReviews(sql, data.shopId)) > 0) {
      throw new Error("Finish the tech check-ins waiting on you first");
    }
    if (who.role === "manager") {
      const { shopToday, feedbackLeftThisWeek } = await import("@/lib/board/records.server");
      if (shopToday().wednesday && (await feedbackLeftThisWeek(sql, who.personId)).length > 0) {
        throw new Error("Send feedback for Arun and Darin first");
      }
    }
    const report: DayReport = { ...data, submitted: true };
    await insertDayReport(sql, report, true);
    const people = await boardPeople(sql);
    const { sendDayReportMail } = await import("@/lib/board/mail-report.functions");
    // Records this shop broke this week or today (never ones from the setup).
    let records: string[] = [];
    try {
      const { hofSql, readRecords, momentsFor } = await import("@/lib/board/hof.server");
      const { momentLine } = await import("@/lib/board/hof");
      const monday = new Date(`${data.date}T12:00:00Z`);
      monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
      const all = await readRecords(await hofSql());
      records = momentsFor(all, data.shopId, monday.toISOString().slice(0, 10), data.date, null).map((moment) =>
        momentLine(people.shopName(data.shopId), moment),
      );
    } catch {
      records = [];
    }
    let mailed = false;
    try {
      const result = await sendDayReportMail({ ...data, shopName: people.shopName(data.shopId), records });
      mailed = result.ok;
    } catch {
      mailed = false;
    }
    if (mailed) {
      await sql.query("update day_reports set mailed_at = now() where shop_id = $1 and day = $2", [
        data.shopId,
        data.date,
      ]);
    }
    return { ok: true as const, mailed };
  });

/* ---------------- Feedback for Darin and Arun ---------------- */

const FEEDBACK_ABOUT = {
  darin: { name: "Darin Dinis", first: "Darin" },
  arun: { name: "Arun", first: "Arun" },
} as const;

type FeedbackAbout = keyof typeof FEEDBACK_ABOUT;

/**
 * What this person still owes: managers send feedback for both Arun and Darin
 * every week, and on Wednesday it is due before End of Day.
 */
export const feedbackStatus = createServerFn({ method: "GET" }).handler(async () => {
  const who = await viewer();
  // Anyone opening the app (Darin and Arun too) gives the weekly email a chance to go:
  // on Wednesday once every manager is done, and after Wednesday if it never went out.
  await sendFeedbackDigest({ backup: false }).catch(() => undefined);
  if (who.role === "owner") return { left: [] as FeedbackAbout[], due: false };
  const sql = await sqlForRecords();
  const { shopToday, feedbackLeftThisWeek } = await import("@/lib/board/records.server");
  const left = await feedbackLeftThisWeek(sql, who.personId);
  return { left, due: who.role === "manager" && shopToday().wednesday && left.length > 0 };
});

export const submitFeedback = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const data = input as { about?: unknown; helped?: unknown; better?: unknown; need?: unknown };
    if (data.about !== "darin" && data.about !== "arun") throw new Error("Who is this for?");
    const text = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 4000) : "");
    const answers = { helped: text(data.helped), better: text(data.better), need: text(data.need) };
    if (Object.values(answers).some((answer) => answer.length < MIN_NOTE)) {
      throw new Error("Each answer needs 13 characters");
    }
    return { about: data.about as FeedbackAbout, ...answers };
  })
  .handler(async ({ data }) => {
    const who = await viewer();
    if (who.role === "owner") throw new Error("Not allowed");
    const sql = await sqlForRecords();
    const { shopToday } = await import("@/lib/board/records.server");
    const id = `fb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await sql.query(
      `insert into feedback (id, about, author_id, week_start, data) values ($1, $2, $3, $4, $5)`,
      [
        id,
        data.about,
        who.personId,
        shopToday().weekStart,
        JSON.stringify({ helped: data.helped, better: data.better, need: data.need }),
      ],
    );
    // Nothing is emailed one at a time: once the last manager's feedback is in,
    // everything goes to Darin and Arun in one email.
    await sendFeedbackDigest({ backup: false }).catch(() => undefined);
    return { ok: true as const };
  });

type FeedbackRow = { id: string; about: string; author_id: string; week_start: string; data: string; created_at: string };

/**
 * One email with every feedback not yet sent, to both Darin and Arun.
 * - Wednesday (shop time), backup false: once every manager has sent feedback
 *   for both Darin and Arun this week, right after the last one comes in or
 *   when the first person opens the app.
 * - backup true: the 9 PM Wednesday run sends whatever came in, naming any
 *   manager who didn't send theirs.
 * - Late: if a week's Wednesday has passed and its email never went out (the
 *   9 PM run is not reliable), the first person to open the app sends it then,
 *   with the "Still missing" line.
 * Feedback that arrives after that week's email went (a tech on Friday) waits for the next one.
 */
export async function sendFeedbackDigest({ backup }: { backup: boolean }) {
  const sql = await sqlForRecords();
  const { boardPeople, feedbackLeftThisWeek, shopToday } = await import("@/lib/board/records.server");
  const today = shopToday();
  const waiting = await sql.query<FeedbackRow>(
    "select id, about, author_id, week_start, data, created_at from feedback where mailed_at is null order by created_at",
  );
  if (waiting.length === 0) return { ok: true as const, sent: false };

  // Which week this email is for. On Wednesday: this week. Otherwise only a
  // week whose Wednesday has passed and whose email never went out.
  let weekStart = today.weekStart;
  let late = false;
  if (!today.wednesday) {
    const afterWednesday = ["Thu", "Fri", "Sat", "Sun"].includes(today.weekday);
    const passed = (week: string) => week < today.weekStart || (week === today.weekStart && afterWednesday);
    const weeks = [...new Set(waiting.map((row) => row.week_start))].filter(passed).sort();
    for (const week of weeks) {
      const went = await sql.query("select 1 from feedback where week_start = $1 and mailed_at is not null limit 1", [week]);
      if (went.length === 0) {
        weekStart = week;
        late = true;
        break;
      }
    }
    if (!late) return { ok: true as const, sent: false };
    backup = true;
  }
  const pending = waiting.filter((row) => row.week_start <= weekStart);
  if (pending.length === 0) return { ok: true as const, sent: false };

  const boardRows = await sql.query<{ data: string }>("select data from board_state where id = $1", ["main"]);
  const raw = boardRows[0]?.data;
  const board = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
  const managers = ((board.techs ?? []) as { id: string; name: string; kind: string; shopId: string }[]).filter(
    (person) => person.kind === "manager",
  );
  const missing: { name: string; shopId: string; left: FeedbackAbout[] }[] = [];
  for (const manager of managers) {
    const left = await feedbackLeftThisWeek(sql, manager.id, weekStart);
    if (left.length > 0) missing.push({ name: manager.name, shopId: manager.shopId, left });
  }
  if (!backup && missing.length > 0) return { ok: true as const, sent: false };

  // Claim these rows first so two sends at the same moment can't both mail them.
  const ids = pending.map((row) => row.id);
  const claimed = await sql.query<{ id: string }>(
    "update feedback set mailed_at = now() where id = any($1) and mailed_at is null returning id",
    [ids],
  );
  const mine = new Set(claimed.map((row) => row.id));
  const rows = pending.filter((row) => mine.has(row.id));
  if (rows.length === 0) return { ok: true as const, sent: false };

  const people = await boardPeople(sql);
  const items = rows.map((row) => {
    const author = people.person(row.author_id);
    const answers = JSON.parse(row.data) as { helped: string; better: string; need: string };
    return {
      about: row.about as FeedbackAbout,
      authorName: author?.name ?? row.author_id,
      authorRole: author?.kind === "manager" ? "Manager" : "Technician",
      shopName: people.shopName(author?.shopId ?? ""),
      at: row.created_at,
      ...answers,
    };
  });
  const { sendFeedbackDigestMail } = await import("@/lib/board/mail-feedback.functions");
  try {
    const result = await sendFeedbackDigestMail({
      weekStart,
      items,
      missing: missing.map((person) => ({
        name: person.name,
        shopName: people.shopName(person.shopId),
        left: person.left.map((who) => FEEDBACK_ABOUT[who].first),
      })),
    });
    if (!result.ok) throw new Error(result.reason);
  } catch (error) {
    // Put them back so the next try includes them.
    await sql.query("update feedback set mailed_at = null where id = any($1)", [[...mine]]);
    return { ok: false as const, sent: false, reason: error instanceof Error ? error.message : "mail failed" };
  }
  return { ok: true as const, sent: true, count: rows.length };
}
