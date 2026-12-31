/*
 * The team fund's rules, shared by the server and the pages so they can never disagree.
 * Normal mode, 6 levels, compounding on, all locked: the same numbers as the Edidangle Normal
 * trackers (api/edidangle.ts and api/settle-pick.ts), but each bet settles at the odds the owner
 * actually got on SportyBet, and a day that isn't placed stays on the same level.
 */

export const TEAM_FUND_BUCKET = "team-fund-proof";

/** Stake per level, as a multiple of the base stake. */
export const LEVELS = [1, 3, 7, 15, 31, 63] as const;
export const MAX_LEVEL = LEVELS.length;
/** 120: a balance of 120 × base covers all six levels. */
export const LEVEL_SUM = LEVELS.reduce((a, b) => a + b, 0);
/** The smallest balance that covers six levels at a ₦100 base. */
export const MIN_BANKROLL = LEVEL_SUM * 100;

export const baseFor = (bankroll: number) => Math.floor(bankroll / LEVEL_SUM);
export const stakeAt = (base: number, level: number) => base * LEVELS[level - 1];
export const ladder = (base: number) => LEVELS.map((m, i) => ({ level: i + 1, stake: base * m }));

const cents = (n: number) => Math.round(n * 100) / 100;

export type BetResult = "won" | "lost" | "void";

/** A Daily Pick status as a bet result, or null while the game is still waiting. */
export function resultOf(status: string | null | undefined): BetResult | null {
  if (status === "won" || status === "lost") return status;
  if (status === "void" || status === "push") return "void";
  return null;
}

export type Settlement = {
  profit: number;
  bankrollAfter: number;
  nextLevel: number;
  nextBase: number;
  /** The tracker is over: the 6th loss in a row, or the balance can't cover the next stake. */
  failed: boolean;
};

/**
 * One bet's result. A win goes back to level 1 and, with compounding, lifts the base to
 * balance ÷ 120 when that's higher (it never drops). A loss moves up a level. A void stays put.
 */
export function settle(bet: {
  stake: number;
  odds: number;
  level: number;
  bankrollBefore: number;
  result: BetResult;
}): Settlement {
  const base = bet.stake / LEVELS[bet.level - 1];
  let profit = 0;
  let nextLevel = bet.level;
  let nextBase = base;
  if (bet.result === "won") {
    profit = cents(bet.stake * (bet.odds - 1));
    nextLevel = 1;
  } else if (bet.result === "lost") {
    profit = -bet.stake;
    nextLevel = bet.level + 1;
  }
  const bankrollAfter = cents(bet.bankrollBefore + profit);
  if (bet.result === "won") nextBase = Math.max(base, baseFor(bankrollAfter));

  if (nextLevel > MAX_LEVEL) {
    return { profit, bankrollAfter, nextLevel: MAX_LEVEL, nextBase, failed: true };
  }
  const failed = stakeAt(nextBase, nextLevel) > bankrollAfter;
  return { profit, bankrollAfter, nextLevel, nextBase, failed };
}

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Where the end date lands once days with no Daily Pick are left out: walking each finished day
 * from the start, every day without a pick moves the end back one day (and newly reached days
 * count too). Returns the end and the days that moved it, oldest first.
 */
export function shiftedEnd(
  start: string,
  plannedEnd: string,
  lastFinishedDay: string,
  pickDays: Set<string>,
) {
  let end = plannedEnd;
  const missed: string[] = [];
  for (let day = start; day <= lastFinishedDay && day <= end; day = addDays(day, 1)) {
    if (!pickDays.has(day)) {
      missed.push(day);
      end = addDays(end, 1);
    }
  }
  return { end, missed };
}

export type TrackerStatus = "active" | "stopped" | "finished";

/** "stopped" only ever means the money ran out: there is no manual stop. */
export const STATUS_LABEL: Record<TrackerStatus, string> = {
  active: "Running",
  stopped: "FAILED · Money ran out",
  finished: "Finished",
};

/* What the pages get back. Money is in naira. */

export type TeamFundTracker = {
  id: string;
  name: string;
  bookmaker: string;
  starting_bankroll: number;
  current_bankroll: number;
  base_stake: number;
  current_level: number;
  start_date: string;
  end_date: string;
  status: TrackerStatus;
  created_at: string;
};

export type TeamFundBet = {
  id: string;
  pick_id: string | null;
  pick_date: string;
  home_team: string;
  away_team: string;
  selection: string;
  model_odds: number | null;
  commence_time: string;
  state: "placed" | "not_placed" | "settled";
  level: number | null;
  stake: number | null;
  odds: number | null;
  placed_at: string | null;
  not_placed_reason: string | null;
  result: BetResult | null;
  profit: number | null;
  bankroll_before: number | null;
  bankroll_after: number | null;
  settled_at: string | null;
  settled_shot_at: string | null;
  created_at: string;
  /** Signed links to the two screenshots, valid for an hour. */
  placedShotUrl: string | null;
  settledShotUrl: string | null;
  /** Logged after tip-off. */
  late: boolean;
  /** Minutes between logging it and tip-off (negative when late). */
  minutesBeforeTip: number | null;
};

export type TeamFundChange = {
  id: string;
  bet_id: string | null;
  action: string;
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
  by_email: string | null;
  created_at: string;
};

export type TeamFundCheck = {
  id: string;
  check_date: string;
  sportybet_balance: number;
  tracker_balance: number;
  created_at: string;
  shotUrl: string | null;
};

/** A Daily Pick in the test's dates. */
export type TeamFundPick = {
  id: string;
  pick_date: string;
  home_team: string;
  away_team: string;
  selection: string;
  model_odds: number | null;
  commence_time: string;
  sport: string | null;
  result: BetResult | null;
};

export type TeamFundNext = {
  pick: TeamFundPick;
  level: number;
  stake: number;
  /** Why "I placed it" is closed right now, if it is. "Not placed" stays open. */
  blocked: string | null;
};

export type TeamFundStats = {
  wins: number;
  losses: number;
  voids: number;
  skipped: number;
  profit: number;
  /** Average SportyBet odds minus model odds, over bets that have both. */
  oddsGap: number | null;
  /** What the better SportyBet odds added on won bets. */
  extraFromOdds: number;
  settled: number;
  proofComplete: number;
};

export type TeamFundView = {
  tracker: TeamFundTracker | null;
  /** The owner (Super admin with 2-step). Everyone else only looks. */
  canEdit: boolean;
  ladder: { level: number; stake: number }[];
  bets: TeamFundBet[];
  changes: TeamFundChange[];
  checks: TeamFundCheck[];
  /** Today's Daily Pick to act on, when it has no record yet. */
  next: TeamFundNext | null;
  /** Earlier Daily Picks with no record at all: these need a "not placed" reason. */
  missing: TeamFundPick[];
  stats: TeamFundStats;
  /** Every team fund ever made, newest first, for the "Past team funds" list. */
  funds: TeamFundSummary[];
  /** Showing an older fund: read only. */
  past: boolean;
};

/** One fund in the list of all team funds. */
export type TeamFundSummary = Pick<
  TeamFundTracker,
  | "id"
  | "name"
  | "status"
  | "start_date"
  | "end_date"
  | "starting_bankroll"
  | "current_bankroll"
  | "created_at"
> & {
  /** The newest fund: the only one that can still change. */
  current: boolean;
};
