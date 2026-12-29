/*
 * Which legs the Combo Pick may use, and which it reaches for first. Built from our own settled
 * Combo legs (30 Dec 2026): the cut conditions lost money, the favoured ones beat their price.
 * Shared by the slip builder and the Performance page's Combo candidates card.
 */

/** The parts of a leg these rules look at. */
export type ComboLeg = {
  market: string;
  selection: string;
  odds: number;
  home: string;
  away: string;
};

const isOverUnder = (leg: ComboLeg) => leg.market === "Goals Over/Under";

/**
 * Never a Combo leg:
 * - Match Winner for the away team (won 9 of 15 when it needed about 81%)
 * - Match Winner at 1.35 or more (won 6 of 10, needed about 72%)
 * - Over 1.5 below 1.15 (won 84% of 55, needed about 90%)
 * - First Half Winner for the home team (won 7 of 11, needed about 78%)
 */
export function cutReason(leg: ComboLeg): string | null {
  if (leg.market === "Match Winner") {
    if (leg.selection === `${leg.away} to win`) return "Away team to win";
    if (leg.odds >= 1.35) return "Match Winner at 1.35+";
  }
  if (isOverUnder(leg) && leg.selection === "Over 1.5" && leg.odds < 1.15)
    return "Over 1.5 below 1.15";
  if (leg.market === "First Half Winner" && leg.selection === `${leg.home} 1H Win`)
    return "Home team first half";
  return null;
}

export const isCutLeg = (leg: ComboLeg) => cutReason(leg) !== null;

/**
 * Taken first when building the slip (then everything else allowed, by confidence):
 * - Under 3.5 up to 1.30 (won 9 of 9)
 * - Match Winner for the home team at 1.10 to just under 1.35 (the home legs won 86%)
 */
export function isFavouredLeg(leg: ComboLeg): boolean {
  if (isOverUnder(leg) && leg.selection === "Under 3.5" && leg.odds <= 1.3) return true;
  return (
    leg.market === "Match Winner" &&
    leg.selection === `${leg.home} to win` &&
    leg.odds >= 1.1 &&
    leg.odds < 1.35
  );
}
