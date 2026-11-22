/**
 * 10-Odds System - Server Functions
 * Handles 10-odds accumulator generation and retrieval
 */

import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchTodaysTenOddsGames, buildTenOddsCombo } from "./ten-odds.server";

function todayWAT(): string {
  // West Africa Time (Lagos, UTC+1) calendar date, YYYY-MM-DD
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

export const getTodayTenOdds = createServerFn({ method: "GET" }).handler(async () => {
  const date = todayWAT();

  console.log(`[GET_TEN_ODDS] Checking for 10-Odds slate on ${date}...`);

  // 1) DB first — never spam the API
  const { data: slate } = await supabaseAdmin
    .from("ten_odds_slates")
    .select("*")
    .eq("slate_date", date)
    .maybeSingle();

  if (slate) {
    console.log(`[GET_TEN_ODDS] Found existing slate in database`);
    const { data: picks } = await supabaseAdmin
      .from("ten_odds_picks")
      .select("*")
      .eq("slate_id", slate.id)
      .order("kickoff", { ascending: true });
    const list = picks ?? [];
    return {
      status: list.length > 0 ? ("ok" as const) : ("no_games" as const),
      source: "database" as const,
      slate,
      picks: list,
    };
  }

  // 2) Nothing saved for today — generate new slate
  const apiKey = process.env["API_FOOTBALL_KEY"];
  if (!apiKey) {
    console.log("[GET_TEN_ODDS] ❌ API_FOOTBALL_KEY is missing");
    return { status: "needs_api_key" as const, slate: null, picks: [] };
  }

  try {
    console.log(`[GET_TEN_ODDS] Generating new Expert Picks slate for ${date}...`);
    
    // FETCH ONCE - then filter multiple times with different thresholds
    console.log(`[GET_TEN_ODDS] Fetching odds data from API (ONE TIME)...`);
    const allCandidatesData = await fetchTodaysTenOddsGames(apiKey, date, 45, 3); // Fetch with lowest thresholds to get ALL data
    
    // Now filter in-memory with different thresholds (NO API CALLS)
    let candidates = allCandidatesData.filter(c => c.confidence >= 50 && c.bookmakerCount >= 5);
    let combo = buildTenOddsCombo(candidates);
    let confidenceUsed = 50;
    let bookmakersUsed = 5;

    // Fallback 1: Lower confidence to 47%, keep 5 bookmakers
    if (combo.length === 0) {
      console.log("[GET_TEN_ODDS] ⚠️ No picks at 50% confidence (5 bookies), retrying with 47%...");
      candidates = allCandidatesData.filter(c => c.confidence >= 47 && c.bookmakerCount >= 5);
      combo = buildTenOddsCombo(candidates);
      confidenceUsed = 47;
      bookmakersUsed = 5;
    }

    // Fallback 2: Lower to 47% confidence, 4 bookmakers
    if (combo.length === 0) {
      console.log("[GET_TEN_ODDS] ⚠️ No picks at 47% confidence (5 bookies), retrying with 4 bookies...");
      candidates = allCandidatesData.filter(c => c.confidence >= 47 && c.bookmakerCount >= 4);
      combo = buildTenOddsCombo(candidates);
      confidenceUsed = 47;
      bookmakersUsed = 4;
    }

    // Fallback 3: Lower to 45% confidence, 4 bookmakers
    if (combo.length === 0) {
      console.log("[GET_TEN_ODDS] ⚠️ No picks at 47% confidence (4 bookies), retrying with 45%...");
      candidates = allCandidatesData.filter(c => c.confidence >= 45 && c.bookmakerCount >= 4);
      combo = buildTenOddsCombo(candidates);
      confidenceUsed = 45;
      bookmakersUsed = 4;
    }

    // Fallback 4: Final attempt - 45% confidence, 3 bookmakers (already have this data)
    if (combo.length === 0) {
      console.log("[GET_TEN_ODDS] ⚠️ No picks at 45% confidence (4 bookies), retrying with 3 bookies...");
      candidates = allCandidatesData; // Use all data we fetched
      combo = buildTenOddsCombo(candidates);
      confidenceUsed = 45;
      bookmakersUsed = 3;
    }

    // Log final result
    if (combo.length > 0) {
      const totalOddsCheck = combo.reduce((acc, c) => acc * c.odds, 1);
      const isOptimal = totalOddsCheck >= 1.40 && totalOddsCheck <= 1.80;
      if (isOptimal) {
        console.log(`[GET_TEN_ODDS] ✅ Built OPTIMAL combo using ${confidenceUsed}% confidence, ${bookmakersUsed}+ bookmakers (odds in target range 1.4-1.8)`);
      } else {
        console.log(`[GET_TEN_ODDS] ✅ Built FALLBACK combo using ${confidenceUsed}% confidence, ${bookmakersUsed}+ bookmakers (odds outside target range but accepted)`);
      }
    } else {
      console.log("[GET_TEN_ODDS] ❌ No qualifying picks found even at 45% confidence (3 bookies)");
    }

    const totalOdds = combo.reduce((acc, c) => acc * c.odds, 1);

    const { data: newSlate, error: slateErr } = await supabaseAdmin
      .from("ten_odds_slates")
      .insert({ 
        slate_date: date, 
        total_odds: Math.round(totalOdds * 100) / 100, 
        api_called: true 
      })
      .select()
      .single();
      
    if (slateErr || !newSlate) throw new Error(slateErr?.message ?? "Failed to save slate");

    if (combo.length > 0) {
      await supabaseAdmin.from("ten_odds_picks").insert(
        combo.map((c) => ({
          slate_id: newSlate.id,
          home_team: c.home,
          away_team: c.away,
          home_team_logo: c.homeLogoUrl,
          away_team_logo: c.awayLogoUrl,
          league: c.league,
          kickoff: c.kickoff,
          market: c.market,
          selection: c.selection,
          odds: c.odds,
          reason: c.reason,
          confidence: c.confidence,
          bookmaker_count: c.bookmakerCount,
          implied_probability: c.impliedProbability,
          edge: c.edge,
        })),
      );
    }

    const { data: picks } = await supabaseAdmin
      .from("ten_odds_picks")
      .select("*")
      .eq("slate_id", newSlate.id)
      .order("kickoff", { ascending: true });

    console.log(`[GET_TEN_ODDS] ✅ Slate created: ${combo.length} picks, ${totalOdds.toFixed(2)} total odds`);

    return {
      status: combo.length > 0 ? ("ok" as const) : ("no_games" as const),
      source: "api" as const,
      slate: newSlate,
      picks: picks ?? [],
    };
  } catch (err) {
    console.error("[GET_TEN_ODDS] Error:", err);
    return { status: "api_error" as const, slate: null, picks: [] };
  }
});

export const getTenOddsHistory = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { data: slates, error: slatesError } = await supabaseAdmin
      .from("ten_odds_slates")
      .select("*")
      .order("slate_date", { ascending: false })
      .limit(60);

    if (slatesError) {
      console.error("[GET_TEN_ODDS_HISTORY] Error fetching slates:", slatesError);
      return { slates: [], picks: [] };
    }

    const slateIds = (slates ?? []).map((s) => s.id);
    const { data: picks, error: picksError } = slateIds.length
      ? await supabaseAdmin.from("ten_odds_picks").select("*").in("slate_id", slateIds)
      : { data: [], error: null };

    if (picksError) {
      console.error("[GET_TEN_ODDS_HISTORY] Error fetching picks:", picksError);
      return { slates: slates ?? [], picks: [] };
    }

    return { slates: slates ?? [], picks: picks ?? [] };
  } catch (error) {
    console.error("[GET_TEN_ODDS_HISTORY] Unexpected error:", error);
    return { slates: [], picks: [] };
  }
});

export const forceRefreshTenOdds = createServerFn({ method: "POST" }).handler(async () => {
  const date = todayWAT();

  console.log(`[FORCE_REFRESH_TEN_ODDS] Checking slate for ${date}...`);

  const { data: slate } = await supabaseAdmin
    .from("ten_odds_slates")
    .select("id")
    .eq("slate_date", date)
    .maybeSingle();

  if (slate) {
    console.log(`[FORCE_REFRESH_TEN_ODDS] Deleting existing slate...`);
    
    // Delete picks first (foreign key constraint)
    await supabaseAdmin.from("ten_odds_picks").delete().eq("slate_id", slate.id);

    // Delete slate
    await supabaseAdmin.from("ten_odds_slates").delete().eq("id", slate.id);

    console.log(`[FORCE_REFRESH_TEN_ODDS] ✅ Slate deleted. Next page load will regenerate.`);
  } else {
    console.log(`[FORCE_REFRESH_TEN_ODDS] ✅ No existing slate. Page reload will generate fresh picks.`);
  }

  return { success: true, message: slate ? "Slate deleted successfully" : "Ready to generate new picks" };
});

/**
 * Get ALL pending 10-Odds slates (for admin settlement page)
 */
export const getPendingTenOddsSlates = createServerFn({ method: "GET" }).handler(async () => {
  console.log(`[GET_PENDING_TEN_ODDS] Fetching all pending slates...`);

  const { data: slates } = await supabaseAdmin
    .from("ten_odds_slates")
    .select("*")
    .eq("status", "pending")
    .order("slate_date", { ascending: true });

  if (!slates || slates.length === 0) {
    console.log(`[GET_PENDING_TEN_ODDS] No pending slates found`);
    return [];
  }

  const slateIds = slates.map((s) => s.id);
  const { data: picks } = await supabaseAdmin
    .from("ten_odds_picks")
    .select("*")
    .in("slate_id", slateIds)
    .order("kickoff", { ascending: true });

  console.log(`[GET_PENDING_TEN_ODDS] ✅ Found ${slates.length} pending slates`);

  return slates.map((slate) => ({
    slate,
    picks: (picks ?? []).filter((p) => p.slate_id === slate.id),
  }));
});
