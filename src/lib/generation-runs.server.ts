import type { SupabaseClient } from "@supabase/supabase-js";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireSuperAdmin } from "./admin-staff.server";
import { creditsLeft, generateTodayPickNow, type GenerateResult } from "./generate-pick.server";
import { syncSecondPicks } from "./second-picks.server";
import { withOddsCopy } from "./run-odds";

export const RUN_ODDS_BUCKET = "generation-odds";

/** One sport in a search: how many leagues and games it had, and its best confidence. */
export type SportBest = {
  sport: string;
  leagues: number;
  games: number | null;
  best: number | null;
  searched: boolean;
};

/**
 * Reads the search log for each sport's games and best confidence. The log's wording comes from
 * the Daily Pick search, which is never changed, so these patterns stay stable.
 */
export function bestBySport(lines: string[]): SportBest[] {
  const sports: SportBest[] = [];
  const bySport = new Map<string, SportBest>();
  let current: SportBest | null = null;
  for (const line of lines.flatMap((entry) => entry.split("\n")).map((l) => l.trim())) {
    let m = line.match(/^\[TIER_INFO\] (.+?): (\d+) leagues?/);
    if (m) {
      const sport = {
        sport: m[1],
        leagues: Number(m[2]),
        games: null,
        best: null,
        searched: false,
      };
      sports.push(sport);
      bySport.set(m[1], sport);
      continue;
    }
    m = line.match(/^\[TIER \d+\] Checking (.+?) \(\d+ leagues?\)/);
    if (m) {
      current = bySport.get(m[1]) ?? null;
      if (current) current.searched = true;
      continue;
    }
    m = line.match(/^\[TIER \d+\] Found (\d+) (.+?) games? today/);
    if (m) {
      const sport = bySport.get(m[2]);
      if (sport) sport.games = Number(m[1]);
      continue;
    }
    m = line.match(/^\[CANDIDATE\] .* - (\d+(?:\.\d+)?)% confidence/);
    if (m && current) {
      const confidence = Number(m[1]);
      current.best = current.best === null ? confidence : Math.max(current.best, confidence);
    }
  }
  return sports;
}

function outcomeOf(result: GenerateResult) {
  if (!result.ok) return "failed";
  if (!result.pick) return "no_pick";
  return result.message.includes("already") ? "already_made" : "pick_saved";
}

/**
 * Makes today's Daily Pick exactly as before (generateTodayPickNow is unchanged), then keeps a
 * record of the run. The record is written after the result is final and never blocks it.
 */
export async function generateAndRecord(day: string): Promise<GenerateResult> {
  const staff = await requireSuperAdmin(getRequest()?.headers.get("authorization") ?? null).catch(
    () => null,
  );
  // Not allowed: the search refuses on its own, and there's nothing to record
  if (!staff) return generateTodayPickNow(day);

  const startedAt = new Date().toISOString();
  const before = await creditsLeft();
  // The search runs exactly as before; a copy of the odds it downloads is kept alongside
  const { result, odds } = await withOddsCopy(() => generateTodayPickNow(day));

  try {
    const used =
      before.remaining !== null && result.credits.remaining !== null
        ? Math.max(0, before.remaining - result.credits.remaining)
        : null;
    const { data: run, error } = await (supabaseAdmin as unknown as SupabaseClient)
      .from("generation_runs")
      .insert({
        run_date: day,
        started_at: startedAt,
        finished_at: new Date().toISOString(),
        actor_id: staff.userId,
        actor_email: staff.email,
        outcome: outcomeOf(result),
        message: result.message,
        pick_id: (result.pick as { id?: string } | null)?.id ?? null,
        credits_after: result.credits.remaining,
        credits_used: used,
        best_by_sport: bestBySport(result.lines),
        log: result.lines,
      })
      .select("id")
      .single();
    if (error) console.error("[GENERATION_RUNS] Run not recorded:", error.message);
    // Then its odds, one file per search, for the viewer (only when the search downloaded any)
    const runId = (run as { id?: string } | null)?.id;
    if (runId && odds.leagues.length) {
      const { error: oddsError } = await supabaseAdmin.storage
        .from(RUN_ODDS_BUCKET)
        .upload(`${day}/${runId}.json`, JSON.stringify(odds), {
          contentType: "application/json",
          upsert: true,
        });
      if (oddsError) console.error("[GENERATION_RUNS] Odds not kept:", oddsError.message);
    }
  } catch (error) {
    console.error("[GENERATION_RUNS] Run not recorded:", error);
  }
  // Then the game ranked 2nd, for its own test on Performance; it can't affect the pick either
  await syncSecondPicks(supabaseAdmin as unknown as SupabaseClient).catch((error) =>
    console.error("[SECOND_PICKS] Not brought up to date:", error),
  );
  return result;
}
