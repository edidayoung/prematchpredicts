/*
 * Taking profit out of an Edidangle test tracker: the money sums, when an automatic rule is due,
 * how much it takes and what the stake becomes. Plain code, shared by the server and the page, so
 * the preview and the real withdrawal can never disagree. Admin test trackers only.
 */
import { STEP_MULTIPLIERS } from "./tracker-math";

/** The tracker fields these sums use. */
export type MoneyTracker = {
  mode: string | null;
  max_level: number;
  current_level: number;
  starting_bankroll: number;
  current_bankroll: number;
  total_deposits: number;
  total_withdrawals: number;
  base_stake: number;
  turtle_base_stake: number | null;
  compounding_enabled: boolean;
};

/** Money put in: the start plus every deposit. */
export const moneyIn = (t: MoneyTracker) =>
  Number(t.starting_bankroll) + Number(t.total_deposits || 0);
/** Money already taken out. */
export const takenOut = (t: MoneyTracker) => Number(t.total_withdrawals || 0);
/** Everything made so far: what's in it now plus what's been taken out, less what was put in. */
export const totalProfit = (t: MoneyTracker) =>
  Number(t.current_bankroll) + takenOut(t) - moneyIn(t);
/** Profit as a percentage of the money put in. */
export const profitPct = (t: MoneyTracker) => {
  const base = moneyIn(t);
  return base > 0 ? (totalProfit(t) / base) * 100 : 0;
};
/** Profit still inside the tracker: anything above the money put in (never below zero). */
export const profitInside = (t: MoneyTracker) =>
  Math.max(0, Number(t.current_bankroll) - moneyIn(t));

export type Trigger = "every_day" | "every_week" | "profit_pct" | "profit_amount";
export type Take = "all_profit" | "half_profit" | "fixed";

export type ProfitRule = {
  id: string;
  tracker_id: string;
  enabled: boolean;
  trigger: Trigger;
  weekday: number | null;
  threshold: number | null;
  take: Take;
  fixed_amount: number | null;
  last_run_on: string | null;
  created_at: string;
};

export const MIN_WITHDRAWAL = 100;
export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** How much a take-profit takes, in whole naira. Never touches the money put in. */
export function amountToTake(t: MoneyTracker, take: Take, fixed?: number | null): number {
  const inside = Math.floor(profitInside(t));
  if (take === "all_profit") return inside;
  if (take === "half_profit") return Math.floor(inside / 2);
  const want = Math.floor(Number(fixed) || 0);
  return want > 0 && want <= inside ? want : 0;
}

const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The latest date on or before `today` that falls on `weekday` (0 = Sunday). */
export function lastWeekday(today: string, weekday: number): string {
  return addDays(today, -((weekdayOf(today) - weekday + 7) % 7));
}

/**
 * Whether a rule should run now. Time rules are due once per period and keep trying until they
 * run (a tracker that isn't at level 1 on the day is tried again the next day). Profit rules are
 * checked every day and run at most once a day.
 */
export function isDue(rule: ProfitRule, t: MoneyTracker, today: string): boolean {
  if (!rule.enabled) return false;
  const last = rule.last_run_on;
  switch (rule.trigger) {
    case "every_day":
      return !last || last < today;
    case "every_week":
      return rule.weekday != null && (!last || last < lastWeekday(today, rule.weekday));
    case "profit_pct":
      return (
        last !== today &&
        moneyIn(t) > 0 &&
        (profitInside(t) / moneyIn(t)) * 100 >= Number(rule.threshold)
      );
    case "profit_amount":
      return last !== today && profitInside(t) >= Number(rule.threshold);
  }
}

export const isTurtle = (t: Pick<MoneyTracker, "mode">) => t.mode === "turtle";
const ladderSum = (t: MoneyTracker) =>
  (STEP_MULTIPLIERS[t.max_level || 6] ?? STEP_MULTIPLIERS[6]).reduce((a, b) => a + b, 0);

export type StakeAfter = {
  /** The new base stake (Normal) or 5% stake (Turtle), when it changes. */
  baseStake?: number;
  turtleBaseStake?: number | null;
  /** The stake had to come down so the money left still covers every step. */
  lowered: boolean;
  /** It would drop under ₦100: the withdrawal isn't allowed. */
  tooSmall: boolean;
  /** The next stake after the withdrawal, for the preview. */
  nextStake: number;
};

/**
 * What the stake becomes once `remaining` is what's left. Normal keeps its base unless the money
 * left can't cover every step, then it comes down to fit. Turtle stakes 5%: with compounding on,
 * it becomes 5% of what's left; with it off, it stays 5% of the start.
 */
export function stakeAfterWithdrawal(t: MoneyTracker, remaining: number): StakeAfter {
  if (isTurtle(t)) {
    if (!t.compounding_enabled) {
      const stake = Math.round(Number(t.starting_bankroll) * 0.05);
      return { lowered: false, tooSmall: stake > remaining, nextStake: stake };
    }
    const stake = Math.round(remaining * 0.05);
    return {
      turtleBaseStake: stake,
      lowered: stake < (t.turtle_base_stake ?? Infinity),
      tooSmall: stake < MIN_WITHDRAWAL,
      nextStake: stake,
    };
  }
  const sum = ladderSum(t);
  const base = Number(t.base_stake);
  if (remaining >= base * sum) return { lowered: false, tooSmall: false, nextStake: base };
  const lowered = Math.floor(remaining / sum);
  return {
    baseStake: lowered,
    lowered: true,
    tooSmall: lowered < MIN_WITHDRAWAL,
    nextStake: lowered,
  };
}

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

/** A rule in words, e.g. "Every Sunday · take all the profit". */
export function ruleInWords(
  rule: Pick<ProfitRule, "trigger" | "weekday" | "threshold" | "take" | "fixed_amount">,
): string {
  const when =
    rule.trigger === "every_day"
      ? "Every day"
      : rule.trigger === "every_week"
        ? `Every ${WEEKDAYS[rule.weekday ?? 0]}`
        : rule.trigger === "profit_pct"
          ? `When profit reaches ${Number(rule.threshold)}%`
          : `When profit reaches ${naira(Number(rule.threshold))}`;
  const what =
    rule.take === "all_profit"
      ? "take all the profit"
      : rule.take === "half_profit"
        ? "take half the profit"
        : `take ${naira(Number(rule.fixed_amount))}`;
  return `${when} · ${what}`;
}
