/**
 * Numbers for the "Support Pick candidates" card. For each day it replays the model's own steps
 * (70% confidence with 5 bookmakers first, then looser, down to 45% with 3) under different rules
 * for choosing, using the saved candidates and their real results. Plain code: no database here.
 */

export type CandidateRow = {
  slate_date: string;
  fixture_id: number;
  market: string;
  selection: string;
  odds: number;
  confidence: number | null;
  bookmaker_count: number | null;
  edge: number | null;
  blocked: boolean;
  chosen: boolean;
  status: string;
};

export type RuleResult = {
  id: string;
  name: string;
  note: string;
  won: number;
  lost: number;
  voided: number;
  waiting: number;
  fallbacks: number;
  profit: number;
  avgOdds: number;
};

export type MarketResult = {
  market: string;
  blocked: boolean;
  /** Combo only: the rules take this kind of leg first. */
  favoured?: boolean;
  won: number;
  lost: number;
  voided: number;
  profit: number;
  avgOdds: number;
};

export type CandidateStats = {
  since: string | null;
  saved: number;
  days: number;
  settledDays: number;
  waiting: number;
  rules: RuleResult[];
  markets: MarketResult[];
};

const BOOKMAKER_STEPS = [5, 4, 3];
const CONFIDENCE_STEPS = [70, 65, 60, 55, 50, 45];
const isUnder = (c: CandidateRow) => c.market === "Goals Over/Under" && c.selection.startsWith("Under");
const byOddsThen = (a: CandidateRow, b: CandidateRow) => b.odds - a.odds || (b.confidence ?? 0) - (a.confidence ?? 0);

type Rule = { id: string; name: string; note: string; allowed: (c: CandidateRow) => boolean; order: (a: CandidateRow, b: CandidateRow) => number; fallback?: boolean };

const RULES: Rule[] = [
  { id: "current", name: "Today's rule", note: "Highest price, no winner-type bets", allowed: (c) => !c.blocked, order: byOddsThen },
  { id: "old", name: "Old rule", note: "Highest price, winner-type bets allowed", allowed: () => true, order: byOddsThen },
  { id: "safest", name: "Safest", note: "Highest confidence, no winner-type bets", allowed: (c) => !c.blocked, order: (a, b) => (b.confidence ?? 0) - (a.confidence ?? 0) || b.odds - a.odds },
  { id: "value", name: "Best value", note: "Biggest edge, no winner-type bets", allowed: (c) => !c.blocked, order: (a, b) => (b.edge ?? -999) - (a.edge ?? -999) || b.odds - a.odds },
  { id: "unders", name: "Unders only", note: "Highest-priced Under; today's rule on days with none", allowed: (c) => !c.blocked && isUnder(c), order: byOddsThen, fallback: true },
];

/** The model's step-by-step choice for one day under one rule. */
function choose(day: CandidateRow[], allowed: (c: CandidateRow) => boolean, order: Rule["order"]): CandidateRow | undefined {
  for (const books of BOOKMAKER_STEPS) {
    for (const conf of CONFIDENCE_STEPS) {
      const pool = day.filter((c) => (c.confidence ?? 0) >= conf && (c.bookmaker_count ?? 0) >= books && allowed(c));
      if (pool.length) return [...pool].sort(order)[0];
    }
  }
  return undefined;
}

const profitOf = (c: CandidateRow) => (c.status === "won" ? (c.odds - 1) * 100 : c.status === "lost" ? -100 : 0);

export function summariseCandidates(rows: CandidateRow[]): CandidateStats {
  const byDay = new Map<string, CandidateRow[]>();
  for (const r of rows) {
    const list = byDay.get(r.slate_date) ?? [];
    list.push(r);
    byDay.set(r.slate_date, list);
  }
  const dates = [...byDay.keys()].sort();
  const settled = (c: CandidateRow) => c.status === "won" || c.status === "lost" || c.status === "void";

  const rules = RULES.map((rule) => {
    const out: RuleResult = { id: rule.id, name: rule.name, note: rule.note, won: 0, lost: 0, voided: 0, waiting: 0, fallbacks: 0, profit: 0, avgOdds: 0 };
    let oddsSum = 0;
    for (const date of dates) {
      const day = byDay.get(date)!;
      let pick = choose(day, rule.allowed, rule.order);
      if (!pick && rule.fallback) {
        pick = choose(day, RULES[0]!.allowed, RULES[0]!.order);
        if (pick) out.fallbacks++;
      }
      if (!pick) continue;
      if (!settled(pick)) { out.waiting++; continue; }
      if (pick.status === "void") { out.voided++; continue; }
      if (pick.status === "won") out.won++; else out.lost++;
      oddsSum += Number(pick.odds);
      out.profit += profitOf(pick);
    }
    out.avgOdds = out.won + out.lost ? oddsSum / (out.won + out.lost) : 0;
    out.profit = Math.round(out.profit);
    return out;
  });

  const byMarket = new Map<string, MarketResult & { oddsSum: number }>();
  for (const r of rows) {
    if (!settled(r)) continue;
    const key = r.market === "Goals Over/Under" ? (isUnder(r) ? "Goals Under" : "Goals Over") : r.market;
    const m = byMarket.get(key) ?? { market: key, blocked: false, won: 0, lost: 0, voided: 0, profit: 0, avgOdds: 0, oddsSum: 0 };
    m.blocked = m.blocked || r.blocked;
    if (r.status === "void") m.voided++;
    else {
      if (r.status === "won") m.won++; else m.lost++;
      m.oddsSum += Number(r.odds);
      m.profit += profitOf(r);
    }
    byMarket.set(key, m);
  }
  const markets = [...byMarket.values()]
    .map(({ oddsSum, ...m }) => ({ ...m, profit: Math.round(m.profit), avgOdds: m.won + m.lost ? oddsSum / (m.won + m.lost) : 0 }))
    .sort((a, b) => Number(a.blocked) - Number(b.blocked) || b.won + b.lost - (a.won + a.lost));

  const settledDays = dates.filter((d) => byDay.get(d)!.some(settled)).length;
  return {
    since: dates[0] ?? null,
    saved: rows.length,
    days: dates.length,
    settledDays,
    waiting: rows.filter((r) => r.status === "pending").length,
    rules,
    markets,
  };
}
