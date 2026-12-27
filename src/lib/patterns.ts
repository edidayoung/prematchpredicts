/*
 * Patterns someone noticed in the Daily Pick, tested fairly. A pattern is found by looking at past
 * picks, so those same picks can't prove it: only picks made after it was written down count.
 */

export type PatternPick = { pick_date: string; status: string; odds: number };

export type Rule = {
  id: string;
  name: string;
  /** The first pick day that counts; everything before is how it was noticed */
  since: string;
  fits: (pick: PatternPick) => boolean;
  /** Whether a pick made on this day could fit, to say when the next test is */
  onDay: (date: string) => boolean;
};

/**
 * The first 5 results decide it if they all win (luck does that about 3% of the time). One loss
 * doesn't end it: the test goes on to 10 results and needs 9 wins (about 1% by luck).
 */
const SHORT = 5;
const LONG = 10;
const LONG_NEEDS = 9;

const DAY = 86_400_000;
/** 0 is Monday, 6 is Sunday. */
export const weekdayOf = (date: string) => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;

export const RULES: Rule[] = [
  {
    id: "wednesday-under-230",
    name: "Wednesday, odds under 2.30",
    since: "2026-12-28",
    fits: (p) => weekdayOf(p.pick_date) === 2 && p.odds < 2.3,
    onDay: (date) => weekdayOf(date) === 2,
  },
];

const decided = (p: PatternPick) => p.status === "won" || p.status === "lost";

export type RuleTest = {
  before: { won: number; lost: number };
  won: number;
  lost: number;
  /** Profit since it began, at ₦100 a pick */
  profit: number;
  /** How many results the test takes: 5, or 10 once one of the first 5 has lost */
  length: number;
  /** The results that count, oldest first, up to the test's length */
  results: { date: string; won: boolean }[];
  /** Once the test is decided it stays decided; later picks only add to the record */
  state: "waiting" | "running" | "passed" | "failed";
  /** The next day a pick could count, from today on */
  next: string;
};

/** Where a rule stands: its record when noticed, and its results since. Pushes don't count. */
export function testRule(rule: Rule, picks: PatternPick[], today: string): RuleTest {
  const fitting = picks
    .filter((p) => decided(p) && rule.fits(p))
    .sort((a, b) => a.pick_date.localeCompare(b.pick_date));
  const before = fitting.filter((p) => p.pick_date < rule.since);
  const since = fitting.filter((p) => p.pick_date >= rule.since);
  const won = since.filter((p) => p.status === "won").length;
  const lost = since.length - won;

  const length = since.slice(0, SHORT).some((p) => p.status === "lost") ? LONG : SHORT;
  const counted = since.slice(0, length);
  const wins = counted.filter((p) => p.status === "won").length;
  const losses = counted.length - wins;
  const needs = length === SHORT ? SHORT : LONG_NEEDS;

  // Today still counts unless its pick already has a result
  let next = today;
  if (picks.some((p) => p.pick_date === today && p.status !== "pending")) next = addDay(next);
  while (next < rule.since || !rule.onDay(next)) next = addDay(next);

  return {
    before: {
      won: before.filter((p) => p.status === "won").length,
      lost: before.filter((p) => p.status === "lost").length,
    },
    won,
    lost,
    profit: since.reduce((sum, p) => sum + (p.status === "won" ? 100 * (p.odds - 1) : -100), 0),
    length,
    results: counted.map((p) => ({ date: p.pick_date, won: p.status === "won" })),
    state:
      wins >= needs
        ? "passed"
        : losses > length - needs
          ? "failed"
          : counted.length
            ? "running"
            : "waiting",
    next,
  };
}

function addDay(date: string) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + DAY).toISOString().slice(0, 10);
}
