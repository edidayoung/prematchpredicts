/**
 * Settles the saved Support Pick and Combo Pick candidates (won / lost / void), so other ways of
 * choosing can be compared on real results. It never touches the real slips, which an admin still
 * settles by hand.
 *
 * Runs only when Generate makes a new day's Support or Combo slip, after that slip is saved. One
 * API-Football call per earlier day grades both tables (at most MAX_DAYS_PER_RUN days), so whichever
 * Generate runs second finds nothing left to call for. It never throws: a failed settle can't cost
 * the day's pick.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { everyRow } from "./every-row";

const MAX_DAYS_PER_RUN = 3;
const HOURS_AFTER_KICKOFF = 3; // a game takes about 2 hours; the third covers stoppages and delays
const FINISHED = new Set(["FT", "AET", "PEN"]);
const VOIDED = new Set(["PST", "CAN", "ABD", "AWD", "WO"]);
const TABLES = ["support_pick_candidates", "combo_pick_candidates"] as const;
type CandidateTable = (typeof TABLES)[number];

export type CandidateToGrade = {
  id: string;
  slate_date: string;
  fixture_id: number;
  market: string;
  selection: string;
  home_team: string;
  away_team: string;
};

/** The parts of an API-Football fixture the grading needs. */
export type FixtureResult = {
  fixture: { id: number; status: { short: string } };
  goals: { home: number | null; away: number | null };
  score?: { halftime?: { home: number | null; away: number | null }; fulltime?: { home: number | null; away: number | null } };
};

export type Grade = "won" | "lost" | "void" | "ungraded" | null; // null = not finished yet, leave it waiting

type CandidateUpdate = {
  status: Exclude<Grade, null>;
  home_goals: number | null;
  away_goals: number | null;
  ht_home_goals: number | null;
  ht_away_goals: number | null;
  settled_at: string;
};

/** Which team a saved bet is about, from its wording ("Arsenal or Draw", "Arsenal 1H Win"...). */
function sideOf(selection: string, home: string, away: string): "home" | "away" | null {
  const isHome = selection.startsWith(home);
  const isAway = selection.startsWith(away);
  if (isHome && isAway) return home.length >= away.length ? "home" : "away";
  return isHome ? "home" : isAway ? "away" : null;
}

/** Grades one candidate from its game's result. Normal time only, like bookmakers. */
export function gradeCandidate(c: CandidateToGrade, fx: FixtureResult | undefined): Grade {
  if (!fx) return null;
  const st = fx.fixture.status.short;
  if (VOIDED.has(st)) return "void";
  if (!FINISHED.has(st)) return null;

  const h = fx.score?.fulltime?.home ?? fx.goals.home;
  const a = fx.score?.fulltime?.away ?? fx.goals.away;
  if (h == null || a == null) return null;
  const hh = fx.score?.halftime?.home ?? null;
  const ha = fx.score?.halftime?.away ?? null;
  const hasHalf = hh != null && ha != null;
  const result = (win: boolean): Grade => (win ? "won" : "lost");
  const side = sideOf(c.selection, c.home_team, c.away_team);
  const mine = side === "home" ? h : a;
  const theirs = side === "home" ? a : h;

  switch (c.market) {
    case "Goals Over/Under": {
      const m = /^(Over|Under) (\d+(?:\.\d+)?)$/.exec(c.selection);
      if (!m) return "ungraded";
      const line = Number(m[2]);
      const total = h + a;
      if (total === line) return "void";
      return result(m[1] === "Over" ? total > line : total < line);
    }
    case "Both Teams Score":
      if (c.selection === "BTTS Yes") return result(h > 0 && a > 0);
      if (c.selection === "BTTS No") return result(!(h > 0 && a > 0));
      return "ungraded";
    case "Odd/Even":
      if (c.selection === "Odd Goals") return result((h + a) % 2 === 1);
      if (c.selection === "Even Goals") return result((h + a) % 2 === 0);
      return "ungraded";
  }

  if (!side) return "ungraded";
  switch (c.market) {
    case "Match Winner": return result(mine > theirs);
    case "Double Chance": return result(mine >= theirs);
    case "Clean Sheet": return result(theirs === 0);
    case "Team Score": return result(mine > 0);
    case "Win To Nil": return result(mine > theirs && theirs === 0);
    case "Team To Score First":
      if (h + a === 0) return "lost";
      if (mine > 0 && theirs > 0) return "ungraded"; // needs goal times, which this call doesn't give
      return result(mine > 0);
  }

  if (!hasHalf) return "ungraded";
  const firstMine = side === "home" ? hh! : ha!;
  const firstTheirs = side === "home" ? ha! : hh!;
  const secondMine = mine - firstMine;
  const secondTheirs = theirs - firstTheirs;
  switch (c.market) {
    case "First Half Winner": return result(firstMine > firstTheirs);
    case "Second Half Winner": return result(secondMine > secondTheirs);
    case "To Win Either Half": return result(firstMine > firstTheirs || secondMine > secondTheirs);
  }
  return "ungraded";
}

/** Settles earlier days' waiting candidates. Called after a new day's slip is saved; never throws. */
export async function settleEarlierCandidates(apiKey: string, today: string): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - HOURS_AFTER_KICKOFF * 60 * 60 * 1000).toISOString();
    const waiting: (CandidateToGrade & { table: CandidateTable })[] = [];
    for (const table of TABLES) {
      const rows = await everyRow((from, to) =>
        supabaseAdmin
          .from(table)
          .select("id, slate_date, fixture_id, market, selection, home_team, away_team")
          .eq("status", "pending")
          .lt("slate_date", today)
          .lt("kickoff", cutoff)
          .order("slate_date", { ascending: false })
          .range(from, to),
      );
      waiting.push(...rows.map((r) => ({ ...(r as CandidateToGrade), table })));
    }
    waiting.sort((a, b) => b.slate_date.localeCompare(a.slate_date));
    if (!waiting.length) {
      console.log("[SETTLE_CANDIDATES] Nothing waiting to settle");
      return;
    }
    const days = [...new Set(waiting.map((c) => c.slate_date))].slice(0, MAX_DAYS_PER_RUN);
    console.log(`[SETTLE_CANDIDATES] ${waiting.length} candidates waiting; settling ${days.join(", ")}`);

    for (const day of days) {
      const res = await fetch(`https://v3.football.api-sports.io/fixtures?date=${day}&timezone=Africa/Lagos`, {
        headers: { "x-apisports-key": apiKey },
      });
      const json = (await res.json()) as { errors?: unknown; response?: FixtureResult[] };
      const errors = json.errors && (Array.isArray(json.errors) ? json.errors.length : Object.keys(json.errors).length);
      if (!res.ok || errors || !json.response?.length) {
        console.log(`[SETTLE_CANDIDATES] ⚠️ No usable results for ${day} (http ${res.status}${errors ? ", API-Football refused: " + JSON.stringify(json.errors) : ""}). Left waiting.`);
        continue;
      }
      const byId = new Map(json.response.map((fx) => [fx.fixture.id, fx]));

      // One update per game and result, all with the same score
      const groups = new Map<string, { table: CandidateTable; ids: string[]; values: CandidateUpdate }>();
      const now = new Date().toISOString();
      let graded = 0;
      for (const c of waiting.filter((w) => w.slate_date === day)) {
        const fx = byId.get(Number(c.fixture_id));
        const grade = gradeCandidate(c, fx);
        if (!grade || !fx) continue;
        graded++;
        const key = `${c.table}|${c.fixture_id}|${grade}`;
        if (!groups.has(key)) {
          groups.set(key, {
            table: c.table,
            ids: [],
            values: {
              status: grade,
              home_goals: fx.score?.fulltime?.home ?? fx.goals.home,
              away_goals: fx.score?.fulltime?.away ?? fx.goals.away,
              ht_home_goals: fx.score?.halftime?.home ?? null,
              ht_away_goals: fx.score?.halftime?.away ?? null,
              settled_at: now,
            },
          });
        }
        groups.get(key)!.ids.push(c.id);
      }
      const jobs = [...groups.values()];
      for (let i = 0; i < jobs.length; i += 8) {
        const results = await Promise.all(
          jobs.slice(i, i + 8).map((g) => supabaseAdmin.from(g.table).update(g.values).in("id", g.ids)),
        );
        const failed = results.find((r) => r.error);
        if (failed?.error) throw failed.error;
      }
      console.log(`[SETTLE_CANDIDATES] ✅ ${day}: settled ${graded} candidates`);
    }
  } catch (err) {
    console.error("[SETTLE_CANDIDATES] ⚠️ Could not settle the candidates (today's pick is fine):", err);
  }
}

/** The Support Pick's name for it, kept so its caller doesn't change. */
export const settleEarlierSupportCandidates = settleEarlierCandidates;
