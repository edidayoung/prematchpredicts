import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  Trash2,
} from "lucide-react";
import { staffFetch } from "@/lib/staff-fetch";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { SwipeRow } from "@/components/site/swipe-row";
import { Owner, Record, Steps } from "@/components/site/tracker-bits";
import { PageLoader } from "@/components/ui/page-loader";
import { matchName, money } from "@/lib/pick-format";
import { replayCompounding, type Replay } from "@/lib/compounding-check";
import {
  growth,
  heatColor,
  heatOf,
  isTurtle,
  multipliersOf,
  naira,
  nextStake,
  pct,
  profitMade,
  putIn,
  takenOut,
  stepCount,
} from "@/lib/tracker-math";
import { forgetLast, neighboursOf, rememberLast, type Neighbour } from "@/lib/tracker-order";
import {
  getTrackerDetail,
  type TrackerBet,
  type TrackerMove,
  type TrackerRow,
} from "@/lib/trackers.functions";
import { noteBeside, useChartTouch } from "@/lib/use-chart-touch";
import { dayOfDate, dayWAT } from "@/lib/wat-time";
import { projectTracker, type PastPick } from "@/lib/tracker-sim";
import { deleteTestTracker, setTrackerPaused } from "@/lib/tracker-actions.functions";
import {
  deleteProfitRule,
  getProfitRules,
  runProfitRules,
  saveProfitRule,
  takeProfitNow,
  withdrawMoney,
} from "@/lib/take-profit.functions";
import {
  amountToTake,
  profitInside,
  ruleInWords,
  stakeAfterWithdrawal,
  WEEKDAYS,
  type ProfitRule,
  type Take,
  type Trigger,
} from "@/lib/take-profit-rules";

export const Route = createFileRoute("/dashboard/edidangle_/$trackerId")({
  loader: async ({ params }) => {
    // Any automatic take-profit rule that's due runs first, so the page shows the balance after it
    await runProfitRules().catch(() => undefined);
    const [detail, rules] = await Promise.all([
      getTrackerDetail({ data: { trackerId: params.trackerId } }),
      getProfitRules({ data: { trackerId: params.trackerId } }).catch(() => [] as ProfitRule[]),
    ]);
    return { ...detail, rules };
  },
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: TrackerPage,
  // Moving to the next tracker starts its page afresh: no half-typed amounts carried over
  remountDeps: ({ params }) => params,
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
  const { tracker: t, owner, maker, bets, moves, history, rules } = Route.useLoaderData();
  const { me } = Route.useRouteContext();
  // Super admins manage any test tracker; Admins only the ones they made
  const canManage = !t.user_id && (me.role === "super_admin" || t.created_by === me.userId);
  const madeBy = t.user_id ? null : t.created_by === me.userId ? "you" : maker;
  // Profit includes money already taken out
  const change = profitMade(t);
  const firstMove = moves[0];
  // The very first balance: before any bet or deposit
  const startAmount = Number(
    bets[0]?.bankroll_before ?? (firstMove ? firstMove.bankroll_before : t.starting_bankroll),
  );
  const points = useMemo(
    () => pointsOf({ at: t.created_at, amount: startAmount }, bets, moves),
    [t.created_at, startAmount, bets, moves],
  );
  // The same picks with compounding on, and off, from the start
  const replays = useMemo(
    () => ({
      on: replayCompounding(t, startAmount, bets, moves, true),
      off: replayCompounding(t, startAmount, bets, moves, false),
    }),
    [t, startAmount, bets, moves],
  );
  const decided = t.wins + t.losses;
  const router = useRouter();
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);

  // A short note says what changed, then fades after 10 seconds
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(timer);
  }, [notice]);

  // The page opens at its top. Going back to Edidangle lands on this tracker's card.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.closest(".cr-scroll")?.scrollTo(0, 0);
    rememberLast(t.id);
    return () => {
      if (!window.location.pathname.startsWith("/dashboard/edidangle")) forgetLast();
    };
  }, [t.id]);
  const [around] = useState(() => neighboursOf(t.id));

  async function changed(text: string) {
    setNotice({ text, id: Date.now() });
    await router.invalidate();
  }

  return (
    <div className="pk tkp" ref={top}>
      {notice && (
        <p key={notice.id} className="td-saved tkp-notice" role="status">
          {notice.text}
        </p>
      )}
      <div className="tkp-nav">
        <Link to="/dashboard/edidangle" className="tkp-back" aria-label="Back to Edidangle">
          <span className="tkp-back-icon" aria-hidden="true">
            <ArrowLeft size={15} />
          </span>
          <span>
            Back<span className="tkp-back-to"> to Edidangle</span>
          </span>
        </Link>
        {around && (
          <nav className="tkp-around" aria-label="Other trackers">
            <Arrow to={around.previous} label="Previous" icon={<ChevronLeft size={17} />} />
            <span className="td-num">
              {around.place} of {around.total}
            </span>
            <Arrow to={around.next} label="Next" icon={<ChevronRight size={17} />} />
          </nav>
        )}
      </div>

      <header className="tkp-head">
        <div className="pk-title">
          <span className="tk-name tkp-name">
            <h1>{t.name}</h1>
            <Owner t={t} name={owner} />
          </span>
          <p>
            {isTurtle(t) ? "Turtle · flat 5%" : `Normal · ${stepCount(t)} steps`} · started{" "}
            {dayOfDate(t.created_at.slice(0, 10))} with {naira(t.starting_bankroll)}
            {madeBy ? ` · made by ${madeBy}` : ""}
            {t.paused_at ? " · paused" : t.is_active ? "" : " · stopped"}
          </p>
        </div>
      </header>

      <div className="tkp-grid">
        {/* Left: the chart, with compounding under it. Right: numbers, money, the stake ladder. */}
        <div className="tkp-left">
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
                {takenOut(t) > 0 && (
                  <>
                    <span>Taken out</span>
                    <b className="td-num td-tone good">{naira(takenOut(t))}</b>
                  </>
                )}
              </div>
            </div>
            <BalanceLine points={points} />
          </section>
          {/* Phones: money and compounding share one swipe row under the chart */}
          {!t.user_id && (
            <div className="tkp-phone-only">
              <SwipeRow className="tkp-swipe" label="Money and compounding">
                <MoneyCard t={t} rules={rules} canManage={canManage} onChanged={changed} />
                <CompoundingCard t={t} replays={replays} onChanged={changed} />
              </SwipeRow>
            </div>
          )}
          {!t.user_id && (
            <div className="tkp-not-phone">
              <CompoundingCard t={t} replays={replays} onChanged={changed} />
            </div>
          )}
          {t.user_id && <CompoundingCard t={t} replays={replays} />}
          {t.is_active && <ProjectionCard t={t} history={history} />}
        </div>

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
          {t.user_id && (
            <div className="pk-detail">
              <span className="td-label">MONEY & SETTINGS</span>
              <p className="td-sub">
                This is a customer's tracker: they switch compounding from their own dashboard.
                Money can't be added or taken out of customers' trackers.
              </p>
            </div>
          )}
          {!t.user_id && (
            <div className="tkp-not-phone">
              <MoneyCard t={t} rules={rules} canManage={canManage} onChanged={changed} />
            </div>
          )}
          {canManage && <ManageCard t={t} onChanged={changed} />}
          <Ladder t={t} />
        </aside>
      </div>

      <History bets={bets} moves={moves} />
    </div>
  );
}

/** An arrow to the tracker before or after this one, in the list's order. */
function Arrow({ to, label, icon }: { to: Neighbour | null; label: string; icon: ReactNode }) {
  if (!to) {
    return (
      <span className="tkp-step end" aria-hidden="true">
        {icon}
      </span>
    );
  }
  return (
    <Link
      to="/dashboard/edidangle/$trackerId"
      params={{ trackerId: to.id }}
      className="tkp-step"
      aria-label={`${label}: ${to.name}`}
      data-tip={to.name}
    >
      {icon}
    </Link>
  );
}

/**
 * The balance over time: one point per bet or deposit/withdrawal, in order. Hover (or tap) for
 * what happened; deposits and withdrawals show as pale blue markers. The line draws itself in once.
 */
function BalanceLine({ points }: { points: Point[] }) {
  const height = 190;
  const pad = { top: 14, right: 12, bottom: 22, left: 12 };
  const { box, width, hover, touch } = useChartTouch(points.length, pad.left);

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

  return (
    <div ref={box} className="tkp-chart" {...touch}>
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
        <div className="tkp-tip" style={noteBeside(x(hover), width)} role="status">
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
  const heat = heatOf(t);
  let total = 0;
  return (
    <div className="pk-detail">
      <span className="td-label">STAKE LADDER</span>
      <div className="tkp-ladder">
        {multipliers.map((m, i) => {
          const stake = Math.round(t.base_stake * m);
          total += stake;
          const on = i === heat.at;
          const short = t.is_active && i >= heat.reach;
          return (
            <div
              key={i}
              className={`tkp-rung${on ? " on" : ""}${i < heat.at ? " past" : ""}${short ? " short" : ""}${t.is_active ? "" : " off"}`}
              style={
                {
                  "--from": heatColor(heat.steps[i - 1] ?? 0),
                  "--to": heatColor(heat.steps[i]),
                  "--i": i,
                } as CSSProperties
              }
            >
              <span>Step {i + 1}</span>
              <b className="td-num">{naira(stake)}</b>
              <small className="td-num">{short ? "can't cover" : `${naira(total)} total`}</small>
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
                              {b.pick
                                ? matchName(b.pick.home_team, b.pick.away_team)
                                : "Daily Pick"}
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
                    const label = deposit
                      ? "Deposit"
                      : m.source === "auto"
                        ? "Auto take profit"
                        : m.source === "take_profit"
                          ? "Took profit"
                          : "Withdrawal";
                    return (
                      <tr key={m.id}>
                        <td className="pk-date">{dayWAT(m.created_at)}</td>
                        <td>
                          <span className={`tk-owner ${deposit ? "yours" : "user"}`}>{label}</span>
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

/** Sends one action to the tracker route; an error comes back as a thrown message. */
async function trackerAction(body: Record<string, unknown>) {
  const response = await staffFetch("/api/edidangle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error) {
    const error = new Error(result.error || "It didn't go through. Try again.") as Error & {
      rebase?: number;
    };
    if (result.requiresRebase) error.rebase = Number(result.newBaseStake);
    throw error;
  }
  return result;
}

/**
 * Deposit or withdraw on a test tracker, with the server's rules: at least ₦100; withdrawals only
 * on step 1 and never more than the balance; if what's left can't cover the ladder, it asks
 * before lowering the base stake.
 */
function MoneyCard({
  t,
  rules,
  canManage,
  onChanged,
}: {
  t: TrackerRow;
  rules: ProfitRule[];
  canManage: boolean;
  onChanged: (text: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<"deposit" | "withdraw" | "profit" | null>(null);
  const [amount, setAmount] = useState("");
  const [take, setTake] = useState<Take>("all_profit");
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // A second tap confirms taking profit; it resets after a few seconds
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  const value = Number(amount) || 0;
  const onStepOne = isTurtle(t) || t.current_level === 1;
  const inside = Math.floor(profitInside(t));
  const profitAmount = amountToTake(t, take);
  // What's left and the next stake, worked out the same way the server does it
  const out = mode === "profit" ? profitAmount : mode === "withdraw" ? value : 0;
  const after = out > 0 ? stakeAfterWithdrawal(t, t.current_bankroll - out) : null;
  const tooMuch = mode === "withdraw" && value > t.current_bankroll;
  const ready =
    !busy &&
    (mode === "profit"
      ? onStepOne && profitAmount >= 100 && !after?.tooSmall
      : value >= 100 && !tooMuch && !(mode === "withdraw" && after?.tooSmall));

  function open(next: "deposit" | "withdraw" | "profit") {
    setMode(mode === next ? null : next);
    setAmount("");
    setProblem(null);
    setArmed(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || !mode) return;
    if (mode === "profit" && !armed) {
      setArmed(true);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      let done: string;
      if (mode === "deposit") {
        await trackerAction({ action: "deposit", trackerId: t.id, amount: value });
        done = `Deposited ${naira(value)}`;
      } else if (mode === "withdraw") {
        const w = await withdrawMoney({
          data: { trackerId: t.id, amount: value, acceptLower: true },
        });
        done = `Withdrew ${naira(w.amount)}${w.lowered ? `; the stake is now ${naira(w.stakeAfter)}` : ""}`;
      } else {
        const w = await takeProfitNow({ data: { trackerId: t.id, take } });
        done = `Took ${naira(w.amount)} of profit out${w.lowered ? `; the stake is back to ${naira(w.stakeAfter)}` : ""}`;
      }
      setMode(null);
      setAmount("");
      setArmed(false);
      setBusy(false);
      await onChanged(`${done}. The balance is updated.`);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "It didn't go through. Try again.");
      setBusy(false);
      setArmed(false);
    }
  }

  const stakeNote = after
    ? after.tooSmall
      ? `That would bring the stake under ₦100, so it can't come out.`
      : `Leaves ${naira(t.current_bankroll - out)} · next stake ${naira(after.nextStake)}${after.lowered ? " (lowered so every step is still covered)" : ""}`
    : null;

  return (
    <div className="pk-detail">
      <span className="td-label">MONEY</span>
      <AutoRules t={t} rules={rules} canManage={canManage} onChanged={onChanged} />
      <div className="tp-facts">
        <span>
          Put in <b className="td-num">{naira(putIn(t))}</b>
        </span>
        <span>
          Taken out <b className="td-num">{naira(takenOut(t))}</b>
        </span>
        <span>
          Profit inside <b className="td-num td-tone good">{naira(inside)}</b>
        </span>
      </div>
      <div className="td-ask-row">
        <button
          type="button"
          className={`td-choice good${mode === "profit" ? " picked" : ""}`}
          onClick={() => open("profit")}
          aria-expanded={mode === "profit"}
          disabled={!onStepOne || inside < 100}
          data-tip={
            !onStepOne
              ? "Profit comes out on step 1"
              : inside < 100
                ? "No profit above what was put in yet"
                : undefined
          }
        >
          Take profit
        </button>
        <button
          type="button"
          className={`td-choice${mode === "withdraw" ? " picked" : ""}`}
          onClick={() => open("withdraw")}
          aria-expanded={mode === "withdraw"}
          disabled={!onStepOne}
          data-tip={onStepOne ? undefined : "Withdrawals open on step 1"}
        >
          Withdraw
        </button>
        <button
          type="button"
          className={`td-choice${mode === "deposit" ? " picked" : ""}`}
          onClick={() => open("deposit")}
          aria-expanded={mode === "deposit"}
        >
          Deposit
        </button>
      </div>
      {!onStepOne && !mode && (
        <small className="td-note">Money comes out again once it's back on step 1.</small>
      )}

      {mode === "profit" && (
        <form className="tkp-money" onSubmit={submit}>
          <div className="pk-tabs" role="group" aria-label="How much profit">
            {(
              [
                ["all_profit", `All · ${naira(amountToTake(t, "all_profit"))}`],
                ["half_profit", `Half · ${naira(amountToTake(t, "half_profit"))}`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={take === id}
                className={take === id ? "on" : undefined}
                onClick={() => {
                  setTake(id);
                  setArmed(false);
                }}
                disabled={busy}
              >
                {label}
              </button>
            ))}
          </div>
          <small className={`td-note${after?.tooSmall ? " tkp-warn" : ""}`}>
            Only the profit above the {naira(putIn(t))} put in. {stakeNote}
          </small>
          <button type="submit" className="td-save" disabled={!ready}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null}
            {busy
              ? "Taking it out…"
              : armed
                ? `Tap again to take ${naira(profitAmount)}`
                : `Take ${naira(profitAmount)}`}
          </button>
          {problem && <small className="td-problem">{problem}</small>}
        </form>
      )}

      {(mode === "deposit" || mode === "withdraw") && (
        <form className="tkp-money" onSubmit={submit}>
          <label className="tk-field">
            <span>{mode === "deposit" ? "Amount to add" : "Amount to take out"}</span>
            <span className="tk-money">
              <b>₦</b>
              <input
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 10))}
                placeholder="100"
                autoFocus
                disabled={busy}
              />
            </span>
          </label>
          <small className={`td-note${tooMuch || after?.tooSmall ? " tkp-warn" : ""}`}>
            {tooMuch
              ? `That's more than the balance (${naira(t.current_bankroll)}).`
              : value > 0 && value < 100
                ? "At least ₦100."
                : mode === "deposit"
                  ? `New balance ${naira(t.current_bankroll + value)}.`
                  : (stakeNote ?? `Leaves ${naira(t.current_bankroll)}.`)}
          </small>
          <button type="submit" className="td-save" disabled={!ready}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null}
            {busy
              ? "Saving…"
              : mode === "deposit"
                ? "Deposit"
                : after?.lowered
                  ? "Withdraw · lowers the stake"
                  : "Withdraw"}
          </button>
          {problem && <small className="td-problem">{problem}</small>}
        </form>
      )}
    </div>
  );
}

const TRIGGER_LABELS: [Trigger, string][] = [
  ["every_day", "Every day"],
  ["every_week", "Every week"],
  ["profit_pct", "Profit reaches %"],
  ["profit_amount", "Profit reaches ₦"],
];
const TAKE_LABELS: [Take, string][] = [
  ["all_profit", "All the profit"],
  ["half_profit", "Half"],
  ["fixed", "A fixed amount"],
];

type RuleDraft = {
  id?: string;
  enabled: boolean;
  trigger: Trigger;
  weekday: number;
  threshold: string;
  take: Take;
  fixed: string;
};

const draftOf = (r?: ProfitRule): RuleDraft => ({
  id: r?.id,
  enabled: r?.enabled ?? true,
  trigger: r?.trigger ?? "every_week",
  weekday: r?.weekday ?? 0,
  threshold: r?.threshold != null ? String(r.threshold) : "",
  take: r?.take ?? "all_profit",
  fixed: r?.fixed_amount != null ? String(r.fixed_amount) : "",
});

/**
 * Automatic take profit, at the top of the Money card: up to 5 rules, each a "when" and a "how
 * much". They run when Today or Edidangle opens, only on step 1, never from the money put in, and
 * at most once a day each. A rule that's due while the tracker is on a higher step waits and runs
 * once it's back on step 1. Anyone can see them; only whoever manages the tracker can change them.
 */
function AutoRules({
  t,
  rules,
  canManage,
  onChanged,
}: {
  t: TrackerRow;
  rules: ProfitRule[];
  canManage: boolean;
  onChanged: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  // Closed by default: one line with how many rules are on. Opens to show them (and stays open
  // while a rule is being added or edited).
  const [open, setOpen] = useState(false);
  const showBody = open || draft !== null;
  const rulesOn = rules.filter((r) => r.enabled).length;
  const summary =
    rules.length === 0
      ? "No rules yet"
      : rulesOn === 0
        ? `${rules.length} ${rules.length === 1 ? "rule" : "rules"}, all off`
        : `${rulesOn} ${rulesOn === 1 ? "rule" : "rules"} on`;
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const needsThreshold =
    draft && (draft.trigger === "profit_pct" || draft.trigger === "profit_amount");
  const draftReady =
    !!draft &&
    (!needsThreshold || Number(draft.threshold) > 0) &&
    (draft.take !== "fixed" || Number(draft.fixed) >= 100);

  async function save(next: RuleDraft, text: string) {
    setBusy(next.id ?? "new");
    setProblem(null);
    try {
      await saveProfitRule({
        data: {
          trackerId: t.id,
          rule: {
            id: next.id,
            enabled: next.enabled,
            trigger: next.trigger,
            weekday: next.weekday,
            threshold: Number(next.threshold) || null,
            take: next.take,
            fixed_amount: Number(next.fixed) || null,
          },
        },
      });
      setDraft(null);
      setBusy(null);
      await onChanged(text);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "It wasn't saved. Try again.");
      setBusy(null);
    }
  }

  async function remove(rule: ProfitRule) {
    setBusy(rule.id);
    setProblem(null);
    try {
      await deleteProfitRule({ data: { trackerId: t.id, ruleId: rule.id } });
      setBusy(null);
      await onChanged("The rule is removed.");
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "It wasn't removed. Try again.");
      setBusy(null);
    }
  }

  const words = (d: RuleDraft) =>
    ruleInWords({
      trigger: d.trigger,
      weekday: d.weekday,
      threshold: Number(d.threshold) || 0,
      take: d.take,
      fixed_amount: Number(d.fixed) || 0,
    });

  return (
    <div className={`tp-auto${showBody ? " open" : ""}`}>
      <div className="tp-rules-head">
        {rules.length > 0 ? (
          <button
            type="button"
            className="tp-auto-toggle"
            aria-expanded={showBody}
            onClick={() => {
              if (showBody) setDraft(null);
              setOpen(!showBody);
            }}
          >
            <span className="tp-auto-title">Auto take profit</span>
            <span className="tp-auto-sum">· {summary}</span>
            <ChevronDown size={14} aria-hidden="true" className="tp-chev" />
          </button>
        ) : (
          <span className="tp-auto-toggle">
            <span className="tp-auto-title">Auto take profit</span>
            <span className="tp-auto-sum">· {summary}</span>
          </span>
        )}
        {canManage && !draft && rules.length < 5 && (showBody || rules.length === 0) && (
          <button type="button" className="td-choice good" onClick={() => setDraft(draftOf())}>
            Add a rule
          </button>
        )}
      </div>

      {showBody && rules.length > 0 && (
        <ul className="tp-rule-list">
          {rules.map((r) => (
            <li key={r.id} className={r.enabled ? undefined : "off"}>
              {canManage ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={r.enabled}
                  aria-label={`${r.enabled ? "Turn off" : "Turn on"}: ${ruleInWords(r)}`}
                  className="tp-switch"
                  disabled={busy !== null}
                  onClick={() =>
                    save(
                      { ...draftOf(r), enabled: !r.enabled },
                      r.enabled ? "The rule is off." : "The rule is on.",
                    )
                  }
                >
                  <i />
                </button>
              ) : (
                <span
                  className={`tp-dot${r.enabled ? " on" : ""}`}
                  aria-label={r.enabled ? "On" : "Off"}
                />
              )}
              <span className="tp-rule-words">
                <b>{ruleInWords(r)}</b>
                <small>
                  {r.last_run_on ? `Last checked ${dayOfDate(r.last_run_on)}` : "Hasn't run yet"}
                </small>
              </span>
              {canManage && (
                <span className="tp-rule-acts">
                  <button
                    type="button"
                    className="tp-icon"
                    onClick={() => setDraft(draftOf(r))}
                    disabled={busy !== null}
                    aria-label={`Edit: ${ruleInWords(r)}`}
                    data-tip="Edit"
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="tp-icon bad"
                    onClick={() => remove(r)}
                    disabled={busy !== null}
                    aria-label={`Remove: ${ruleInWords(r)}`}
                    data-tip="Remove"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {draft && (
        <form
          className="tp-rule-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (draftReady) save(draft, draft.id ? "The rule is saved." : "The rule is added.");
          }}
        >
          <span className="td-label">WHEN</span>
          <div className="pk-tabs tp-wrap" role="group" aria-label="When it runs">
            {TRIGGER_LABELS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={draft.trigger === id}
                className={draft.trigger === id ? "on" : undefined}
                onClick={() => setDraft({ ...draft, trigger: id })}
              >
                {label}
              </button>
            ))}
          </div>
          {draft.trigger === "every_week" && (
            <div className="pk-tabs tp-wrap" role="group" aria-label="Day of the week">
              {WEEKDAYS.map((day, i) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={draft.weekday === i}
                  aria-label={day}
                  className={draft.weekday === i ? "on" : undefined}
                  onClick={() => setDraft({ ...draft, weekday: i })}
                >
                  {day.slice(0, 3)}
                </button>
              ))}
            </div>
          )}
          {needsThreshold && (
            <label className="tk-field">
              <span>
                {draft.trigger === "profit_pct" ? "Profit reaches (%)" : "Profit reaches (₦)"}
              </span>
              <span className="tk-money">
                <b>{draft.trigger === "profit_pct" ? "%" : "₦"}</b>
                <input
                  inputMode="decimal"
                  value={draft.threshold}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      threshold: e.target.value.replace(/[^\d.]/g, "").slice(0, 10),
                    })
                  }
                  placeholder={draft.trigger === "profit_pct" ? "10" : "20000"}
                />
              </span>
            </label>
          )}
          <span className="td-label">HOW MUCH</span>
          <div className="pk-tabs tp-wrap" role="group" aria-label="How much it takes">
            {TAKE_LABELS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={draft.take === id}
                className={draft.take === id ? "on" : undefined}
                onClick={() => setDraft({ ...draft, take: id })}
              >
                {label}
              </button>
            ))}
          </div>
          {draft.take === "fixed" && (
            <label className="tk-field">
              <span>Amount each time</span>
              <span className="tk-money">
                <b>₦</b>
                <input
                  inputMode="numeric"
                  value={draft.fixed}
                  onChange={(e) =>
                    setDraft({ ...draft, fixed: e.target.value.replace(/\D/g, "").slice(0, 10) })
                  }
                  placeholder="10000"
                />
              </span>
            </label>
          )}
          <p className="tp-preview">{words(draft)}</p>
          <small className="td-note">
            Only on step 1, never from the money put in, at most once a day. Checked whenever Today
            or Edidangle opens.
          </small>
          {problem && <small className="td-problem">{problem}</small>}
          <div className="td-ask-row">
            <button type="submit" className="td-save" disabled={!draftReady || busy !== null}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : null}
              {draft.id ? "Save rule" : "Add rule"}
            </button>
            <button
              type="button"
              className="td-choice"
              onClick={() => setDraft(null)}
              disabled={busy !== null}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {!draft && problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}

type Replays = { on: Replay | null; off: Replay | null };

/**
 * Compounding: stakes grow with the balance after each win. Turning it on asks to confirm, because
 * the server keeps it on for 7 days before it can be turned off again. Beside the switch: what this
 * tracker would have now with the other setting. Without onChanged (a customer's tracker) there is
 * no switch.
 */
function CompoundingCard({
  t,
  replays,
  onChanged,
}: {
  t: TrackerRow;
  replays: Replays;
  onChanged?: (text: string) => Promise<void>;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!armed || busy) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed, busy]);

  const unlockAt = t.compounding_enabled_at
    ? new Date(t.compounding_enabled_at).getTime() + 7 * 24 * 60 * 60 * 1000
    : 0;
  const daysLeft = t.compounding_enabled ? Math.ceil((unlockAt - Date.now()) / 86400000) : 0;
  const locked = t.compounding_enabled && daysLeft > 0;

  async function toggle() {
    if (busy || locked || !onChanged) return;
    if (!armed) {
      setArmed(true);
      setProblem(null);
      return;
    }
    setBusy(true);
    try {
      const result = await trackerAction({
        action: "toggle_compounding",
        trackerId: t.id,
        enabled: !t.compounding_enabled,
      });
      setArmed(false);
      setBusy(false);
      const raised =
        !t.compounding_enabled &&
        result.newBaseStake &&
        Number(result.newBaseStake) !== Number(t.base_stake)
          ? ` The base stake is now ${naira(Number(result.newBaseStake))}.`
          : "";
      await onChanged(`Compounding is ${t.compounding_enabled ? "off" : "on"}.${raised}`);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "It didn't go through. Try again.");
      setBusy(false);
      setArmed(false);
    }
  }

  return (
    <div className="pk-detail tkp-comp">
      <div className="tkp-comp-in">
        <div className="tkp-comp-set">
          <div className="td-pair">
            <span className="td-label">COMPOUNDING</span>
            <span className={`tkp-state${t.compounding_enabled ? " on" : ""}`}>
              {t.compounding_enabled ? "On" : "Off"}
            </span>
          </div>
          <p className="td-sub">
            {t.compounding_enabled
              ? isTurtle(t)
                ? "The 5% stake is worked out again from the balance after each win."
                : "After each win, the base stake grows with the balance. It never goes down."
              : onChanged
                ? "Stakes stay as they are. Turning it on lets them grow with the balance after each win."
                : "Stakes stay as they are, whatever the balance does."}
          </p>
          {!onChanged ? null : locked ? (
            <small className="td-note">
              It can be turned off in {daysLeft} {daysLeft === 1 ? "day" : "days"} (it stays on for
              7 days once turned on).
            </small>
          ) : (
            <button
              type="button"
              className={`td-choice${t.compounding_enabled ? "" : " good"}${armed ? " armed" : ""}`}
              onClick={toggle}
              disabled={busy}
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : null}
              {armed
                ? t.compounding_enabled
                  ? "Confirm: turn off"
                  : "Confirm: on for at least 7 days"
                : t.compounding_enabled
                  ? "Turn off"
                  : "Turn on"}
            </button>
          )}
          {problem && <small className="td-problem">{problem}</small>}
        </div>
        <WhatIf t={t} replays={replays} />
      </div>
    </div>
  );
}

/**
 * The same picks, deposits and withdrawals with the other compounding setting, beside the balance it
 * really has: how much more or less that would have made by now, and what it would have cost.
 */
function WhatIf({ t, replays }: { t: TrackerRow; replays: Replays }) {
  const on = t.compounding_enabled;
  const other = on ? replays.off : replays.on;
  const put = putIn(t);
  if (!other || put <= 0) {
    return (
      <div className="tkp-if">
        <span className="td-label">{on ? "WITHOUT IT" : "IF IT WAS ON"}</span>
        <p className="td-sub">
          {t.wins > 0 && t.total_withdrawals > 0
            ? "It can't be compared: money was taken out that it would not have had."
            : "Nothing to compare yet. Compounding only changes stakes after a win."}
        </p>
      </div>
    );
  }

  const now = Number(t.current_bankroll);
  const growthOf = (balance: number) => ((balance - put) / put) * 100;
  const gap = Math.round(on ? now - other.balance : other.balance - now);
  const full = Math.max(now, other.balance, put);
  const rows = [
    { name: on ? "On, as it is" : "Off, as it is", balance: now, real: true },
    { name: on ? "Never turned on" : "On from the start", balance: other.balance, real: false },
  ];
  // Turned on part-way: what the whole run would have made with it
  const whole = on && replays.on && !replays.on.stopped ? growthOf(replays.on.balance) : null;
  const wholeDiffers = whole !== null && Math.abs(whole - growthOf(now)) >= 0.1;

  return (
    <div className="tkp-if">
      <span className="td-label">{on ? "WITHOUT IT" : "IF IT WAS ON"}</span>
      {rows.map((row) => (
        <div key={row.name} className={`tkp-if-row${row.real ? "" : " other"}`}>
          <span>{row.name}</span>
          <b className="td-num">{naira(row.balance)}</b>
          <i className={`td-tone ${row.balance >= put ? "good" : "bad"}`}>
            {pct(growthOf(row.balance))}
          </i>
          <span className="tkp-if-bar" aria-hidden="true">
            <span style={{ width: `${(Math.min(row.balance, put) / full) * 100}%` }} />
            <span
              className={row.balance >= put ? "up" : "down"}
              style={{ width: `${(Math.abs(row.balance - put) / full) * 100}%` }}
            />
          </span>
        </div>
      ))}
      <p className="td-sub">
        {other.stopped ? (
          <>
            {on ? "Without it" : "With it on"}, this tracker would have <b>stopped</b> on{" "}
            {dayWAT(other.stopped)}: its next stake was more than its balance.
          </>
        ) : gap === 0 ? (
          "No difference so far."
        ) : on ? (
          <>
            Compounding has {gap > 0 ? "added" : "cost"} <b>{naira(Math.abs(gap))}</b> so far.
          </>
        ) : (
          <>
            Compounding would have made <b>{naira(Math.abs(gap))}</b> {gap > 0 ? "more" : "less"} by
            now.
          </>
        )}
        {wholeDiffers && ` On from the first pick, it would be at ${pct(whole)}.`}
        {!on &&
          !other.stopped &&
          t.is_active &&
          other.nextStake !== nextStake(t) &&
          ` Its next stake would be ${naira(other.nextStake)}, not ${naira(nextStake(t))}.`}
      </p>
    </div>
  );
}

const HORIZONS = [30, 60, 90] as const;

/**
 * What the next 30, 60 or 90 picks could do to this tracker: past Daily Picks replayed in random
 * order, 2,000 times, through its own stakes, steps and compounding. Shows the likely balance, a bad
 * and a good run (1 in 10 do worse / better), the chance to finish up, and the chance it stops.
 */
function ProjectionCard({ t, history }: { t: TrackerRow; history: PastPick[] }) {
  const [picks, setPicks] = useState<(typeof HORIZONS)[number]>(30);
  const result = useMemo(() => projectTracker(t, history, picks), [t, history, picks]);
  if (!result) return null;

  const now = Number(t.current_bankroll);
  const from = Math.min(result.low, now);
  const to = Math.max(result.high, now);
  const place = (v: number) => (to > from ? ((v - from) / (to - from)) * 100 : 50);
  const change = result.likely - now;

  return (
    <div className="pk-detail tkp-proj">
      <div className="td-pair">
        <span className="td-label">NEXT {picks} PICKS</span>
        <div className="pk-tabs tkp-proj-tabs" role="group" aria-label="How many picks">
          {HORIZONS.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={picks === n}
              className={picks === n ? "on" : undefined}
              onClick={() => setPicks(n)}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="tkp-proj-main">
        <small>Likely balance</small>
        <b key={picks}>{naira(result.likely)}</b>
        <span className={`td-tone ${change >= 0 ? "good" : "bad"}`}>
          {money(change)} from today
        </span>
      </div>

      <div className="tkp-range" aria-hidden="true">
        <span
          className="tkp-range-fill"
          style={{
            left: `${place(result.low)}%`,
            width: `${Math.max(1, place(result.high) - place(result.low))}%`,
          }}
        />
        <span className="tkp-range-now" style={{ left: `${place(now)}%` }} data-tip="Today" />
        <span className="tkp-range-likely" style={{ left: `${place(result.likely)}%` }} />
      </div>
      <div className="tkp-range-labels">
        <span>
          Bad run <b className="td-num">{naira(result.low)}</b>
        </span>
        <span>
          Good run <b className="td-num">{naira(result.high)}</b>
        </span>
      </div>

      <div className="tkp-proj-odds">
        <div>
          <b className="td-num td-tone good">{Math.round(result.upChance * 100)}%</b>
          <small>chance to finish up</small>
        </div>
        <div>
          <b className={`td-num td-tone ${result.stopChance >= 0.1 ? "bad" : "mute"}`}>
            {Math.round(result.stopChance * 100)}%
          </b>
          <small>chance it stops (a stake it can't cover)</small>
        </div>
      </div>
    </div>
  );
}

/**
 * Pause (skips Daily Picks until resumed) or delete a test tracker. Shown to Super admins on any
 * test tracker and to Admins on the ones they made. Deleting asks for a second tap.
 */
function ManageCard({
  t,
  onChanged,
}: {
  t: TrackerRow;
  onChanged: (text: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<"pause" | "delete" | null>(null);
  const [armed, setArmed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stopped = !t.is_active && !t.paused_at;

  useEffect(() => {
    if (!armed || busy) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed, busy]);

  const failed = (err: unknown) =>
    err instanceof Error && err.message !== "auth:forbidden"
      ? err.message
      : "This isn't available on your account.";

  async function pause() {
    if (busy) return;
    setBusy("pause");
    setProblem(null);
    try {
      await setTrackerPaused({ data: { trackerId: t.id, paused: !t.paused_at } });
      setBusy(null);
      await onChanged(
        t.paused_at
          ? `"${t.name}" is running again.`
          : `"${t.name}" is paused: it skips Daily Picks until you resume it.`,
      );
    } catch (err) {
      setProblem(failed(err));
      setBusy(null);
    }
  }

  async function remove() {
    if (busy) return;
    if (!armed) {
      setArmed(true);
      setProblem(null);
      return;
    }
    setBusy("delete");
    try {
      await deleteTestTracker({ data: { trackerId: t.id } });
      navigate({ to: "/dashboard/edidangle" });
    } catch (err) {
      setProblem(failed(err));
      setBusy(null);
      setArmed(false);
    }
  }

  return (
    <div className="pk-detail">
      <div className="td-pair">
        <span className="td-label">MANAGE</span>
        <span className={`tkp-state${t.paused_at ? " paused" : t.is_active ? " on" : ""}`}>
          {t.paused_at ? "Paused" : t.is_active ? "Running" : "Stopped"}
        </span>
      </div>
      <p className="td-sub">
        {t.paused_at
          ? `Paused since ${dayWAT(t.paused_at)}. It skips Daily Picks until it's resumed.`
          : stopped
            ? "It stopped because its next stake was more than its balance."
            : "Pausing skips Daily Picks until you resume it. Nothing is lost."}
      </p>
      <div className="td-ask-row">
        {!stopped && (
          <button type="button" className="td-choice" onClick={pause} disabled={busy !== null}>
            {busy === "pause" ? <Loader2 size={13} className="animate-spin" /> : null}
            {t.paused_at ? "Resume" : "Pause"}
          </button>
        )}
        <button
          type="button"
          className={`td-choice bad${armed ? " armed" : ""}`}
          onClick={remove}
          disabled={busy !== null}
        >
          {busy === "delete" ? <Loader2 size={13} className="animate-spin" /> : null}
          {armed ? "Confirm: delete it and its history" : "Delete tracker"}
        </button>
      </div>
      {problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}
