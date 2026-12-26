import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { ArrowRight, FlaskConical, Loader2, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { SelectMenu } from "@/components/site/select-menu";
import { Simulator } from "@/components/site/simulator";
import { SwipeRow } from "@/components/site/swipe-row";
import { PageLoader } from "@/components/ui/page-loader";
import { money } from "@/lib/pick-format";
import { staffFetch } from "@/lib/staff-fetch";
import { useSwipeDown } from "@/lib/use-swipe-down";
import { getTrackersOverview, type TrackerRow } from "@/lib/trackers.functions";
import { minimumBankroll } from "@/lib/tracker-run";
import { dayOfDate } from "@/lib/wat-time";
import { Owner, Record, Steps } from "@/components/site/tracker-bits";
import {
  growth,
  isTurtle,
  lossesLeft,
  naira,
  nextStake,
  pct,
  putIn,
  stakeAfterLoss,
  STEP_MULTIPLIERS,
  stepCount as steps,
} from "@/lib/tracker-math";

type Whose = "all" | "users" | "yours";

const SORTS = [
  ["newest", "Newest"],
  ["oldest", "Oldest"],
  ["balance", "Biggest balance"],
  ["profit", "Most profit"],
  ["growth", "Best growth %"],
  ["name", "Name A–Z"],
] as const;
type SortId = (typeof SORTS)[number][0];
const SORT_KEY = "pp-admin:edidangle-sort";

function compareBy(sort: SortId, a: TrackerRow, b: TrackerRow) {
  switch (sort) {
    case "newest":
      return b.created_at.localeCompare(a.created_at);
    case "oldest":
      return a.created_at.localeCompare(b.created_at);
    case "profit":
      return b.current_bankroll - putIn(b) - (a.current_bankroll - putIn(a));
    case "growth":
      return growth(b) - growth(a);
    case "name":
      return a.name.localeCompare(b.name);
    default:
      return b.current_bankroll - a.current_bankroll;
  }
}

export const Route = createFileRoute("/dashboard/edidangle")({
  loader: () => getTrackersOverview(),
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: TrackersPage,
});

function TrackersPage() {
  const { trackers, owners, makers, nextOdds, usualOdds } = Route.useLoaderData();
  const { me } = Route.useRouteContext();
  const makerOf = (t: TrackerRow) =>
    t.user_id || !t.created_by
      ? null
      : t.created_by === me.userId
        ? "you"
        : (makers[t.created_by] ?? null);
  const [whose, setWhose] = useState<Whose>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const swipe = useSwipeDown(closeSheet);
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
  // Running trackers first, then the biggest balances
  // The sort choice is remembered on this browser for the next visit
  const [sort, setSort] = useState<SortId>(() => {
    if (typeof window === "undefined") return "balance";
    const saved = window.localStorage.getItem(SORT_KEY);
    return SORTS.some(([id]) => id === saved) ? (saved as SortId) : "balance";
  });
  useEffect(() => {
    window.localStorage.setItem(SORT_KEY, sort);
  }, [sort]);

  // Running trackers first, then by the chosen order
  const shown = useMemo(
    () =>
      (whose === "users" ? users : whose === "yours" ? yours : trackers)
        .slice()
        .sort((a, b) => Number(b.is_active) - Number(a.is_active) || compareBy(sort, a, b)),
    [whose, trackers, users, yours, sort],
  );
  const active = shown.find((t) => t.id === selected) ?? shown[0] ?? null;

  function open(t: TrackerRow) {
    setSelected(t.id);
    if (window.matchMedia("(max-width: 1023px)").matches) setSheet(true);
  }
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
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeSheet();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet]);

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
      {creating && <NewTracker onCancel={() => setCreating(false)} onCreated={created} />}
      {notice && (
        <p key={notice.id} className="td-saved" role="status">
          {notice.text}
        </p>
      )}

      <Totals users={users} nextOdds={nextOdds} usualOdds={usualOdds} />

      <div className="pk-filters">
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
          <SelectMenu value={sort} options={SORTS} onChange={setSort} label="Sort trackers" />
        </div>
      </div>

      <div className="pk-body">
        <div className="pk-main">
          {shown.length === 0 ? (
            <p className="pk-empty">No trackers here yet.</p>
          ) : (
            <>
              <div className="pk-scroll">
                <table className="pk-table">
                  <thead>
                    <tr>
                      <th scope="col">Tracker</th>
                      <th scope="col">Step</th>
                      <th scope="col" className="pk-num">
                        Next stake
                      </th>
                      <th scope="col" className="pk-num">
                        Balance
                      </th>
                      <th scope="col" className="pk-num">
                        Profit
                      </th>
                      <th scope="col" className="pk-num">
                        W – L – P
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => open(t)}
                        className={[
                          "tk-row",
                          active?.id === t.id ? "on" : "",
                          t.is_active ? "" : "tk-off",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        <td>
                          <button type="button" className="pk-open" onClick={() => open(t)}>
                            <span className="tk-name">
                              {t.name}
                              <Owner t={t} name={ownerOf(t)} />
                            </span>
                            <small>
                              {isTurtle(t) ? "Turtle · flat 5%" : `Normal · ${steps(t)} steps`} ·
                              since {dayOfDate(t.created_at.slice(0, 10))}
                            </small>
                          </button>
                        </td>
                        <td>
                          <Steps t={t} />
                        </td>
                        <td className="pk-num">
                          {t.is_active ? (
                            naira(nextStake(t))
                          ) : (
                            <span className={`td-tone ${t.paused_at ? "tk-paused" : "mute"}`}>
                              {t.paused_at ? "Paused" : "Stopped"}
                            </span>
                          )}
                        </td>
                        <td className="pk-num">{naira(t.current_bankroll)}</td>
                        <td className="pk-num">
                          <span
                            className={`td-tone ${t.current_bankroll >= putIn(t) ? "good" : "bad"}`}
                          >
                            {money(t.current_bankroll - putIn(t))}
                          </span>
                          <small className="tk-growth">{pct(growth(t))}</small>
                        </td>
                        <td className="pk-num">
                          <Record t={t} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pk-days">
                {shown.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`pk-card${active?.id === t.id ? " on" : ""}${t.is_active ? "" : " tk-off"}`}
                    onClick={() => open(t)}
                  >
                    <span className="pk-card-main">
                      <span className="tk-name">
                        <span className="pk-card-match">{t.name}</span>
                        <Owner t={t} name={ownerOf(t)} />
                      </span>
                      <Steps t={t} />
                    </span>
                    <span className="pk-card-side">
                      <span className="td-num">{naira(t.current_bankroll)}</span>
                      <span
                        className={`td-num td-tone ${t.current_bankroll >= putIn(t) ? "good" : "bad"}`}
                      >
                        {money(t.current_bankroll - putIn(t))}
                      </span>
                      <small
                        className={`tk-card-pct td-tone ${t.current_bankroll >= putIn(t) ? "good" : "bad"}`}
                      >
                        {pct(growth(t))}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {active && (
          <aside className="pk-side" aria-label="Selected tracker">
            <Detail t={active} owner={ownerOf(active)} maker={makerOf(active)} />
          </aside>
        )}
      </div>

      {sheet && active && (
        <div className={leaving ? "pk-sheet out" : "pk-sheet"}>
          <button type="button" className="pk-shade" aria-label="Close" onClick={closeSheet} />
          <div className="pk-sheet-body" role="dialog" aria-label={active.name} {...swipe}>
            <span className="pk-grip" />
            <Detail t={active} owner={ownerOf(active)} maker={makerOf(active)} />
          </div>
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
              <b className="tk-risk-name">{atRisk[0].t.name}</b> could stop after {atRisk[0].left}{" "}
              more {atRisk[0].left === 1 ? "loss" : "losses"}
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

function Detail({
  t,
  owner,
  maker,
}: {
  t: TrackerRow;
  owner: string | null;
  maker: string | null;
}) {
  const change = t.current_bankroll - putIn(t);
  const stake = nextStake(t);
  return (
    <div className={`pk-detail ${t.is_active ? (change >= 0 ? "good" : "bad") : "mute"}`}>
      <div className="td-model-head">
        <span className="td-label">
          {isTurtle(t) ? "TURTLE · FLAT 5%" : `NORMAL · ${steps(t)} STEPS`}
        </span>
        <span className={`td-badge ${t.user_id ? "" : "good"}`}>
          {t.user_id ? `${owner ?? "A user"}'s tracker` : "Test tracker"}
        </span>
      </div>
      <div className="td-model-main">
        <strong>
          <Link
            to="/dashboard/edidangle/$trackerId"
            params={{ trackerId: t.id }}
            className="tk-name-link"
            data-tip="Open tracker"
          >
            {t.name}
          </Link>
        </strong>
        <span className="td-sub">
          Started {dayOfDate(t.created_at.slice(0, 10))} with {naira(t.starting_bankroll)}
          {maker ? ` · made by ${maker}` : ""}
          {t.paused_at ? " · paused" : t.is_active ? "" : " · stopped"}
        </span>
      </div>
      <div className="tk-balance">
        <div className="tk-balance-top">
          <small>Balance now</small>
          <Link
            to="/dashboard/edidangle/$trackerId"
            params={{ trackerId: t.id }}
            className="td-choice tk-open"
          >
            Open tracker
            <ArrowRight size={13} />
          </Link>
        </div>
        <b>{naira(t.current_bankroll)}</b>
        <span className={`td-tone ${change >= 0 ? "good" : "bad"}`}>
          {money(change)}
          <em>{pct(growth(t))}</em>
        </span>
      </div>
      <div className="tk-facts">
        <div className="td-pair">
          <span>Step</span>
          <Steps t={t} />
        </div>
        <div className="td-pair">
          <span>Next stake</span>
          <span className="td-num">
            {t.is_active ? naira(stake) : t.paused_at ? "Paused" : "–"}
            {t.is_active && stake > t.current_bankroll ? " · more than the balance" : ""}
          </span>
        </div>
        <div className="td-pair">
          <span>Record</span>
          <span>
            {t.total_bets} bets · <Record t={t} />
          </span>
        </div>
        <div className="td-pair">
          <span>Put in</span>
          <span className="td-num">
            {naira(putIn(t))}
            {t.total_deposits > 0 || t.total_withdrawals > 0
              ? ` (${naira(t.total_deposits)} in, ${naira(t.total_withdrawals)} out)`
              : ""}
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
  );
}

/* Making a test tracker. The minimums are the ones the server checks: ₦100 x the sum of the steps. */
const LADDER: Record<"normal" | "turtle", Record<number, number[]>> = {
  normal: STEP_MULTIPLIERS,
  turtle: { 8: [1, 1.5, 2.5, 4, 6, 9, 13, 18] },
};
const minimumFor = (mode: "normal" | "turtle", levels: number) => minimumBankroll(mode, levels);

function NewTracker({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"normal" | "turtle">("normal");
  const [levels, setLevels] = useState(6);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const maxLevel = mode === "turtle" ? 8 : levels;
  const minimum = minimumFor(mode, maxLevel);
  const bankroll = Number(amount) || 0;
  const ladder = LADDER[mode][maxLevel];
  const base = bankroll > 0 ? Math.round(bankroll / ladder.reduce((sum, m) => sum + m, 0)) : 0;
  const ready = name.trim().length > 0 && bankroll >= minimum && !busy;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setProblem(null);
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
    <form className="tk-new" onSubmit={create}>
      <div className="tk-new-head">
        <h2>New test tracker</h2>
        <small className="td-note">
          It follows every Daily Pick from the next one, like a customer's would.
        </small>
      </div>
      <div className="tk-new-grid">
        <label className="tk-field">
          <span>Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="For example, Safe 6"
            maxLength={40}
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
        {mode === "normal" && (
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
      <p className={`tk-new-sum${bankroll > 0 && bankroll < minimum ? " short" : ""}`}>
        {bankroll > 0 && bankroll < minimum
          ? `The minimum for ${mode === "turtle" ? "Turtle" : `${levels} steps`} is ${naira(minimum)}.`
          : mode === "turtle"
            ? `Stakes a flat 5% of the start on every pick${bankroll ? `: ${naira(bankroll * 0.05)}` : ""}. Minimum ${naira(minimum)}.`
            : `First stake ${bankroll ? naira(base) : "₦100+"}, rising after each loss up to ${bankroll ? naira(base * ladder[ladder.length - 1]) : "step " + levels} on step ${levels}. Minimum ${naira(minimum)}.`}
      </p>
      {problem && <small className="td-problem">{problem}</small>}
      <div className="td-ask-row">
        <button type="submit" className="td-save" disabled={!ready}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : null}
          {busy ? "Creating…" : "Create tracker"}
        </button>
        <button type="button" className="td-choice" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
