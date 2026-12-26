import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CalendarDays, ChevronLeft, ChevronRight, List, Loader2, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DailyFix, DailySettle, SlateSettle } from "@/components/site/settle-controls";
import { SwipeRow } from "@/components/site/swipe-row";
import { PageLoader } from "@/components/ui/page-loader";
import { getComboPickHistory } from "@/lib/combo-pick.functions";
import { money, RESULT, type Slate, type SlateDay, type SlatePick } from "@/lib/pick-format";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { staffFetch } from "@/lib/staff-fetch";
import { useSwipeDown } from "@/lib/use-swipe-down";
import { getSupportPickHistory } from "@/lib/support-pick.functions";
import { clockWAT, dayOfDate, todayWAT } from "@/lib/wat-time";

type Model = "daily" | "support" | "combo";
type Row = {
  key: string;
  model: Model;
  date: string;
  match: string;
  league: string;
  pick: string;
  odds: number;
  status: string;
  profit: number | null;
  confidence: number | null;
  kickoff: string | null;
  legs: SlatePick[];
  haystack: string;
  /** What settling needs: the Daily pick, or the Support/Combo slip */
  dailyPick: Pick | null;
  day: SlateDay | null;
  /** Why the model chose it */
  reason: string | null;
};
type History = { slates: Slate[]; picks: SlatePick[] };

const MODEL_NAME: Record<Model, string> = { daily: "Daily", support: "Support", combo: "Combo" };
const MODEL_LONG: Record<Model, string> = {
  daily: "Daily Pick",
  support: "Support Pick",
  combo: "Combo Pick",
};
const MODELS: Model[] = ["daily", "support", "combo"];
const PAGE = 40;

const settle = <T,>(work: Promise<T>, fallback: T) => work.catch(() => fallback);

export const Route = createFileRoute("/dashboard/picks")({
  loader: async () => {
    const [board, support, combo] = await Promise.all([
      getBoard(),
      settle(getSupportPickHistory(), { slates: [], picks: [] }),
      settle(getComboPickHistory(), { slates: [], picks: [] }),
    ]);
    const daily: Pick[] =
      "history" in board ? [...board.history, ...(board.today ? [board.today] : [])] : [];
    return { rows: buildRows(daily, support as History, combo as History) };
  },
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: PicksPage,
});

/** "70% fair probability | 6 bookmakers" → 70 */
function confidenceOf(leg: SlatePick) {
  if (typeof leg.confidence === "number") return leg.confidence;
  const found = Number(leg.reason?.match(/(\d+(?:\.\d+)?)% fair probability/)?.[1]);
  return Number.isFinite(found) ? found : null;
}

/** "70% fair probability · 6 bookmakers · −6.8% EV" for Support; confidence, bookmakers and edge for Combo */
function reasonOf(leg: SlatePick) {
  if (leg.reason)
    return leg.reason
      .split("|")
      .map((part) => part.trim())
      .join(" · ");
  const parts = [
    typeof leg.confidence === "number" ? `${Math.round(leg.confidence)}% confidence` : null,
    typeof leg.bookmaker_count === "number" ? `${leg.bookmaker_count} bookmakers agree` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Every pick from the three models as one list, newest first. */
function buildRows(daily: Pick[], support: History, combo: History): Row[] {
  const seen = new Set<string>();
  const rows: Row[] = [];
  for (const p of daily) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    rows.push({
      key: `daily-${p.id}`,
      model: "daily",
      date: p.pick_date,
      match: `${p.away_team} @ ${p.home_team}`,
      league: p.sport_title,
      pick: `${p.selection} ${p.line}`,
      odds: Number(p.odds),
      status: p.status,
      profit: p.profit,
      confidence: p.confidence,
      kickoff: p.commence_time,
      legs: [],
      haystack: `${p.home_team} ${p.away_team} ${p.sport_title}`.toLowerCase(),
      dailyPick: p,
      day: null,
      reason: p.reasoning || null,
    });
  }
  const slates = (model: Model, history: History) => {
    for (const slate of history.slates) {
      const legs = history.picks
        .filter((leg) => leg.slate_id === slate.id)
        .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
      const one = legs.length === 1 ? legs[0] : null;
      const leagues = [...new Set(legs.map((leg) => leg.league))];
      rows.push({
        key: `${model}-${slate.id}`,
        model,
        date: slate.slate_date,
        // A day the search found nothing is saved as an empty slip, so it isn't searched again
        match: one
          ? `${one.home_team} v ${one.away_team}`
          : legs.length
            ? `${legs.length} legs`
            : "Nothing found",
        league: one
          ? one.league
          : leagues.slice(0, 2).join(" · ") + (leagues.length > 2 ? " …" : ""),
        pick: one
          ? one.selection
          : legs.length > 1
            ? `${legs[0].selection} +${legs.length - 1} more`
            : "",
        odds: Number(slate.total_odds),
        status: slate.status,
        profit: slate.profit ?? null,
        confidence: one ? confidenceOf(one) : null,
        kickoff: legs[0]?.kickoff ?? null,
        legs,
        haystack: legs
          .map((leg) => `${leg.home_team} ${leg.away_team} ${leg.league}`)
          .join(" ")
          .toLowerCase(),
        dailyPick: null,
        day: { slate, picks: legs },
        reason: one ? reasonOf(one) : null,
      });
    }
  };
  slates("support", support);
  slates("combo", combo);
  const order = { daily: 0, support: 1, combo: 2 };
  return rows.sort((a, b) => b.date.localeCompare(a.date) || order[a.model] - order[b.model]);
}

const RESULTS = [
  { id: "all", label: "All", tone: "" },
  { id: "pending", label: "Waiting", tone: "warn" },
  { id: "won", label: "Won", tone: "good" },
  { id: "lost", label: "Lost", tone: "bad" },
  { id: "push", label: "Push", tone: "mute" },
] as const;
type ResultFilter = (typeof RESULTS)[number]["id"];

const isPush = (status: string) => status === "push" || status === "void";
type View = "list" | "calendar";
const VIEW_KEY = "pp-admin:picks-view";
const matchesResult = (row: Row, filter: ResultFilter) =>
  filter === "all" || (filter === "push" ? isPush(row.status) : row.status === filter);
const resultOf = (status: string) =>
  isPush(status) ? { label: "Push", tone: "mute" } : (RESULT[status] ?? RESULT.pending);

function PicksPage() {
  const { rows } = Route.useLoaderData();
  const { me } = Route.useRouteContext();
  const [query, setQuery] = useState("");
  const [model, setModel] = useState<Model | "all">("daily");
  const [result, setResult] = useState<ResultFilter>("all");
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // List or calendar, kept for the next visit
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "calendar";
    } catch {
      return "calendar";
    }
  });
  function chooseView(next: View) {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Private browsing: it just won't be remembered
    }
  }

  // The sheet glides down before it goes (straight away if motion is reduced)
  function closeSheet() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setSheet(false);
      return;
    }
    setLeaving(true);
    setTimeout(() => {
      setSheet(false);
      setLeaving(false);
    }, 220);
  }
  const swipe = useSwipeDown(closeSheet);
  const router = useRouter();
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);

  // A short note says what was saved, then fades after 10 seconds
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function saved(text: string) {
    setNotice({ text, id: Date.now() });
    closeSheet();
    await router.invalidate();
  }

  const words = query.trim().toLowerCase();
  const found = useMemo(
    () => rows.filter((row) => !words || row.haystack.includes(words)),
    [rows, words],
  );
  const shown = useMemo(
    () =>
      found.filter((row) => (model === "all" || row.model === model) && matchesResult(row, result)),
    [found, model, result],
  );
  useEffect(() => setLimit(PAGE), [words, model, result]);

  const active = shown.find((row) => row.key === selected) ?? shown[0] ?? null;
  const visible = shown.slice(0, limit);
  // In the calendar, the side panel and the sheet switch between the models that played that day
  const sheetDay = active
    ? shown
        .filter((row) => row.date === active.date)
        .sort((a, b) => MODELS.indexOf(a.model) - MODELS.indexOf(b.model))
    : [];
  function open(row: Row) {
    setSelected(row.key);
    if (window.matchMedia("(max-width: 1023px)").matches) setSheet(true);
  }

  // The sheet closes with Escape, and when the screen grows to desktop width
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeSheet();
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => wide.matches && closeSheet();
    window.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [sheet]);

  return (
    <div className="pk">
      <header className="pk-head">
        <div className="pk-title">
          <h1>Picks</h1>
          <p>Every pick from all three models.</p>
        </div>
        <label className="pk-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            placeholder="Find a team or league"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Find a team or league"
            spellCheck={false}
            autoComplete="off"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </label>
      </header>

      <Totals rows={rows} />

      {notice && (
        <p key={notice.id} className="td-saved" role="status">
          {notice.text}
        </p>
      )}

      <div className="pk-filters">
        <div className="pk-tabs" role="group" aria-label="Model">
          {(["all", ...MODELS] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={model === id}
              className={model === id ? "on" : undefined}
              onClick={() => setModel(id)}
            >
              {id === "all" ? "All" : MODEL_NAME[id]}
              <span>
                {id === "all" ? found.length : found.filter((r) => r.model === id).length}
              </span>
            </button>
          ))}
        </div>
        <div className="pk-filters-end">
          <div className="pk-pills" role="group" aria-label="Result">
            {RESULTS.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={result === r.id}
                className={result === r.id ? "on" : undefined}
                onClick={() => setResult(r.id)}
              >
                {r.tone && <i className={`pk-dot ${r.tone}`} />}
                {r.label}
              </button>
            ))}
          </div>
          <div className="pk-tabs pk-view" role="group" aria-label="Show as">
            {(
              [
                ["calendar", CalendarDays, "Calendar"],
                ["list", List, "List"],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                aria-label={label}
                data-tip={label}
                className={view === id ? "on" : undefined}
                onClick={() => chooseView(id)}
              >
                <Icon size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="pk-body">
        <div className="pk-main">
          {shown.length === 0 ? (
            <p className="pk-empty">No picks match. Try another name or filter.</p>
          ) : view === "calendar" ? (
            <PickCalendar
              rows={shown}
              model={model}
              activeDate={active?.date ?? null}
              onOpen={open}
            />
          ) : (
            <>
              {/* The table scrolls inside its own box, sideways too, so full names always show */}
              <div className="pk-scroll">
                <table className="pk-table">
                  <thead>
                    <tr>
                      <th scope="col">Time</th>
                      <th scope="col">Model</th>
                      <th scope="col">Match</th>
                      <th scope="col">Pick</th>
                      <th scope="col" className="pk-num">
                        Odds
                      </th>
                      <th scope="col">Result</th>
                      <th scope="col" className="pk-num">
                        ₦100
                      </th>
                    </tr>
                  </thead>
                  {byDay(visible).map((day) => (
                    <tbody key={day.date}>
                      <DayRow date={day.date} rows={day.rows} />
                      {day.rows.map((row) => {
                        const res = resultOf(row.status);
                        return (
                          <tr key={row.key} className={active?.key === row.key ? "on" : undefined}>
                            <td className="pk-time">{row.kickoff ? clockWAT(row.kickoff) : "–"}</td>
                            <td>
                              <span className={`pk-model ${row.model}`}>
                                {MODEL_NAME[row.model]}
                              </span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="pk-open"
                                onClick={() => open(row)}
                                data-tip={`${row.match}\n${row.league}`}
                              >
                                <span>{row.match}</span>
                                <small>{row.league}</small>
                              </button>
                            </td>
                            <td
                              className="pk-pick"
                              data-tip={
                                row.legs.length > 1
                                  ? row.legs.map((leg) => leg.selection).join(" · ")
                                  : row.pick
                              }
                            >
                              {row.pick}
                            </td>
                            <td className="pk-num">{row.odds.toFixed(2)}</td>
                            <td>
                              <span className={`pk-result td-tone ${res.tone}`}>
                                <i className={`pk-dot ${res.tone}`} />
                                {res.label}
                              </span>
                            </td>
                            <td className={`pk-num td-tone ${profitTone(row)}`}>
                              {profitText(row)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  ))}
                </table>
                {shown.length > limit && (
                  <button
                    type="button"
                    className="pk-more pk-more-table"
                    onClick={() => setLimit(shown.length)}
                  >
                    Show all {shown.length}
                  </button>
                )}
              </div>

              <DayList rows={visible} activeKey={active?.key ?? null} onOpen={open} />

              {shown.length > limit && (
                <button
                  type="button"
                  className="pk-more pk-more-list"
                  onClick={() => setLimit(shown.length)}
                >
                  Show all {shown.length}
                </button>
              )}
            </>
          )}
        </div>

        {active && (
          <aside className="pk-side" aria-label="Selected pick">
            {view === "calendar" && sheetDay.length > 1 && (
              <DaySwitch
                rows={sheetDay}
                activeKey={active.key}
                onPick={(row) => setSelected(row.key)}
              />
            )}
            <div key={active.key} className="pk-sheet-swap">
              <Detail row={active} canSettle={me.role === "super_admin"} onSaved={saved} />
            </div>
          </aside>
        )}
      </div>

      {sheet && active && (
        <div className={leaving ? "pk-sheet out" : "pk-sheet"}>
          <button type="button" className="pk-shade" aria-label="Close" onClick={closeSheet} />
          <div className="pk-sheet-body" role="dialog" aria-label={active.match} {...swipe}>
            <span className="pk-grip" />
            {view === "calendar" && sheetDay.length > 1 && (
              <DaySwitch
                rows={sheetDay}
                activeKey={active.key}
                onPick={(row) => setSelected(row.key)}
              />
            )}
            <div key={active.key} className="pk-sheet-swap">
              <Detail row={active} canSettle={me.role === "super_admin"} onSaved={saved} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function profitText(row: Row) {
  if (row.status === "pending") return "–";
  if (isPush(row.status)) return "₦0";
  return row.profit === null ? "–" : money(row.profit);
}

function profitTone(row: Row) {
  if (row.status === "pending" || row.profit === null || isPush(row.status)) return "mute";
  return row.profit >= 0 ? "good" : "bad";
}

/** Record, ₦100-a-pick profit and what's waiting, for each model. */
function Totals({ rows }: { rows: Row[] }) {
  return (
    <SwipeRow className="pk-totals" label="Totals">
      {MODELS.map((model) => {
        const mine = rows.filter((r) => r.model === model);
        const won = mine.filter((r) => r.status === "won").length;
        const lost = mine.filter((r) => r.status === "lost").length;
        const pushes = mine.filter((r) => isPush(r.status)).length;
        const waiting = mine.filter((r) => r.status === "pending").length;
        const profit = mine.reduce(
          (sum, r) => sum + (r.status === "pending" || r.profit === null ? 0 : r.profit),
          0,
        );
        return (
          <div key={model} className="pk-total">
            <div className="td-pair">
              <span className="td-label">{MODEL_LONG[model].toUpperCase()}</span>
              <span className="td-num td-record">
                <span className="td-tone good">{won}W</span>
                <span className="td-dash">–</span>
                <span className="td-tone bad">{lost}L</span>
                {pushes > 0 && (
                  <>
                    <span className="td-dash">–</span>
                    <span className="td-tone mute">{pushes}P</span>
                  </>
                )}
              </span>
            </div>
            <div className="pk-total-row">
              <b className={`td-tone ${profit >= 0 ? "good" : "bad"}`}>{money(profit)}</b>
              <span className={waiting ? "td-tone warn" : undefined}>
                {waiting ? `${waiting} waiting` : "Nothing waiting"}
              </span>
            </div>
          </div>
        );
      })}
    </SwipeRow>
  );
}

/** Rows (already newest first) split into days. */
function byDay(rows: Row[]) {
  const days: { date: string; rows: Row[] }[] = [];
  for (const row of rows) {
    const last = days[days.length - 1];
    if (last?.date === row.date) last.rows.push(row);
    else days.push({ date: row.date, rows: [row] });
  }
  return days;
}

/**
 * The divider at the top of each day in the table: the date, a dot per pick coloured by its
 * result, how many picks, and the day's profit. It sticks under the column headings while you
 * scroll through that day, until the next day takes its place.
 */
function DayRow({ date, rows }: { date: string; rows: Row[] }) {
  const settled = rows.filter((r) => r.status !== "pending" && r.profit !== null);
  const total = settled.reduce((sum, r) => sum + (r.profit ?? 0), 0);
  const waiting = rows.some((r) => r.status === "pending");
  return (
    <tr className="pk-dayrow">
      <th colSpan={7} scope="rowgroup">
        <span className="pk-dayrow-in">
          <span className="pk-dayrow-date">
            {dayOfDate(date).toUpperCase()}
            {date === todayWAT() && <em>TODAY</em>}
          </span>
          <span className="pk-dayrow-dots" aria-hidden="true">
            {rows.map((r) => (
              <i key={r.key} className={`pk-dot ${resultOf(r.status).tone}`} />
            ))}
          </span>
          <span className="pk-dayrow-count">
            {rows.length} {rows.length === 1 ? "pick" : "picks"}
          </span>
          <span
            className={`pk-dayrow-total td-tone ${settled.length ? (total >= 0 ? "good" : "bad") : "warn"}`}
          >
            {settled.length ? money(total) : waiting ? "waiting" : ""}
          </span>
        </span>
      </th>
    </tr>
  );
}

/** On phones: the picks grouped by day, each one a card you tap to open. */
function DayList({
  rows,
  activeKey,
  onOpen,
}: {
  rows: Row[];
  activeKey: string | null;
  onOpen: (row: Row) => void;
}) {
  return (
    <div className="pk-days">
      {byDay(rows).map((day) => {
        const settled = day.rows.filter((r) => r.status !== "pending" && r.profit !== null);
        const total = settled.reduce((sum, r) => sum + (r.profit ?? 0), 0);
        return (
          <section key={day.date} className="pk-day">
            <div className="pk-day-head">
              <h2>{dayOfDate(day.date)}</h2>
              {settled.length > 0 && (
                <span className={`td-num td-tone ${total >= 0 ? "good" : "bad"}`}>
                  {money(total)}
                </span>
              )}
            </div>
            {day.rows.map((row) => {
              const res = resultOf(row.status);
              return (
                <button
                  key={row.key}
                  type="button"
                  className={`pk-card${activeKey === row.key ? " on" : ""}`}
                  onClick={() => onOpen(row)}
                >
                  <span className="pk-card-main">
                    <span className={`pk-model ${row.model}`}>{MODEL_NAME[row.model]}</span>
                    <span className="pk-card-match">{row.match}</span>
                    <small>
                      {row.pick} · <span className="td-num">{row.odds.toFixed(2)}</span>
                    </small>
                  </span>
                  <span className="pk-card-side">
                    <span className={`td-tone ${res.tone}`}>{res.label}</span>
                    <span className={`td-num td-tone ${profitTone(row)}`}>{profitText(row)}</span>
                  </span>
                </button>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

const WEEK = ["S", "M", "T", "W", "T", "F", "S"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The month `by` months away from a "YYYY-MM" key. */
function monthShift(key: string, by: number) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** One model's result on a day: waiting first, then a loss, a win, a push. */
function toneOfRows(list: Row[]) {
  const tones = list.map((r) => resultOf(r.status).tone);
  return (["warn", "bad", "good", "mute"] as const).find((t) => tones.includes(t)) ?? "mute";
}

/**
 * The picks as a month calendar, like the user site's: each day has a small bar per model
 * (Daily, Support, Combo, left to right) lit by its result. Tapping a day lists that day's
 * picks under the calendar; tapping one opens it in full.
 */
function PickCalendar({
  rows,
  model,
  activeDate,
  onOpen,
}: {
  rows: Row[];
  model: Model | "all";
  activeDate: string | null;
  onOpen: (row: Row) => void;
}) {
  const today = todayWAT();
  const byDate = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const row of rows) {
      const list = map.get(row.date);
      if (list) list.push(row);
      else map.set(row.date, [row]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => MODELS.indexOf(a.model) - MODELS.indexOf(b.model));
    }
    return map;
  }, [rows]);
  const dates = [...byDate.keys()].sort();
  const first = (dates[0] ?? today).slice(0, 7);
  const latest = (dates[dates.length - 1] ?? today).slice(0, 7);
  const last = latest > today.slice(0, 7) ? latest : today.slice(0, 7);

  const [month, setMonth] = useState(latest);
  const shownMonth = month < first ? first : month > last ? last : month;

  const [y, m] = shownMonth.split("-").map(Number);
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // Sunday first, as on the user site
  const models = model === "all" ? MODELS : [model];
  const inMonth = rows.filter((r) => r.date.startsWith(shownMonth));
  const won = inMonth.filter((r) => r.status === "won").length;
  const lost = inMonth.filter((r) => r.status === "lost").length;
  const pushes = inMonth.filter((r) => isPush(r.status)).length;

  function goMonth(by: number) {
    setMonth(monthShift(shownMonth, by));
  }

  return (
    <section className="pk-cal" aria-label="Calendar">
      <div className="pk-cal-head">
        <div className="pk-cal-nav">
          <button
            type="button"
            aria-label="Previous month"
            disabled={shownMonth <= first}
            onClick={() => goMonth(-1)}
          >
            <ChevronLeft size={16} />
          </button>
          <h2>
            {MONTH_NAMES[m - 1]} {y}
          </h2>
          <button
            type="button"
            aria-label="Next month"
            disabled={shownMonth >= last}
            onClick={() => goMonth(1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        {inMonth.length > 0 && (
          <span className="pk-cal-record td-num">
            <span className="td-tone good">{won}W</span> –{" "}
            <span className="td-tone bad">{lost}L</span> –{" "}
            <span className="td-tone mute">{pushes}P</span>
          </span>
        )}
      </div>

      <div
        key={`${shownMonth}-${model}`}
        className={model === "all" ? "pk-cal-grid" : "pk-cal-grid solo"}
      >
        {WEEK.map((letter, i) => (
          <span key={i} className="pk-cal-week" aria-hidden="true">
            {letter}
          </span>
        ))}
        {Array.from({ length: daysIn }, (_, i) => {
          const date = `${shownMonth}-${String(i + 1).padStart(2, "0")}`;
          const list = byDate.get(date);
          const words = list
            ? list.map((r) => `${MODEL_NAME[r.model]} ${resultOf(r.status).label.toLowerCase()}`)
            : ["no picks"];
          return (
            <button
              key={date}
              type="button"
              className={[
                "pk-cal-day",
                list ? "has" : "",
                // One model chosen: the whole day lights up with its result, as on the user site
                list && model !== "all" ? `t-${toneOfRows(list)}` : "",
                date === activeDate ? "on" : "",
                date === today ? "now" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              disabled={!list}
              aria-pressed={date === activeDate}
              aria-label={`${dayOfDate(date)}, ${words.join(", ")}`}
              data-tip={`${dayOfDate(date)}\n${words.join(" · ")}`}
              onClick={() => {
                if (list) onOpen(list[0]);
              }}
            >
              <span className="pk-cal-num">{i + 1}</span>
              {list && (
                <span className="pk-cal-bars" aria-hidden="true">
                  {models.map((id) => {
                    const own = list.filter((r) => r.model === id);
                    return <i key={id} className={own.length ? toneOfRows(own) : "none"} />;
                  })}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="pk-cal-keys" aria-hidden="true">
        <span>
          <i className="pk-dot good" />
          Won
        </span>
        <span>
          <i className="pk-dot bad" />
          Lost
        </span>
        <span>
          <i className="pk-dot mute" />
          Push
        </span>
        <span>
          <i className="pk-dot warn" />
          Waiting
        </span>
        {model === "all" && <span className="pk-cal-order">Bars: Daily · Support · Combo</span>}
      </div>
    </section>
  );
}

/** In the calendar, a day with more than one pick: a button per model to switch between them. */
function DaySwitch({
  rows,
  activeKey,
  onPick,
}: {
  rows: Row[];
  activeKey: string;
  onPick: (row: Row) => void;
}) {
  return (
    <div className="pk-tabs pk-day-switch" role="group" aria-label={dayOfDate(rows[0].date)}>
      {rows.map((row) => (
        <button
          key={row.key}
          type="button"
          aria-pressed={row.key === activeKey}
          className={row.key === activeKey ? "on" : undefined}
          onClick={() => onPick(row)}
        >
          <i className={`pk-dot ${resultOf(row.status).tone}`} />
          {MODEL_NAME[row.model]}
        </button>
      ))}
    </div>
  );
}

/** One pick in full: the match, the pick, and its legs for Support and Combo slips. */
function Detail({
  row,
  canSettle,
  onSaved,
}: {
  row: Row;
  canSettle: boolean;
  onSaved: (text: string) => Promise<void>;
}) {
  const res = resultOf(row.status);
  const [fixing, setFixing] = useState(false);
  // A different pick was opened: close the change panel
  useEffect(() => setFixing(false), [row.key]);
  const canFixSlip =
    canSettle && row.status !== "pending" && row.day !== null && row.model !== "daily";
  const canFixDaily =
    canSettle && row.status !== "pending" && row.model === "daily" && row.dailyPick !== null;
  return (
    <div className={`pk-detail ${res.tone}`}>
      <div className="td-model-head">
        <span className="td-label">
          {MODEL_LONG[row.model].toUpperCase()} · {dayOfDate(row.date).toUpperCase()}
        </span>
        <span className={`td-badge ${res.tone}`}>{res.label}</span>
      </div>
      <div className="td-model-main">
        <span className="td-league">{row.league.toUpperCase()}</span>
        <strong>{row.match}</strong>
        {row.kickoff && row.legs.length <= 1 && (
          <span className="td-time">
            {clockWAT(row.kickoff)} WAT · {dayOfDate(row.date)}
          </span>
        )}
      </div>

      {row.legs.length > 1 ? (
        <div className="td-legs">
          <div className="td-pair">
            <span>{row.legs.length} legs</span>
            <span className="td-num">Total {row.odds.toFixed(2)}</span>
          </div>
          {row.legs.map((leg) => {
            const legResult = resultOf(leg.status);
            return (
              <div key={leg.id} className="td-leg">
                <span className="td-leg-time">{clockWAT(leg.kickoff)}</span>
                <span className="td-leg-text">
                  <span>
                    {leg.home_team} v {leg.away_team}
                  </span>
                  <small>
                    {leg.selection}
                    {reasonOf(leg) ? ` · ${reasonOf(leg)?.split(" · ")[0]}` : ""} ·{" "}
                    <span className={`td-tone ${legResult.tone}`}>
                      {leg.status === "pending" ? "waiting" : legResult.label.toLowerCase()}
                    </span>
                  </small>
                </span>
                <span className="td-leg-odds">{Number(leg.odds).toFixed(2)}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="td-pick">
          <div>
            <small>The pick</small>
            <span>{row.pick}</span>
          </div>
          <b>{row.odds.toFixed(2)}</b>
        </div>
      )}

      {row.confidence !== null && row.legs.length <= 1 && (
        <div className="td-pair">
          <span>Confidence</span>
          <span className="td-num">{Math.round(row.confidence)}%</span>
        </div>
      )}

      {row.reason && (
        <div className="pk-why">
          <span>Why this pick</span>
          <p>{row.reason}</p>
        </div>
      )}

      {row.status === "pending" && canSettle && row.dailyPick && (
        <div className="pk-settle">
          <span className="pk-settle-title">Waiting for a result</span>
          <DailySettle pick={row.dailyPick} onSaved={onSaved} />
        </div>
      )}
      {row.status === "pending" && row.legs.length === 0 && row.model !== "daily" && (
        <p className="pk-empty-slip">
          The search found nothing this day, so there's nothing to settle.
          {canSettle && row.date === todayWAT() && " Delete it, or use Search again on Today."}
        </p>
      )}
      {row.status === "pending" &&
        canSettle &&
        row.day &&
        row.model !== "daily" &&
        row.legs.length > 0 && (
          <div className="pk-settle">
            <span className="pk-settle-title">Waiting for a result</span>
            <SlateSettle kind={row.model} day={row.day} onSaved={onSaved} />
          </div>
        )}
      {row.status === "pending" && canSettle && <DeletePick row={row} onSaved={onSaved} />}
      {row.status === "pending" && !canSettle && (
        <div className="pk-detail-foot">
          <span>Waiting for a result.</span>
        </div>
      )}
      {row.status !== "pending" && (
        <div className="pk-detail-foot">
          <span>
            Settled as <b className={`td-tone ${res.tone}`}>{res.label}</b> · {profitText(row)} on
            ₦100
          </span>
          {(canFixSlip || canFixDaily) && (
            <button
              type="button"
              className="td-link"
              aria-expanded={fixing}
              onClick={() => setFixing((open) => !open)}
            >
              {fixing
                ? "Keep it as it is"
                : `Settled by mistake? Change ${canFixDaily ? "result" : "it"}`}
            </button>
          )}
        </div>
      )}
      {fixing && canFixDaily && row.dailyPick && (
        <div className="pk-settle">
          <span className="pk-settle-title">Change the result</span>
          <DailyFix key={row.key} pick={row.dailyPick} onSaved={onSaved} />
        </div>
      )}
      {fixing && canFixSlip && row.day && row.model !== "daily" && (
        <div className="pk-settle">
          <span className="pk-settle-title">Change the result</span>
          <SlateSettle key={row.key} kind={row.model} day={row.day} onSaved={onSaved} fix />
        </div>
      )}
    </div>
  );
}

/**
 * Deleting a waiting pick. Only waiting ones: trackers move when a pick is settled, so a waiting
 * pick can go cleanly. A clear warning, then a second tap within 4s confirms.
 */
function DeletePick({ row, onSaved }: { row: Row; onSaved: (text: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Another pick was opened: start closed again
  useEffect(() => {
    setOpen(false);
    setArmed(false);
    setProblem(null);
  }, [row.key]);

  useEffect(() => {
    if (!armed || busy) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed, busy]);

  const isToday = row.date === todayWAT();
  const note = !isToday
    ? ""
    : row.model === "daily"
      ? " You can generate today's pick again from Today."
      : ` Today's ${MODEL_NAME[row.model]} is made again the next time a staff page opens.`;

  async function remove() {
    if (busy) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const id = row.model === "daily" ? row.dailyPick?.id : row.day?.slate.id;
      const response = await staffFetch("/api/delete-pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: row.model, id }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success)
        throw new Error(result.error || "It didn't delete. Try again.");
      await onSaved(`${MODEL_LONG[row.model]} for ${dayOfDate(row.date)} deleted`);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "It didn't delete. Try again.");
      setBusy(false);
      setArmed(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="td-link pk-danger-link" onClick={() => setOpen(true)}>
        Delete pick
      </button>
    );
  }
  return (
    <div className="pk-delete" role="alertdialog" aria-label="Delete this pick?">
      <p>Removes it from every record and chart, in the admin and on the customer site.{note}</p>
      <div className="td-ask-row">
        <button
          type="button"
          className={`td-choice bad${armed ? " armed" : ""}`}
          onClick={remove}
          disabled={busy}
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : null}
          {busy ? "Deleting…" : armed ? "Confirm delete" : "Delete pick"}
        </button>
        <button
          type="button"
          className="td-choice"
          onClick={() => {
            setOpen(false);
            setArmed(false);
          }}
          disabled={busy}
        >
          Cancel
        </button>
      </div>
      {problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}
