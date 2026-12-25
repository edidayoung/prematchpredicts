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

const LEG_CHOICES = [
  { status: "won", label: "W", name: "Won", tone: "good" },
  { status: "lost", label: "L", name: "Lost", tone: "bad" },
  { status: "void", label: "Push", name: "Push (stake returned)", tone: "mute" },
] as const;

/** A result for each leg, then one save. The slip result follows the System page's rule. */
export function SlateSettle({
  kind,
  day,
  onSaved,
}: {
  kind: "support" | "combo";
  day: SlateDay;
  onSaved: (text: string) => Promise<void>;
}) {
  const legs = [...day.picks].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const [results, setResults] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const done = legs.every((leg) => results[leg.id]);
  // Same rule as the System page: any lost leg loses the slip; otherwise it is won
  const slip = legs.some((leg) => results[leg.id] === "lost") ? "lost" : "won";
  const profit = slip === "won" ? 100 * (Number(day.slate.total_odds) - 1) : -100;

  async function save() {
    if (!done || busy) return;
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
      await onSaved(
        `${KIND_NAME[kind]} ${dayOfDate(day.slate.slate_date)} saved as ${slip === "won" ? "Won" : "Lost"} · ${money(typeof result.profit === "number" ? result.profit : profit)}`,
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : failed);
      setBusy(false);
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
                title={c.name}
                aria-pressed={results[leg.id] === c.status}
                className={`td-choice small ${c.tone}${results[leg.id] === c.status ? " picked" : ""}`}
                onClick={() => setResults({ ...results, [leg.id]: c.status })}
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
              Slip:{" "}
              <b className={`td-tone ${slip === "won" ? "good" : "bad"}`}>
                {slip === "won" ? "Won" : "Lost"} · {money(profit)}
              </b>
            </>
          ) : (
            `Choose a result for each ${legs.length === 1 ? "game" : "leg"}`
          )}
        </span>
        <button type="button" className="td-save" onClick={save} disabled={!done || busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : null}
          {busy ? "Saving…" : "Save result"}
        </button>
      </div>
      {problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}
