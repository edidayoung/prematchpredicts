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

export const STREAKS = [4, 5, 6, 7, 8, 9] as const;
export type Future = {
  picks: number;
  runs: number;
  pool: number; // how many settled picks it draws from
  profit: { low: number; likely: number; high: number }; // naira, 1 in 10 do worse / middle / 1 in 10 do better
  upChance: number; // share of runs that finish in profit, 0 to 1
  winRate: { low: number; likely: number; high: number }; // percent of decided picks
  above50: number; // share of runs whose win rate ends above 50%, 0 to 1
  streaks: { n: number; chance: number; times: number }[]; // n+ losses in a row: chance to see one, average times seen
};

/**
 * The old Future page's Monte Carlo, run in the browser: the same stake on each of the next
 * `picks` Daily Picks, drawn at random from the settled ones, 10,000 times over. A push gives the
 * stake back and doesn't break a losing run; a run of 5 losses counts once for 4+ and once for 5+.
 */
export function simulateFuture(
  history: PastPick[],
  picks: number,
  stake = 100,
  runs = 10000,
): Future | null {
  const pool = history.filter((p) => ["won", "lost", "push", "void"].includes(p.status));
  if (pool.length < 10) return null;
  const random = seeded(`future:${pool.length}:${picks}`);
  const profits: number[] = [];
  const rates: number[] = [];
  const longest: number[] = [];
  const seen = STREAKS.map(() => 0);
  for (let r = 0; r < runs; r++) {
    let total = 0;
    let won = 0;
    let decided = 0;
    let run = 0;
    let most = 0;
    for (let i = 0; i < picks; i++) {
      const p = pool[Math.floor(random() * pool.length)];
      if (p.status === "won") {
        total += stake * (p.odds - 1);
        won += 1;
        decided += 1;
        run = 0;
      } else if (p.status === "lost") {
        total -= stake;
        decided += 1;
        run += 1;
        if (run > most) most = run;
        const at = run - STREAKS[0];
        if (at >= 0 && at < STREAKS.length) seen[at] += 1;
      }
    }
    profits.push(total);
    rates.push(decided ? (won / decided) * 100 : 0);
    longest.push(most);
  }
  const sorted = (list: number[]) => [...list].sort((a, b) => a - b);
  const spread = (list: number[]) => {
    const s = sorted(list);
    const at = (share: number) => s[Math.min(s.length - 1, Math.floor(share * s.length))];
    return { low: at(0.1), likely: at(0.5), high: at(0.9) };
  };
  return {
    picks,
    runs,
    pool: pool.length,
    profit: spread(profits),
    upChance: profits.filter((v) => v > 0).length / runs,
    winRate: spread(rates),
    above50: rates.filter((v) => v > 50).length / runs,
    streaks: STREAKS.map((n, i) => ({
      n,
      chance: longest.filter((v) => v >= n).length / runs,
      times: seen[i] / runs,
    })),
  };
}
