import { addDays, format, parseISO, startOfWeek, subWeeks } from "date-fns";
import { isOwnerEmail } from "@/lib/board/owners";
import { MANAGER_LEVELS } from "@/lib/board/rubric";

export type PersonKind = "manager" | "technician";

export type Category = {
  id: string;
  name: string;
  hint: string;
  kind: PersonKind;
};

export type Shop = {
  id: string;
  name: string;
  address: string;
};

export type Tech = {
  id: string;
  name: string;
  role: string;
  email: string;
  kind: PersonKind;
  shopId: string;
};

export type WeekResult = "win" | "loss" | "draw";

export type Boomerang = {
  id: string;
  ro: string;
  note: string;
};

export type WeekLog = {
  techId: string;
  weekStart: string;
  hours: number;
  billedHours: number | null;
  cars: number | null;
  totalRecommendations: number | null;
  recsPerVehicle: number | null;
  totalSales: number | null;
  sellThrough: number | null;
  averageRepairOrder: number | null;
  hoursPerRepairOrder: number | null;
  salesPerBilledHour: number | null;
  grossProfit: number | null;
  efficiency: number | null;
  serviceHours: number | null;
  billedNote: string;
  carsNote: string;
  recsNote: string;
  efficiencyNote: string;
  result: WeekResult | null;
  boomerangs: Boomerang[] | null;
  scores: Record<string, number>;
  working: string;
  practice: string;
  submitted?: boolean;
  reviewStage?: "draft" | "manager" | "locked";
  darinReady?: boolean;
  arunReady?: boolean;
  updatedAt?: string;
  snapshotAt?: string;
  /** When the manager first opened their submitted weekly review. */
  managerSeenAt?: string;
  /**
   * For a week that spans two months: the portion of each raw number that
   * belongs to the first (earlier) month. The later month gets the rest.
   * Darin or Arun only; managers and technicians never see or set this.
   */
  monthSplit?: MonthSplit | null;
};

/** First-month portion of the four raw numbers on a two-month week. */
export type MonthSplit = {
  billedHours: number | null;
  serviceHours: number | null;
  cars: number | null;
  totalRecommendations: number | null;
};

export const DAY_FIELDS = [
  { key: "productivity", label: "Productivity" },
  { key: "efficiency", label: "Efficiency" },
  { key: "proficiency", label: "Proficiency" },
  { key: "elr", label: "ELR" },
  { key: "spbh", label: "SPBH" },
  { key: "hpro", label: "HPRO" },
  { key: "hoursPerDay", label: "Hours Per Day" },
  { key: "billedHours", label: "Billed Hours" },
  { key: "workHours", label: "Work Hours" },
  { key: "serviceHours", label: "Service Hours" },
  { key: "availableHours", label: "Available Hours" },
  { key: "laborSales", label: "Labor Sales" },
  { key: "totalSales", label: "Total Sales" },
  { key: "carCount", label: "Car Count" },
  { key: "creditCardPayments", label: "Credit Card Payments" },
  { key: "cashCheckPayments", label: "Cash/Check Payments" },
] as const;

export type DayFieldKey = (typeof DAY_FIELDS)[number]["key"];

export const DAY_PROMPTS = [
  { key: "helpClient", label: "How did you best help a client today?" },
  { key: "makeMoney", label: "What is something you did to make the shop money today?" },
  { key: "shopBetter", label: "How did you make the shop better today?" },
  { key: "didNotGoWell", label: "What is something that did not go well today?" },
  { key: "proud", label: "What are you most proud of from today?" },
] as const;

export type DayPromptKey = (typeof DAY_PROMPTS)[number]["key"];

export type DayReport = {
  shopId: string;
  date: string;
  values: Partial<Record<DayFieldKey, string>>;
  notes?: Partial<Record<DayFieldKey, string>>;
  answers?: Partial<Record<DayPromptKey, string>>;
  submitted?: boolean;
};

export type PhoneAnswer = {
  personId: string;
  name: string;
  shopName: string;
  text: string;
  at: string;
};

export type PhoneCall = {
  id: string;
  managerId: string;
  question: string;
  audio: string;
  audioName: string;
  createdAt: string;
  answers: PhoneAnswer[];
  sample?: boolean;
  /** Set by the server list; the clip itself is fetched only when played. */
  hasAudio?: boolean;
};

export type CashTransfer = {
  id: string;
  shopId: string;
  managerId: string;
  kind?: "pickup" | "dropoff";
  requested: number;
  pickedUp: number | null;
  requestedAt: string;
  pickedUpAt: string | null;
  revisedAt?: string | null;
  deletedAt?: string | null;
};

export const LEVELS = [
  { score: 1, word: "Starting" },
  { score: 2, word: "Practicing" },
  { score: 3, word: "Steady" },
  { score: 4, word: "Strong" },
  { score: 5, word: "Showing others" },
] as const;

export { seedCategories, seedShops, seedTechs, seedWeeks } from "@/lib/board/seed";

export function categoriesFor(categories: Category[], kind: PersonKind) {
  return categories.filter((category) => category.kind === kind);
}

export function peopleInLens(techs: Tech[], lens: string) {
  if (lens === "owner") return techs.filter((person) => person.kind === "manager");
  return techs.filter((person) => person.kind === "technician" && person.shopId === lens);
}

export function isOwnerViewer(viewer: string) {
  return viewer === "owner" || viewer === "darin" || viewer === "arun" || isOwnerEmail(viewer);
}

export function canReview(viewer: string, person: Tech, techs: Tech[]) {
  if (isOwnerViewer(viewer)) return true;
  if (person.kind === "manager") return false;
  const manager = techs.find(
    (item) => item.kind === "manager" && item.shopId === person.shopId,
  );
  return viewer === manager?.id;
}

export function canViewReview(viewer: string, person: Tech, techs: Tech[]) {
  if (isOwnerViewer(viewer) || viewer === person.id) return true;
  if (person.kind !== "technician") return false;
  const manager = techs.find(
    (item) => item.kind === "manager" && item.shopId === person.shopId,
  );
  return viewer === manager?.id;
}

export function hoursLabel(kind: PersonKind) {
  return kind === "manager" ? "Hours in the shop" : "Hours on the work";
}

export function mondayISO(date: Date) {
  return format(startOfWeek(date, { weekStartsOn: 1 }), "yyyy-MM-dd");
}

export function priorWeekISO(now = new Date()) {
  const day = now.getDay();
  if (day === 0 || day === 5 || day === 6) return mondayISO(now);
  return mondayISO(subWeeks(now, 1));
}

export function currentWeekISO(now = new Date()) {
  return mondayISO(now);
}

export function addWeekISO(weekStart: string, weeks = 1) {
  return format(addDays(parseISO(weekStart), 7 * weeks), "yyyy-MM-dd");
}

export function isWeekLocked(weekStart: string, now = new Date()) {
  const lock = addDays(parseISO(weekStart), 9);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const lockDay = new Date(lock.getFullYear(), lock.getMonth(), lock.getDate());
  return today >= lockDay;
}

export function weekRangeLabel(weekStart: string) {
  const start = parseISO(weekStart);
  const end = addDays(start, 3);
  if (start.getMonth() === end.getMonth()) {
    return `${format(start, "MMMM d")}–${format(end, "d")}`;
  }
  return `${format(start, "MMM d")} – ${format(end, "MMM d")}`;
}

export function shortWeekLabel(weekStart: string) {
  return format(parseISO(weekStart), "MMM d");
}

export type WeekRelation = "last" | "current" | "next" | "earlier";

export function weekRelation(weekStart: string, now = new Date()): WeekRelation {
  if (weekStart === priorWeekISO(now)) return "last";
  if (weekStart === currentWeekISO(now)) return "current";
  if (now.getDay() === 0 && weekStart === addWeekISO(mondayISO(now), 1)) return "next";
  return "earlier";
}

export function relationLabel(relation: WeekRelation) {
  if (relation === "last") return "Last week";
  if (relation === "current") return "This week, still open";
  if (relation === "next") return "This week";
  return "Earlier week";
}

/** The newest submitted weekly review this manager hasn't marked as read. */
export function unreadReview(weeks: WeekLog[], managerId: string) {
  return (
    weeks
      .filter(
        (week) =>
          week.techId === managerId &&
          week.submitted &&
          week.darinReady &&
          week.arunReady &&
          !week.managerSeenAt,
      )
      .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
      .at(-1) ?? null
  );
}

export type ShopLight = "red" | "green" | "off";

/**
 * Darin's two lights on a shop card.
 * Manager: red once the manager's weekly review is submitted and they haven't
 * opened it yet; green once they have.
 * Tech: red while any tech review Darin or Arun submitted is waiting on the
 * manager; green once every submitted one is finished.
 */
export function shopLights(techs: Tech[], weeks: WeekLog[], shopId: string) {
  const manager = techs.find((person) => person.kind === "manager" && person.shopId === shopId);
  const reviewed = weeks
    .filter((week) => week.techId === manager?.id && week.submitted && week.darinReady && week.arunReady)
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
    .at(-1);
  const managerLight: ShopLight = !reviewed ? "off" : reviewed.managerSeenAt ? "green" : "red";
  const crew = new Set(
    techs.filter((person) => person.kind === "technician" && person.shopId === shopId).map((person) => person.id),
  );
  const sent = weeks.filter(
    (week) => crew.has(week.techId) && (week.reviewStage === "manager" || week.reviewStage === "locked"),
  );
  const techLight: ShopLight =
    sent.length === 0 ? "off" : sent.some((week) => week.reviewStage === "manager") ? "red" : "green";
  return { manager: managerLight, tech: techLight };
}

export function techReviewStage(week?: WeekLog | null) {
  if (week?.reviewStage === "manager" || week?.reviewStage === "locked") return week.reviewStage;
  return "draft" as const;
}

let focusedReview: { techId: string; weekStart: string } | null = null;

export function focusReview(techId: string, weekStart: string) {
  focusedReview = { techId, weekStart };
}

export function takeFocusedReview(techId: string) {
  if (focusedReview?.techId !== techId) return null;
  const weekStart = focusedReview.weekStart;
  focusedReview = null;
  return weekStart;
}

export function weeksFor(weeks: WeekLog[], techId: string) {
  return weeks
    .filter((week) => week.techId === techId)
    .slice()
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

export function newestReviewWeekISO(now = new Date()) {
  if (now.getDay() === 0) return addWeekISO(mondayISO(now), 1);
  return currentWeekISO(now);
}

export function featuredWeek(weeks: WeekLog[], techId: string, now = new Date()) {
  const list = weeksFor(weeks, techId);
  const review = priorWeekISO(now);
  return list.find((week) => week.weekStart === review) ?? list.filter((week) => week.weekStart <= review).at(-1) ?? null;
}

export function nextWeekToLog(existing: string[], now = new Date()) {
  const current = newestReviewWeekISO(now);
  if (existing.length === 0) return priorWeekISO(now);
  const latest = [...existing].sort().at(-1);
  if (!latest) return priorWeekISO(now);
  const next = addWeekISO(latest, 1);
  if (next > current) return null;
  return next;
}

export function levelWord(score: number | undefined, kind: PersonKind = "technician") {
  if (score == null || Number.isNaN(score)) return "Not marked";
  const rounded = Math.min(5, Math.max(1, Math.round(score)));
  const levels = kind === "manager" ? MANAGER_LEVELS : LEVELS;
  return levels.find((level) => level.score === rounded)?.word ?? "Steady";
}

export function shiftWord(current: number | undefined, previous: number | undefined) {
  if (current == null) return "Not marked yet";
  if (previous == null) return "First mark";
  const delta = current - previous;
  if (delta >= 1) return "Moved forward";
  if (delta <= -1) return current >= 4 ? "Still strong" : "Room to practice";
  return "Holding";
}

export function formatMoney(amount: number) {
  if (!Number.isFinite(amount)) return "$0";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatHours(hours: number) {
  if (!Number.isFinite(hours)) return "0";
  const rounded = Math.round(hours * 100) / 100;
  return String(rounded);
}

export function clampHours(hours: number) {
  if (!Number.isFinite(hours)) return 0;
  return Math.min(80, Math.max(0, Math.round(hours * 100) / 100));
}

export function recentHoursAverage(list: WeekLog[], beforeWeek: string) {
  const prior = list.filter((week) => week.weekStart < beforeWeek).slice(-4);
  if (prior.length === 0) return null;
  const sum = prior.reduce((total, week) => total + week.hours, 0);
  return sum / prior.length;
}

export function hoursStory(hours: number, average: number | null) {
  if (average == null) {
    return "First week of hours on record. Later weeks will show your rhythm, not a target.";
  }
  const label = formatHours(Math.round(average * 10) / 10);
  const delta = hours - average;
  if (Math.abs(delta) < 2) {
    return `Close to your recent rhythm of about ${label} hours. A familiar pace.`;
  }
  if (delta > 0) {
    return `Fuller than your recent rhythm of about ${label} hours. Notice what that pace asked of you, and what still felt good.`;
  }
  return `Lighter than your recent rhythm of about ${label} hours. A lighter week can be recovery, learning, or a different mix of jobs.`;
}

export function weekShape(rows: { name: string; score: number }[]) {
  if (rows.length === 0) return "";
  const top = rows.reduce((best, row) => (row.score > best.score ? row : best));
  const low = rows.reduce((best, row) => (row.score < best.score ? row : best));
  if (top.score === low.score) return "";
  const leaders = rows.filter((row) => row.score === top.score);
  const lead =
    leaders.length === 1
      ? `${leaders[0]?.name ?? "One habit"} is leading`
      : "Several habits are leading";
  if (low.score >= 4) {
    return `${lead}. The rest of the week is right there with them.`;
  }
  return `${lead}. ${low.name} is the kindest place to put attention.`;
}

export function numberStory(values: number[], label: string) {
  if (values.length < 2) return "One week so far. Each new week lengthens this line.";
  const first = values[0] ?? 0;
  const last = values[values.length - 1] ?? 0;
  if (first === 0 && last === 0) return `${label} has stayed quiet across these weeks.`;
  if (last > first) return `${label} has climbed across these weeks.`;
  if (last < first) return `${label} has eased across these weeks. The shape is there to learn from.`;
  return `${label} has held steady across these weeks.`;
}

export function slugify(name: string) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return base || "tech";
}

export function uniqueTechId(techs: Tech[], name: string) {
  const base = slugify(name);
  const taken = new Set(techs.map((tech) => tech.id));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export function blankWeek(
  techId: string,
  weekStart: string,
  categoryIds: string[],
  previous: WeekLog | null,
): WeekLog {
  const scores: Record<string, number> = {};
  for (const id of categoryIds) {
    scores[id] = previous?.scores[id] ?? 3;
  }
  return {
    techId,
    weekStart,
    hours: previous?.hours ?? 0,
    billedHours: null,
    cars: null,
    totalRecommendations: null,
    recsPerVehicle: null,
    totalSales: null,
    sellThrough: null,
    averageRepairOrder: null,
    hoursPerRepairOrder: null,
    salesPerBilledHour: null,
    grossProfit: null,
    efficiency: null,
    serviceHours: null,
    billedNote: "",
    carsNote: "",
    recsNote: "",
    efficiencyNote: "",
    result: null,
    boomerangs: null,
    scores,
    working: "",
    practice: "",
    monthSplit: null,
  };
}

/** Does this review week cross a month boundary (Monday and Sunday in different months)? */
export function weekSpansTwoMonths(weekStart: string) {
  return firstMonthKey(weekStart) !== laterMonthKey(weekStart);
}

/** The earlier month a week touches: the month of its Monday. */
export function firstMonthKey(weekStart: string) {
  return weekStart.slice(0, 7);
}

/** The later month a week touches: the month of its Sunday. */
export function laterMonthKey(weekStart: string) {
  const sunday = new Date(`${weekStart}T12:00:00Z`);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  return sunday.toISOString().slice(0, 7);
}

/**
 * How much of one raw number falls in a given month for this week.
 * - A week inside one month gives its whole value to that month, nothing to others.
 * - A two-month week with a split gives the first month the entered portion and
 *   the later month the remainder.
 * - A two-month week with no split yet behaves like today: the whole value counts
 *   in the first month, so nothing changes until Darin or Arun enter the split.
 */
export function monthPortion(
  week: WeekLog,
  month: string,
  key: "billedHours" | "serviceHours" | "cars" | "totalRecommendations",
): number | null {
  const total = week[key];
  if (total == null) return null;
  const first = firstMonthKey(week.weekStart);
  if (!weekSpansTwoMonths(week.weekStart)) {
    return month === first ? total : null;
  }
  const later = laterMonthKey(week.weekStart);
  if (month !== first && month !== later) return null;
  const firstPart = week.monthSplit?.[key];
  if (firstPart == null) {
    // No split entered: keep the whole week in the first month, as before.
    return month === first ? total : null;
  }
  const bounded = Math.max(0, Math.min(firstPart, total));
  return month === first ? bounded : Math.round((total - bounded) * 100) / 100;
}

/** Every month a week contributes numbers to (one, or two when it's split across a boundary). */
export function weekMonths(week: WeekLog): string[] {
  return weekSpansTwoMonths(week.weekStart)
    ? [firstMonthKey(week.weekStart), laterMonthKey(week.weekStart)]
    : [firstMonthKey(week.weekStart)];
}

export type RecordLine = { wins: number; losses: number; draws: number; played: number };

export function emptyRecord(): RecordLine {
  return { wins: 0, losses: 0, draws: 0, played: 0 };
}

export function recordOf(weeks: WeekLog[]): RecordLine {
  const record = emptyRecord();
  for (const week of weeks) {
    if (week.cars != null) record.wins += Math.max(0, Math.round(week.cars));
    record.losses += week.boomerangs?.length ?? 0;
  }
  record.played = record.wins + record.losses;
  return record;
}

export function addRecords(records: RecordLine[]): RecordLine {
  return records.reduce((sum, record) => ({
    wins: sum.wins + record.wins,
    losses: sum.losses + record.losses,
    draws: sum.draws + record.draws,
    played: sum.played + record.played,
  }), emptyRecord());
}

export function formatRecord(record: RecordLine) {
  return `${record.wins}-${record.losses}`;
}

export function shopRecord(techs: Tech[], weeks: WeekLog[], shopId: string) {
  const crew = techs.filter((person) => person.shopId === shopId && person.kind === "technician");
  return addRecords(crew.map((person) => recordOf(weeksFor(weeks, person.id))));
}

export type PollRow = {
  tech: Tech;
  record: RecordLine;
  rank: number | null;
  billed: number | null;
};

export function reviewsReady(techs: Tech[], weeks: WeekLog[], weekStart: string) {
  const crew = techs.filter((person) => person.kind === "technician");
  if (crew.length === 0) return false;
  return crew.every((person) => {
    const week = weeks.find((item) => item.techId === person.id && item.weekStart === weekStart);
    return week != null && week.billedHours != null && week.cars != null && week.recsPerVehicle != null;
  });
}

/**
 * Where a technician stands this week on each number, among the technicians
 * whose number is already in. Updates as each review comes in instead of
 * waiting for the whole crew.
 */
export function peerRanks(techs: Tech[], weeks: WeekLog[], weekStart: string, techId: string) {
  const crew = techs.filter((person) => person.kind === "technician");
  type Key = "billedHours" | "cars" | "recsPerVehicle" | "efficiency";
  const value = (id: string, key: Key) =>
    weeks.find((item) => item.techId === id && item.weekStart === weekStart)?.[key] ?? null;
  const place = (key: Key) => {
    if (value(techId, key) == null) return { rank: undefined, total: 0 };
    const entered = crew.filter((person) => value(person.id, key) != null);
    const ordered = [...entered].sort(
      (a, b) => (value(b.id, key) ?? 0) - (value(a.id, key) ?? 0) || a.name.localeCompare(b.name),
    );
    return { rank: ordered.findIndex((person) => person.id === techId) + 1, total: entered.length };
  };
  const billed = place("billedHours");
  const cars = place("cars");
  const recs = place("recsPerVehicle");
  const efficiency = place("efficiency");
  return {
    total: crew.length,
    billedHours: billed.rank,
    billedTotal: billed.total,
    cars: cars.rank,
    carsTotal: cars.total,
    recsPerVehicle: recs.rank,
    recsTotal: recs.total,
    efficiency: efficiency.rank,
    efficiencyTotal: efficiency.total,
  };
}

export function managerRanks(techs: Tech[], weeks: WeekLog[], weekStart: string, techId: string) {
  const crew = techs.filter((person) => person.kind === "manager");
  const value = (
    id: string,
    key:
      | "totalSales"
      | "sellThrough"
      | "averageRepairOrder"
      | "hoursPerRepairOrder"
      | "recsPerVehicle"
      | "salesPerBilledHour"
      | "grossProfit",
  ) => weeks.find((item) => item.techId === id && item.weekStart === weekStart)?.[key] ?? null;
  const place = (
    key:
      | "totalSales"
      | "sellThrough"
      | "averageRepairOrder"
      | "hoursPerRepairOrder"
      | "recsPerVehicle"
      | "salesPerBilledHour"
      | "grossProfit",
  ) => {
    if (crew.length === 0 || crew.some((person) => value(person.id, key) == null)) return undefined;
    const ordered = [...crew].sort(
      (a, b) => (value(b.id, key) ?? 0) - (value(a.id, key) ?? 0) || a.name.localeCompare(b.name),
    );
    return ordered.findIndex((person) => person.id === techId) + 1;
  };
  return {
    total: crew.length,
    totalSales: place("totalSales"),
    sellThrough: place("sellThrough"),
    averageRepairOrder: place("averageRepairOrder"),
    hoursPerRepairOrder: place("hoursPerRepairOrder"),
    recsPerVehicle: place("recsPerVehicle"),
    salesPerBilledHour: place("salesPerBilledHour"),
    grossProfit: place("grossProfit"),
  };
}

export function monthKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

/**
 * The month the leaderboards show: the newest month that has a technician's
 * numbers in it. A review week counts toward the month it starts in, so early
 * in a month the board keeps showing last month until this month's numbers
 * arrive, instead of going blank.
 */
export function leaderboardMonth(techs: Tech[], weeks: WeekLog[], now = new Date()) {
  const crew = new Set(techs.filter((person) => person.kind === "technician").map((person) => person.id));
  const current = monthKey(now);
  const months = new Set<string>();
  for (const week of weeks) {
    if (!crew.has(week.techId)) continue;
    for (const month of weekMonths(week)) {
      if (month > current) continue;
      const billed = monthPortion(week, month, "billedHours") ?? 0;
      const recs = monthPortion(week, month, "totalRecommendations");
      const recsFlat =
        !weekSpansTwoMonths(week.weekStart) && week.recsPerVehicle != null && month === firstMonthKey(week.weekStart);
      if (billed > 0 || (recs != null && recs > 0) || recsFlat) months.add(month);
    }
  }
  return [...months].sort().at(-1) ?? current;
}

export function monthName(month: string) {
  const [year, number] = month.split("-").map(Number);
  return new Date(year ?? 2026, (number ?? 1) - 1, 1).toLocaleDateString("en-US", { month: "long" });
}

/** Every review week for this tech that contributes numbers to the month (a split week touches two). */
export function monthWeeks(weeks: WeekLog[], techId: string, month = monthKey()) {
  return weeksFor(weeks, techId).filter((week) => weekMonths(week).includes(month));
}

export function monthBilledHours(weeks: WeekLog[], techId: string, month = monthKey()) {
  const parts = monthWeeks(weeks, techId, month)
    .map((week) => monthPortion(week, month, "billedHours"))
    .filter((value): value is number => value != null);
  if (parts.length === 0) return null;
  const sum = parts.reduce((total, value) => total + value, 0);
  return Math.round(sum * 100) / 100;
}

export function monthRecsPerVehicle(weeks: WeekLog[], techId: string, month = monthKey()) {
  const touching = monthWeeks(weeks, techId, month).filter(
    (week) => week.recsPerVehicle != null || week.totalRecommendations != null,
  );
  if (touching.length === 0) return null;
  let dollars = 0;
  let cars = 0;
  for (const week of touching) {
    const car = monthPortion(week, month, "cars") ?? 0;
    const rec = monthPortion(week, month, "totalRecommendations");
    // A week with cars: recommendations per vehicle × its cars, or the recs total straight.
    dollars += rec != null ? rec : (week.recsPerVehicle ?? 0) * car;
    cars += car;
  }
  if (cars > 0) return Math.round((dollars / cars) * 100) / 100;
  const average = touching.reduce((total, week) => total + (week.recsPerVehicle ?? 0), 0) / touching.length;
  return Math.round(average * 100) / 100;
}

/**
 * Hours per repair order for the month: all billed hours ÷ all repair orders.
 * Each week's repair orders are its billed hours ÷ its BH/RO; on a split week the
 * orders are prorated to the month by that month's share of the billed hours.
 */
export function monthHoursPerRo(weeks: WeekLog[], techId: string, month = monthKey()) {
  const touching = monthWeeks(weeks, techId, month).filter(
    (week) => week.billedHours != null && (week.hoursPerRepairOrder ?? 0) > 0,
  );
  let hours = 0;
  let orders = 0;
  for (const week of touching) {
    const billed = monthPortion(week, month, "billedHours");
    if (billed == null) continue;
    hours += billed;
    orders += billed / (week.hoursPerRepairOrder ?? 1);
  }
  if (orders <= 0) return null;
  return Math.round((hours / orders) * 100) / 100;
}

/**
 * Efficiency for the month so far: all billed hours ÷ all service hours across
 * the month's reviews (a split week is prorated to the month). A percent, one decimal.
 */
export function monthEfficiency(weeks: WeekLog[], techId: string, month = monthKey()) {
  let billed = 0;
  let service = 0;
  for (const week of monthWeeks(weeks, techId, month)) {
    const hours = monthPortion(week, month, "billedHours");
    const serviceHours = monthPortion(week, month, "serviceHours");
    if (hours == null || serviceHours == null || serviceHours <= 0) continue;
    billed += hours;
    service += serviceHours;
  }
  if (service <= 0) return null;
  return Math.round((billed / service) * 1000) / 10;
}

export function companyPoll(techs: Tech[], weeks: WeekLog[]): PollRow[] {
  const month = leaderboardMonth(techs, weeks);
  const rows: PollRow[] = techs
    .filter((person) => person.kind === "technician")
    .map((tech) => {
      return {
        tech,
        record: recordOf(weeksFor(weeks, tech.id)),
        rank: null,
        billed: monthBilledHours(weeks, tech.id, month),
      };
    });
  const ranked = rows
    .filter((row) => row.billed != null)
    .sort((a, b) => (b.billed ?? 0) - (a.billed ?? 0) || a.tech.name.localeCompare(b.tech.name));
  ranked.forEach((row, index) => {
    row.rank = index + 1;
  });
  const waiting = rows
    .filter((row) => row.billed == null)
    .sort((a, b) => a.tech.name.localeCompare(b.tech.name));
  return [...ranked, ...waiting];
}

export function resultStory(result: WeekResult | null) {
  if (result === "win") return "This week counted. Keep the part that made it so available next week.";
  if (result === "draw") return "A steady week. Holding is a kind of progress. One small nudge is enough.";
  if (result === "loss") {
    return "A week to practice. It stays on the record so the pattern is visible. It is not a warning, and nobody is on notice.";
  }
  return "The manager hasn't marked this week yet.";
}

/** End of Day opens at 5 PM shop time, so nobody snapshots the morning's numbers. */
export const END_OF_DAY_HOUR = 17;
export const END_OF_DAY_WAIT = "End of Day opens at 5 PM.";

/** Today's date and hour in shop time (Pacific). */
export function shopClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/** A report for an earlier day is always open; today's opens at 5 PM; a later day never is. */
export function endOfDayOpen(date?: string, now = new Date()) {
  const clock = shopClock(now);
  const day = date ?? clock.day;
  if (day < clock.day) return true;
  if (day > clock.day) return false;
  return clock.hour >= END_OF_DAY_HOUR;
}
