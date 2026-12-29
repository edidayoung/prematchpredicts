/**
 * Numbers for the "Combo Pick candidates" card. For each day it rebuilds the slip from the saved
 * candidates under two rules (today's cut / favoured rule, and the old "by confidence" rule), with
 * the Combo's own steps, and grades each slip from its legs' real results. It also groups every
 * saved leg by the conditions the rules are built on. Plain code: no database here.
 */
import { cutReason, isFavouredLeg, type ComboLeg } from "./combo-pick-rules";
import type { CandidateStats, MarketResult, RuleResult } from "./support-candidates-stats";

export type ComboCandidateRow = {
  slate_date: string;
  fixture_id: number;
  home_team: string;
  away_team: string;
  market: string;
  selection: string;
  odds: number;
  confidence: number | null;
  bookmaker_count: number | null;
  status: string;
};

type Leg = ComboLeg & { row: ComboCandidateRow; confidence: number; books: number };

// The Combo's steps: [min confidence, min bookmakers]; the last takes everything that was fetched
const STEPS: [number, number][] = [
  [50, 5],
  [47, 5],
  [47, 4],
  [45, 4],
  [0, 0],
];
const SLIP_MIN = 1.4;
const SLIP_MAX = 1.8;

/** The same slip-building as buildComboPick, without the logging. */
function buildSlip(pool: Leg[], useRules: boolean): Leg[] {
  const legs = useRules ? pool.filter((l) => !cutReason(l)) : pool;
  const sorted = [...legs].sort((a, b) =>
    useRules
      ? Number(isFavouredLeg(b)) - Number(isFavouredLeg(a)) || b.confidence - a.confidence
      : b.confidence - a.confidence,
  );
  if (!sorted.length) return [];
  const top = sorted[0]!;
  if (top.odds >= 1.35 && top.odds <= 1.5) return [top];

  const slip: Leg[] = [];
  const used = new Set<number>();
  let product = 1;
  let best: Leg[] = [];
  for (const leg of sorted) {
    if (slip.length >= 10) break;
    if (used.has(leg.row.fixture_id)) continue;
    const next = product * leg.odds;
    if (next > SLIP_MAX) {
      if (product >= SLIP_MIN && product <= SLIP_MAX) best = [...slip];
      break;
    }
    slip.push(leg);
    used.add(leg.row.fixture_id);
    product = next;
    if (product >= SLIP_MIN && product <= SLIP_MAX) {
      best = [...slip];
      if (product >= 1.55 && product <= 1.65) break;
    }
  }
  if (best.length) return best;
  if (slip.length) return slip;
  return [top];
}

function chooseDay(day: Leg[], useRules: boolean): Leg[] {
  for (const [conf, books] of STEPS) {
    const pool = day.filter((l) => conf === 0 || (l.confidence >= conf && l.books >= books));
    const slip = buildSlip(pool, useRules);
    if (slip.length) return slip;
  }
  return [];
}

/** A slip's result from its legs: any lost leg loses it, voids pay back, and it waits on any pending leg. */
function gradeSlip(slip: Leg[]): { result: "won" | "lost" | "void" | "waiting"; odds: number } {
  const statuses = slip.map((l) => l.row.status);
  const odds = slip.reduce((a, l) => a * (l.row.status === "void" ? 1 : l.odds), 1);
  if (statuses.includes("lost")) return { result: "lost", odds };
  if (statuses.some((s) => s === "pending" || s === "ungraded")) return { result: "waiting", odds };
  if (statuses.every((s) => s === "void")) return { result: "void", odds: 1 };
  return { result: "won", odds };
}

const RULES = [
  {
    id: "current",
    name: "Today's rule",
    note: "Cut legs never used; Under 3.5 up to 1.30 and home win at 1.10–1.35 first, then by confidence",
    useRules: true,
  },
  {
    id: "old",
    name: "Old rule",
    note: "Highest confidence first, every leg allowed",
    useRules: false,
  },
];

/** Which group a leg falls in, named by the conditions the rules are built on. */
function groupOf(leg: ComboLeg): string {
  const { market, selection, odds, home, away } = leg;
  if (market === "Match Winner") {
    if (selection === `${away} to win`) return "Away win";
    if (odds >= 1.35) return "Home win 1.35+";
    if (odds >= 1.1) return "Home win 1.10–1.35";
    return "Home win under 1.10";
  }
  if (market === "Goals Over/Under") {
    if (selection === "Over 1.5") return odds < 1.15 ? "Over 1.5 under 1.15" : "Over 1.5 at 1.15+";
    if (selection === "Under 3.5")
      return odds <= 1.3 ? "Under 3.5 up to 1.30" : "Under 3.5 above 1.30";
    return selection.startsWith("Under") ? "Other Unders" : "Other Overs";
  }
  if (market === "First Half Winner")
    return selection === `${home} 1H Win` ? "1st-half win: home" : "1st-half win: away";
  if (market === "Both Teams Score")
    return selection === "BTTS Yes" ? "Both score: yes" : "Both score: no";
  if (market === "Double Chance") return "Double chance";
  return market;
}

const profitOf = (status: string, odds: number) =>
  status === "won" ? (odds - 1) * 100 : status === "lost" ? -100 : 0;

export function summariseComboCandidates(rows: ComboCandidateRow[]): CandidateStats {
  const legs: Leg[] = rows.map((r) => ({
    market: r.market,
    selection: r.selection,
    odds: Number(r.odds),
    home: r.home_team,
    away: r.away_team,
    confidence: r.confidence ?? 0,
    books: r.bookmaker_count ?? 0,
    row: r,
  }));
  const byDay = new Map<string, Leg[]>();
  for (const l of legs) {
    const list = byDay.get(l.row.slate_date) ?? [];
    list.push(l);
    byDay.set(l.row.slate_date, list);
  }
  const dates = [...byDay.keys()].sort();

  const rules: RuleResult[] = RULES.map((rule) => {
    const out: RuleResult = {
      id: rule.id,
      name: rule.name,
      note: rule.note,
      won: 0,
      lost: 0,
      voided: 0,
      waiting: 0,
      fallbacks: 0,
      profit: 0,
      avgOdds: 0,
    };
    let oddsSum = 0;
    for (const date of dates) {
      const slip = chooseDay(byDay.get(date)!, rule.useRules);
      if (!slip.length) continue;
      const { result, odds } = gradeSlip(slip);
      if (result === "waiting") {
        out.waiting++;
        continue;
      }
      if (result === "void") {
        out.voided++;
        continue;
      }
      if (result === "won") out.won++;
      else out.lost++;
      oddsSum += odds;
      out.profit += profitOf(result, odds);
    }
    out.avgOdds = out.won + out.lost ? oddsSum / (out.won + out.lost) : 0;
    out.profit = Math.round(out.profit);
    return out;
  });

  const groups = new Map<string, MarketResult & { oddsSum: number }>();
  for (const l of legs) {
    const s = l.row.status;
    if (s !== "won" && s !== "lost" && s !== "void") continue;
    const key = groupOf(l);
    const g = groups.get(key) ?? {
      market: key,
      blocked: false,
      favoured: false,
      won: 0,
      lost: 0,
      voided: 0,
      profit: 0,
      avgOdds: 0,
      oddsSum: 0,
    };
    g.blocked = g.blocked || cutReason(l) !== null;
    g.favoured = g.favoured || isFavouredLeg(l);
    if (s === "void") g.voided++;
    else {
      if (s === "won") g.won++;
      else g.lost++;
      g.oddsSum += l.odds;
      g.profit += profitOf(s, l.odds);
    }
    groups.set(key, g);
  }
  const markets = [...groups.values()]
    .map(({ oddsSum, ...g }) => ({
      ...g,
      profit: Math.round(g.profit),
      avgOdds: g.won + g.lost ? oddsSum / (g.won + g.lost) : 0,
    }))
    .sort(
      (a, b) =>
        Number(a.blocked) - Number(b.blocked) ||
        Number(b.favoured) - Number(a.favoured) ||
        b.won + b.lost - (a.won + a.lost),
    );

  const done = (s: string) => s === "won" || s === "lost" || s === "void";
  return {
    since: dates[0] ?? null,
    saved: rows.length,
    days: dates.length,
    settledDays: dates.filter((d) => byDay.get(d)!.some((l) => done(l.row.status))).length,
    waiting: rows.filter((r) => r.status === "pending").length,
    rules,
    markets,
  };
}
