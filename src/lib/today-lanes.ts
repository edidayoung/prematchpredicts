import { RESULT, type SlateDay } from "./pick-format";
import type { Pick } from "./picks.functions";
import { clockWAT, countdown } from "./wat-time";

/** How each of today's picks stands. Green: on track. Gold: needs you. Red: lost. Grey: nothing. */
type Tone = "good" | "warn" | "bad" | "mute" | "rest";
export type Lane = { tone: Tone; state: string };

const finishedBy = (start: string, now: Date) =>
  new Date(start).getTime() + 3 * 60 * 60 * 1000 < now.getTime();

function pendingLane(first: string, last: string, now: Date): Lane {
  if (countdown(first, now)) return { tone: "good", state: `Starts ${clockWAT(first)}` };
  return finishedBy(last, now)
    ? { tone: "warn", state: "Needs result" }
    : { tone: "good", state: "Playing" };
}

function resultLane(status: string): Lane {
  const result = RESULT[status] ?? RESULT.pending;
  return { tone: result.tone as Tone, state: result.label };
}

export function dailyLane(pick: Pick | null, now: Date): Lane {
  if (!pick) return { tone: "warn", state: "Not made" };
  if (pick.status !== "pending") return resultLane(pick.status);
  return pendingLane(pick.commence_time, pick.commence_time, now);
}

export function slateLane(day: SlateDay | null, now: Date): Lane {
  const picks = [...(day?.picks ?? [])].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  if (!day) return { tone: "warn", state: "Not made" };
  if (picks.length === 0) return { tone: "mute", state: "None today" };
  if (day.slate.status !== "pending") return resultLane(day.slate.status);
  return pendingLane(picks[0].kickoff, picks[picks.length - 1].kickoff, now);
}
