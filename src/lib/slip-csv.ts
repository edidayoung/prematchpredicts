import type { SlipGame, SlipRow } from "./performance.functions";

/** Between the games of one slip, inside a cell. */
const BETWEEN = " | ";

/** A CSV cell: quoted when the text holds a comma, a quote or a line break. */
function cell(value: string | number): string {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Settled slips, one row each: the same first four columns as the Daily file, then the slip's
 * games. A Combo's games share their cells in kick-off order, so the first match goes with the
 * first market, pick, odds, result and confidence. Slips keep no stake, so it's the ₦100 used everywhere.
 */
export function slipCsv(slips: SlipRow[], games: SlipGame[]): string {
  const bySlip = new Map<string, SlipGame[]>();
  for (const game of games) {
    const list = bySlip.get(game.slate_id);
    if (list) list.push(game);
    else bySlip.set(game.slate_id, [game]);
  }
  const rows = slips.map((slip) => {
    const own = [...(bySlip.get(slip.id) ?? [])].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
    const joined = (of: (game: SlipGame) => string | number) => own.map(of).join(BETWEEN);
    return [
      slip.slate_date,
      slip.status,
      slip.total_odds,
      100,
      joined((g) => `${g.home_team} v ${g.away_team}`),
      joined((g) => g.league),
      joined((g) => g.market),
      joined((g) => g.selection),
      joined((g) => g.odds),
      joined((g) => (g.status === "void" ? "push" : g.status)),
      joined((g) => g.confidence ?? ""),
    ]
      .map(cell)
      .join(",");
  });
  return [
    "date,outcome,odds,stake,match,league,market,pick,pick_odds,pick_result,confidence",
    ...rows,
  ].join("\n");
}
