/*
 * 1st against 2nd: does the game ranked 2nd each day win more often than the Daily Pick, ranked
 * 1st? Followed for 100 days. It never changes how the Daily Pick is chosen.
 */

export type SecondStatus = "pending" | "won" | "lost" | "push";
export type SecondPick = {
  pick_date: string;
  sport_title: string;
  away_team: string;
  home_team: string;
  selection: "Over" | "Under";
  line: number;
  odds: number;
  confidence: number;
  /** Kick-off, when it's known */
  commence_time: string | null;
  status: SecondStatus;
  final_total: number | null;
};

/** The first day followed, and how many days the test takes. */
export const SECOND_SINCE = "2026-12-26";
export const SECOND_GAMES = 100;

export type RankedGame = Pick<
  SecondPick,
  "sport_title" | "away_team" | "home_team" | "selection" | "line" | "odds" | "confidence"
>;

/** The game listed 2nd under "ALL QUALIFIED PICKS" in a search's log, or null if there was none. */
export function secondOf(log: string[]): RankedGame | null {
  const list = log.join("\n").split("[ALL QUALIFIED PICKS]")[1];
  const m = list?.match(
    /^\s*2\. (.+?): (.+?) @ (.+?)\s*\n\s*Confidence: ([\d.]+)% \| (Over|Under) ([\d.]+) @ ([\d.]+)/m,
  );
  if (!m) return null;
  return {
    sport_title: m[1].trim(),
    away_team: m[2].trim(),
    home_team: m[3].trim(),
    confidence: Number(m[4]),
    selection: m[5] as "Over" | "Under",
    line: Number(m[6]),
    odds: Number(m[7]),
  };
}

/** The result a final total gives. Landing exactly on the line gives the stake back. */
export function resultFor(selection: "Over" | "Under", line: number, total: number): SecondStatus {
  if (total === line) return "push";
  return total > line === (selection === "Over") ? "won" : "lost";
}

export type Tally = { won: number; lost: number; pushes: number; winRate: number; profit: number };

/** Record, win rate (pushes left out) and profit at ₦100 a game. */
export function tally(picks: Pick<SecondPick, "status" | "odds">[]): Tally {
  const won = picks.filter((p) => p.status === "won");
  const lost = picks.filter((p) => p.status === "lost").length;
  const decided = won.length + lost;
  return {
    won: won.length,
    lost,
    pushes: picks.filter((p) => p.status === "push").length,
    winRate: decided ? (won.length / decided) * 100 : 0,
    profit: won.reduce((sum, p) => sum + 100 * (p.odds - 1), 0) - lost * 100,
  };
}

/**
 * The lead, in wins, that luck alone rarely gives over 100 days (less than 1 time in 20): if the
 * two are equally good, about 50 of the days have only one of them winning, and one side taking 32
 * of those 50 is a lead of 14.
 */
export const LEAD_NEEDED = 14;

export type DuelDay = {
  date: string;
  first: { status: SecondStatus; odds: number };
  second: { status: SecondStatus; odds: number };
};

/** The score between them, over the days both have a result, so neither gets extra chances. */
export function duel(days: DuelDay[]) {
  const both = days.filter((d) => d.first.status !== "pending" && d.second.status !== "pending");
  const first = tally(both.map((d) => d.first));
  const second = tally(both.map((d) => d.second));
  return { days: both.length, first, second, lead: second.won - first.won };
}
