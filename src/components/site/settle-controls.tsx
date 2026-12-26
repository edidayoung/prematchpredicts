import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { money, type SlateDay } from "@/lib/pick-format";
import type { Pick } from "@/lib/picks.functions";
import { staffFetch } from "@/lib/staff-fetch";
import { clockWAT, dayOfDate } from "@/lib/wat-time";

/*
 * Settling a pick, used by Today ("Needs you") and Picks. Both post to the same routes the System
 * page uses, so records and trackers update the same way. The server only lets Super admins in.
 */

export const KIND_NAME = { support: "Support", combo: "Combo" } as const;
const failed = "It didn't save. Try again.";

const DAILY_CHOICES = [
  { status: "won", label: "Won", tone: "good" },
  { status: "lost", label: "Lost", tone: "bad" },
  // Saved as "void", as the System page always has; shown as Push
  { status: "void", label: "Push", tone: "mute" },
] as const;

/** Won, Lost or Push (stake returned). The first tap asks to confirm; a second tap within 4s saves. */
export function DailySettle({
  pick,
  onSaved,
}: {
  pick: Pick;
  onSaved: (text: string) => Promise<void>;
}) {
  const [armed, setArmed] = useState<string | null>(null);
  const [total, setTotal] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!armed || busy) return;
    const timer = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(timer);
  }, [armed, busy]);

  const stake = pick.stake || 100;
  const preview = (status: string) =>
    status === "won"
      ? money(stake * (pick.odds - 1))
      : status === "lost"
        ? money(-stake)
        : "stake returned";

  async function choose(status: string, label: string) {
    if (busy) return;
    if (armed !== status) {
      setArmed(status);
      setProblem(null);
      return;
    }
    setBusy(true);
    try {
      const response = await staffFetch("/api/settle-pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pickId: pick.id,
          status,
          finalTotal: total ? parseFloat(total) : null,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || failed);
      await onSaved(
        `Daily ${dayOfDate(pick.pick_date)} saved as ${label} · ${typeof result.profit === "number" ? money(result.profit) : preview(status)}`,
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : failed);
      setBusy(false);
      setArmed(null);
    }
  }

  return (
    <div className="td-settle">
      <input
        className="td-total"
        inputMode="decimal"
        placeholder="Total"
        aria-label="Final score total (optional)"
        value={total}
        onChange={(e) => setTotal(e.target.value.replace(/[^\d.]/g, ""))}
        disabled={busy}
      />
      {DAILY_CHOICES.map((c) => (
        <button
          key={c.status}
          type="button"
          className={`td-choice ${c.tone}${armed === c.status ? " armed" : ""}`}
          onClick={() => choose(c.status, c.label)}
          disabled={busy}
        >
          {busy && armed === c.status ? <Loader2 size={13} className="animate-spin" /> : null}
          {armed === c.status ? `Confirm ${c.label} · ${preview(c.status)}` : c.label}
        </button>
      ))}
      {problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}

type FixCheck = { canFix: boolean; reason: string | null; trackers: number; customers?: number };
const resultName = (status: string) =>
  status === "won" ? "Won" : status === "lost" ? "Lost" : "Push";

/**
 * Changes the latest settled Daily pick to the right result. The server checks it can be fixed
 * first (only the latest, and only while no tracker has a newer bet), the change is previewed, and a
 * second tap within 4s confirms. The fix itself runs in one database call: all of it, or none.
 */
export function DailyFix({
  pick,
  onSaved,
}: {
  pick: Pick;
  onSaved: (text: string) => Promise<void>;
}) {
  const [check, setCheck] = useState<FixCheck | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [total, setTotal] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    staffFetch(`/api/fix-pick?pickId=${encodeURIComponent(pick.id)}`)
      .then((answer) => answer.json())
      .then((found) => {
        if (!live) return;
        setCheck(
          found.success
            ? (found as FixCheck)
            : { canFix: false, reason: found.error || "Couldn't check this pick.", trackers: 0 },
        );
      })
      .catch(
        () =>
          live &&
          setCheck({ canFix: false, reason: "Couldn't check this pick. Try again.", trackers: 0 }),
      );
    return () => {
      live = false;
    };
  }, [pick.id]);

  useEffect(() => {
    if (!armed || busy) return;
    const timer = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(timer);
  }, [armed, busy]);

  const stake = pick.stake || 100;
  const current = pick.status === "push" ? "void" : pick.status;
  const amount = (status: string) =>
    status === "won" ? money(stake * (pick.odds - 1)) : status === "lost" ? money(-stake) : "₦0";
  // "all 14 trackers that bet on it (6 customers', 8 yours)"
  const trackers = (n: number) => {
    if (n === 0) return "no trackers (none bet on it)";
    const customers = check?.customers ?? 0;
    const split = `${customers} customers', ${n - customers} yours`;
    return `all ${n} ${n === 1 ? "tracker" : "trackers"} that bet on it (${split})`;
  };

  async function choose(status: string) {
    if (busy || !check?.canFix) return;
    if (armed !== status) {
      setArmed(status);
      setProblem(null);
      return;
    }
    setBusy(true);
    try {
      const response = await staffFetch("/api/fix-pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pickId: pick.id,
          status,
          finalTotal: total ? parseFloat(total) : null,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || failed);
      const fixed =
        typeof result.trackers_fixed === "number" ? result.trackers_fixed : check.trackers;
      await onSaved(
        `Daily ${dayOfDate(pick.pick_date)} changed from ${resultName(current)} to ${resultName(status)} · ${amount(status)} · ${trackers(fixed)} corrected`,
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : failed);
      setBusy(false);
      setArmed(null);
    }
  }

  if (!check)
    return (
      <small className="td-note td-checking">Checking whether this pick can be changed…</small>
    );
  if (!check.canFix) return <small className="td-note">{check.reason}</small>;

  return (
    <div className="td-fix">
      <div className="td-settle">
        <input
          className="td-total"
          inputMode="decimal"
          placeholder="Total"
          aria-label="Final score total (optional)"
          value={total}
          onChange={(e) => setTotal(e.target.value.replace(/[^\d.]/g, ""))}
          disabled={busy}
        />
        {DAILY_CHOICES.filter((c) => c.status !== current).map((c) => (
          <button
            key={c.status}
            type="button"
            className={`td-choice ${c.tone}${armed === c.status ? " armed" : ""}`}
            onClick={() => choose(c.status)}
            disabled={busy}
          >
            {busy && armed === c.status ? <Loader2 size={13} className="animate-spin" /> : null}
            {armed === c.status ? `Confirm ${c.label}` : c.label}
          </button>
        ))}
      </div>
      <small className={`td-note${armed ? " td-fix-armed" : ""}`}>
        {armed
          ? `Changes ${resultName(current)} (${amount(current)}) to ${resultName(armed)} (${amount(armed)}) and corrects ${trackers(check.trackers)}. Tap again to confirm.`
          : `Now ${resultName(current)} (${amount(current)}). Changing it also corrects ${trackers(check.trackers)}.`}
      </small>
      {problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}

const LEG_CHOICES = [
  { status: "won", label: "W", name: "Won", tone: "good" },
  { status: "lost", label: "L", name: "Lost", tone: "bad" },
  { status: "void", label: "Push", name: "Push (stake returned)", tone: "mute" },
] as const;

/** A result for each leg, then one save. The slip result follows the System page's rule. */
/** "push" is saved as "void" on slips; both mean the stake came back */
const legStatus = (status: string) => (status === "push" ? "void" : status);

export function SlateSettle({
  kind,
  day,
  onSaved,
  fix = false,
}: {
  kind: "support" | "combo";
  day: SlateDay;
  onSaved: (text: string) => Promise<void>;
  /** Changing a slip settled by mistake: starts from the saved results and asks to confirm */
  fix?: boolean;
}) {
  const legs = [...day.picks].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const [results, setResults] = useState<Record<string, string>>(() =>
    fix
      ? Object.fromEntries(
          legs
            .filter((leg) => leg.status !== "pending")
            .map((leg) => [leg.id, legStatus(leg.status)]),
        )
      : {},
  );
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const done = legs.every((leg) => results[leg.id]);
  // As bookmakers settle a slip: any lost leg loses it; a void leg counts as odds 1.00 and drops
  // out; every leg void gives the stake back (Push). The server works it out the same way.
  const slip = legs.some((leg) => results[leg.id] === "lost")
    ? "lost"
    : legs.every((leg) => results[leg.id] === "void")
      ? "void"
      : "won";
  const liveOdds =
    Math.round(
      legs
        .filter((leg) => results[leg.id] === "won")
        .reduce((product, leg) => product * Number(leg.odds), 1) * 100,
    ) / 100;
  const profit =
    slip === "won" ? Math.round((liveOdds - 1) * 100 * 100) / 100 : slip === "lost" ? -100 : 0;
  const slipLabel = slip === "won" ? "Won" : slip === "lost" ? "Lost" : "Push";
  const unchanged = fix && legs.every((leg) => results[leg.id] === legStatus(leg.status));
  const wasLabel =
    day.slate.status === "won" ? "Won" : day.slate.status === "lost" ? "Lost" : "Push";

  // The confirm step resets after 4 seconds, or as soon as a leg changes
  useEffect(() => {
    if (!armed || busy) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed, busy]);

  async function save() {
    if (!done || busy || unchanged) return;
    if (fix && !armed) {
      setArmed(true);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const response = await staffFetch(`/api/settle-${kind}-pick`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slateId: day.slate.id,
          slateStatus: slip,
          pickResults: legs.map((leg) => ({ pickId: leg.id, status: results[leg.id] })),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || failed);
      const now = `${slipLabel} · ${money(typeof result.profit === "number" ? result.profit : profit)}`;
      await onSaved(
        fix
          ? `${KIND_NAME[kind]} ${dayOfDate(day.slate.slate_date)} changed from ${wasLabel} to ${now}`
          : `${KIND_NAME[kind]} ${dayOfDate(day.slate.slate_date)} saved as ${now}`,
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : failed);
      setBusy(false);
      setArmed(false);
    }
  }

  return (
    <div className="td-legs-settle">
      {legs.map((leg) => (
        <div key={leg.id} className="td-leg-settle">
          <span className="td-leg-text">
            <span>
              {leg.home_team} v {leg.away_team}
            </span>
            <small>
              {clockWAT(leg.kickoff)} · {leg.selection} @ {leg.odds.toFixed(2)}
            </small>
          </span>
          <div
            className="td-leg-choices"
            role="group"
            aria-label={`Result for ${leg.home_team} v ${leg.away_team}`}
          >
            {LEG_CHOICES.map((c) => (
              <button
                key={c.status}
                type="button"
                data-tip={c.name}
                aria-pressed={results[leg.id] === c.status}
                className={`td-choice small ${c.tone}${results[leg.id] === c.status ? " picked" : ""}`}
                onClick={() => {
                  setResults({ ...results, [leg.id]: c.status });
                  setArmed(false);
                }}
                disabled={busy}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="td-slip">
        <span>
          {done ? (
            <>
              {fix ? `Was ${wasLabel} · now ` : "Slip: "}
              <b
                className={`td-tone ${slip === "won" ? "good" : slip === "lost" ? "bad" : "mute"}`}
              >
                {slipLabel} · {money(profit)}
                {slip === "won" && legs.some((leg) => results[leg.id] === "void")
                  ? ` at ${liveOdds.toFixed(2)}`
                  : ""}
              </b>
            </>
          ) : (
            `Choose a result for each ${legs.length === 1 ? "game" : "leg"}`
          )}
        </span>
        <button
          type="button"
          className={`td-save${armed ? " armed" : ""}`}
          onClick={save}
          disabled={!done || busy || unchanged}
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : null}
          {busy
            ? "Saving…"
            : !fix
              ? "Save result"
              : armed
                ? "Confirm change"
                : unchanged
                  ? "No change yet"
                  : "Save change"}
        </button>
      </div>
      {problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}
