import { settleOne, stakeFor, type Rules, type RunState } from "./tracker-run";
import { isTurtle, multipliersOf } from "./tracker-math";
import type { TrackerBet, TrackerMove, TrackerRow } from "./trackers.functions";

export type Replay = {
  balance: number;
  /** What it would stake next */
  nextStake: number;
  /** The day a stake was more than its balance, so it would have stopped there */
  stopped: string | null;
};

/**
 * This tracker's own story replayed with compounding on, or off, from its first bet: the same picks
 * at the same odds, and the same deposits and withdrawals, by the rules settling uses. Null when it
 * has no win yet (compounding only acts on wins), or when a withdrawal it made would have been more
 * than it had.
 */
export function replayCompounding(
  t: TrackerRow,
  start: number,
  bets: TrackerBet[],
  moves: TrackerMove[],
  compounding: boolean,
): Replay | null {
  if (!bets.some((b) => b.result === "won")) return null;
  const turtle = isTurtle(t);
  const multipliers = multipliersOf(t);
  const ladder = multipliers.reduce((sum, m) => sum + m, 0);
  const rules: Rules = {
    turtle,
    compounding,
    startingBankroll: Number(t.starting_bankroll),
    multipliers,
  };
  const first = bets[0];
  let state: RunState = {
    bankroll: start,
    level: 1,
    base: Number(first.stake) / (multipliers[first.level - 1] ?? 1),
    turtleBase: 0,
  };

  const events = [
    ...bets.map((bet) => ({ at: bet.settled_at ?? bet.created_at, bet, move: null })),
    ...moves.map((move) => ({ at: move.created_at, bet: null, move })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  for (const e of events) {
    if (e.move) {
      const amount = Number(e.move.amount);
      if (e.move.type === "deposit") {
        state = { ...state, bankroll: state.bankroll + amount };
        continue;
      }
      if (amount > state.bankroll) return null;
      // A withdrawal that leaves too little for the whole ladder lowers the step-1 stake
      const bankroll = state.bankroll - amount;
      const base = bankroll < state.base * ladder ? Math.floor(bankroll / ladder) : state.base;
      state = { ...state, bankroll, base };
    } else {
      const stake = stakeFor(rules, state);
      if (stake > state.bankroll) {
        return { balance: state.bankroll, nextStake: stake, stopped: e.at };
      }
      const odds =
        e.bet.result === "won" && Number(e.bet.stake) > 0
          ? 1 + Number(e.bet.profit) / Number(e.bet.stake)
          : 1;
      state = settleOne(rules, state, e.bet.result, odds, stake);
    }
  }
  return { balance: state.bankroll, nextStake: stakeFor(rules, state), stopped: null };
}
