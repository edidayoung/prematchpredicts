/**
 * ACC System - Server Functions
 * Handles accumulator generation and retrieval
 */

import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchTodaysAccOdds, buildTwoOddsCombo } from "./acc.server";

function todayWAT(): string {
  // West Africa Time (Lagos, UTC+1) calendar date, YYYY-MM-DD
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

export const getTodayAcc = createServerFn({ method: "GET" }).handler(async () => {
  const date = todayWAT();

  console.log(`[GET_ACC] Checking for ACC on ${date}...`);

  // 1) DB first — never spam the API
  const { data: slate } = await supabaseAdmin
    .from("acc_slates")
    .select("*")
    .eq("slate_date", date)
    .maybeSingle();

  if (slate) {
    console.log(`[GET_ACC] Found existing slate in database`);
    const { data: picks } = await supabaseAdmin
      .from("acc_picks")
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

  // 2) Nothing saved for today — the one allowed generation
  const apiKey = process.env["API_FOOTBALL_KEY"];
  if (!apiKey) {
    console.log("[GET_ACC] ❌ API_FOOTBALL_KEY is missing");
    return { status: "needs_api_key" as const, slate: null, picks: [] };
  }

  try {
    console.log(`[GET_ACC] Generating new Rollover for ${date}...`);
    
    console.log(`[GET_ACC] Fetching odds data from API (ONE TIME)...`);
    
    // Confidence thresholds: 70 → 65 → 60 → 55 → 50 → 45
    const confidenceThresholds = [70, 65, 60, 55, 50, 45];
    // Bookmaker thresholds: 5 → 4 → 3
    const bookmakerThresholds = [5, 4, 3];
    
    let combo: ReturnType<typeof buildTwoOddsCombo> = [];
    let allCandidatesData: Awaited<ReturnType<typeof fetchTodaysAccOdds>> = [];
    let confidenceUsed = 70;
    let bookmakersUsed = 5;
    
    // Try each combination of confidence + bookmaker threshold
    for (const minBookmakers of bookmakerThresholds) {
      for (const minConfidence of confidenceThresholds) {
        console.log(`[GET_ACC] Trying: ${minConfidence}% confidence, ${minBookmakers} bookmakers...`);
        
        // Fetch with current thresholds
        allCandidatesData = await fetchTodaysAccOdds(apiKey, date, minConfidence, minBookmakers);
        
        if (allCandidatesData.length === 0) {
          console.log(`[GET_ACC] ⚠️ No candidates at ${minConfidence}%/${minBookmakers} bookies`);
          continue;
        }
        
        combo = buildTwoOddsCombo(allCandidatesData);
        
        if (combo.length > 0) {
          confidenceUsed = minConfidence;
          bookmakersUsed = minBookmakers;
          console.log(`[GET_ACC] ✅ Success with ${minConfidence}%/${minBookmakers} bookies`);
          break;
        }
        
        console.log(`[GET_ACC] ⚠️ No valid pick at ${minConfidence}%/${minBookmakers} bookies`);
      }
      
      if (combo.length > 0) break;
    }

    // Log final result
    if (combo.length > 0) {
      console.log(`[GET_ACC] ✅ Built Rollover using ${confidenceUsed}% confidence, ${bookmakersUsed} min bookmakers`);
    } else {
      console.log("[GET_ACC] ❌ No qualifying picks found even at lowest thresholds (45%/3 bookies)");
    }

    const totalOdds = combo.reduce((acc, c) => acc * c.odds, 1);

    const { data: newSlate, error: slateErr } = await supabaseAdmin
      .from("acc_slates")
      .insert({ slate_date: date, total_odds: Math.round(totalOdds * 100) / 100, api_called: true })
      .select()
      .single();
    if (slateErr || !newSlate) throw new Error(slateErr?.message ?? "Failed to save slate");

    if (combo.length > 0) {
      await supabaseAdmin.from("acc_picks").insert(
        combo.map((c) => ({
          slate_id: newSlate.id,
          home_team: c.home,
          away_team: c.away,
          home_team_logo: c.homeLogoUrl,
          away_team_logo: c.awayLogoUrl,
          league: c.league,
          kickoff: c.kickoff,
          market: c.market, // NEW: Store market name
          selection: c.selection, // Now stores full selection string
          odds: c.odds,
          bookmaker: c.bookmaker,
          reason: c.reasoning,
          confidence: c.confidence,
          bookmaker_count: c.bookmakerCount,
        })),
      );
    }

    const { data: picks } = await supabaseAdmin
      .from("acc_picks")
      .select("*")
      .eq("slate_id", newSlate.id)
      .order("kickoff", { ascending: true });

    console.log(`[GET_ACC] ✅ ACC created: ${combo.length} picks, ${totalOdds.toFixed(2)} total odds`);

    return {
      status: combo.length > 0 ? ("ok" as const) : ("no_games" as const),
      source: "api" as const,
      slate: newSlate,
      picks: picks ?? [],
    };
  } catch (err) {
    console.error("[GET_ACC] Error:", err);
    return { status: "api_error" as const, slate: null, picks: [] };
  }
});

export const getAccHistory = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { data: slates, error: slatesError } = await supabaseAdmin
      .from("acc_slates")
      .select("*")
      .order("slate_date", { ascending: false })
      .limit(60);

    if (slatesError) {
      console.error("[GET_ACC_HISTORY] Error fetching slates:", slatesError);
      return { slates: [], picks: [] };
    }

    const slateIds = (slates ?? []).map((s) => s.id);
    const { data: picks, error: picksError } = slateIds.length
      ? await supabaseAdmin.from("acc_picks").select("*").in("slate_id", slateIds)
      : { data: [], error: null };

    if (picksError) {
      console.error("[GET_ACC_HISTORY] Error fetching picks:", picksError);
      return { slates: slates ?? [], picks: [] };
    }

    return { slates: slates ?? [], picks: picks ?? [] };
  } catch (error) {
    console.error("[GET_ACC_HISTORY] Unexpected error:", error);
    return { slates: [], picks: [] };
  }
});

export const forceRefreshAcc = createServerFn({ method: "POST" }).handler(async () => {
  const date = todayWAT();

  console.log(`[FORCE_REFRESH_ACC] Checking slate for ${date}...`);

  const { data: slate } = await supabaseAdmin
    .from("acc_slates")
    .select("id")
    .eq("slate_date", date)
    .maybeSingle();

  if (slate) {
    console.log(`[FORCE_REFRESH_ACC] Deleting existing slate...`);
    
    // Delete picks first (foreign key constraint)
    await supabaseAdmin.from("acc_picks").delete().eq("slate_id", slate.id);

    // Delete slate
    await supabaseAdmin.from("acc_slates").delete().eq("id", slate.id);

    console.log(`[FORCE_REFRESH_ACC] ✅ Slate deleted. Next page load will regenerate.`);
  } else {
    console.log(`[FORCE_REFRESH_ACC] ✅ No existing slate. Page reload will generate fresh picks.`);
  }

  return { success: true, message: slate ? "Slate deleted successfully" : "Ready to generate new picks" };
});

/**
 * Get ALL pending ACC slates (for admin settlement page)
 */
export const getPendingAccSlates = createServerFn({ method: "GET" }).handler(async () => {
  console.log(`[GET_PENDING_ACC] Fetching all pending slates...`);

  const { data: slates } = await supabaseAdmin
    .from("acc_slates")
    .select("*")
    .eq("status", "pending")
    .order("slate_date", { ascending: true });

  if (!slates || slates.length === 0) {
    console.log(`[GET_PENDING_ACC] No pending slates found`);
    return [];
  }

  const slateIds = slates.map((s) => s.id);
  const { data: picks } = await supabaseAdmin
    .from("acc_picks")
    .select("*")
    .in("slate_id", slateIds)
    .order("kickoff", { ascending: true });

  console.log(`[GET_PENDING_ACC] ✅ Found ${slates.length} pending slates`);

  return slates.map((slate) => ({
    slate,
    picks: (picks ?? []).filter((p) => p.slate_id === slate.id),
  }));
});
