import { createFileRoute, Link } from "@tanstack/react-router";
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PageLoader } from "@/components/ui/page-loader";
import { getComboPickHistory } from "@/lib/combo-pick.functions";
import { money, RESULT, type Slate, type SlatePick } from "@/lib/pick-format";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { getSupportPickHistory } from "@/lib/support-pick.functions";
import { clockWAT, dayOfDate } from "@/lib/wat-time";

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
        match: one ? `${one.home_team} v ${one.away_team}` : `${legs.length} legs`,
        league: one
          ? one.league
          : leagues.slice(0, 2).join(" · ") + (leagues.length > 2 ? " …" : ""),
        pick: one ? one.selection : legs.map((leg) => leg.selection).join(" · "),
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
  { id: "back", label: "Back", tone: "mute" },
] as const;
type ResultFilter = (typeof RESULTS)[number]["id"];

const isBack = (status: string) => status === "push" || status === "void";
const matchesResult = (row: Row, filter: ResultFilter) =>
  filter === "all" || (filter === "back" ? isBack(row.status) : row.status === filter);
const resultOf = (status: string) =>
  isBack(status) ? { label: "Back", tone: "mute" } : (RESULT[status] ?? RESULT.pending);
const shortDay = (date: string) => dayOfDate(date).replace(/^\w+ /, "");

function PicksPage() {
  const { rows } = Route.useLoaderData();
  const { me } = Route.useRouteContext();
  const [query, setQuery] = useState("");
  const [model, setModel] = useState<Model | "all">("all");
  const [result, setResult] = useState<ResultFilter>("all");
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);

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
  const oldest = rows[rows.length - 1]?.date;
  const newest = rows[0]?.date;
  const days =
    oldest && newest ? Math.round((Date.parse(newest) - Date.parse(oldest)) / 86400000) + 1 : 0;

  function open(row: Row) {
    setSelected(row.key);
    if (window.matchMedia("(max-width: 1023px)").matches) setSheet(true);
  }

  // The sheet closes with Escape, and when the screen grows to desktop width
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => wide.matches && setSheet(false);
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
          {oldest && newest && (
            <span className="td-eyebrow">
              LAST {days} DAYS · {shortDay(oldest).toUpperCase()} – {shortDay(newest).toUpperCase()}
            </span>
          )}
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
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </label>
      </header>

      <Totals rows={rows} />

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
      </div>

      <div className="pk-body">
        <div className="pk-main">
          {shown.length === 0 ? (
            <p className="pk-empty">No picks match. Try another name or filter.</p>
          ) : (
            <>
              <table className="pk-table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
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
                <tbody>
                  {visible.map((row) => {
                    const res = resultOf(row.status);
                    return (
                      <tr key={row.key} className={active?.key === row.key ? "on" : undefined}>
                        <td className="pk-date">{dayOfDate(row.date)}</td>
                        <td>
                          <span className={`pk-model ${row.model}`}>{MODEL_NAME[row.model]}</span>
                        </td>
                        <td>
                          <button type="button" className="pk-open" onClick={() => open(row)}>
                            <span>{row.match}</span>
                            <small>{row.league}</small>
                          </button>
                        </td>
                        <td className="pk-pick">{row.pick}</td>
                        <td className="pk-num">{row.odds.toFixed(2)}</td>
                        <td>
                          <span className={`pk-result td-tone ${res.tone}`}>
                            <i className={`pk-dot ${res.tone}`} />
                            {res.label}
                          </span>
                        </td>
                        <td className={`pk-num td-tone ${profitTone(row)}`}>{profitText(row)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <DayList rows={visible} activeKey={active?.key ?? null} onOpen={open} />

              {shown.length > limit && (
                <button type="button" className="pk-more" onClick={() => setLimit(shown.length)}>
                  Show all {shown.length}
                </button>
              )}
            </>
          )}
        </div>

        {active && (
          <aside className="pk-side" aria-label="Selected pick">
            <Detail row={active} canSettle={me.role === "super_admin"} />
          </aside>
        )}
      </div>

      {sheet && active && (
        <div className="pk-sheet">
          <button
            type="button"
            className="pk-shade"
            aria-label="Close"
            onClick={() => setSheet(false)}
          />
          <div className="pk-sheet-body" role="dialog" aria-label={active.match}>
            <span className="pk-grip" />
            <Detail row={active} canSettle={me.role === "super_admin"} />
          </div>
        </div>
      )}
    </div>
  );
}

function profitText(row: Row) {
  if (row.status === "pending") return "–";
  if (isBack(row.status)) return "₦0";
  return row.profit === null ? "–" : money(row.profit);
}

function profitTone(row: Row) {
  if (row.status === "pending" || row.profit === null || isBack(row.status)) return "mute";
  return row.profit >= 0 ? "good" : "bad";
}

/** Record, ₦100-a-pick profit and what's waiting, for each model. */
function Totals({ rows }: { rows: Row[] }) {
  return (
    <section className="pk-totals" aria-label="Totals">
      {MODELS.map((model) => {
        const mine = rows.filter((r) => r.model === model);
        const won = mine.filter((r) => r.status === "won").length;
        const lost = mine.filter((r) => r.status === "lost").length;
        const back = mine.filter((r) => isBack(r.status)).length;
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
                {back > 0 && (
                  <>
                    <span className="td-dash">–</span>
                    <span className="td-tone mute">{back}B</span>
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
    </section>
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
  const days: { date: string; rows: Row[] }[] = [];
  for (const row of rows) {
    const last = days[days.length - 1];
    if (last?.date === row.date) last.rows.push(row);
    else days.push({ date: row.date, rows: [row] });
  }
  return (
    <div className="pk-days">
      {days.map((day) => {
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

/** One pick in full: the match, the pick, and its legs for Support and Combo slips. */
function Detail({ row, canSettle }: { row: Row; canSettle: boolean }) {
  const res = resultOf(row.status);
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
                    {leg.selection} ·{" "}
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

      <div className="pk-detail-foot">
        {row.status === "pending" ? (
          <>
            <span>Waiting for a result.</span>
            {canSettle && (
              <Link to="/dashboard" className="td-choice">
                Settle on Today
              </Link>
            )}
          </>
        ) : (
          <span>
            Settled as <b className={`td-tone ${res.tone}`}>{res.label}</b> · {profitText(row)} on
            ₦100
          </span>
        )}
      </div>
    </div>
  );
}
