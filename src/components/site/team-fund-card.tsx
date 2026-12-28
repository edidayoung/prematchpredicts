import { Link } from "@tanstack/react-router";
import { BadgeCheck, Banknote, TriangleAlert } from "lucide-react";
import type { CSSProperties } from "react";
import { MAX_LEVEL, STATUS_LABEL } from "@/lib/team-fund-rules";
import type { TeamFundCard as Card, TeamFundToday } from "@/lib/team-fund.functions";
import { heatColor, naira } from "@/lib/tracker-math";
import { dayOfDate, todayWAT } from "@/lib/wat-time";

/*
 * The team fund on the Edidangle list: pinned above the paper trackers, never sorted
 * with them, and framed in cream so it's told apart at a glance. One click opens its page.
 */

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${naira(Math.abs(n))}`;

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

function todayText(t: TeamFundToday): { text: string; tone?: string } {
  switch (t.kind) {
    case "starts":
      return { text: `Starts ${dayOfDate(t.date)}` };
    case "todo":
      return { text: "Not placed yet", tone: "warn" };
    case "missing":
      return { text: "A day needs a record", tone: "warn" };
    case "placed":
      return { text: `Placed at ${t.odds.toFixed(2)} · waiting` };
    case "skipped":
      return { text: `Not placed · stays on level ${t.level}` };
    case "won":
      return { text: `Won ${signed(t.profit)}`, tone: "good" };
    case "lost":
      return { text: `Lost ${signed(t.profit)}`, tone: "bad" };
    case "void":
      return { text: "Void · money back" };
    case "failed":
      return { text: "Money ran out", tone: "bad" };
    case "finished":
      return { text: "The test is over" };
    default:
      return { text: "No Daily Pick yet" };
  }
}

export function TeamFundCard({ card }: { card: Card }) {
  const t = card.tracker;
  if (!t) return null;
  const over = t.status !== "active";
  const change = t.current_bankroll - t.starting_bankroll;
  const days = daysBetween(t.start_date, t.end_date) + 1;
  const day = Math.min(days, Math.max(0, daysBetween(t.start_date, todayWAT()) + 1));
  const heat = heatColor((t.current_level - 1) / (MAX_LEVEL - 1));
  const today = todayText(card.today);

  return (
    <Link
      to="/dashboard/edidangle/team-fund"
      className={`tfc${over ? " over" : ""}`}
      style={{ "--heat": heat } as CSSProperties}
      aria-label={`${t.name}, team fund on ${t.bookmaker}`}
    >
      <span className="tf-seal tfc-seal">
        <Banknote size={14} aria-hidden="true" />
        TEAM FUND · {t.bookmaker.toUpperCase()}
      </span>
      <span className="tfc-name">
        <b>{t.name}</b>
        <small>
          {over ? (
            <span className={t.status === "stopped" ? "td-tone bad" : undefined}>
              {t.status === "stopped" && <TriangleAlert size={13} aria-hidden="true" />}{" "}
              {STATUS_LABEL[t.status]}
            </span>
          ) : (
            <>
              Normal · {MAX_LEVEL} levels · Compounding on ·{" "}
              {day > 0 ? `Day ${day} of ${days}` : `${days} days`}
            </>
          )}
        </small>
      </span>
      <span className="tfc-part">
        <small className="td-label">BALANCE</small>
        <b className="td-num tfc-money">{naira(t.current_bankroll)}</b>
        <small className={`td-num td-tone ${change >= 0 ? "good" : "bad"}`}>
          {change >= 0 ? "+" : "−"}
          {Math.abs((change / t.starting_bankroll) * 100).toFixed(1)}%
        </small>
      </span>
      <span className="tfc-part">
        <small className="td-label">
          LEVEL {t.current_level} OF {MAX_LEVEL}
        </small>
        <span className="tfc-steps" aria-hidden="true">
          {Array.from({ length: MAX_LEVEL }, (_, i) => (
            <i key={i} className={i < t.current_level ? "on" : undefined} />
          ))}
        </span>
      </span>
      <span className="tfc-part">
        <small className="td-label">TODAY</small>
        <span className={today.tone ? `td-tone ${today.tone}` : undefined}>{today.text}</span>
      </span>
      <span className="tfc-proof">
        {card.proof.settled > 0 && card.proof.complete === card.proof.settled && (
          <BadgeCheck size={17} aria-hidden="true" />
        )}
        Proof {card.proof.complete} of {card.proof.settled}
      </span>
    </Link>
  );
}
