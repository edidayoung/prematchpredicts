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

/** Money put in: the start plus every deposit. */
export const putIn = (t: TrackerRow) => Number(t.starting_bankroll) + Number(t.total_deposits || 0);

/** Money already taken out (withdrawals and take profit). */
export const takenOut = (t: TrackerRow) => Number(t.total_withdrawals || 0);

/** Everything it has made: what's in it now plus what's been taken out, less what was put in. */
export const profitMade = (t: TrackerRow) => Number(t.current_bankroll) + takenOut(t) - putIn(t);

/** Change against the money put in, as a percentage. */
export const growth = (t: TrackerRow) => {
  const base = putIn(t);
  return base > 0 ? (profitMade(t) / base) * 100 : 0;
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

/** Stakes a fresh Turtle can lose in a row: 5% each */
const TURTLE_STAKES = 20;

/**
 * How close a tracker is to stopping, step by step: 0 is just won, 1 is a stake it can't cover.
 * Measured from the losses taken since its last win against the losses its balance can still take,
 * so a short balance heats up sooner and spare money keeps it cooler. Turtle has no steps: it is
 * measured in 5% stakes lost out of 20.
 */
export function heatOf(t: TrackerRow) {
  const left = lossesLeft(t);
  const count = isTurtle(t) ? TURTLE_STAKES : stepCount(t);
  const taken = isTurtle(t)
    ? Math.max(0, TURTLE_STAKES - left)
    : Math.min(count, t.current_level || 1) - 1;
  const span = isTurtle(t) ? TURTLE_STAKES : taken + left;
  const steps = Array.from({ length: count }, (_, i) => (span > 0 ? Math.min(1, i / span) : 1));
  return {
    /** Heat of each step */
    steps,
    /** The step it is on, from 0 */
    at: Math.min(taken, count - 1),
    /** Steps from here on are more than the balance (Normal) */
    reach: isTurtle(t) ? count : taken + left,
    now: left === 0 ? 1 : taken / span,
  };
}

/* Green, yellow, orange, deep red */
const HEAT: [number, number, number, number][] = [
  [0, 0, 199, 52],
  [0.18, 158, 212, 42],
  [0.34, 244, 208, 63],
  [0.5, 247, 160, 38],
  [0.67, 242, 101, 34],
  [0.84, 226, 45, 40],
  [1, 176, 16, 28],
];

export function heatColor(heat: number) {
  const h = Math.max(0, Math.min(1, heat));
  const i = Math.max(
    1,
    HEAT.findIndex(([at]) => at >= h),
  );
  const [a, b] = [HEAT[i - 1], HEAT[i]];
  const part = (h - a[0]) / (b[0] - a[0]);
  return `rgb(${[1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * part)).join(" ")})`;
}

/** The stake after one more loss (one step up; Turtle stays the same). */
export function stakeAfterLoss(t: TrackerRow) {
  if (isTurtle(t)) return nextStake(t);
  const multipliers = multipliersOf(t);
  const next = Math.min(t.current_level || 1, multipliers.length - 1);
  return Math.round(t.base_stake * multipliers[next]);
}
