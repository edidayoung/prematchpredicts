import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { Banknote, FlaskConical, ListFilter, Loader2, Plus } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { SelectMenu } from "@/components/site/select-menu";
import { Simulator } from "@/components/site/simulator";
import { SwipeRow } from "@/components/site/swipe-row";
import { PageLoader } from "@/components/ui/page-loader";
import { money } from "@/lib/pick-format";
import { staffFetch } from "@/lib/staff-fetch";
import { getTrackersOverview, type TrackerRow } from "@/lib/trackers.functions";
import { minimumBankroll } from "@/lib/tracker-run";
import { dayOfDate, todayWAT } from "@/lib/wat-time";
import { HeatLine, Owner } from "@/components/site/tracker-bits";
import { TeamFundCard } from "@/components/site/team-fund-card";
import { baseFor, LEVELS, MIN_BANKROLL } from "@/lib/team-fund-rules";
import { createTeamFundTracker, getTeamFundCard } from "@/lib/team-fund.functions";
import { runProfitRules } from "@/lib/take-profit.functions";
import { forgetLast, lastOpened, saveOrder } from "@/lib/tracker-order";
import {
  growth,
  heatColor,
  heatOf,
  isTurtle,
  lossesLeft,
  naira,
  nextStake,
  pct,
  profitMade,
  putIn,
  stakeAfterLoss,
  STEP_MULTIPLIERS,
  stepCount as steps,
} from "@/lib/tracker-math";

type Whose = "all" | "users" | "yours";

const SORTS = [
  ["name", "A to Z"],
  ["closest", "Closest to stopping"],
  ["growth", "Best growth"],
  ["newest", "Newest"],
] as const;
type SortId = (typeof SORTS)[number][0];
const SORT_KEY = "pp-admin:edidangle-sort";
const TAB_KEY = "pp-admin:edidangle-tab";

const standing = (t: TrackerRow) => (t.is_active ? 0 : t.paused_at ? 1 : 2);

function compareBy(sort: SortId, a: TrackerRow, b: TrackerRow) {
  switch (sort) {
    case "name":
      return (
        a.name.trim().localeCompare(b.name.trim(), "en", { numeric: true, sensitivity: "base" }) ||
        b.created_at.localeCompare(a.created_at)
      );
    case "newest":
      return b.created_at.localeCompare(a.created_at);
    case "growth":
      return growth(b) - growth(a);
    default:
      return lossesLeft(a) - lossesLeft(b) || b.current_bankroll - a.current_bankroll;
  }
}

export const Route = createFileRoute("/dashboard/edidangle")({
  // ?sample=1 shows a made-up team fund card, on localhost only
  validateSearch: (search: Record<string, unknown>): { sample?: "1" } =>
    search.sample === "1" || search.sample === 1 ? { sample: "1" } : {},
  loaderDeps: ({ search }) => ({ sample: search.sample }),
  loader: async ({ deps }) => {
    // Any automatic take-profit rule that's due runs first, so the cards show the balance after it
    await runProfitRules().catch(() => undefined);
    const [overview, fund] = await Promise.all([
      getTrackersOverview(),
      import.meta.env.DEV && deps.sample
        ? import("@/lib/team-fund-sample").then((m) => m.SAMPLE_CARD)
        : // The team fund card must never stop the list from opening
          getTeamFundCard().catch(() => null),
    ]);
    return { ...overview, fund };
  },
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: TrackersPage,
});

function TrackersPage() {
  const { trackers, owners, makers, nextOdds, usualOdds, fund } = Route.useLoaderData();
  const navigate = useNavigate();
  const { me } = Route.useRouteContext();
  const makerOf = (t: TrackerRow) =>
    t.user_id || !t.created_by
      ? null
      : t.created_by === me.userId
        ? "you"
        : (makers[t.created_by] ?? null);
  // The tab is kept while the browser tab is open, so coming back from a tracker finds it as it was
  const [whose, setWhose] = useState<Whose>(() => {
    const saved = window.sessionStorage.getItem(TAB_KEY);
    return saved === "users" || saved === "yours" ? saved : "all";
  });
  useEffect(() => window.sessionStorage.setItem(TAB_KEY, whose), [whose]);
  const [creating, setCreating] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);
  const router = useRouter();

  // The note fades after 10 seconds
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function created(name: string) {
    setCreating(false);
    setWhose("yours");
    setNotice({ text: `"${name}" is tracking from the next Daily Pick.`, id: Date.now() });
    await router.invalidate();
  }

  const users = trackers.filter((t) => t.user_id);
  const yours = trackers.filter((t) => !t.user_id);
  // The sort choice is remembered on this browser for the next visit
  const [sort, setSort] = useState<SortId>(() => {
    const saved = window.localStorage.getItem(SORT_KEY);
    return SORTS.some(([id]) => id === saved) ? (saved as SortId) : "closest";
  });
  useEffect(() => {
    window.localStorage.setItem(SORT_KEY, sort);
  }, [sort]);

  // Running trackers first, then paused, then stopped; within each, by the chosen order. A to Z is
  // for finding a name, so it runs straight through
  const shown = useMemo(
    () =>
      (whose === "users" ? users : whose === "yours" ? yours : trackers)
        .slice()
        .sort((a, b) => (sort === "name" ? 0 : standing(a) - standing(b)) || compareBy(sort, a, b)),
    [whose, trackers, users, yours, sort],
  );
  // The tracker pages' previous and next arrows follow this order
  useEffect(() => saveOrder(shown), [shown]);

  // Back from a tracker: its card is brought into view and lights up for a moment
  const [was] = useState(lastOpened);
  useEffect(() => {
    if (!was) return;
    document.getElementById(`tracker-${was}`)?.scrollIntoView({ block: "center" });
    forgetLast();
  }, [was]);

  const ownerOf = (t: TrackerRow) => (t.user_id ? (owners[t.user_id] ?? "A customer") : null);

  return (
    <div className="pk">
      <header className="pk-head">
        <div className="pk-title">
          <h1>Edidangle</h1>
          <p>Every tracker following the Daily Pick, and what the next pick puts on the line.</p>
        </div>
        <div className="tk-head-tools">
          <button
            type="button"
            className="td-choice tk-new-btn"
            aria-expanded={simulating}
            onClick={() => {
              setSimulating((open) => !open);
              setCreating(false);
            }}
          >
            <FlaskConical size={15} />
            Simulate
          </button>
          <button
            type="button"
            className="td-choice good tk-new-btn"
            aria-expanded={creating}
            onClick={() => {
              setCreating((open) => !open);
              setSimulating(false);
            }}
          >
            <Plus size={15} />
            New test tracker
          </button>
        </div>
      </header>

      {simulating && <Simulator onClose={() => setSimulating(false)} />}
      {creating && (
        <NewTracker
          onCancel={() => setCreating(false)}
          onCreated={created}
          canFund={!!fund?.canCreate}
          onFundCreated={() => navigate({ to: "/dashboard/edidangle/team-fund" })}
        />
      )}
      {notice && (
        <p key={notice.id} className="td-saved" role="status">
          {notice.text}
        </p>
      )}

      <Totals users={users} nextOdds={nextOdds} usualOdds={usualOdds} />

      <div className="pk-filters tk-filters">
        <div className="pk-tabs" role="group" aria-label="Whose trackers">
          {(
            [
              ["all", "All", trackers.length],
              ["users", "Users'", users.length],
              ["yours", "Yours", yours.length],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              aria-pressed={whose === id}
              className={whose === id ? "on" : undefined}
              onClick={() => setWhose(id)}
            >
              {label}
              <span>{count}</span>
            </button>
          ))}
        </div>
        <div className="tk-sort">
          <span>Sort</span>
          <SelectMenu
            value={sort}
            options={SORTS}
            onChange={setSort}
            label="Sort trackers"
            icon={<ListFilter size={17} />}
          />
        </div>
      </div>

      {/* The team fund is pinned above the paper trackers and never sorted with them */}
      {whose !== "users" && fund?.tracker && <TeamFundCard card={fund} />}

      {shown.length === 0 ? (
        <p className="pk-empty">No trackers here yet.</p>
      ) : (
        <div className="tc-grid">
          {shown.map((t) => (
            <TrackerCard
              key={t.id}
              t={t}
              owner={ownerOf(t)}
              maker={makerOf(t)}
              was={t.id === was}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The three cards up top, about customers' trackers: what the next pick does either way, how
 * safe they are (losses in a row they can take before one stops), and their money overall.
 */
function Totals({
  users,
  nextOdds,
  usualOdds,
}: {
  users: TrackerRow[];
  nextOdds: number | null;
  usualOdds: number;
}) {
  if (users.length === 0) {
    return <p className="pk-empty">No customer trackers yet.</p>;
  }
  const running = users.filter((t) => t.is_active);
  const paused = users.filter((t) => t.paused_at).length;
  const stopped = users.filter((t) => !t.is_active && !t.paused_at).length;

  // 1. The next pick, either way
  const riding = running.reduce((sum, t) => sum + nextStake(t), 0);
  const odds = nextOdds ?? usualOdds;
  const ifWin = running.reduce((sum, t) => sum + nextStake(t) * (odds - 1), 0);
  const afterLoss = running.reduce((sum, t) => sum + stakeAfterLoss(t), 0);

  // 2. Safety: how many losses in a row each can take before a stake is more than its balance
  const safety = running.map((t) => ({ t, left: lossesLeft(t) })).sort((a, b) => a.left - b.left);
  const atRisk = safety.filter((s) => s.left <= 2);
  const ladderLeft = safety.filter((s) => !isTurtle(s.t)).map((s) => s.left);
  const turtleLeft = safety.filter((s) => isTurtle(s.t)).map((s) => s.left);
  const fewest = (list: number[]) => `${Math.min(...list)}+ losses in a row`;
  const safeText =
    ladderLeft.length && turtleLeft.length
      ? `Every one can take ${fewest(ladderLeft)} (Turtle ${Math.min(...turtleLeft)}+).`
      : `Every one can take ${fewest(ladderLeft.length ? ladderLeft : turtleLeft)}.`;

  // 3. Money overall, with the best and lowest tracker
  const balance = users.reduce((sum, t) => sum + Number(t.current_bankroll), 0);
  const invested = users.reduce((sum, t) => sum + putIn(t), 0);
  const change = balance - invested;

  return (
    <SwipeRow className="pk-totals" label="Customers' trackers">
      <div
        className="pk-total"
        data-tip={`${running.length} customers' trackers\n${nextOdds ? `At today's odds, ${odds.toFixed(2)}.` : `At the usual winning odds, ${odds.toFixed(2)}, until today's pick is made.`}\nAfter a loss, their next stakes rise to ${naira(afterLoss)}.`}
      >
        <span className="td-label">NEXT PICK</span>
        <b className="tk-big">{naira(riding)} riding</b>
        <small className="td-note">
          <span className="td-tone good">Win {money(ifWin)}</span> ·{" "}
          <span className="td-tone bad">Lose {money(-riding)}</span>
        </small>
      </div>

      <div className={`pk-total${atRisk.length ? " tk-warn" : ""}`}>
        <span className="td-label">SAFETY</span>
        {atRisk.length ? (
          <>
            <b className="tk-big td-tone warn">
              {atRisk.length} near {atRisk.length === 1 ? "its" : "their"} limit
            </b>
            <small className="td-note">
              <b className="tk-risk-name">{atRisk[0].t.name}</b>{" "}
              {atRisk[0].left === 0
                ? "can't cover its next stake"
                : `could stop after ${atRisk[0].left} more ${atRisk[0].left === 1 ? "loss" : "losses"}`}
              {atRisk.length > 1 ? ` (and ${atRisk.length - 1} more)` : ""}
            </small>
          </>
        ) : (
          <>
            <b className="tk-big td-tone good">
              {running.length ? `All ${running.length} safe` : "None running"}
            </b>
            <small className="td-note">
              {running.length ? safeText.replace("Every one can take", "Each can take") : ""}
              {paused ? ` · ${paused} paused` : ""}
              {stopped ? ` · ${stopped} stopped` : ""}
            </small>
          </>
        )}
      </div>

      <div className="pk-total">
        <span className="td-label">USERS&apos; MONEY</span>
        <b className="tk-big">{naira(balance)}</b>
        <small className="td-note">
          <span className={`td-tone ${change >= 0 ? "good" : "bad"}`}>
            {money(change)} ({pct(invested > 0 ? (change / invested) * 100 : 0)})
          </span>{" "}
          from {naira(invested)}
        </small>
      </div>
    </SwipeRow>
  );
}

/**
 * One tracker as a tiny card: its balance, its next stake and how many losses in a row it can still
 * take. The heat line along its bottom goes from green to deep red as it gets closer to stopping,
 * and its light rises into the card. With two losses or fewer left the border takes that colour too.
 * The rest is in the hover tip and on its page.
 */
function TrackerCard({
  t,
  owner,
  maker,
  was,
}: {
  t: TrackerRow;
  owner: string | null;
  maker: string | null;
  was: boolean;
}) {
  const change = profitMade(t);
  const left = lossesLeft(t);
  const near = t.is_active && left <= 2;
  const total = steps(t);
  const heat = heatOf(t);
  const tip = [
    `${isTurtle(t) ? "Turtle, flat 5%" : `Normal, step ${t.current_level} of ${total}`} · since ${dayOfDate(t.created_at.slice(0, 10))}`,
    `${t.wins}W – ${t.losses}L – ${t.voids}P`,
    `${money(change)} on ${naira(putIn(t))} put in`,
    maker && maker !== "you" ? `Made by ${maker}` : "",
  ];
  return (
    <Link
      id={`tracker-${t.id}`}
      to="/dashboard/edidangle/$trackerId"
      params={{ trackerId: t.id }}
      className={["tc", near ? "near" : "", t.is_active ? "" : "off", was ? "was" : ""]
        .filter(Boolean)
        .join(" ")}
      data-tip={tip.filter(Boolean).join("\n")}
      style={
        t.is_active
          ? ({
              "--heat": heatColor(heat.now),
              "--hot": heat.now,
              "--at": `${((heat.at + 1) / heat.steps.length) * 100}%`,
            } as CSSProperties)
          : undefined
      }
    >
      <span className="tc-in">
        <span className="tc-line">
          <b>{t.name}</b>
          <span className="tc-wide">
            <Owner t={t} name={owner} />
          </span>
        </span>
        <span className="tc-line tc-money">
          <span>{naira(t.current_bankroll)}</span>
          <small className={`td-tone ${change >= 0 ? "good" : "bad"}`}>{pct(growth(t))}</small>
        </span>
        <span className="tc-line tc-foot">
          {t.is_active && (
            <span className="tc-wide">
              Next <span className="tc-stake">{naira(nextStake(t))}</span>
            </span>
          )}
          <span className="tc-left">
            {!t.is_active ? (
              t.paused_at ? (
                "Paused"
              ) : (
                "Stopped"
              )
            ) : left === 0 ? (
              <>
                <span className="tc-wide">Can't cover the next</span>
                <span className="tc-small">Stops next</span>
              </>
            ) : (
              `${left} more ${left === 1 ? "loss" : "losses"}`
            )}
          </span>
          <span className="tc-small">
            <Owner t={t} name={owner} />
          </span>
        </span>
      </span>
      <span
        className="tc-steps"
        role="img"
        aria-label={isTurtle(t) ? "Turtle, flat 5%" : `Step ${t.current_level} of ${total}`}
      >
        <HeatLine t={t} />
      </span>
    </Link>
  );
}

/* Making a test tracker. The minimums are the ones the server checks: ₦100 x the sum of the steps. */
const LADDER: Record<"normal" | "turtle", Record<number, number[]>> = {
  normal: STEP_MULTIPLIERS,
  turtle: { 8: [1, 1.5, 2.5, 4, 6, 9, 13, 18] },
};
const minimumFor = (mode: "normal" | "turtle", levels: number) => minimumBankroll(mode, levels);

/** The 1st of next month, and the last day of the third month from it: a three-month test. */
function testDates(today: string) {
  const [y, m] = today.split("-").map(Number);
  const start = new Date(Date.UTC(y, m, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 3, 0));
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

function NewTracker({
  onCancel,
  onCreated,
  canFund,
  onFundCreated,
}: {
  onCancel: () => void;
  onCreated: (name: string) => Promise<void>;
  /** The owner, with no team fund running: offer one. */
  canFund: boolean;
  onFundCreated: () => void;
}) {
  const [kind, setKind] = useState<"paper" | "fund">("paper");
  const fund = canFund && kind === "fund";
  const [dates] = useState(() => testDates(todayWAT()));
  const [startDate, setStartDate] = useState(dates.start);
  const [endDate, setEndDate] = useState(dates.end);
  // Two taps: the rules lock for good once it's made
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"normal" | "turtle">("normal");
  const [levels, setLevels] = useState(6);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const maxLevel = mode === "turtle" ? 8 : levels;
  const minimum = fund ? MIN_BANKROLL : minimumFor(mode, maxLevel);
  const bankroll = Number(amount) || 0;
  const ladder = LADDER[mode][maxLevel];
  const base = bankroll > 0 ? Math.round(bankroll / ladder.reduce((sum, m) => sum + m, 0)) : 0;
  const datesOk = !fund || (startDate.length === 10 && endDate > startDate);
  const ready = name.trim().length > 0 && bankroll >= minimum && datesOk && !busy;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    if (fund && !armed) {
      setArmed(true);
      return;
    }
    setBusy(true);
    setProblem(null);
    if (fund) {
      try {
        await createTeamFundTracker({
          data: { name: name.trim(), startingBankroll: bankroll, startDate, endDate },
        });
        onFundCreated();
      } catch (err) {
        setProblem(err instanceof Error ? err.message : "It wasn't created. Try again.");
        setBusy(false);
        setArmed(false);
      }
      return;
    }
    try {
      const response = await staffFetch("/api/edidangle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: name.trim(),
          startingBankroll: bankroll,
          maxLevel,
          mode,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.error)
        throw new Error(result.error || "It wasn't created. Try again.");
      await onCreated(name.trim());
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "It wasn't created. Try again.");
      setBusy(false);
    }
  }

  return (
    <form className={`tk-new${fund ? " tf-new" : ""}`} onSubmit={create}>
      {fund && (
        <span className="tf-seal">
          <Banknote size={14} aria-hidden="true" />
          TEAM FUND · SPORTYBET
        </span>
      )}
      <div className="tk-new-head">
        <h2>{fund ? "New team fund" : "New test tracker"}</h2>
        <small className="td-note">
          {fund
            ? "Locked for the whole test: Normal · 6 levels · compounding on, every Daily Pick. Only you log bets and screenshots; the team sees everything."
            : "It follows every Daily Pick from the next one, like a customer's would."}
        </small>
      </div>
      {canFund && (
        <div className="pk-tabs tf-kind" role="group" aria-label="Kind of tracker">
          {(
            [
              ["paper", "Paper"],
              ["fund", "Team fund · SportyBet"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={kind === id}
              className={kind === id ? "on" : undefined}
              onClick={() => {
                setKind(id);
                setArmed(false);
              }}
              disabled={busy}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="tk-new-grid">
        <label className="tk-field">
          <span>Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={fund ? "For example, Team ₦300K test" : "For example, Safe 6"}
            maxLength={fund ? 60 : 40}
            autoFocus
            disabled={busy}
          />
        </label>
        <label className="tk-field">
          <span>Starting balance</span>
          <span className="tk-money">
            <b>₦</b>
            <input
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 10))}
              placeholder={minimum.toLocaleString("en-NG")}
              disabled={busy}
            />
          </span>
        </label>
        {fund && (
          <>
            <label className="tk-field">
              <span>First day</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="tk-field">
              <span>Last day</span>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                disabled={busy}
              />
            </label>
          </>
        )}
        {!fund && (
          <div className="tk-field">
            <span>Mode</span>
            <div className="pk-tabs" role="group" aria-label="Mode">
              {(
                [
                  ["normal", "Normal"],
                  ["turtle", "Turtle"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={mode === id}
                  className={mode === id ? "on" : undefined}
                  onClick={() => setMode(id)}
                  disabled={busy}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        {!fund && mode === "normal" && (
          <div className="tk-field">
            <span>Steps</span>
            <div className="pk-tabs" role="group" aria-label="Steps">
              {[6, 7, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={levels === n}
                  className={levels === n ? "on" : undefined}
                  onClick={() => setLevels(n)}
                  disabled={busy}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <p
        className={`tk-new-sum${(bankroll > 0 && bankroll < minimum) || !datesOk ? " short" : ""}`}
      >
        {fund
          ? !datesOk
            ? "The last day must come after the first."
            : bankroll > 0 && bankroll < minimum
              ? `The minimum is ${naira(MIN_BANKROLL)}.`
              : `First stake ${bankroll ? naira(baseFor(bankroll)) : "₦100+"} (the balance ÷ 120), up to ${bankroll ? naira(baseFor(bankroll) * LEVELS[LEVELS.length - 1]) : "63 × that"} on level 6. ${dayOfDate(startDate)} to ${dayOfDate(endDate)}.`
          : bankroll > 0 && bankroll < minimum
            ? `The minimum for ${mode === "turtle" ? "Turtle" : `${levels} steps`} is ${naira(minimum)}.`
            : mode === "turtle"
              ? `Stakes a flat 5% of the start on every pick${bankroll ? `: ${naira(bankroll * 0.05)}` : ""}. Minimum ${naira(minimum)}.`
              : `First stake ${bankroll ? naira(base) : "₦100+"}, rising after each loss up to ${bankroll ? naira(base * ladder[ladder.length - 1]) : "step " + levels} on step ${levels}. Minimum ${naira(minimum)}.`}
      </p>
      {problem && <small className="td-problem">{problem}</small>}
      <div className="td-ask-row">
        <button type="submit" className={`td-save${fund ? " tf-create" : ""}`} disabled={!ready}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : null}
          {busy
            ? "Creating…"
            : fund
              ? armed
                ? "Tap again · the rules lock for good"
                : "Create team fund"
              : "Create tracker"}
        </button>
        <button type="button" className="td-choice" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
