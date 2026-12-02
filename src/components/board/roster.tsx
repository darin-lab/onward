import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import {
  END_OF_DAY_WAIT,
  endOfDayOpen,
  companyPoll,
  featuredWeek,
  formatHours,
  formatMoney,
  formatRecord,
  isOwnerViewer,
  peopleInLens,
  priorWeekISO,
  shopLights,
  shopRecord,
  unreadReview,
  weekRangeLabel,
  type Tech,
  type WeekLog,
} from "@/lib/board/model";
import { pinAssignments, randomPersonPin, setPersonPin } from "@/lib/board/pin.functions";
import { pullMonthSales } from "@/lib/board/dashboard.functions";
import { useBoard } from "@/lib/board/store";
import { CompanyPoll } from "@/components/board/poll";
import { ManagerSnapshot } from "@/components/board/tech-view";
import { BrickPhone, CallComposer, CallReview, pendingCalls } from "@/components/board/phone-call";
import { CashPanel, Bills } from "@/components/board/cash";
import { ReceiptDesk, ReceiptMark } from "@/components/board/receipts";
import { FeedbackPopup, type FeedbackFor } from "@/components/board/feedback";
import { Button, Card, fieldClass } from "@/components/board/ui";
import { cn } from "@/lib/cn";
import { trainingLeft } from "@/training/training.functions";

function streetOnly(address: string) {
  return address.split(",")[0]?.trim() || address;
}

export function Roster() {
  const techs = useBoard((state) => state.techs);
  const shops = useBoard((state) => state.shops);
  const storedWeeks = useBoard((state) => state.weeks);
  const lens = useBoard((state) => state.lens);
  const viewer = useBoard((state) => state.viewer);
  const prior = priorWeekISO();
  const weeks = storedWeeks;
  const visible = peopleInLens(techs, lens);
  const shop = shops.find((item) => item.id === lens);
  const manager = techs.find((person) => person.shopId === lens && person.kind === "manager");
  const looking = techs.find((person) => person.id === viewer);
  const month = useMonthSales();
  const monthCars = month?.cars ?? {};
  const monthSales = month?.sales ?? {};
  if (looking?.kind === "technician") {
    return <Navigate to="/t/$techId" params={{ techId: looking.id }} />;
  }

  const shopOrder = ["fremont", "campbell", "san-ramon", "san-jose", "castro-valley"];
  // Shops with sales this month rank 1-5 by sales; the rest keep the usual order after them.
  const salesRank = new Map(
    Object.entries(monthSales)
      .filter(([, total]) => total > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([shopId], index) => [shopId, index + 1]),
  );
  const ordered =
    lens === "owner"
      ? [...visible].sort(
          (a, b) =>
            (salesRank.get(a.shopId) ?? 99) - (salesRank.get(b.shopId) ?? 99) ||
            shopOrder.indexOf(a.shopId) - shopOrder.indexOf(b.shopId),
        )
      : visible;

  return (
    <div>
      {lens === "owner" ? null : (
        <p className="text-sm text-honey">Week of {weekRangeLabel(prior)}</p>
      )}
      {lens === "owner" ? (
        <>
          <h1 className="mt-2 text-4xl text-ink">Driven Onward</h1>
          <p className="mt-3 max-w-prose text-muted">
            Weekly feedback so you can see the progress and build on what is working.
          </p>
          <p className="mt-3 text-sm text-honey">Week of {weekRangeLabel(prior)}</p>
        </>
      ) : (
        <>
          <h1 className="mt-2 text-4xl text-ink">{shop?.name ?? "Shop"}</h1>
          {looking?.kind === "manager" && manager ? (
            <Link
              to="/t/$techId"
              params={{ techId: manager.id }}
              className="mt-4 block rounded-2xl bg-surface p-4 shadow-border"
            >
              <p className="text-sm text-muted">Your week</p>
              <p className="mt-1 text-2xl text-ink">{manager.name}</p>
              <p className="text-sm text-muted">{manager.role}</p>
              <SavedWeekLine techId={manager.id} />
            </Link>
          ) : manager ? (
            <p className="mt-3 text-muted">{manager.name}</p>
          ) : (
            <p className="mt-3 text-muted">No manager is named yet.</p>
          )}
          <EndOfDayButton shopId={lens} />
        </>
      )}
      <ul className="mt-8 grid gap-3 sm:grid-cols-2">
        {ordered.map((tech, index) => {
          const week = featuredWeek(weeks, tech.id);
          const home = shops.find((item) => item.id === tech.shopId);
          const crewRecord = shopRecord(techs, weeks, tech.shopId);
          const monthCount = monthCars[tech.shopId];
          const shopLine =
            monthCount == null ? crewRecord : { ...crewRecord, wins: monthCount };
          const standing = companyPoll(techs, weeks).find((row) => row.tech.id === tech.id);
          const billed = week?.billedHours;
          return (
            <li key={tech.id} className="rise" style={{ animationDelay: `${index * 50}ms` }}>
              <div className="relative flex h-full flex-col rounded-2xl bg-surface p-4 shadow-border">
                {tech.kind === "manager" && viewer === tech.id && unreadReview(weeks, tech.id) ? (
                  <span className="tag-flash pointer-events-none absolute -top-2.5 right-3 z-10 rounded-full px-2.5 py-0.5 font-display text-[11px] tracking-wide uppercase italic">
                    New check-in
                  </span>
                ) : null}
                <Link
                  to="/t/$techId"
                  params={{ techId: tech.id }}
                  className="block"
                >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                  {tech.kind === "manager" && salesRank.has(tech.shopId) ? (
                    <SalesRank rank={salesRank.get(tech.shopId) ?? 0} />
                  ) : null}
                  <div className="min-w-0">
                    <h2 className="text-2xl text-ink">
                      {tech.kind === "manager" ? home?.name : tech.name}
                      {tech.kind === "technician" ? (
                        <span className="ml-2 text-sm font-normal tabular-nums text-muted">
                          {formatRecord(
                            standing?.record ?? { wins: 0, losses: 0, draws: 0, played: 0 },
                          )}
                        </span>
                      ) : null}
                    </h2>
                    {tech.kind === "manager" && (viewer === "darin" || viewer === "arun") ? (
                      <ShopLights techs={techs} weeks={weeks} shopId={tech.shopId} />
                    ) : null}
                    <p className="text-sm text-muted">
                      {tech.kind === "manager" ? streetOnly(home?.address ?? "") : home?.name}
                    </p>
                  </div>
                  </div>
                  <div className="text-right">
                    <p className="font-display text-2xl leading-none font-semibold whitespace-nowrap tabular-nums">
                      {tech.kind === "manager"
                        ? formatRecord(shopLine)
                        : billed != null
                          ? formatHours(billed)
                          : "—"}
                    </p>
                    {tech.kind === "technician" ? (
                      <p className="mt-1 text-xs text-muted">billed</p>
                    ) : null}
                  </div>
                </div>
                {tech.kind === "manager" ? (
                  <div className="mt-4 text-center">
                    <MonthSales shopId={tech.shopId} />
                    <ManagerSnapshot tech={tech} weeks={weeks} />
                  </div>
                ) : null}
                </Link>
                {tech.kind === "technician" && week ? (
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                    <div>
                      <dt className="text-muted">Cars</dt>
                      <dd className="tabular-nums text-ink">
                        {week.cars == null ? "—" : formatHours(Math.round(week.cars))}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Recs / RO</dt>
                      <dd className="tabular-nums text-ink">
                        {week.recsPerVehicle == null ? "—" : formatMoney(week.recsPerVehicle)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Efficiency</dt>
                      <dd className="tabular-nums text-ink">
                        {week.efficiency == null ? "—" : `${formatHours(week.efficiency)}%`}
                      </dd>
                    </div>
                  </dl>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {visible.length === 0 ? (
        <p className="mt-8 text-muted">No one is on this list yet.</p>
      ) : null}

      <CompanyPoll weeks={weeks} />
    </div>
  );
}

const LIGHT_COLOR = { red: "#e10600", green: "#3DDC84", off: "#3a3a3a" } as const;
const LIGHT_WORD = {
  manager: { red: "Manager hasn't read their check-in yet", green: "Manager read their check-in", off: "No manager check-in submitted" },
  tech: { red: "Tech check-ins waiting on the manager", green: "Tech check-ins finished", off: "No tech check-ins submitted" },
} as const;

/** Only shown to Darin and Arun: where each shop stands on its reviews. */
function ShopLights({ techs, weeks, shopId }: { techs: Tech[]; weeks: WeekLog[]; shopId: string }) {
  const lights = shopLights(techs, weeks, shopId);
  const chip = (label: string, kind: "manager" | "tech") => (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-raised px-2 py-px text-[11px] text-ink"
      title={LIGHT_WORD[kind][lights[kind]]}
      aria-label={LIGHT_WORD[kind][lights[kind]]}
    >
      <span className="size-2 rounded-full" style={{ background: LIGHT_COLOR[lights[kind]] }} aria-hidden="true" />
      {label}
    </span>
  );
  return (
    <div className="mt-1 mb-0.5 flex gap-1.5">
      {chip("Mgr", "manager")}
      {chip("Tech", "tech")}
    </div>
  );
}

export function ToolsMenu() {
  const viewer = useBoard((state) => state.viewer);
  const techs = useBoard((state) => state.techs);
  const shops = useBoard((state) => state.shops);
  const calls = useBoard((state) => state.calls ?? []);
  const person = techs.find((tech) => tech.id === viewer);
  const owner = isOwnerViewer(viewer);
  const manager = person?.kind === "manager" ? person : null;
  const technician = person?.kind === "technician" ? person : null;
  const feedbackDue = useBoard((state) => state.feedbackDue) && Boolean(manager);
  const feedbackLeft = useBoard((state) => state.feedbackLeft);
  const [feedback, setFeedback] = useState<FeedbackFor | null>(null);
  const queue = manager ? pendingCalls(calls, manager.id) : [];
  const [open, setOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [emptyNote, setEmptyNote] = useState(false);
  const [panel, setPanel] = useState<"call" | "cash" | "pins" | "emails" | "habits" | "receipts" | "staff" | null>(null);
  const navigate = useNavigate();
  // Training count shows only inside the open menu: no badge, no pop-up.
  const [trainingCount, setTrainingCount] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void trainingLeft()
      .then((result) => {
        if (live) setTrainingCount(result ? result.left : null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [open]);
  if (!owner && !manager && !technician) return null;
  const items = technician
    ? ([
        ["training", "Training"],
        ["pins", "Pin editor"],
        ["fb-arun", "Feedback · Arun"],
        ["fb-darin", "Feedback · Darin"],
      ] as const)
    : owner
    ? ([
        ["call", "Call reflection"],
        ["cash", "Cash Transfer"],
        ["receipts", "Receipts"],
        ["training", "Training"],
        ["staff", "Staff"],
        ["pins", "Pin editor"],
        ["emails", "Emails"],
        ["habits", "Habits"],
      ] as const)
    : ([
        ["call", "Call reflection"],
        ["cash", "Cash Transfer"],
        ["receipts", "Receipts"],
        ["training", "Training"],
        ["pins", "Pin editor"],
        ["fb-arun", "Feedback · Arun"],
        ["fb-darin", "Feedback · Darin"],
      ] as const);
  const waiting = queue[0];

  return (
    <div className="relative text-left">
      <span className="relative inline-flex">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          className={cn(
            "inline-flex min-h-12 items-center gap-2 rounded-md bg-raised px-3 font-display text-sm tracking-wide text-ink uppercase italic shadow-border",
            open && "text-honey",
          )}
        >
          <Toolbox />
          Tools
        </button>
        {queue.length > 0 ? (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-honey px-1 text-[10px] font-semibold text-white">
            {queue.length}
          </span>
        ) : feedbackDue ? (
          <span className="absolute -top-1 -right-1 size-3 rounded-full bg-honey ring-2 ring-canvas" aria-label="Feedback due today" />
        ) : null}
      </span>
      {open ? (
        <div className="absolute right-0 z-30 mt-2 w-max max-w-[min(100vw-2.5rem,16rem)] rounded-md bg-surface p-1 shadow-border">
          {feedbackDue ? (
            <p className="px-2 pt-1 pb-0.5 text-right text-[11px] text-honey">
              {feedbackLeft.length > 1 ? "Feedback due today for both." : "One more feedback due today."}
            </p>
          ) : null}
          {items.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={cn(
                "flex items-center justify-end gap-2 rounded px-2 py-2 text-right font-display text-sm tracking-wide text-ink uppercase italic whitespace-nowrap",
                (panel === id || (id === "call" && queue.length > 0)) && "text-honey",
                feedbackDue &&
                  ((id === "fb-arun" && feedbackLeft.includes("arun")) ||
                    (id === "fb-darin" && feedbackLeft.includes("darin"))) &&
                  "bg-honey text-white",
              )}
              onClick={() => {
                setOpen(false);
                if (id === "fb-arun" || id === "fb-darin") {
                  setFeedback(id === "fb-arun" ? "arun" : "darin");
                  return;
                }
                if (id === "training") {
                  void navigate({ to: "/training" });
                  return;
                }
                if (id === "call" && manager) {
                  if (queue.length === 0) setEmptyNote(true);
                  else setReviewing(true);
                  return;
                }
                setPanel(id);
              }}
            >
              {id === "call" ? <BrickPhone /> : null}
              {id === "cash" ? <Bills /> : null}
              {id === "receipts" ? <ReceiptMark /> : null}
              {id === "training" ? <PlayMark /> : null}
              {id === "pins" || id === "emails" || id === "habits" || id === "staff" ? <span aria-hidden="true">•</span> : null}
              {label}
              {id === "training" && trainingCount != null && trainingCount > 0 ? (
                <span className="font-sans text-xs font-normal tracking-normal text-muted normal-case not-italic">
                  {trainingCount} left
                </span>
              ) : null}
              {id === "call" && queue.length > 0 ? (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-honey px-1 text-[10px] font-semibold text-white">
                  {queue.length}
                </span>
              ) : null}
            </button>
          ))}
          {technician ? null : (
          <a
            href="https://app.giaautomotive.ai/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-end gap-1.5 rounded px-2 py-2 text-ink"
            style={{ fontFamily: '"IBM Plex Sans", sans-serif', fontWeight: 500, fontSize: "15px" }}
          >
            Gia
            <span aria-hidden="true" className="text-xs text-muted">↗</span>
          </a>
          )}
          {technician ? null : (
          <a
            href="https://shoploaner.com/Authenticated/DefaultV3.aspx"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-end gap-1.5 rounded px-2 py-2 text-ink"
            style={{ fontFamily: '"IBM Plex Sans", sans-serif', fontWeight: 500, fontSize: "15px" }}
          >
            ShopLoaner
            <span aria-hidden="true" className="text-xs text-muted">↗</span>
          </a>
          )}
        </div>
      ) : null}
      {feedback && person ? (
        <FeedbackPopup about={feedback} fromName={person.name} onClose={() => setFeedback(null)} />
      ) : null}
      {panel ? (
        <ToolPopup
          title={items.find(([id]) => id === panel)?.[1] ?? "Tools"}
          onClose={() => setPanel(null)}
        >
          {panel === "call" && owner ? <CallComposer /> : null}
          {panel === "cash" ? (
            <CashPanel
              owner={owner}
              managerId={owner ? viewer : manager?.id ?? ""}
              shopId={manager?.shopId ?? shops[0]?.id ?? ""}
            />
          ) : null}
          {panel === "pins" ? (
            <Card>
              <PinList />
            </Card>
          ) : null}
          {panel === "emails" ? <EmailList /> : null}
          {panel === "habits" ? <CategoryEditor /> : null}
          {panel === "staff" && owner ? <StaffEditor /> : null}
          {panel === "receipts" ? <ReceiptDesk onDone={() => setPanel(null)} /> : null}
        </ToolPopup>
      ) : null}
      {reviewing && waiting && manager ? (
        <CallReview
          key={waiting.id}
          call={waiting}
          person={manager}
          shopName={shops.find((shop) => shop.id === manager.shopId)?.name ?? manager.shopId}
          index={1}
          total={queue.length}
          onDone={() => {
            if (queue.length <= 1) setReviewing(false);
          }}
        />
      ) : null}
      {emptyNote ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-xs rounded-md bg-surface px-6 py-5 text-center shadow-border">
            <p className="font-display text-lg tracking-wide text-ink uppercase italic">
              No call reflections today.
            </p>
            <button
              type="button"
              className="mt-4 font-display text-sm tracking-wide text-honey uppercase italic"
              onClick={() => setEmptyNote(false)}
            >
              Close
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ToolPopup({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-auto bg-black/70 p-4 pt-16">
      <div className="w-full max-w-lg rounded-md bg-canvas p-4 shadow-border">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="font-display text-lg tracking-wide text-ink uppercase italic">{title}</p>
          <button
            type="button"
            className="font-display text-sm tracking-wide text-honey uppercase italic"
            onClick={onClose}
          >
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PlayMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-5" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="14" rx="3" fill="none" stroke="#f4f4f4" strokeWidth="1.6" />
      <path d="M10 9.2v5.6l4.8-2.8z" fill="#e10600" />
    </svg>
  );
}

function Toolbox() {
  return (
    <svg viewBox="0 0 36 28" className="h-5 w-7" aria-hidden="true">
      <path d="M11 8 V6 a3 3 0 0 1 3-3 h8 a3 3 0 0 1 3 3 v2" fill="none" stroke="#f4f4f4" strokeWidth="1.6" />
      <rect x="1" y="8" width="34" height="17" rx="2" fill="#8a1c16" stroke="#f4f4f4" strokeWidth="1" />
      <rect x="14" y="12" width="8" height="5" rx="1" fill="#d7d7d7" />
      <rect x="1" y="14" width="34" height="3" fill="#5c100c" />
    </svg>
  );
}

type MonthNumbers = { month: string; sales: Record<string, number>; cars: Record<string, number> };

const MONTH_STORE = "onward-month-sales";
let monthNumbers: MonthNumbers | null = null;
let monthStarted = false;
let monthFresh = false;
const monthListeners = new Set<() => void>();

function thisMonth() {
  return format(new Date(), "yyyy-MM");
}

function keepMonth(next: MonthNumbers) {
  if (next.month !== thisMonth()) return;
  monthNumbers = next;
  try {
    window.localStorage.setItem(MONTH_STORE, JSON.stringify(next));
  } catch {
    // Storage can be off; the numbers still show.
  }
  for (const listener of monthListeners) listener();
}

/**
 * Month sales show at once: this device's last copy first, else the server's
 * last copy, then the dashboard's fresh numbers replace them when they land.
 */
function startMonthSales() {
  if (monthStarted) return;
  monthStarted = true;
  try {
    const saved = JSON.parse(window.localStorage.getItem(MONTH_STORE) ?? "null") as MonthNumbers | null;
    if (saved && saved.month === thisMonth() && saved.sales) monthNumbers = saved;
  } catch {
    // No saved copy.
  }
  if (!monthNumbers) {
    void pullMonthSales({ data: { cached: true } })
      .then((result) => {
        if (result.ok && !monthFresh) keepMonth({ month: result.start.slice(0, 7), sales: result.sales, cars: result.cars });
      })
      .catch(() => undefined);
  }
  void pullMonthSales({ data: { cached: false } })
    .then((result) => {
      if (!result.ok) return;
      monthFresh = true;
      keepMonth({ month: result.start.slice(0, 7), sales: result.sales, cars: result.cars });
    })
    .catch(() => undefined);
}

function useMonthSales() {
  startMonthSales();
  const [, bump] = useState(0);
  useEffect(() => {
    const listener = () => bump((n) => n + 1);
    monthListeners.add(listener);
    return () => {
      monthListeners.delete(listener);
    };
  }, []);
  return monthNumbers;
}

function MonthSales({ shopId }: { shopId: string }) {
  const total = useMonthSales()?.sales[shopId] ?? null;
  return (
    <p className="min-h-12 text-center text-sm text-ink">
      <span className="block text-muted">{format(new Date(), "MMMM")} Sales</span>
      <span className="mt-1 block font-display text-xl font-semibold tabular-nums">
        {total == null || total <= 0 ? "—" : formatMoney(total)}
      </span>
    </p>
  );
}

function SavedWeekLine({ techId }: { techId: string }) {
  const weeks = useBoard((state) => state.weeks);
  const week = featuredWeek(weeks, techId);
  if (!week) return null;
  const bits = [
    week.totalSales != null ? formatMoney(week.totalSales) : null,
    week.sellThrough != null ? `${formatHours(week.sellThrough)}% sell through` : null,
    week.averageRepairOrder != null ? `${formatMoney(week.averageRepairOrder)} ARO` : null,
    week.hoursPerRepairOrder != null ? `${formatHours(week.hoursPerRepairOrder)} hours per order` : null,
  ].filter(Boolean);
  return (
    <p className="mt-3 text-sm text-muted">
      Week of {weekRangeLabel(week.weekStart)}
      {bits.length > 0 ? ` · ${bits.join(" · ")}` : ""}
    </p>
  );
}

function PinList() {
  const techs = useBoard((state) => state.techs);
  const viewer = useBoard((state) => state.viewer);
  const owner = isOwnerViewer(viewer);
  const [pins, setPins] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const me = techs.find((person) => person.id === viewer);
  // Darin and Arun: everyone. A manager: themselves and their shop's technicians.
  // A technician: themselves. The server checks the same thing.
  const people = owner
    ? [
        { id: "darin", name: "Darin Dinis" },
        { id: "arun", name: "Arun" },
        ...techs.map((person) => ({ id: person.id, name: person.name })),
      ]
    : me
      ? [
          { id: me.id, name: me.name },
          ...(me.kind === "manager"
            ? techs
                .filter((person) => person.kind === "technician" && person.shopId === me.shopId)
                .map((person) => ({ id: person.id, name: person.name }))
            : []),
        ]
      : [];

  useEffect(() => {
    void pinAssignments()
      .then((rows) => {
        const next: Record<string, string> = {};
        for (const row of rows) next[row.personId] = row.pin;
        setPins(next);
      })
      .catch(() => setPins({}));
  }, []);

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">PINs</p>
      {people.map((person) => (
        <PinRow
          key={`${person.id}:${pins[person.id] ?? ""}`}
          personId={person.id}
          name={person.name}
          currentPin={pins[person.id] ?? ""}
          canType={owner}
          onSaved={(pin) => {
            setPins((current) => ({ ...current, [person.id]: pin }));
            setNote(`${person.name}'s PIN is ${pin}.`);
          }}
          onFailed={(reason) => setNote(reason)}
        />
      ))}
      {note ? <p className="text-sm text-muted">{note}</p> : null}
    </div>
  );
}

function EmailList() {
  const techs = useBoard((state) => state.techs);
  const shops = useBoard((state) => state.shops);
  const updateTech = useBoard((state) => state.updateTech);
  return (
    <Card>
      <h3 className="text-xl">Email</h3>
      <ul className="mt-4 space-y-3">
        {techs.map((person) => {
          const shop = shops.find((item) => item.id === person.shopId);
          return (
            <li key={person.id} className="flex items-center gap-3">
              <label className="min-w-0 flex-1 text-sm text-ink" htmlFor={`email-${person.id}`}>
                {person.name}
                <span className="block text-xs text-muted">{shop?.name}</span>
              </label>
              <input
                id={`email-${person.id}`}
                type="email"
                inputMode="email"
                autoComplete="off"
                value={person.email ?? ""}
                onChange={(event) => updateTech(person.id, { email: event.target.value.trim() })}
                placeholder="name@gmail.com"
                className="min-h-11 w-56 rounded-md bg-raised px-3 text-ink shadow-border"
              />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function PinRow({
  personId,
  name,
  currentPin,
  canType,
  onSaved,
  onFailed,
}: {
  personId: string;
  name: string;
  currentPin: string;
  /** Darin and Arun can type a PIN; everyone else only gets a random one. */
  canType: boolean;
  onSaved: (pin: string) => void;
  onFailed: (reason: string) => void;
}) {
  const [pin, setPin] = useState(currentPin);
  if (pin === "" && currentPin) setPin(currentPin);
  return (
    <form
      className="flex items-center gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void setPersonPin({ data: { personId, pin } }).then((result) => {
          if (!result.ok) {
            onFailed(result.reason);
            return;
          }
          onSaved(pin);
        });
      }}
    >
      <label className="min-w-0 flex-1 text-sm text-ink" htmlFor={`pin-${personId}`}>
        {name}
      </label>
      {canType ? (
        <>
          <input
            id={`pin-${personId}`}
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="4 digits"
            className="min-h-11 w-28 rounded-md bg-raised px-3 text-ink shadow-border"
          />
          <Button type="submit" tone="quiet" disabled={pin.length !== 4 || pin === currentPin}>
            Save
          </Button>
        </>
      ) : (
        <span id={`pin-${personId}`} className="w-16 text-right font-display text-lg tabular-nums text-ink">
          {currentPin || "••••"}
        </span>
      )}
      <Button
        tone="quiet"
        onClick={() => {
          if ((currentPin || !canType) && !window.confirm(`Give ${name} a new PIN? The old one stops working.`)) return;
          void randomPersonPin({ data: { personId } }).then((result) => {
            if (!result.ok) {
              onFailed(result.reason);
              return;
            }
            onSaved(result.pin);
          });
        }}
      >
        New PIN
      </Button>
    </form>
  );
}

function CategoryEditor() {
  const categories = useBoard((state) => state.categories);
  const lens = useBoard((state) => state.lens);
  const updateCategory = useBoard((state) => state.updateCategory);
  const groups =
    lens === "owner"
      ? [
          { title: "Habits for managers", kind: "manager" as const },
          { title: "Habits for technicians", kind: "technician" as const },
        ]
      : [{ title: "Habits for technicians", kind: "technician" as const }];

  return (
    <Card>
      <h3 className="text-xl">Habits you're tracking</h3>
      <p className="mt-2 text-sm text-muted">
        Rename them in your own words. Older weeks stay attached.
      </p>
      {groups.map((group) => (
        <div key={group.kind} className="mt-5">
          <h4 className="font-sans text-sm font-medium text-honey">{group.title}</h4>
          <ul className="mt-3 space-y-4">
            {categories
              .filter((category) => category.kind === group.kind)
              .map((category) => (
                <li key={category.id} className="space-y-2">
                  <label className="sr-only" htmlFor={`cat-${category.id}`}>
                    Habit
                  </label>
                  <input
                    id={`cat-${category.id}`}
                    value={category.name}
                    onChange={(event) =>
                      updateCategory(category.id, { name: event.target.value })
                    }
                    onBlur={() => {
                      if (!category.name.trim()) updateCategory(category.id, { name: "Habit" });
                    }}
                    className={fieldClass}
                  />
                  <label className="sr-only" htmlFor={`hint-${category.id}`}>
                    What this habit means
                  </label>
                  <input
                    id={`hint-${category.id}`}
                    value={category.hint}
                    onChange={(event) =>
                      updateCategory(category.id, { hint: event.target.value })
                    }
                    className={fieldClass}
                    placeholder="What this habit means"
                  />
                </li>
              ))}
          </ul>
        </div>
      ))}
    </Card>
  );
}

/** Grey until 5 PM (today opens then); earlier missed days can be opened any time. */
function EndOfDayButton({ shopId }: { shopId: string }) {
  // Darin and Arun can preview End of Day at any time.
  const owner = isOwnerViewer(useBoard((state) => state.viewer));
  const [clockOpen, setOpen] = useState(() => endOfDayOpen());
  const open = clockOpen || owner;
  const [hint, setHint] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setOpen(endOfDayOpen()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(false), 3000);
    return () => window.clearTimeout(timer);
  }, [hint]);
  const look =
    "mt-4 inline-flex min-h-11 items-center justify-center rounded-md px-5 font-display text-sm font-semibold tracking-wide uppercase italic";
  if (open) {
    return (
      <Link to="/day/$shopId" params={{ shopId }} className={cn(look, "bg-honey text-honey-fg")}>
        End of Day Report
      </Link>
    );
  }
  // Before 5 PM it stays grey for today, but still opens: a missed earlier day can be finished any time.
  return (
    <span className="relative inline-block">
      <Link
        to="/day/$shopId"
        params={{ shopId }}
        onMouseEnter={() => setHint(true)}
        onMouseLeave={() => setHint(false)}
        onFocus={() => setHint(true)}
        onBlur={() => setHint(false)}
        className={cn(look, "bg-zinc-700 text-zinc-300")}
      >
        End of Day Report
      </Link>
      {hint ? (
        <span
          role="status"
          className="absolute top-full left-0 z-20 mt-2 rounded-md bg-surface px-3 py-2 text-sm whitespace-nowrap text-ink shadow-border"
        >
          {END_OF_DAY_WAIT} Earlier days open now.
        </span>
      ) : null}
    </span>
  );
}

/** The shop's place in this month's sales: gold, silver and bronze for the top three. */
function SalesRank({ rank }: { rank: number }) {
  const metal = rank === 1 ? "metal-gold" : rank === 2 ? "metal-silver" : rank === 3 ? "metal-bronze" : "";
  return (
    <span
      aria-label={`Number ${rank} in sales this month`}
      className={cn(
        "shrink-0 pr-1 font-display text-[32px] leading-none font-semibold italic tabular-nums",
        metal ? cn("metal", metal) : "text-ink",
      )}
    >
      #{rank}
    </span>
  );
}

/** Darin and Arun add, rename, move and remove staff. Saves with the board. */
function StaffEditor() {
  const techs = useBoard((state) => state.techs);
  const shops = useBoard((state) => state.shops);
  const updateTech = useBoard((state) => state.updateTech);
  const addTech = useBoard((state) => state.addTech);
  const removeTech = useBoard((state) => state.removeTech);
  const [name, setName] = useState("");
  const [shopId, setShopId] = useState(shops[0]?.id ?? "");
  const [kind, setKind] = useState<Tech["kind"]>("technician");
  const [note, setNote] = useState("");
  const managerOf = (id: string) => techs.find((person) => person.kind === "manager" && person.shopId === id);

  return (
    <Card>
      <h3 className="text-xl">Staff</h3>
      <form
        className="mt-4 grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const clean = name.trim().replace(/\s+/g, " ");
          if (clean.length < 2) {
            setNote("Type their full name.");
            return;
          }
          if (kind === "manager" && managerOf(shopId)) {
            setNote(`${shops.find((shop) => shop.id === shopId)?.name} already has a manager. Change that person below instead.`);
            return;
          }
          if (techs.some((person) => person.name.toLowerCase() === clean.toLowerCase())) {
            setNote(`${clean} is already on the board.`);
            return;
          }
          addTech(clean, kind === "manager" ? "General Manager" : "Technician", shopId, kind);
          setNote(`Added ${clean}. Give them a PIN in Pin editor.`);
          setName("");
        }}
      >
        <label className="text-sm text-muted" htmlFor="staff-new-name">
          Add someone
        </label>
        <input
          id="staff-new-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Full name"
          autoComplete="off"
          className={fieldClass}
        />
        <div className="grid grid-cols-2 gap-2">
          <label className="sr-only" htmlFor="staff-new-shop">Shop</label>
          <select id="staff-new-shop" value={shopId} onChange={(event) => setShopId(event.target.value)} className={fieldClass}>
            {shops.map((shop) => (
              <option key={shop.id} value={shop.id}>{shop.name}</option>
            ))}
          </select>
          <label className="sr-only" htmlFor="staff-new-kind">Job</label>
          <select
            id="staff-new-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as Tech["kind"])}
            className={fieldClass}
          >
            <option value="technician">Technician</option>
            <option value="manager">General Manager</option>
          </select>
        </div>
        <Button type="submit">Add</Button>
        {note ? <p className="text-sm text-muted">{note}</p> : null}
      </form>
      {shops.map((shop) => {
        const crew = techs
          .filter((person) => person.shopId === shop.id)
          .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "manager" ? -1 : 1));
        return (
          <div key={shop.id} className="mt-6">
            <h4 className="font-sans text-sm font-medium text-honey">{shop.name}</h4>
            <ul className="mt-2 space-y-3">
              {crew.map((person) => (
                <li key={person.id} className="grid gap-2 rounded-md bg-raised p-3 shadow-border">
                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor={`staff-name-${person.id}`}>Name</label>
                    <input
                      id={`staff-name-${person.id}`}
                      value={person.name}
                      onChange={(event) => updateTech(person.id, { name: event.target.value })}
                      onBlur={(event) => {
                        const clean = event.target.value.trim().replace(/\s+/g, " ");
                        updateTech(person.id, { name: clean || person.name.trim() || "Name" });
                      }}
                      className={cn(fieldClass, "min-w-0 flex-1")}
                    />
                    <span className="shrink-0 text-xs text-muted">
                      {person.kind === "manager" ? "Manager" : "Tech"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor={`staff-role-${person.id}`}>Title</label>
                    <input
                      id={`staff-role-${person.id}`}
                      value={person.role}
                      onChange={(event) => updateTech(person.id, { role: event.target.value })}
                      className={cn(fieldClass, "min-w-0 flex-1")}
                    />
                    {person.kind === "technician" ? (
                      <>
                        <label className="sr-only" htmlFor={`staff-shop-${person.id}`}>Shop</label>
                        <select
                          id={`staff-shop-${person.id}`}
                          value={person.shopId}
                          onChange={(event) => updateTech(person.id, { shopId: event.target.value })}
                          className={cn(fieldClass, "w-36")}
                        >
                          {shops.map((item) => (
                            <option key={item.id} value={item.id}>{item.name}</option>
                          ))}
                        </select>
                      </>
                    ) : null}
                    <button
                      type="button"
                      className="min-h-11 shrink-0 px-2 text-sm text-honey"
                      onClick={() => {
                        if (!window.confirm(`Remove ${person.name} from the board? Their past check-ins are kept.`)) return;
                        removeTech(person.id);
                        setNote(`Removed ${person.name}.`);
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
              {crew.length === 0 ? <li className="text-sm text-muted">No one here yet.</li> : null}
            </ul>
          </div>
        );
      })}
    </Card>
  );
}
