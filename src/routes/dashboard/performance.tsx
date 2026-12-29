import { createFileRoute } from "@tanstack/react-router";
import { Download, Info, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActionMenu } from "@/components/site/action-menu";
import { FirstVsSecond } from "@/components/site/first-vs-second";
import { SwipeRow } from "@/components/site/swipe-row";
import { PageLoader } from "@/components/ui/page-loader";
import {
  getPerformance,
  getSlipGames,
  type DailyRow,
  type SlipRow,
} from "@/lib/performance.functions";
import { matchName, money } from "@/lib/pick-format";
import { RULES, testRule, weekdayOf } from "@/lib/patterns";
import { slipCsv } from "@/lib/slip-csv";
import { getSupportCandidateStats } from "@/lib/support-candidates.functions";
import { getComboCandidateStats } from "@/lib/combo-candidates.functions";
import type { CandidateStats } from "@/lib/support-candidates-stats";
import { simulateFuture, type Future } from "@/lib/tracker-sim";
import { dayOfDate, todayWAT } from "@/lib/wat-time";

export const Route = createFileRoute("/dashboard/performance")({
  loader: () => getPerformance(),
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: PerformancePage,
});

const SETTLED = new Set(["won", "lost", "push", "void"]);
const isPush = (s: string) => s === "push" || s === "void";
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const pctText = (n: number, digits = 1) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(digits)}%`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Model = "daily" | "support" | "combo";
const MODEL_KEY = "pp-admin:performance-model";
const MODEL_LABEL: Record<Model, string> = {
  daily: "Daily Pick",
  support: "Support Pick",
  combo: "Combo Pick",
};
/** One settled-or-not pick or slip, the same shape for every model. */
type ModelRow = {
  date: string;
  status: string;
  odds: number;
  profit: number | null;
  title: string;
};

/** Record, profit, win rate and the odds needed to break even, for any list of picks or slips. */
function summarise(rows: { status: string; odds: number; profit: number | null }[]) {
  const settled = rows.filter((r) => SETTLED.has(r.status));
  const won = settled.filter((r) => r.status === "won").length;
  const lost = settled.filter((r) => r.status === "lost").length;
  const pushes = settled.length - won - lost;
  const profit = settled.reduce((sum, r) => sum + (r.profit ?? 0), 0);
  const staked = settled.length * 100;
  const avgOdds = settled.length ? settled.reduce((sum, r) => sum + r.odds, 0) / settled.length : 0;
  return {
    count: settled.length,
    won,
    lost,
    pushes,
    profit,
    staked,
    roi: staked ? (profit / staked) * 100 : 0,
    winRate: won + lost ? (won / (won + lost)) * 100 : 0,
    avgOdds,
    breakEven: avgOdds > 1 ? 100 / avgOdds : 0,
  };
}

function PerformancePage() {
  const { daily, support, combo } = Route.useLoaderData();
  const { me } = Route.useRouteContext();

  // Which model the cards, the chart and the Monte Carlo show, kept for the next visit
  const [model, setModel] = useState<Model>(() => {
    try {
      const saved = localStorage.getItem(MODEL_KEY);
      return saved === "support" || saved === "combo" ? saved : "daily";
    } catch {
      return "daily";
    }
  });
  function chooseModel(next: Model) {
    setModel(next);
    try {
      localStorage.setItem(MODEL_KEY, next);
    } catch {
      // Private browsing: it just won't be remembered
    }
  }

  const rows = useMemo<ModelRow[]>(() => {
    if (model === "daily") {
      return daily.map((p) => ({
        date: p.pick_date,
        status: p.status,
        odds: p.odds,
        profit: p.profit,
        title: matchName(p.home_team, p.away_team),
      }));
    }
    const kind = model === "support" ? "Support" : "Combo";
    return (model === "support" ? support : combo).map((sl) => ({
      date: sl.slate_date,
      status: sl.status,
      odds: sl.total_odds,
      profit: sl.profit,
      title: `${kind} slip @ ${sl.total_odds.toFixed(2)}`,
    }));
  }, [model, daily, support, combo]);
  const d = useMemo(() => summarise(rows), [rows]);

  // Profit, pick by pick, for the chart and the best point
  const line = useMemo(() => {
    let total = 0;
    return rows
      .filter((p) => SETTLED.has(p.status))
      .map((p) => {
        total += p.profit ?? 0;
        return { pick: p, total };
      });
  }, [rows]);
  const best = line.reduce<{ total: number; date: string } | null>(
    (top, point) =>
      !top || point.total > top.total ? { total: point.total, date: point.pick.date } : top,
    null,
  );
  const runs = useMemo(
    () => runsOf(rows.filter((p) => SETTLED.has(p.status)).map((p) => p.status)),
    [rows],
  );

  return (
    <div className="pk pf">
      <header className="pk-head">
        <div className="pk-title">
          <h1>Performance</h1>
          <p>How each model is really doing, and where the money comes from.</p>
        </div>
        <div className="pk-tabs pf-model-tabs" role="group" aria-label="Model">
          {(["support", "daily", "combo"] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={model === id}
              className={model === id ? "on" : undefined}
              onClick={() => chooseModel(id)}
            >
              {MODEL_LABEL[id].replace(" Pick", "")}
            </button>
          ))}
        </div>
      </header>

      <SwipeRow
        key={`tiles-${model}`}
        className="pk-totals pf-tiles"
        label={`${MODEL_LABEL[model]} totals`}
      >
        <div className="pk-total">
          <span className="td-label">RECORD</span>
          <b className="tk-big td-record">
            <span className="td-tone good">{d.won}W</span>
            <span className="td-dash">–</span>
            <span className="td-tone bad">{d.lost}L</span>
            <span className="td-dash">–</span>
            <span className="td-tone mute">{d.pushes}P</span>
          </b>
          <small className="td-note">
            longest runs <span className="td-tone good">{runs.bestWin}W</span> ·{" "}
            <span className="td-tone bad">{runs.bestLoss}L</span>
            {runs.current.length > 0 && (
              <>
                {" "}
                · on {runs.current.length}
                {runs.current.kind === "won" ? "W" : "L"} now
              </>
            )}
          </small>
        </div>
        <div className="pk-total">
          <span className="td-label">₦100 ON EVERY PICK</span>
          <b className={`tk-big td-tone ${d.profit >= 0 ? "good" : "bad"}`}>{money(d.profit)}</b>
          <small className="td-note">
            {best
              ? `best was ${money(best.total)} on ${dayOfDate(best.date).replace(/^\w+ /, "")}`
              : "No settled picks yet"}
          </small>
        </div>
        <div className="pk-total">
          <span className="td-label">WIN RATE</span>
          <b className="tk-big">{d.winRate.toFixed(1)}%</b>
          <RateBar rate={d.winRate} needs={d.breakEven} />
          <small className="td-note">
            needs {d.breakEven.toFixed(1)}% to break even at {d.avgOdds.toFixed(2)} odds
          </small>
        </div>
        <div className="pk-total">
          <span className="td-label">RETURN ON STAKES</span>
          <b className={`tk-big td-tone ${d.roi >= 0 ? "good" : "bad"}`}>{pctText(d.roi)}</b>
          <small className="td-note">
            {naira(Math.abs(d.profit))} {d.profit >= 0 ? "back" : "down"} on {naira(d.staked)}{" "}
            staked
          </small>
        </div>
      </SwipeRow>

      <section key={`chart-${model}`} className="pk-detail pf-chart-card">
        <div className="pf-card-head">
          <h2>{MODEL_LABEL[model]}, money over time</h2>
          <MonthResults rows={rows} />
        </div>
        <ProfitLine points={line} best={best} />
      </section>

      <FutureCard model={model} rows={rows} daily={daily} support={support} combo={combo} />

      <Models daily={daily} support={support} combo={combo} />

      {/* Leagues and confidence come from the Daily Pick's own games, so they show for it only */}
      {model === "daily" && (
        <div className="pf-row">
          <Leagues daily={daily} />
          <Confidence daily={daily} />
        </div>
      )}
      {model === "daily" && <Patterns daily={daily} />}
      {(model === "support" || model === "combo") && <Candidates key={model} kind={model} />}
      {model === "daily" && <FirstVsSecond daily={daily} canSettle={me.role === "super_admin"} />}
    </div>
  );
}

/** Win rate against what's needed to break even: green when it clears the line. */
const BET_NAMES: Record<string, string> = {
  "Goals Under": "Unders",
  "Goals Over": "Overs",
  "Both Teams Score": "Both score",
  "Double Chance": "Double chance",
  "Clean Sheet": "Clean sheet",
  "Team Score": "Team scores",
  "Win To Nil": "Win to nil",
  "Odd/Even": "Odd / even",
  "Team To Score First": "Scores first",
  "Match Winner": "Match winner",
  "First Half Winner": "1st-half win",
  "Second Half Winner": "2nd-half win",
  "To Win Either Half": "Either half",
};

/** What differs between the Support and Combo candidates cards. */
const CANDIDATE_CARDS = {
  support: {
    title: "Support Pick candidates",
    load: () => getSupportCandidateStats(),
    how: "Every bet the Support Pick model looked at each day, settled from the real results. Each rule is replayed with the model's own steps, at ₦100 a day. The real Support Pick isn't changed.",
    made: "Support Pick",
    types: "BY BET TYPE · EVERY CANDIDATE",
    cutNote: "Blocked: never the real pick, still graded here",
  },
  combo: {
    title: "Combo Pick candidates",
    load: () => getComboCandidateStats(),
    how: "Every leg the Combo Pick could have used each day, settled from the real results. Each rule rebuilds the day's slip with the Combo's own steps, at ₦100 a slip. The real Combo slips aren't changed.",
    made: "Combo slip",
    types: "BY LEG TYPE · EVERY CANDIDATE",
    cutNote: "Cut: never used on the slip, still graded here",
  },
} as const;

/**
 * Every bet (or leg) the Support or Combo Pick model looked at, settled from the real results:
 * which kinds win, and how other ways of choosing would have done. Read only; the real picks
 * aren't changed.
 */
function Candidates({ kind }: { kind: keyof typeof CANDIDATE_CARDS }) {
  const card = CANDIDATE_CARDS[kind];
  const [stats, setStats] = useState<CandidateStats | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    card
      .load()
      .then((s) => alive && setStats(s))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);
  const rate = (won: number, lost: number) => (won + lost ? (won / (won + lost)) * 100 : 0);
  const row = (
    key: string,
    name: string,
    tip: string,
    won: number,
    lost: number,
    avgOdds: number,
    profit: number,
    faded = false,
    first = false,
  ) => (
    <div key={key} className="pt-day" style={faded ? { opacity: 0.55 } : undefined}>
      <span className={`pt-day-name${first ? " td-tone good" : ""}`} tabIndex={0} data-tip={tip}>
        {name}
      </span>
      <span className="td-num pt-day-record">
        <span className="td-tone good">{won}</span>
        <span className="td-dash"> – </span>
        <span className="td-tone bad">{lost}</span>
      </span>
      <span className="pt-day-rate">
        <RateBar rate={rate(won, lost)} needs={avgOdds ? 100 / avgOdds : 100} />
      </span>
      <span className="td-num pt-day-pct">
        {won + lost ? `${rate(won, lost).toFixed(0)}%` : "–"}
      </span>
      <b className={`td-num td-tone ${profit >= 0 ? "good" : "bad"}`}>{money(profit)}</b>
    </div>
  );
  return (
    <section className="pk-detail pf-card">
      <div className="pf-card-head">
        <h2>
          {card.title}
          <span
            className="pf-info"
            tabIndex={0}
            aria-label="How to read this"
            data-tip={`How to read this\n${card.how}`}
          >
            <Info size={13} aria-hidden="true" />
          </span>
        </h2>
        <span className="td-note">
          Being tested{stats?.since ? ` · since ${dayOfDate(stats.since)}` : ""}
        </span>
      </div>
      {failed && <p className="td-note">Couldn't load the candidates. Refresh to try again.</p>}
      {!stats && !failed && (
        <p className="td-note">
          <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Loading the candidates…
        </p>
      )}
      {stats && stats.saved === 0 && (
        <p className="td-note">
          Nothing saved yet. Candidates are saved each time Generate makes a new {card.made}, and
          settled the next day.
        </p>
      )}
      {stats && stats.saved > 0 && (
        <>
          <p className="td-note">
            {stats.settledDays} of {stats.days} {stats.days === 1 ? "day" : "days"} settled ·{" "}
            {stats.saved.toLocaleString("en-NG")} candidates saved ·{" "}
            {stats.waiting.toLocaleString("en-NG")} waiting for results
          </p>
          <div className="pt-body">
            <div className="pt-days">
              <span className="td-label">CHOOSING RULES COMPARED</span>
              {stats.rules.map((r) =>
                row(
                  r.id,
                  r.name,
                  `${r.name}\n${r.note}${r.fallbacks ? `\nUsed today's rule on ${r.fallbacks} ${r.fallbacks === 1 ? "day" : "days"} with no Under` : ""}${r.waiting ? `\n${r.waiting} waiting for results` : ""}`,
                  r.won,
                  r.lost,
                  r.avgOdds,
                  r.profit,
                ),
              )}
            </div>
            <div className="pt-days">
              <span className="td-label">{card.types}</span>
              {stats.markets.length === 0 && <p className="td-note">No results yet.</p>}
              {stats.markets.map((m) =>
                row(
                  m.market,
                  BET_NAMES[m.market] ?? m.market,
                  `${m.market}${m.blocked ? `\n${card.cutNote}` : ""}${m.favoured ? "\nFavoured: taken first when building the slip" : ""}\nAverage price ${m.avgOdds ? m.avgOdds.toFixed(2) : "–"}${m.voided ? ` · ${m.voided} void` : ""}`,
                  m.won,
                  m.lost,
                  m.avgOdds,
                  m.profit,
                  m.blocked,
                  !!m.favoured,
                ),
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function RateBar({ rate, needs }: { rate: number; needs: number }) {
  return (
    <span className="pf-rate" aria-hidden="true">
      <i className={rate >= needs ? "good" : "bad"} style={{ width: `${Math.min(100, rate)}%` }} />
      <b style={{ left: `${Math.min(100, needs)}%` }} />
    </span>
  );
}

/** "Sep +₦477 · Oct +₦339 · Nov +₦603 · Dec so far −₦97" (the last four months) */
function MonthResults({ rows }: { rows: ModelRow[] }) {
  const thisMonth = todayWAT().slice(0, 7);
  const months = new Map<string, number>();
  for (const p of rows) {
    if (!SETTLED.has(p.status)) continue;
    const key = p.date.slice(0, 7);
    months.set(key, (months.get(key) ?? 0) + (p.profit ?? 0));
  }
  const recent = [...months.entries()].slice(-4);
  return (
    <span className="pf-months">
      {recent.map(([key, profit], i) => (
        <span key={key}>
          {i > 0 && <span className="td-dash"> · </span>}
          {MONTHS[Number(key.slice(5, 7)) - 1]}
          {key === thisMonth ? " so far" : ""}{" "}
          <b className={`td-num td-tone ${profit >= 0 ? "good" : "bad"}`}>{money(profit)}</b>
        </span>
      ))}
    </span>
  );
}

type LinePoint = { pick: ModelRow; total: number };
const DRAW_DELAY = 0.35; // seconds, once the page has faded in
const DRAW_TIME = 1.6; // seconds for the whole line

/**
 * A model's profit at ₦100 a pick, one point per settled pick or slip. The zero line is dashed, the best
 * point is marked, and hovering (or tapping) shows that pick. It draws itself in once.
 */
function ProfitLine({
  points,
  best,
}: {
  points: LinePoint[];
  best: { total: number; date: string } | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const height = 230;
  const pad = { top: 18, right: 12, bottom: 24, left: 12 };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (points.length < 2)
    return <p className="td-empty">The line starts after two settled picks.</p>;

  const values = [0, ...points.map((p) => p.total)];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const x = (i: number) =>
    pad.left + (i / (points.length - 1)) * Math.max(1, width - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - (v - low) / span) * (height - pad.top - pad.bottom);
  const path = points
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.total).toFixed(1)}`)
    .join("");
  const area = `${path}L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)}L${x(0).toFixed(1)},${y(0).toFixed(1)}Z`;
  // Where zero sits, from the top of the plot (0) to the bottom (1): green above it, red below
  const zero = Math.min(1, Math.max(0, (y(0) - pad.top) / (height - pad.top - pad.bottom)));
  const last = points[points.length - 1].total;
  // The line draws left to right at an even pace (see .pf-chart in the CSS): when it reaches point i
  const reach = (i: number) => DRAW_DELAY + DRAW_TIME * (i / (points.length - 1));
  const bestIndex = best
    ? points.findIndex((p) => p.total === best.total && p.pick.date === best.date)
    : -1;
  const shown = hover === null ? null : points[hover];

  // Month labels where each month starts
  const marks: { i: number; label: string }[] = [];
  points.forEach((p, i) => {
    const key = p.pick.date.slice(0, 7);
    if (i === 0 || key !== points[i - 1].pick.date.slice(0, 7)) {
      marks.push({ i, label: MONTHS[Number(key.slice(5, 7)) - 1] });
    }
  });

  function onMove(e: React.PointerEvent) {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio =
      (e.clientX - rect.left - pad.left) / Math.max(1, rect.width - pad.left - pad.right);
    setHover(Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1)))));
  }

  return (
    <div
      ref={box}
      className="tkp-chart pf-chart"
      onPointerMove={onMove}
      onPointerDown={onMove}
      onPointerLeave={() => setHover(null)}
    >
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`Profit over time, now ${money(points[points.length - 1].total)}`}
        >
          <defs>
            {/* A soft glow in the line's own colour: green above zero, red below */}
            <filter id="pf-glow" x="-5%" y="-30%" width="110%" height="160%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feComponentTransfer in="blur" result="glow">
                <feFuncA type="linear" slope="0.45" />
              </feComponentTransfer>
              <feMerge>
                <feMergeNode in="glow" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <linearGradient
              id="pf-stroke"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1={pad.top}
              x2="0"
              y2={height - pad.bottom}
            >
              <stop offset={zero} stopColor="#00c734" />
              <stop offset={zero} stopColor="#ff6a55" />
            </linearGradient>
            <linearGradient
              id="pf-fill"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1={pad.top}
              x2="0"
              y2={height - pad.bottom}
            >
              <stop offset="0" stopColor="#00c734" stopOpacity="0.18" />
              <stop offset={zero} stopColor="#00c734" stopOpacity="0.02" />
              <stop offset={zero} stopColor="#ff6a55" stopOpacity="0.02" />
              <stop offset="1" stopColor="#ff6a55" stopOpacity="0.16" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line
              key={f}
              x1={pad.left}
              x2={width - pad.right}
              y1={pad.top + f * (height - pad.top - pad.bottom)}
              y2={pad.top + f * (height - pad.top - pad.bottom)}
              className="tkp-grid-line"
            />
          ))}
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={y(0)}
            y2={y(0)}
            className="tkp-start-line"
          />
          <path d={area} fill="url(#pf-fill)" className="tkp-area" />
          <path
            d={path}
            className="tkp-line"
            style={{ stroke: "url(#pf-stroke)" }}
            pathLength={1}
          />
          {bestIndex >= 0 && (
            <>
              <circle
                cx={x(bestIndex)}
                cy={y(points[bestIndex].total)}
                r={4}
                className="pf-best"
                style={{ animationDelay: `${reach(bestIndex)}s` }}
              />
              <text
                x={Math.min(x(bestIndex), width - 120)}
                y={Math.max(12, y(points[bestIndex].total) - 10)}
                className="pf-best-label"
                style={{ animationDelay: `${reach(bestIndex) + 0.1}s` }}
              >
                Best {money(points[bestIndex].total)}
              </text>
            </>
          )}
          <circle
            cx={x(points.length - 1)}
            cy={y(points[points.length - 1].total)}
            r={4}
            className={last < 0 ? "tkp-end down" : "tkp-end"}
          />
          {shown && hover !== null && (
            <>
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={pad.top}
                y2={height - pad.bottom}
                className="tkp-cross"
              />
              <circle
                cx={x(hover)}
                cy={y(shown.total)}
                r={5}
                className={`tkp-dot ${shown.pick.status === "won" ? "won" : shown.pick.status === "lost" ? "lost" : "push"}`}
              />
            </>
          )}
          {marks.map((m) => (
            <text key={m.i} x={x(m.i)} y={height - 6} className="tkp-axis">
              {m.label}
            </text>
          ))}
        </svg>
      )}
      {shown && hover !== null && (
        <div
          className="tkp-tip"
          style={{ left: Math.min(Math.max(x(hover), 90), Math.max(90, width - 90)) }}
          role="status"
        >
          <span className="tkp-tip-day">{dayOfDate(shown.pick.date)}</span>
          <span>{shown.pick.title}</span>
          <span
            className={`td-tone ${shown.pick.status === "won" ? "good" : shown.pick.status === "lost" ? "bad" : "mute"}`}
          >
            {isPush(shown.pick.status)
              ? "Push · ₦0"
              : `${shown.pick.status === "won" ? "Won" : "Lost"} · ${money(shown.pick.profit ?? 0)}`}
          </span>
          <b className="td-num">{money(shown.total)} in total</b>
        </div>
      )}
    </div>
  );
}

/** The three models side by side: how often they win, what they need to, and what they make. */
/** "Daily", "Daily and Support", "Daily, Support and Combo" */
function listOf(names: string[]) {
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : (names[0] ?? "");
}

/**
 * The line over the models table, written from the numbers so it stays true as results come in:
 * who is making money (₦100 on every pick is up) and who still needs more wins at their odds.
 */
function modelsNote(models: { name: string; s: ReturnType<typeof summarise> }[]) {
  const played = models
    .filter((m) => m.s.count > 0)
    .map((m) => ({ ...m, short: m.name.replace(" Pick", "") }));
  const up = played.filter((m) => m.s.profit > 0);
  const down = played.filter((m) => m.s.profit <= 0);
  if (played.length === 0) return "";
  if (down.length === 0) {
    return played.length === 1
      ? `${up[0].short} is winning more than it needs to make money.`
      : `All ${played.length === 3 ? "three" : "the"} models are winning more than they need to make money.`;
  }
  if (up.length === 0) {
    return played.length === 1
      ? `${down[0].short} isn't making money yet: it needs more wins at its odds.`
      : "None of the models is making money yet: each needs more wins at its odds.";
  }
  const one = down.length === 1;
  const daily = played.find((m) => m.short === "Daily");
  // Today's story: only Daily is up, and the others win more often but at lower odds
  if (
    daily &&
    up.length === 1 &&
    up[0] === daily &&
    down.every((m) => m.s.winRate > daily.s.winRate && m.s.avgOdds < daily.s.avgOdds)
  ) {
    return `${listOf(down.map((m) => m.short))} ${one ? "wins" : "win"} more often, but ${one ? "its" : "their"} low odds need even more wins to make money.`;
  }
  return `${listOf(up.map((m) => m.short))} ${up.length === 1 ? "is" : "are"} making money. ${listOf(down.map((m) => m.short))} still ${one ? "needs" : "need"} more wins at ${one ? "its" : "their"} odds.`;
}

function Models({
  daily,
  support,
  combo,
}: {
  daily: DailyRow[];
  support: SlipRow[];
  combo: SlipRow[];
}) {
  const slips = (rows: SlipRow[]) =>
    rows.map((r) => ({ status: r.status, odds: r.total_odds, profit: r.profit }));
  const models = [
    { name: "Daily Pick", what: "one game", s: summarise(daily) },
    { name: "Support Pick", what: "one safe game", s: summarise(slips(support)) },
    { name: "Combo Pick", what: "a small slip", s: summarise(slips(combo)) },
  ];
  const note = modelsNote(models);
  return (
    <section className="pk-main pf-models">
      <div className="pf-card-head pf-pad">
        <h2>The three models side by side</h2>
        <span className="td-note">{note}</span>
      </div>
      <div className="pk-scroll pf-scroll">
        <table className="pk-table">
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col" className="pk-num">
                Picks
              </th>
              <th scope="col" className="pk-num">
                Won – Lost
              </th>
              <th scope="col">Win rate</th>
              <th scope="col" className="pk-num">
                Needs
              </th>
              <th scope="col" className="pk-num">
                ₦100 each
              </th>
              <th scope="col" className="pk-num">
                Return
              </th>
            </tr>
          </thead>
          <tbody>
            {models.map(({ name, what, s }) => (
              <tr key={name}>
                <td>
                  <span className="pk-open">
                    <span>{name}</span>
                    <small>
                      {what} · about {s.avgOdds.toFixed(2)} odds
                    </small>
                  </span>
                </td>
                <td className="pk-num">{s.count}</td>
                <td className="pk-num">
                  <span className="td-tone good">{s.won}</span> –{" "}
                  <span className="td-tone bad">{s.lost}</span>
                </td>
                <td>
                  <span className="pf-rate-cell">
                    <RateBar rate={s.winRate} needs={s.breakEven} />
                    <b className="td-num">{s.winRate.toFixed(1)}%</b>
                  </span>
                </td>
                <td className="pk-num pf-needs">{s.breakEven.toFixed(1)}%</td>
                <td className={`pk-num td-tone ${s.profit >= 0 ? "good" : "bad"}`}>
                  {money(s.profit)}
                </td>
                <td className={`pk-num td-tone ${s.roi >= 0 ? "good" : "bad"}`}>
                  {pctText(s.roi)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A row with a bar from a centre line: right and green for profit, left and red for a loss. */
function SplitBar({ value, max }: { value: number; max: number }) {
  const width = max > 0 ? Math.min(50, (Math.abs(value) / max) * 50) : 0;
  return (
    <span className="pf-split" aria-hidden="true">
      <i
        className={value >= 0 ? "good" : "bad"}
        style={
          value >= 0 ? { left: "50%", width: `${width}%` } : { right: "50%", width: `${width}%` }
        }
      />
    </span>
  );
}

const AHEAD = [30, 100, 1000] as const;
const chanceText = (share: number) => {
  const v = share * 100;
  return v >= 99.95 ? "100%" : v < 0.05 ? "0%" : `${v.toFixed(1)}%`;
};
const timesText = (n: number) => `${n >= 10 ? Math.round(n) : n.toFixed(1)}×`;

/**
 * The old Future page, slimmed into one card: the next 30, 100 or 1,000 picks of the chosen model at ₦100
 * each, replayed 10,000 times from the settled picks. Likely profit and win rate with their
 * spread, the chances to finish up and to stay above 50%, and how likely each losing run is.
 * The CSV menu downloads any model's settled picks; the Daily file is the old page's, unchanged.
 */
function FutureCard({
  model,
  rows,
  daily,
  support,
  combo,
}: {
  model: Model;
  rows: ModelRow[];
  daily: DailyRow[];
  support: SlipRow[];
  combo: SlipRow[];
}) {
  const [picks, setPicks] = useState<(typeof AHEAD)[number]>(1000);
  const history = useMemo(() => rows.map((p) => ({ status: p.status, odds: p.odds })), [rows]);
  // 10,000 replays of 1,000 picks take a moment, so they run just after the page shows, and a
  // tab switch keeps the last numbers (dimmed) until the new ones are ready
  const [run, setRun] = useState<{ f: Future; rows: ModelRow[] } | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const result = simulateFuture(history, picks);
      setRun(result ? { f: result, rows } : null);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [history, picks, rows]);
  const [fetching, setFetching] = useState(false);
  const [csvProblem, setCsvProblem] = useState(false);
  // The win rate this model needs to break even at its odds, for colouring the range
  const needs = useMemo(() => summarise(rows).breakEven, [rows]);
  const unit = model === "combo" ? "Combo slips" : `${MODEL_LABEL[model]}s`;
  if (!run) return null;
  const { f } = run;
  const busy = f.picks !== picks || run.rows !== rows;
  const moneyTone = (v: number) => (v >= 0 ? "good" : "bad");
  const rateTone = (v: number) => (v >= needs ? "good" : "bad");

  // The Daily file is the old page's, with confidence added. Slips add their games, read when you download
  const dailyRows = daily
    .filter((p) => SETTLED.has(p.status))
    .map((p) => `${p.pick_date},${p.status},${p.odds},${p.stake},${p.confidence ?? ""}`);
  const supportSlips = support.filter((sl) => SETTLED.has(sl.status));
  const comboSlips = combo.filter((sl) => SETTLED.has(sl.status));
  async function downloadSlips(kind: "support" | "combo", slips: SlipRow[]) {
    if (fetching) return;
    setFetching(true);
    setCsvProblem(false);
    try {
      const games = await getSlipGames({ data: { model: kind } });
      // The mark at the start makes Excel read accents such as "Série A" properly
      download(`\uFEFF${slipCsv(slips, games)}`, `prematchpredicts-${kind}-picks.csv`);
    } catch {
      setCsvProblem(true);
    } finally {
      setFetching(false);
    }
  }
  function download(csv: string, name: string) {
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  const n = picks.toLocaleString("en-NG");
  return (
    <section className="pk-detail pf-card pf-future">
      <div className="pf-card-head">
        <h2>
          Next {n} {unit}, ₦100 each
          <span
            className="pf-info"
            tabIndex={0}
            aria-label="How it's worked out"
            data-tip={`How it's worked out\nThe ${f.pool} settled ${unit} replayed in random order, ${f.runs.toLocaleString("en-NG")} times over. A push gives the stake back and doesn't break a losing run.`}
          >
            <Info size={13} aria-hidden="true" />
          </span>
        </h2>
        <div className="pf-future-tools">
          <div className="pk-tabs tkp-proj-tabs" role="group" aria-label="How many picks">
            {AHEAD.map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={picks === count}
                className={picks === count ? "on" : undefined}
                onClick={() => setPicks(count)}
              >
                {count.toLocaleString("en-NG")}
              </button>
            ))}
          </div>
          <ActionMenu
            label="Download settled picks as CSV"
            tip="Download settled picks"
            className="pf-csv"
            items={[
              {
                id: "daily",
                text: "Daily Pick",
                note: `${dailyRows.length} picks`,
                onSelect: () =>
                  download(
                    `date,outcome,odds,stake,confidence\n${dailyRows.join("\n")}`,
                    "prematchpredicts-historical-data.csv",
                  ),
              },
              {
                id: "support",
                text: "Support Pick",
                note: `${supportSlips.length} picks`,
                onSelect: () => void downloadSlips("support", supportSlips),
              },
              {
                id: "combo",
                text: "Combo Pick",
                note: `${comboSlips.length} slips`,
                onSelect: () => void downloadSlips("combo", comboSlips),
              },
            ]}
          >
            {fetching ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Download size={14} aria-hidden="true" />
            )}
            CSV
          </ActionMenu>
        </div>
      </div>
      {csvProblem && (
        <p className="td-problem" role="alert">
          The file wasn't made. Check your connection and try again.
        </p>
      )}

      <div key={f.picks} className={busy ? "pf-future-tiles busy" : "pf-future-tiles"}>
        <div
          data-tip={`Likely profit ${money(f.profit.likely)}\nAn unlucky run ends at ${money(f.profit.low)}, a lucky one at ${money(f.profit.high)} (1 in 10 do worse, 1 in 10 better).`}
        >
          <span className="td-label">LIKELY PROFIT</span>
          <b className={`td-num td-tone ${f.profit.likely >= 0 ? "good" : "bad"}`}>
            {money(f.profit.likely)}
          </b>
          <small>
            <span className={`td-tone ${moneyTone(f.profit.low)}`}>{money(f.profit.low)}</span> to{" "}
            <span className={`td-tone ${moneyTone(f.profit.high)}`}>{money(f.profit.high)}</span>
          </small>
        </div>
        <div
          data-tip={`In profit\n${chanceText(f.upChance)} of the ${f.runs.toLocaleString("en-NG")} runs finish with more than they started.`}
        >
          <span className="td-label">IN PROFIT</span>
          <b className={`td-num td-tone ${f.upChance >= 0.5 ? "good" : "bad"}`}>
            {chanceText(f.upChance)}
          </b>
          <small>chance to finish up</small>
        </div>
        <div
          data-tip={`Likely win rate ${f.winRate.likely.toFixed(1)}%\nAn unlucky run ends at ${f.winRate.low.toFixed(1)}%, a lucky one at ${f.winRate.high.toFixed(1)}%. It needs ${needs.toFixed(1)}% to break even.`}
        >
          <span className="td-label">LIKELY WIN RATE</span>
          <b className={`td-num td-tone ${rateTone(f.winRate.likely)}`}>
            {f.winRate.likely.toFixed(1)}%
          </b>
          <small>
            <span className={`td-tone ${rateTone(f.winRate.low)}`}>
              {f.winRate.low.toFixed(1)}%
            </span>{" "}
            to{" "}
            <span className={`td-tone ${rateTone(f.winRate.high)}`}>
              {f.winRate.high.toFixed(1)}%
            </span>
          </small>
        </div>
        <div
          data-tip={`Win rate above 50%\n${chanceText(f.above50)} of the runs end with more wins than losses.`}
        >
          <span className="td-label">WIN RATE ABOVE 50%</span>
          <b className={`td-num td-tone ${f.above50 >= 0.5 ? "good" : "bad"}`}>
            {chanceText(f.above50)}
          </b>
          <small>chance</small>
        </div>
      </div>

      <div className="pf-streaks">
        <div className="pf-streaks-head">
          <span className="td-label">LOSING RUNS</span>
          <small>
            chance to see one in {f.picks.toLocaleString("en-NG")} picks, and how many times
          </small>
        </div>
        <div key={f.picks} className={busy ? "pf-streak-grid busy" : "pf-streak-grid"}>
          {f.streaks.map((s) => {
            const tone = s.chance >= 0.5 ? "bad" : "mute";
            return (
              <div
                key={s.n}
                className="pf-streak"
                data-tip={`${s.n}+ losses in a row\n${chanceText(s.chance)} chance in ${f.picks.toLocaleString("en-NG")} picks, about ${timesText(s.times)} on average`}
              >
                <span className="pf-streak-n">{s.n}+</span>
                <span className="pf-streak-bar" aria-hidden="true">
                  <i className={tone} style={{ height: `${Math.max(2, s.chance * 100)}%` }} />
                </span>
                <b className={`td-num td-tone ${tone}`}>{chanceText(s.chance)}</b>
                <small className="td-num">{timesText(s.times)}</small>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/**
 * Daily Pick profit by league, every league. The card stands as tall as the confidence card beside
 * it, and the list scrolls inside.
 */
function Leagues({ daily }: { daily: DailyRow[] }) {
  const byLeague = new Map<string, DailyRow[]>();
  for (const p of daily) {
    if (!SETTLED.has(p.status)) continue;
    byLeague.set(p.sport_title, [...(byLeague.get(p.sport_title) ?? []), p]);
  }
  const rows = [...byLeague.entries()]
    .map(([name, picks]) => ({ name, s: summarise(picks) }))
    .sort((a, b) => b.s.profit - a.s.profit);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.s.profit)));
  return (
    <section className="pk-detail pf-card pf-leagues">
      <div className="pf-card-head">
        <h2>Where the money comes from</h2>
        <span className="td-note">
          Daily Pick · {rows.length} {rows.length === 1 ? "league" : "leagues"}
        </span>
      </div>
      {/* The list sits out of the flow, so it never makes the card taller than its neighbour */}
      <div className="pf-leagues-box">
        <div className="pf-bars pf-leagues-list">
          {rows.map(({ name, s }) => (
            <div key={name} className="pf-bar-row">
              <span className="pf-bar-name">
                <span>{name}</span>
                <small>
                  {s.won}W – {s.lost}L · {s.count} {s.count === 1 ? "pick" : "picks"}
                </small>
              </span>
              <SplitBar value={s.profit} max={max} />
              <b className={`td-num td-tone ${s.profit >= 0 ? "good" : "bad"}`}>
                {money(s.profit)}
              </b>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const BANDS = [
  { label: "Under 85%", from: 0, to: 85 },
  { label: "85 – 89%", from: 85, to: 90 },
  { label: "90 – 94%", from: 90, to: 95 },
  { label: "95% and up", from: 95, to: 1000 },
];

/** Daily Pick results by how confident the model was. */
function Confidence({ daily }: { daily: DailyRow[] }) {
  const bands = BANDS.map((band) => ({
    ...band,
    s: summarise(
      daily.filter(
        (p) => SETTLED.has(p.status) && p.confidence >= band.from && p.confidence < band.to,
      ),
    ),
  })).filter((b) => b.s.count > 0);
  const max = Math.max(1, ...bands.map((b) => Math.abs(b.s.profit)));
  const losing = bands.filter((b) => b.s.profit < 0);
  const winning = bands.filter((b) => b.s.profit > 0);
  return (
    <section className="pk-detail pf-card">
      <div className="pf-card-head">
        <h2>Does confidence matter?</h2>
        <span className="td-note">Daily Pick · by confidence</span>
      </div>
      <div className="pf-bars">
        {bands.map(({ label, s }) => (
          <div key={label} className="pf-bar-row">
            <span className="pf-bar-name">
              <span>{label}</span>
              <small>
                {s.won}W – {s.lost}L · {s.winRate.toFixed(0)}% won
              </small>
            </span>
            <SplitBar value={s.profit} max={max} />
            <b className={`td-num td-tone ${s.profit >= 0 ? "good" : "bad"}`}>{money(s.profit)}</b>
          </div>
        ))}
      </div>
      {losing.length > 0 && winning.length > 0 && (
        <p className="td-sub pf-insight">
          {losing.map((b) => b.label).join(" and ")} {losing.length === 1 ? "has" : "have"} lost
          money, while {winning.map((b) => b.label).join(" and ")} made it. Worth a look at whether
          the 85% cut-off should move up.
        </p>
      )}
    </section>
  );
}

const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/**
 * The Daily Pick by day of the week, and the patterns being tested. A pattern only counts picks
 * made after it was written down, so it can't pass on the results it was noticed in.
 */
function Patterns({ daily }: { daily: DailyRow[] }) {
  const needs = summarise(daily).breakEven;
  const days = DAY_NAMES.map((name, i) => ({
    name,
    s: summarise(daily.filter((p) => weekdayOf(p.pick_date) === i)),
  }));
  const today = todayWAT();
  return (
    <section className="pk-detail pf-card">
      <div className="pf-card-head">
        <h2>
          Patterns
          <span
            className="pf-info"
            tabIndex={0}
            aria-label="How to read this"
            data-tip={`How to read this\nWith 7 days to compare, one of them often looks special by luck. That's why a pattern is tested only on new picks.`}
          >
            <Info size={13} aria-hidden="true" />
          </span>
        </h2>
        <span className="td-note">Daily Pick · by day of the week</span>
      </div>
      <div className="pt-body">
        <div className="pt-days">
          {days.map(({ name, s }) => (
            <div key={name} className="pt-day">
              <span className="pt-day-name">{name}</span>
              <span className="td-num pt-day-record">
                <span className="td-tone good">{s.won}</span>
                <span className="td-dash"> – </span>
                <span className="td-tone bad">{s.lost}</span>
              </span>
              <span className="pt-day-rate">
                <RateBar rate={s.winRate} needs={needs} />
              </span>
              <span className="td-num pt-day-pct">
                {s.won + s.lost ? `${s.winRate.toFixed(0)}%` : "–"}
              </span>
              <b className={`td-num td-tone ${s.profit >= 0 ? "good" : "bad"}`}>
                {money(s.profit)}
              </b>
            </div>
          ))}
        </div>
        <div className="pt-rules">
          <span className="td-label">BEING TESTED</span>
          {RULES.map((rule) => {
            const t = testRule(rule, daily, today);
            return (
              <div key={rule.id} className="pt-rule">
                <div className="pt-rule-head">
                  <b>{rule.name}</b>
                  <span className={`pt-state ${t.state}`}>
                    {
                      {
                        waiting: "Not started",
                        running: "Testing",
                        passed: "Passed",
                        failed: "Didn't pass",
                      }[t.state]
                    }
                  </span>
                </div>
                <div className="pt-pips" aria-label={`${t.won} won, ${t.lost} lost since it began`}>
                  {Array.from({ length: t.length }, (_, i) => {
                    const r = t.results[i];
                    return (
                      <span
                        key={i}
                        className={r ? (r.won ? "won" : "lost") : undefined}
                        data-tip={r ? `${dayOfDate(r.date)}\n${r.won ? "Won" : "Lost"}` : undefined}
                      />
                    );
                  })}
                </div>
                <p>
                  {t.state === "waiting" && `The first test is ${dayOfDate(t.next)}.`}
                  {t.state === "running" &&
                    (t.length === 5
                      ? `${t.won} won so far. It passes if the first 5 all win. Next: ${dayOfDate(t.next)}.`
                      : `${t.won} won, ${t.lost} lost. One loss is allowed: it passes at 9 of 10. Next: ${dayOfDate(t.next)}.`)}
                  {t.state === "passed" &&
                    (t.length === 5
                      ? "The first 5 all won. Luck alone does that about 3% of the time."
                      : "9 of the first 10 won. Luck alone does that about 1% of the time.")}
                  {t.state === "failed" && "A second loss came before 9 wins, so it didn't pass."}
                  {t.state !== "waiting" && (
                    <>
                      {" "}
                      Since it began: {t.won}W – {t.lost}L,{" "}
                      <span className={`td-num td-tone ${t.profit >= 0 ? "good" : "bad"}`}>
                        {money(t.profit)}
                      </span>{" "}
                      at ₦100 each.
                    </>
                  )}
                </p>
                <small>
                  Noticed at {t.before.won}W – {t.before.lost}L before {dayOfDate(rule.since)}.
                  Those don't count here.
                </small>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/** Longest winning and losing runs, and the run it's on now (pushes don't break a run). */
function runsOf(statuses: string[]) {
  let bestWin = 0;
  let bestLoss = 0;
  let current = { kind: "", length: 0 };
  for (const s of statuses) {
    if (s !== "won" && s !== "lost") continue;
    current = current.kind === s ? { kind: s, length: current.length + 1 } : { kind: s, length: 1 };
    if (s === "won") bestWin = Math.max(bestWin, current.length);
    else bestLoss = Math.max(bestLoss, current.length);
  }
  return { bestWin, bestLoss, current };
}
