/**
 * Combo Pick System - Server Functions
 * Handles Combo Pick accumulator generation and retrieval
 */

import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { everyRow } from "./every-row";
import { fetchTodaysComboPickGames, buildComboPick } from "./combo-pick.server";

function todayWAT(): string {
  // West Africa Time (Lagos, UTC+1) calendar date, YYYY-MM-DD
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

/** Today's Combo slip if it's been made. Only reads: a page can never start a search. */
export const getTodayComboPick = createServerFn({ method: "GET" }).handler(async () => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  const { data: slate, error } = await supabaseAdmin
    .from("combo_pick_slates")
    .select("*")
    .eq("slate_date", todayWAT())
    .maybeSingle();
  if (error) throw new Error(`Couldn't read today's Combo slip: ${error.message}`);
  if (!slate) return { slate: null, picks: [] };
  const { data: picks } = await supabaseAdmin
    .from("combo_picks")
    .select("*")
    .eq("slate_id", slate.id)
    .order("kickoff", { ascending: true });
  return { slate, picks: picks ?? [] };
});

/** Makes today's Combo slip when Generate is pressed. Super admins only, signed in with 2-step. */
export const generateComboPick = createServerFn({ method: "POST" }).handler(async () => {
  const { requireSuperAdmin } = await import("./admin-staff.server");
  await requireSuperAdmin(getRequest().headers.get("authorization"));
  const { recordSlipSearch } = await import("./slip-runs.server");
  const { status, picks } = await recordSlipSearch("combo", todaysComboPick);
  return { status, games: picks.length };
});

/** Reads today's Combo slip, or makes it if there isn't one yet. */
async function todaysComboPick() {
  const date = todayWAT();

  console.log(`[GET_COMBO_PICK] Checking for Combo Pick slate on ${date}...`);

  // 1) DB first — never spam the API
  const { data: slate } = await supabaseAdmin
    .from("combo_pick_slates")
    .select("*")
    .eq("slate_date", date)
    .maybeSingle();

  if (slate) {
    console.log(`[GET_COMBO_PICK] Found existing slate in database`);
    const { data: picks } = await supabaseAdmin
      .from("combo_picks")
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
    console.log("[GET_COMBO_PICK] ❌ API_FOOTBALL_KEY is missing");
    return { status: "needs_api_key" as const, slate: null, picks: [] };
  }

  try {
    console.log(`[GET_COMBO_PICK] Generating new Combo Picks slate for ${date}...`);
    
    // FETCH ONCE - then filter multiple times with different thresholds
    console.log(`[GET_COMBO_PICK] Fetching odds data from API (ONE TIME)...`);
    const allCandidatesData = await fetchTodaysComboPickGames(apiKey, date, 45, 3); // Fetch with lowest thresholds to get ALL data
    
    // Now filter in-memory with different thresholds (NO API CALLS)
    let candidates = allCandidatesData.filter(c => c.confidence >= 50 && c.bookmakerCount >= 5);
    let combo = buildComboPick(candidates);
    let confidenceUsed = 50;
    let bookmakersUsed = 5;

    // Fallback 1: Lower confidence to 47%, keep 5 bookmakers
    if (combo.length === 0) {
      console.log("[GET_COMBO_PICK] ⚠️ No picks at 50% confidence (5 bookies), retrying with 47%...");
      candidates = allCandidatesData.filter(c => c.confidence >= 47 && c.bookmakerCount >= 5);
      combo = buildComboPick(candidates);
      confidenceUsed = 47;
      bookmakersUsed = 5;
    }

    // Fallback 2: Lower to 47% confidence, 4 bookmakers
    if (combo.length === 0) {
      console.log("[GET_COMBO_PICK] ⚠️ No picks at 47% confidence (5 bookies), retrying with 4 bookies...");
      candidates = allCandidatesData.filter(c => c.confidence >= 47 && c.bookmakerCount >= 4);
      combo = buildComboPick(candidates);
      confidenceUsed = 47;
      bookmakersUsed = 4;
    }

    // Fallback 3: Lower to 45% confidence, 4 bookmakers
    if (combo.length === 0) {
      console.log("[GET_COMBO_PICK] ⚠️ No picks at 47% confidence (4 bookies), retrying with 45%...");
      candidates = allCandidatesData.filter(c => c.confidence >= 45 && c.bookmakerCount >= 4);
      combo = buildComboPick(candidates);
      confidenceUsed = 45;
      bookmakersUsed = 4;
    }

    // Fallback 4: Final attempt - 45% confidence, 3 bookmakers (already have this data)
    if (combo.length === 0) {
      console.log("[GET_COMBO_PICK] ⚠️ No picks at 45% confidence (4 bookies), retrying with 3 bookies...");
      candidates = allCandidatesData; // Use all data we fetched
      combo = buildComboPick(candidates);
      confidenceUsed = 45;
      bookmakersUsed = 3;
    }

    // Log final result
    if (combo.length > 0) {
      const totalOddsCheck = combo.reduce((acc, c) => acc * c.odds, 1);
      const isOptimal = totalOddsCheck >= 1.40 && totalOddsCheck <= 1.80;
      if (isOptimal) {
        console.log(`[GET_COMBO_PICK] ✅ Built OPTIMAL combo using ${confidenceUsed}% confidence, ${bookmakersUsed}+ bookmakers (odds in target range 1.4-1.8)`);
      } else {
        console.log(`[GET_COMBO_PICK] ✅ Built FALLBACK combo using ${confidenceUsed}% confidence, ${bookmakersUsed}+ bookmakers (odds outside target range but accepted)`);
      }
    } else {
      console.log("[GET_COMBO_PICK] ❌ No qualifying picks found even at 45% confidence (3 bookies)");
    }

    const totalOdds = combo.reduce((acc, c) => acc * c.odds, 1);

    const { data: newSlate, error: slateErr } = await supabaseAdmin
      .from("combo_pick_slates")
      .insert({ 
        slate_date: date, 
        total_odds: Math.round(totalOdds * 100) / 100, 
        api_called: true 
      })
      .select()
      .single();
      
    if (slateErr || !newSlate) throw new Error(slateErr?.message ?? "Failed to save slate");

    if (combo.length > 0) {
      await supabaseAdmin.from("combo_picks").insert(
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
      .from("combo_picks")
      .select("*")
      .eq("slate_id", newSlate.id)
      .order("kickoff", { ascending: true });

    console.log(`[GET_COMBO_PICK] ✅ Slate created: ${combo.length} picks, ${totalOdds.toFixed(2)} total odds`);

    return {
      status: combo.length > 0 ? ("ok" as const) : ("no_games" as const),
      source: "api" as const,
      slate: newSlate,
      picks: picks ?? [],
    };
  } catch (err) {
    console.error("[GET_COMBO_PICK] Error:", err);
    return { status: "api_error" as const, slate: null, picks: [] };
  }
}

export const getComboPickHistory = createServerFn({ method: "GET" }).handler(async () => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  // Every slip and every game: the list used to stop at the latest 60 slips
  try {
    const slates = await everyRow((from, to) =>
      supabaseAdmin
        .from("combo_pick_slates")
        .select("*")
        .order("slate_date", { ascending: false })
        .range(from, to),
    );
    try {
      const picks = await everyRow((from, to) =>
        supabaseAdmin.from("combo_picks").select("*").order("id").range(from, to),
      );
      return { slates, picks };
    } catch (error) {
      console.error("[GET_COMBO_PICK_HISTORY] Error fetching picks:", error);
      return { slates, picks: [] };
    }
  } catch (error) {
    console.error("[GET_COMBO_PICK_HISTORY] Error fetching slates:", error);
    return { slates: [], picks: [] };
  }
});

export const getPendingComboPickSlates = createServerFn({ method: "GET" }).handler(async () => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  console.log(`[GET_PENDING_COMBO_PICK] Fetching all pending slates...`);

  const { data: slates } = await supabaseAdmin
    .from("combo_pick_slates")
    .select("*")
    .eq("status", "pending")
    .order("slate_date", { ascending: true });

  if (!slates || slates.length === 0) {
    console.log(`[GET_PENDING_COMBO_PICK] No pending slates found`);
    return [];
  }

  const slateIds = slates.map((s) => s.id);
  const { data: picks } = await supabaseAdmin
    .from("combo_picks")
    .select("*")
    .in("slate_id", slateIds)
    .order("kickoff", { ascending: true });

  console.log(`[GET_PENDING_COMBO_PICK] ✅ Found ${slates.length} pending slates`);

  return slates.map((slate) => ({
    slate,
    picks: (picks ?? []).filter((p) => p.slate_id === slate.id),
  }));
});
