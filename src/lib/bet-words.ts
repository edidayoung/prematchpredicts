/** How a saved bet reads in plain words, and what its total counts. */

/** The bets the Support and Combo searches save by a short name. */
const WORDS: [RegExp, string][] = [
  [/^(.+) or draw$/i, "$1 to win or draw"],
  [/^(.+) 1H win$/i, "$1 to win the first half"],
  [/^(.+) 2H win$/i, "$1 to win the second half"],
  [/^(.+) win either half$/i, "$1 to win at least one half"],
  [/^(.+) win to nil$/i, "$1 to win without conceding"],
  [/^(.+) clean sheet$/i, "$1 not to concede"],
  [/^(.+) score first$/i, "$1 to score first"],
  [/^(.+) to score$/i, "$1 to score"],
  [/^BTTS yes$/i, "Both teams to score"],
  [/^BTTS no$/i, "At least one team doesn't score"],
];

export function betWords(selection: string): string {
  const found = WORDS.find(([shape]) => shape.test(selection));
  return found ? selection.replace(found[0], found[1]) : selection;
}

/** What a Daily total counts in this league, as in "8 goals". */
export function totalWords(total: number, league: string): string {
  const unit = /tennis|\b(atp|wta)\b/i.test(league)
    ? "game"
    : /basket|euroleague|volley|\b(w?nba|w?ncaab|nbl|nfl|ncaaf|cfl|ufl)\b/i.test(league)
      ? "point"
      : "goal";
  return `${total} ${unit}${total === 1 ? "" : "s"}`;
}
