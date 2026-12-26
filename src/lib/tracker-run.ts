import { STEP_MULTIPLIERS } from "./tracker-math";

/*
 * How a tracker stakes and moves after each Daily Pick: the same rules settling uses
 * (api/settle-pick.ts). Shared by the projection and the simulator so they can't drift apart.
 */

export type Rules = {
  turtle: boolean;
  compounding: boolean;
  startingBankroll: number;
  /** Stake multipliers by step (Normal); unused by Turtle */
  multipliers: number[];
};

export type RunState = {
  bankroll: number;
  /** Step, from 1 */
  level: number;
  /** Normal: the step-1 stake */
  base: number;
  /** Turtle with compounding: the stake held until the next win (0 = not set yet) */
  turtleBase: number;
};

const sumOf = (list: number[]) => list.reduce((sum, m) => sum + m, 0);

/** What the next pick stakes. */
export function stakeFor(rules: Rules, s: RunState): number {
  if (rules.turtle) {
    return rules.compounding
      ? Math.round(s.turtleBase > 0 ? s.turtleBase : s.bankroll * 0.05)
      : Math.round(rules.startingBankroll * 0.05);
  }
  return Math.round(s.base * (rules.multipliers[s.level - 1] ?? 1));
}

/** The state after one settled pick at this stake. A push gives the stake back and changes nothing. */
export function settleOne(
  rules: Rules,
  s: RunState,
  status: string,
  odds: number,
  stake: number,
): RunState {
  if (status === "won") {
    const bankroll = s.bankroll + stake * (odds - 1);
    const next: RunState = { ...s, bankroll, level: rules.turtle ? s.level : 1 };
    if (rules.compounding) {
      if (rules.turtle) next.turtleBase = bankroll * 0.05;
      else next.base = Math.max(s.base, Math.floor(bankroll / sumOf(rules.multipliers)));
    }
    return next;
  }
  if (status === "lost") {
    return {
      ...s,
      bankroll: s.bankroll - stake,
      level: rules.turtle ? s.level : Math.min(s.level + 1, rules.multipliers.length),
    };
  }
  return s;
}

export type SimSettings = {
  mode: "normal" | "turtle";
  /** Steps, for Normal: 6, 7 or 8 */
  levels: number;
  startingBankroll: number;
  compounding: boolean;
};
export type SimPick = { date: string; status: string; odds: number; label: string };
export type SimBet = SimPick & { step: number; stake: number; change: number; balance: number };
export type SimResult = {
  bets: SimBet[];
  start: number;
  final: number;
  won: number;
  lost: number;
  pushes: number;
  /** The highest balance reached, and the biggest fall from a high */
  peak: number;
  drop: number;
  longestLosing: number;
  /** When a stake was more than the balance, so the tracker would have stopped there */
  stopped: { date: string; stake: number; balance: number } | null;
};

/**
 * A new tracker with these settings, put through these picks in order, as a real one would have
 * been: the same first stake the server gives it, the same steps, compounding and stopping rule.
 */
export function simulateTracker(settings: SimSettings, picks: SimPick[]): SimResult {
  const turtle = settings.mode === "turtle";
  const multipliers = STEP_MULTIPLIERS[settings.levels] ?? STEP_MULTIPLIERS[6];
  const rules: Rules = {
    turtle,
    compounding: settings.compounding,
    startingBankroll: settings.startingBankroll,
    multipliers,
  };
  let state: RunState = {
    bankroll: settings.startingBankroll,
    level: 1,
    base: Math.round(settings.startingBankroll / sumOf(multipliers)),
    turtleBase: 0,
  };
  const bets: SimBet[] = [];
  let peak = state.bankroll;
  let drop = 0;
  let losing = 0;
  let longestLosing = 0;
  let stopped: SimResult["stopped"] = null;

  for (const pick of picks) {
    const stake = stakeFor(rules, state);
    if (stake > state.bankroll || stake <= 0) {
      stopped = { date: pick.date, stake, balance: state.bankroll };
      break;
    }
    const step = turtle ? 1 : state.level;
    const before = state.bankroll;
    state = settleOne(rules, state, pick.status, pick.odds, stake);
    bets.push({ ...pick, step, stake, change: state.bankroll - before, balance: state.bankroll });
    if (pick.status === "lost") longestLosing = Math.max(longestLosing, ++losing);
    else if (pick.status === "won") losing = 0;
    peak = Math.max(peak, state.bankroll);
    drop = Math.max(drop, peak - state.bankroll);
  }

  return {
    bets,
    start: settings.startingBankroll,
    final: state.bankroll,
    won: bets.filter((b) => b.status === "won").length,
    lost: bets.filter((b) => b.status === "lost").length,
    pushes: bets.filter((b) => b.status !== "won" && b.status !== "lost").length,
    peak,
    drop,
    longestLosing,
    stopped,
  };
}

/** Turtle's ladder, used only for its minimum (its stake is a flat 5%). */
const TURTLE_LADDER = [1, 1.5, 2.5, 4, 6, 9, 13, 18];

/** The smallest starting balance the server accepts: ₦100 times the sum of the steps. */
export function minimumBankroll(mode: "normal" | "turtle", levels: number): number {
  const ladder =
    mode === "turtle" ? TURTLE_LADDER : (STEP_MULTIPLIERS[levels] ?? STEP_MULTIPLIERS[6]);
  return sumOf(ladder) * 100;
}
