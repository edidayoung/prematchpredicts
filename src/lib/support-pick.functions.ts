/**
 * Support Pick System - Server Functions
 * Handles Support Pick generation and retrieval
 */

import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchTodaysSupportPickOdds, buildTwoOddsCombo } from "./support-pick.server";

function todayWAT(): string {
  // West Africa Time (Lagos, UTC+1) calendar date, YYYY-MM-DD
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

export const getTodaySupportPick = createServerFn({ method: "GET" }).handler(async () => {
  const date = todayWAT();

  console.log(`[GET_SUPPORT_PICK] Checking for Support Pick on ${date}...`);

  // 1) DB first — never spam the API
  const { data: slate } = await supabaseAdmin
    .from("support_pick_slates")
    .select("*")
    .eq("slate_date", date)
    .maybeSingle();

  if (slate) {
    console.log(`[GET_SUPPORT_PICK] Found existing slate in database`);
    const { data: picks } = await supabaseAdmin
      .from("support_picks")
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
    console.log("[GET_SUPPORT_PICK] ❌ API_FOOTBALL_KEY is missing");
    return { status: "needs_api_key" as const, slate: null, picks: [] };
  }

  try {
    console.log(`[GET_SUPPORT_PICK] Generating new Support Pick for ${date}...`);
    
    console.log(`[GET_SUPPORT_PICK] Fetching odds data from API (ONE TIME)...`);
    
    // Confidence thresholds: 70 → 65 → 60 → 55 → 50 → 45
    const confidenceThresholds = [70, 65, 60, 55, 50, 45];
    // Bookmaker thresholds: 5 → 4 → 3
    const bookmakerThresholds = [5, 4, 3];
    
    let combo: ReturnType<typeof buildTwoOddsCombo> = [];
    let allCandidatesData: Awaited<ReturnType<typeof fetchTodaysSupportPickOdds>> = [];
    let confidenceUsed = 70;
    let bookmakersUsed = 5;

    // FETCH ONCE at the lowest bar, like Combo Picks. The bars only decide whether each bet is kept
    // (enough bookmakers, enough confidence), so filtering this one download for each step gives
    // the same candidates as downloading again at that step, without up to 18 API-Football calls.
    const lowestConfidence = Math.min(...confidenceThresholds);
    const fewestBookmakers = Math.min(...bookmakerThresholds);
    const everyCandidate = await fetchTodaysSupportPickOdds(
      apiKey,
      date,
      lowestConfidence,
      fewestBookmakers,
    );

    // Try each combination of confidence + bookmaker threshold (in memory, no API calls)
    for (const minBookmakers of bookmakerThresholds) {
      for (const minConfidence of confidenceThresholds) {
        console.log(`[GET_SUPPORT_PICK] Trying: ${minConfidence}% confidence, ${minBookmakers} bookmakers...`);

        allCandidatesData = everyCandidate.filter(
          (c) => c.confidence >= minConfidence && c.bookmakerCount >= minBookmakers,
        );

        if (allCandidatesData.length === 0) {
          console.log(`[GET_SUPPORT_PICK] ⚠️ No candidates at ${minConfidence}%/${minBookmakers} bookies`);
          continue;
        }
        
        combo = buildTwoOddsCombo(allCandidatesData);
        
        if (combo.length > 0) {
          confidenceUsed = minConfidence;
          bookmakersUsed = minBookmakers;
          console.log(`[GET_SUPPORT_PICK] ✅ Success with ${minConfidence}%/${minBookmakers} bookies`);
          break;
        }
        
        console.log(`[GET_SUPPORT_PICK] ⚠️ No valid pick at ${minConfidence}%/${minBookmakers} bookies`);
      }
      
      if (combo.length > 0) break;
    }

    // Log final result
    if (combo.length > 0) {
      console.log(`[GET_SUPPORT_PICK] ✅ Built Support Pick using ${confidenceUsed}% confidence, ${bookmakersUsed} min bookmakers`);
    } else {
      console.log("[GET_SUPPORT_PICK] ❌ No qualifying picks found even at lowest thresholds (45%/3 bookies)");
    }

    const totalOdds = combo.reduce((acc, c) => acc * c.odds, 1);

    const { data: newSlate, error: slateErr } = await supabaseAdmin
      .from("support_pick_slates")
      .insert({ slate_date: date, total_odds: Math.round(totalOdds * 100) / 100, api_called: true })
      .select()
      .single();
    if (slateErr || !newSlate) throw new Error(slateErr?.message ?? "Failed to save slate");

    if (combo.length > 0) {
      await supabaseAdmin.from("support_picks").insert(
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
      .from("support_picks")
      .select("*")
      .eq("slate_id", newSlate.id)
      .order("kickoff", { ascending: true });

    console.log(`[GET_SUPPORT_PICK] ✅ Support Pick created: ${combo.length} picks, ${totalOdds.toFixed(2)} total odds`);

    return {
      status: combo.length > 0 ? ("ok" as const) : ("no_games" as const),
      source: "api" as const,
      slate: newSlate,
      picks: picks ?? [],
    };
  } catch (err) {
    console.error("[GET_SUPPORT_PICK] Error:", err);
    return { status: "api_error" as const, slate: null, picks: [] };
  }
});

export const getSupportPickHistory = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { data: slates, error: slatesError } = await supabaseAdmin
      .from("support_pick_slates")
      .select("*")
      .order("slate_date", { ascending: false })
      .limit(60);

    if (slatesError) {
      console.error("[GET_SUPPORT_PICK_HISTORY] Error fetching slates:", slatesError);
      return { slates: [], picks: [] };
    }

    const slateIds = (slates ?? []).map((s) => s.id);
    const { data: picks, error: picksError } = slateIds.length
      ? await supabaseAdmin.from("support_picks").select("*").in("slate_id", slateIds)
      : { data: [], error: null };

    if (picksError) {
      console.error("[GET_SUPPORT_PICK_HISTORY] Error fetching picks:", picksError);
      return { slates: slates ?? [], picks: [] };
    }

    return { slates: slates ?? [], picks: picks ?? [] };
  } catch (error) {
    console.error("[GET_SUPPORT_PICK_HISTORY] Unexpected error:", error);
    return { slates: [], picks: [] };
  }
});

export const forceRefreshSupportPick = createServerFn({ method: "POST" }).handler(async () => {
  // Super admins only, signed in with 2-step
  const { requireSuperAdmin } = await import("./admin-staff.server");
  await requireSuperAdmin(getRequest().headers.get("authorization"));

  const date = todayWAT();

  console.log(`[FORCE_REFRESH_SUPPORT_PICK] Checking slate for ${date}...`);

  const { data: slate } = await supabaseAdmin
    .from("support_pick_slates")
    .select("id")
    .eq("slate_date", date)
    .maybeSingle();

  if (slate) {
    console.log(`[FORCE_REFRESH_SUPPORT_PICK] Deleting existing slate...`);
    
    // Delete picks first (foreign key constraint)
    await supabaseAdmin.from("support_picks").delete().eq("slate_id", slate.id);

    // Delete slate
    await supabaseAdmin.from("support_pick_slates").delete().eq("id", slate.id);

    console.log(`[FORCE_REFRESH_SUPPORT_PICK] ✅ Slate deleted. Next page load will regenerate.`);
  } else {
    console.log(`[FORCE_REFRESH_SUPPORT_PICK] ✅ No existing slate. Page reload will generate fresh picks.`);
  }

  return { success: true, message: slate ? "Slate deleted successfully" : "Ready to generate new picks" };
});

/**
 * Get ALL pending Support Pick slates (for admin settlement page)
 */
export const getPendingSupportPickSlates = createServerFn({ method: "GET" }).handler(async () => {
  console.log(`[GET_PENDING_SUPPORT_PICK] Fetching all pending slates...`);

  const { data: slates } = await supabaseAdmin
    .from("support_pick_slates")
    .select("*")
    .eq("status", "pending")
    .order("slate_date", { ascending: true });

  if (!slates || slates.length === 0) {
    console.log(`[GET_PENDING_SUPPORT_PICK] No pending slates found`);
    return [];
  }

  const slateIds = slates.map((s) => s.id);
  const { data: picks } = await supabaseAdmin
    .from("support_picks")
    .select("*")
    .in("slate_id", slateIds)
    .order("kickoff", { ascending: true });

  console.log(`[GET_PENDING_SUPPORT_PICK] ✅ Found ${slates.length} pending slates`);

  return slates.map((slate) => ({
    slate,
    picks: (picks ?? []).filter((p) => p.slate_id === slate.id),
  }));
});
