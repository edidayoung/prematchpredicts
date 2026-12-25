import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { Loader2, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { SwipeRow } from "@/components/site/swipe-row";
import { PageLoader } from "@/components/ui/page-loader";
import { money } from "@/lib/pick-format";
import { staffFetch } from "@/lib/staff-fetch";
import { getTrackersOverview, type LastResult, type TrackerRow } from "@/lib/trackers.functions";
import { dayOfDate } from "@/lib/wat-time";

export const Route = createFileRoute("/dashboard/trackers")({
  loader: () => getTrackersOverview(),
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: TrackersPage,
});

type Whose = "all" | "users" | "yours";
const STEP_MULTIPLIERS: Record<number, number[]> = {
  6: [1, 3, 7, 15, 31, 63],
  7: [1, 3, 7, 15, 31, 63, 127],
  8: [1, 3, 7, 15, 31, 63, 127, 255],
};
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const isTurtle = (t: TrackerRow) => t.mode === "turtle";
const steps = (t: TrackerRow) => (isTurtle(t) ? 1 : t.max_level || 6);

/** What the next Daily Pick stakes, by the same rules settling uses. */
function nextStake(t: TrackerRow) {
  if (isTurtle(t)) {
    if (t.compounding_enabled) {
      return t.turtle_base_stake && t.turtle_base_stake > 0
        ? Math.round(t.turtle_base_stake)
        : Math.round(t.current_bankroll * 0.05);
    }
    return Math.round(t.starting_bankroll * 0.05);
  }
  const multipliers = STEP_MULTIPLIERS[t.max_level || 6] ?? STEP_MULTIPLIERS[6];
  return Math.round(t.base_stake * (multipliers[t.current_level - 1] ?? 1));
}

/** Money put in: the start plus deposits, less withdrawals. */
const putIn = (t: TrackerRow) =>
  Number(t.starting_bankroll) + Number(t.total_deposits || 0) - Number(t.total_withdrawals || 0);
const growth = (t: TrackerRow) => {
  const base = putIn(t);
  return base > 0 ? ((t.current_bankroll - base) / base) * 100 : 0;
};
const pct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}%`;

function TrackersPage() {
  const { trackers, owners, last } = Route.useLoaderData();
  const [whose, setWhose] = useState<Whose>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [creating, setCreating] = useState(false);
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
  const shown = useMemo(
    () =>
      (whose === "users" ? users : whose === "yours" ? yours : trackers)
        .slice()
        .sort(
          (a, b) =>
            Number(b.is_active) - Number(a.is_active) || b.current_bankroll - a.current_bankroll,
        ),
    [whose, trackers, users, yours],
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
        <button
          type="button"
          className="td-choice good tk-new-btn"
          aria-expanded={creating}
          onClick={() => setCreating((open) => !open)}
        >
          <Plus size={15} />
          New test tracker
        </button>
      </header>

      {creating && <NewTracker onCancel={() => setCreating(false)} onCreated={created} />}
      {notice && (
        <p key={notice.id} className="td-saved" role="status">
          {notice.text}
        </p>
      )}

      <Totals users={users} last={last} />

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
                        className={[active?.id === t.id ? "on" : "", t.is_active ? "" : "tk-off"]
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
                            <span className="td-tone mute">Stopped</span>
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
            <Detail t={active} owner={ownerOf(active)} />
          </aside>
        )}
      </div>

      {sheet && active && (
        <div className={leaving ? "pk-sheet out" : "pk-sheet"}>
          <button type="button" className="pk-shade" aria-label="Close" onClick={closeSheet} />
          <div className="pk-sheet-body" role="dialog" aria-label={active.name}>
            <span className="pk-grip" />
            <Detail t={active} owner={ownerOf(active)} />
          </div>
        </div>
      )}
    </div>
  );
}

/** What users have riding on the next pick, their money tracked, and the last result. */
function Totals({ users, last }: { users: TrackerRow[]; last: LastResult | null }) {
  const running = users.filter((t) => t.is_active);
  const exposure = running.reduce((sum, t) => sum + nextStake(t), 0);
  const balance = users.reduce((sum, t) => sum + Number(t.current_bankroll), 0);
  const invested = users.reduce((sum, t) => sum + putIn(t), 0);
  const change = balance - invested;
  const higher = running.filter((t) => !isTurtle(t) && t.current_level > 1).length;
  const lastResult =
    last?.status === "won" ? "Won" : last?.status === "lost" ? "Lost" : last ? "Push" : null;
  return (
    <SwipeRow className="pk-totals" label="Totals">
      <div className="pk-total">
        <span className="td-label">USERS HAVE ON THE NEXT PICK</span>
        <b className="tk-big">{naira(exposure)}</b>
        <small className="td-note">
          {running.length} {running.length === 1 ? "tracker" : "trackers"}
          {higher === 0 ? ", all on step 1." : `, ${higher} on step 2 or higher.`} A loss moves each
          one up a step.
        </small>
      </div>
      <div className="pk-total">
        <span className="td-label">USERS&apos; MONEY, TRACKED</span>
        <b className="tk-big">{naira(balance)}</b>
        <small className="td-note">
          from {naira(invested)} put in ·{" "}
          <span className={`td-tone ${change >= 0 ? "good" : "bad"}`}>
            {money(change)} ({pct(invested > 0 ? (change / invested) * 100 : 0)})
          </span>
        </small>
      </div>
      <div className="pk-total">
        <span className="td-label">LAST RESULT FOR EVERY TRACKER</span>
        {last ? (
          <>
            <b
              className={`tk-big td-tone ${lastResult === "Won" ? "good" : lastResult === "Lost" ? "bad" : "mute"}`}
            >
              {lastResult} · {dayOfDate(last.pick_date).replace(/^\w+ /, "")}
            </b>
            <small className="td-note">
              {last.away_team} @ {last.home_team}, {last.selection} {last.line} @{" "}
              {Number(last.odds).toFixed(2)}
            </small>
          </>
        ) : (
          <small className="td-note">No settled Daily Pick yet.</small>
        )}
      </div>
    </SwipeRow>
  );
}

function Owner({ t, name }: { t: TrackerRow; name: string | null }) {
  return t.user_id ? (
    <span className="tk-owner user" title={name ?? undefined}>
      {name ?? "User"}
    </span>
  ) : (
    <span className="tk-owner yours">Yours</span>
  );
}

/** The step ladder: one pip per step, lit up to the current one. Turtle stakes a flat 5%. */
function Steps({ t }: { t: TrackerRow }) {
  if (isTurtle(t)) return <span className="tk-flat">Flat 5%</span>;
  const total = steps(t);
  return (
    <span className="tk-steps" aria-label={`Step ${t.current_level} of ${total}`}>
      <span className="tk-pips" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <i
            key={i}
            className={i < t.current_level ? (t.current_level > 1 ? "warn" : "on") : undefined}
          />
        ))}
      </span>
      <small>
        {t.current_level} of {total}
      </small>
    </span>
  );
}

function Record({ t }: { t: TrackerRow }) {
  return (
    <span className="td-record">
      <span className="td-tone good">{t.wins}W</span>
      <span className="td-dash">–</span>
      <span className="td-tone bad">{t.losses}L</span>
      <span className="td-dash">–</span>
      <span className="td-tone mute">{t.voids}P</span>
    </span>
  );
}

function Detail({ t, owner }: { t: TrackerRow; owner: string | null }) {
  const change = t.current_bankroll - putIn(t);
  const stake = nextStake(t);
  return (
    <div className={`pk-detail ${t.is_active ? (change >= 0 ? "good" : "bad") : "mute"}`}>
      <div className="td-model-head">
        <span className="td-label">
          {isTurtle(t) ? "TURTLE · FLAT 5%" : `NORMAL · ${steps(t)} STEPS`}
        </span>
        <span className={`td-badge ${t.user_id ? "" : "good"}`}>
          {t.user_id ? `${owner ?? "A user"}'s tracker` : "Your test tracker"}
        </span>
      </div>
      <div className="td-model-main">
        <strong>{t.name}</strong>
        <span className="td-sub">
          Started {dayOfDate(t.created_at.slice(0, 10))} with {naira(t.starting_bankroll)}
          {t.is_active ? "" : " · stopped"}
        </span>
      </div>
      <div className="tk-balance">
        <small>Balance now</small>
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
            {t.is_active ? naira(stake) : "–"}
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
      <div className="pk-detail-foot">
        <span>Bets, deposits and settings are on its own page.</span>
        <Link
          to="/dashboard/edidangle/$trackerId"
          params={{ trackerId: t.id }}
          className="td-choice"
        >
          Open tracker
        </Link>
      </div>
    </div>
  );
}

/* Making a test tracker. The minimums are the ones the server checks: ₦100 x the sum of the steps. */
const LADDER: Record<"normal" | "turtle", Record<number, number[]>> = {
  normal: STEP_MULTIPLIERS,
  turtle: { 8: [1, 1.5, 2.5, 4, 6, 9, 13, 18] },
};
const minimumFor = (mode: "normal" | "turtle", levels: number) =>
  LADDER[mode][levels].reduce((sum, m) => sum + m, 0) * 100;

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
