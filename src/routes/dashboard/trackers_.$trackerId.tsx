import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Owner, Record, Steps } from "@/components/site/tracker-bits";
import { PageLoader } from "@/components/ui/page-loader";
import { money } from "@/lib/pick-format";
import {
  growth,
  isTurtle,
  multipliersOf,
  naira,
  nextStake,
  pct,
  putIn,
  stepCount,
} from "@/lib/tracker-math";
import {
  getTrackerDetail,
  type TrackerBet,
  type TrackerMove,
  type TrackerRow,
} from "@/lib/trackers.functions";
import { dayOfDate, dayWAT } from "@/lib/wat-time";

export const Route = createFileRoute("/dashboard/trackers_/$trackerId")({
  loader: ({ params }) => getTrackerDetail({ data: { trackerId: params.trackerId } }),
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: TrackerPage,
});

/** One point on the balance line: the start, each bet, or a deposit/withdrawal. */
type Point = {
  at: string;
  balance: number;
  kind: "start" | "won" | "lost" | "push" | "deposit" | "withdrawal";
  label: string;
  change: number;
};

const resultKind = (r: string): Point["kind"] =>
  r === "won" ? "won" : r === "lost" ? "lost" : "push";

function pointsOf(start: { at: string; amount: number }, bets: TrackerBet[], moves: TrackerMove[]) {
  const points: Point[] = [
    { at: start.at, balance: start.amount, kind: "start", label: "Started", change: 0 },
  ];
  const events = [
    ...bets.map((b) => ({
      at: b.settled_at ?? b.created_at,
      bet: b,
      move: null as TrackerMove | null,
    })),
    ...moves.map((m) => ({ at: m.created_at, bet: null as TrackerBet | null, move: m })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  for (const e of events) {
    if (e.bet) {
      const p = e.bet.pick;
      points.push({
        at: e.at,
        balance: Number(e.bet.bankroll_after),
        kind: resultKind(e.bet.result),
        label: p ? `${p.selection} ${p.line} @ ${Number(p.odds).toFixed(2)}` : "Daily Pick",
        change: Number(e.bet.profit),
      });
    } else if (e.move) {
      const deposit = e.move.type === "deposit";
      points.push({
        at: e.at,
        balance: Number(e.move.bankroll_after),
        kind: deposit ? "deposit" : "withdrawal",
        label: deposit ? "Deposit" : "Withdrawal",
        change: deposit ? Number(e.move.amount) : -Number(e.move.amount),
      });
    }
  }
  return points;
}

function TrackerPage() {
  const { tracker: t, owner, bets, moves } = Route.useLoaderData();
  const change = t.current_bankroll - putIn(t);
  const firstMove = moves[0];
  // The very first balance: before any bet or deposit
  const startAmount = Number(
    bets[0]?.bankroll_before ?? (firstMove ? firstMove.bankroll_before : t.starting_bankroll),
  );
  const points = useMemo(
    () => pointsOf({ at: t.created_at, amount: startAmount }, bets, moves),
    [t.created_at, startAmount, bets, moves],
  );
  const decided = t.wins + t.losses;

  return (
    <div className="pk tkp">
      <Link to="/dashboard/trackers" className="tkp-back">
        <ArrowLeft size={14} /> Edidangle
      </Link>

      <header className="tkp-head">
        <div className="pk-title">
          <span className="tk-name tkp-name">
            <h1>{t.name}</h1>
            <Owner t={t} name={owner} />
          </span>
          <p>
            {isTurtle(t) ? "Turtle · flat 5%" : `Normal · ${stepCount(t)} steps`} · started{" "}
            {dayOfDate(t.created_at.slice(0, 10))} with {naira(t.starting_bankroll)}
            {t.is_active ? "" : " · stopped"}
          </p>
        </div>
      </header>

      <div className="tkp-grid">
        <section className={`pk-detail tkp-hero ${change >= 0 ? "good" : "bad"}`}>
          <div className="tkp-hero-top">
            <div className="tk-balance tkp-balance">
              <small>Balance now</small>
              <b>{naira(t.current_bankroll)}</b>
              <span className={`td-tone ${change >= 0 ? "good" : "bad"}`}>
                {money(change)}
                <em>{pct(growth(t))}</em>
              </span>
            </div>
            <div className="tkp-mini">
              <span>Put in</span>
              <b className="td-num">{naira(putIn(t))}</b>
            </div>
          </div>
          <BalanceLine points={points} />
        </section>

        <aside className="tkp-side">
          <div className="pk-detail">
            <div className="tk-facts">
              <div className="td-pair">
                <span>Step</span>
                <Steps t={t} />
              </div>
              <div className="td-pair">
                <span>Next stake</span>
                <span className="td-num">{t.is_active ? naira(nextStake(t)) : "–"}</span>
              </div>
              <div className="td-pair">
                <span>Record</span>
                <Record t={t} />
              </div>
              <div className="td-pair">
                <span>Win rate</span>
                <span className="td-num">
                  {decided ? `${Math.round((t.wins / decided) * 100)}%` : "–"}
                </span>
              </div>
              <div className="td-pair">
                <span>Money in / out</span>
                <span className="td-num">
                  {naira(t.total_deposits || 0)} / {naira(t.total_withdrawals || 0)}
                </span>
              </div>
              <div className="td-pair">
                <span>Compounding</span>
                <span className={t.compounding_enabled ? "td-tone good" : undefined}>
                  {t.compounding_enabled ? "On" : "Off"}
                </span>
              </div>
            </div>
          </div>
          <Ladder t={t} />
        </aside>
      </div>

      <History bets={bets} moves={moves} />
    </div>
  );
}

/**
 * The balance over time: one point per bet or deposit/withdrawal, in order. Hover (or tap) for
 * what happened; deposits and withdrawals show as pale blue markers. The line draws itself in once.
 */
function BalanceLine({ points }: { points: Point[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const height = 190;
  const pad = { top: 14, right: 12, bottom: 22, left: 12 };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (points.length < 2) {
    return <p className="td-empty tkp-chart-empty">The line starts after its first Daily Pick.</p>;
  }

  const values = points.map((p) => p.balance);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || Math.max(1, high * 0.05);
  const x = (i: number) =>
    pad.left + (i / (points.length - 1)) * Math.max(1, width - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - (v - low) / span) * (height - pad.top - pad.bottom);
  const line = points
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`)
    .join("");
  const area = `${line}L${x(points.length - 1).toFixed(1)},${height - pad.bottom}L${x(0).toFixed(1)},${height - pad.bottom}Z`;
  const startY = y(points[0].balance);
  const shown = hover === null ? null : points[hover];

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
      className="tkp-chart"
      onPointerMove={onMove}
      onPointerDown={onMove}
      onPointerLeave={() => setHover(null)}
    >
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Balance over time">
          <defs>
            <linearGradient id="tkp-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00c734" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#00c734" stopOpacity="0" />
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
            y1={startY}
            y2={startY}
            className="tkp-start-line"
          />
          <path d={area} fill="url(#tkp-fill)" className="tkp-area" />
          <path d={line} className="tkp-line" pathLength={1} />
          {points.map((p, i) =>
            p.kind === "deposit" || p.kind === "withdrawal" ? (
              <rect
                key={i}
                x={x(i) - 4}
                y={y(p.balance) - 4}
                width={8}
                height={8}
                transform={`rotate(45 ${x(i)} ${y(p.balance)})`}
                className="tkp-move"
              />
            ) : null,
          )}
          <circle
            cx={x(points.length - 1)}
            cy={y(points[points.length - 1].balance)}
            r={4}
            className="tkp-end"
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
                cy={y(shown.balance)}
                r={5}
                className={`tkp-dot ${shown.kind}`}
              />
            </>
          )}
          <text x={pad.left} y={height - 6} className="tkp-axis">
            {dayWAT(points[0].at)}
          </text>
          <text x={width - pad.right} y={height - 6} textAnchor="end" className="tkp-axis">
            {dayWAT(points[points.length - 1].at)}
          </text>
        </svg>
      )}
      {shown && hover !== null && (
        <div
          className="tkp-tip"
          style={{ left: Math.min(Math.max(x(hover), 80), Math.max(80, width - 80)) }}
          role="status"
        >
          <span className="tkp-tip-day">{dayWAT(shown.at)}</span>
          <span>{shown.label}</span>
          {shown.kind !== "start" && (
            <span
              className={`td-tone ${shown.change > 0 ? "good" : shown.change < 0 ? "bad" : "mute"}`}
            >
              {shown.kind === "push" ? "Push · ₦0" : money(shown.change)}
            </span>
          )}
          <b className="td-num">{naira(shown.balance)}</b>
        </div>
      )}
    </div>
  );
}

/** Every step's stake, with the current one lit. Turtle has no steps. */
function Ladder({ t }: { t: TrackerRow }) {
  if (isTurtle(t)) {
    return (
      <div className="pk-detail">
        <span className="td-label">STAKE</span>
        <p className="td-sub">
          A flat 5% on every pick: {naira(nextStake(t))}
          {t.compounding_enabled
            ? ", recalculated from the balance after each win."
            : " of the start."}
        </p>
      </div>
    );
  }
  const multipliers = multipliersOf(t);
  let total = 0;
  return (
    <div className="pk-detail">
      <span className="td-label">STAKE LADDER</span>
      <div className="tkp-ladder">
        {multipliers.map((m, i) => {
          const stake = Math.round(t.base_stake * m);
          total += stake;
          const on = i + 1 === t.current_level;
          return (
            <div
              key={i}
              className={`tkp-rung${on ? " on" : ""}${i + 1 < t.current_level ? " past" : ""}`}
            >
              <span>Step {i + 1}</span>
              <b className="td-num">{naira(stake)}</b>
              <small className="td-num">{naira(total)} total</small>
            </div>
          );
        })}
      </div>
      <small className="td-note">
        A win goes back to step 1; a loss moves up one step. The total is what a run of losses costs
        to that step.
      </small>
    </div>
  );
}

/** Bets and money in/out, newest first. Also the table view of the chart. */
function History({ bets, moves }: { bets: TrackerBet[]; moves: TrackerMove[] }) {
  const [tab, setTab] = useState<"bets" | "money">("bets");
  const rows = tab === "bets" ? [...bets].reverse() : [...moves].reverse();
  return (
    <section className="pk-main tkp-history">
      <div className="tkp-history-head">
        <h2>History</h2>
        <div className="pk-tabs" role="group" aria-label="History">
          <button
            type="button"
            aria-pressed={tab === "bets"}
            className={tab === "bets" ? "on" : undefined}
            onClick={() => setTab("bets")}
          >
            Bets <span>{bets.length}</span>
          </button>
          <button
            type="button"
            aria-pressed={tab === "money"}
            className={tab === "money" ? "on" : undefined}
            onClick={() => setTab("money")}
          >
            Money in & out <span>{moves.length}</span>
          </button>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="pk-empty">
          {tab === "bets" ? "No bets yet." : "No deposits or withdrawals yet."}
        </p>
      ) : (
        <div className="pk-scroll tkp-scroll">
          <table className="pk-table">
            <thead>
              {tab === "bets" ? (
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Pick</th>
                  <th scope="col">Step</th>
                  <th scope="col" className="pk-num">
                    Stake
                  </th>
                  <th scope="col">Result</th>
                  <th scope="col" className="pk-num">
                    Change
                  </th>
                  <th scope="col" className="pk-num">
                    Balance
                  </th>
                </tr>
              ) : (
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Type</th>
                  <th scope="col" className="pk-num">
                    Amount
                  </th>
                  <th scope="col" className="pk-num">
                    Balance after
                  </th>
                  <th scope="col">Note</th>
                </tr>
              )}
            </thead>
            <tbody>
              {tab === "bets"
                ? (rows as TrackerBet[]).map((b) => {
                    const tone = b.result === "won" ? "good" : b.result === "lost" ? "bad" : "mute";
                    return (
                      <tr key={b.id}>
                        <td className="pk-date">
                          {b.pick ? dayOfDate(b.pick.pick_date) : dayWAT(b.created_at)}
                        </td>
                        <td>
                          <span className="pk-open tkp-pick">
                            <span>
                              {b.pick ? `${b.pick.away_team} @ ${b.pick.home_team}` : "Daily Pick"}
                            </span>
                            <small>
                              {b.pick
                                ? `${b.pick.selection} ${b.pick.line} @ ${Number(b.pick.odds).toFixed(2)}`
                                : ""}
                            </small>
                          </span>
                        </td>
                        <td className="pk-time">{b.level}</td>
                        <td className="pk-num">{naira(b.stake)}</td>
                        <td>
                          <span className={`pk-result td-tone ${tone}`}>
                            <i className={`pk-dot ${tone}`} />
                            {b.result === "won" ? "Won" : b.result === "lost" ? "Lost" : "Push"}
                          </span>
                        </td>
                        <td className={`pk-num td-tone ${tone}`}>
                          {tone === "mute" ? "₦0" : money(Number(b.profit))}
                        </td>
                        <td className="pk-num">{naira(b.bankroll_after)}</td>
                      </tr>
                    );
                  })
                : (rows as TrackerMove[]).map((m) => {
                    const deposit = m.type === "deposit";
                    return (
                      <tr key={m.id}>
                        <td className="pk-date">{dayWAT(m.created_at)}</td>
                        <td>
                          <span className={`tk-owner ${deposit ? "yours" : "user"}`}>
                            {deposit ? "Deposit" : "Withdrawal"}
                          </span>
                        </td>
                        <td className={`pk-num td-tone ${deposit ? "good" : "bad"}`}>
                          {money(deposit ? Number(m.amount) : -Number(m.amount))}
                        </td>
                        <td className="pk-num">{naira(m.bankroll_after)}</td>
                        <td className="tkp-note">{m.note ?? ""}</td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
