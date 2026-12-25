import type { TrackerRow } from "./trackers.functions";

/** Stake multipliers for each step, by how many steps a Normal tracker has (as settling uses). */
export const STEP_MULTIPLIERS: Record<number, number[]> = {
  6: [1, 3, 7, 15, 31, 63],
  7: [1, 3, 7, 15, 31, 63, 127],
  8: [1, 3, 7, 15, 31, 63, 127, 255],
};

export const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
export const pct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}%`;
export const isTurtle = (t: TrackerRow) => t.mode === "turtle";
export const stepCount = (t: TrackerRow) => (isTurtle(t) ? 1 : t.max_level || 6);
export const multipliersOf = (t: TrackerRow) =>
  STEP_MULTIPLIERS[t.max_level || 6] ?? STEP_MULTIPLIERS[6];

/** What the next Daily Pick stakes, by the same rules settling uses. */
export function nextStake(t: TrackerRow) {
  if (isTurtle(t)) {
    if (t.compounding_enabled) {
      return t.turtle_base_stake && t.turtle_base_stake > 0
        ? Math.round(t.turtle_base_stake)
        : Math.round(t.current_bankroll * 0.05);
    }
    return Math.round(t.starting_bankroll * 0.05);
  }
  return Math.round(t.base_stake * (multipliersOf(t)[t.current_level - 1] ?? 1));
}

/** Money put in: the start plus deposits, less withdrawals. */
export const putIn = (t: TrackerRow) =>
  Number(t.starting_bankroll) + Number(t.total_deposits || 0) - Number(t.total_withdrawals || 0);

/** Change against the money put in, as a percentage. */
export const growth = (t: TrackerRow) => {
  const base = putIn(t);
  return base > 0 ? ((t.current_bankroll - base) / base) * 100 : 0;
};

/** How many losses in a row it can take before a stake is more than its balance. */
export function lossesLeft(t: TrackerRow) {
  let bankroll = Number(t.current_bankroll);
  if (isTurtle(t)) {
    const stake = nextStake(t);
    return stake > 0 ? Math.floor(bankroll / stake) : 0;
  }
  const multipliers = multipliersOf(t);
  let level = t.current_level || 1;
  let count = 0;
  while (count < 99) {
    const stake = Math.round(t.base_stake * (multipliers[level - 1] ?? 1));
    if (stake > bankroll) return count;
    bankroll -= stake;
    count++;
    level = Math.min(level + 1, multipliers.length);
  }
  return count;
}

/** The stake after one more loss (one step up; Turtle stays the same). */
export function stakeAfterLoss(t: TrackerRow) {
  if (isTurtle(t)) return nextStake(t);
  const multipliers = multipliersOf(t);
  const next = Math.min(t.current_level || 1, multipliers.length - 1);
  return Math.round(t.base_stake * multipliers[next]);
}
