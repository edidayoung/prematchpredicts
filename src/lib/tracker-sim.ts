import { isTurtle, multipliersOf } from "./tracker-math";
import type { TrackerRow } from "./trackers.functions";

export type PastPick = { status: string; odds: number };
export type Projection = {
  picks: number;
  runs: number;
  low: number; // a bad run (1 in 10 do worse)
  likely: number; // the middle result
  high: number; // a good run (1 in 10 do better)
  upChance: number; // share of runs that finish above today's balance, 0 to 1
  stopChance: number; // share of runs where a stake couldn't be covered
};

/** A small seeded random generator, so the same tracker gives the same numbers on every visit. */
function seeded(text: string) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
  let a = (h = (h << 13) | (h >>> 19)) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Replays past Daily Picks in random order through this tracker's own rules (the same stake,
 * step and compounding rules settling uses), many times over, and reads off the spread of results.
 */
export function projectTracker(
  t: TrackerRow,
  history: PastPick[],
  picks: number,
  runs = 2000,
): Projection | null {
  if (history.length === 0) return null;
  const random = seeded(`${t.id}:${picks}`);
  const turtle = isTurtle(t);
  const multipliers = multipliersOf(t);
  const maxLevel = multipliers.length;
  const ladderSum = multipliers.reduce((sum, m) => sum + m, 0);
  const finals: number[] = [];
  let stopped = 0;

  for (let run = 0; run < runs; run++) {
    let bankroll = Number(t.current_bankroll);
    let level = t.current_level || 1;
    let base = Number(t.base_stake);
    let turtleBase = Number(t.turtle_base_stake || 0);
    let halted = false;

    for (let n = 0; n < picks; n++) {
      const stake = turtle
        ? t.compounding_enabled
          ? Math.round(turtleBase > 0 ? turtleBase : bankroll * 0.05)
          : Math.round(Number(t.starting_bankroll) * 0.05)
        : Math.round(base * (multipliers[level - 1] ?? 1));
      if (stake > bankroll || stake <= 0) {
        halted = true;
        break;
      }
      const past = history[Math.floor(random() * history.length)];
      if (past.status === "won") {
        bankroll += stake * (past.odds - 1);
        if (!turtle) level = 1;
        if (t.compounding_enabled) {
          if (turtle) turtleBase = bankroll * 0.05;
          else base = Math.max(base, Math.floor(bankroll / ladderSum));
        }
      } else if (past.status === "lost") {
        bankroll -= stake;
        if (!turtle) level = Math.min(level + 1, maxLevel);
      }
      // push / void: stake back, nothing changes
    }
    if (halted) stopped++;
    finals.push(bankroll);
  }

  finals.sort((a, b) => a - b);
  const at = (share: number) =>
    finals[Math.min(finals.length - 1, Math.floor(share * finals.length))];
  return {
    picks,
    runs,
    low: at(0.1),
    likely: at(0.5),
    high: at(0.9),
    upChance: finals.filter((v) => v > Number(t.current_bankroll)).length / finals.length,
    stopChance: stopped / runs,
  };
}
