/**
 * Support Pick System - Server Functions
 * Handles Support Pick generation and retrieval
 */

import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { everyRow } from "./every-row";
import { fetchTodaysSupportPickOdds, buildTwoOddsCombo, BLOCKED_MARKETS, type SupportPickCandidate } from "./support-pick.server";

/**
 * Save every candidate the model looked at today, the blocked winner-type bets included, and mark
 * the one it chose, so other ways of choosing can be compared on real results later.
 * Never throws: a failed save must not stop the day's pick.
 */
async function saveSupportPickCandidates(
  date: string,
  slateId: string | null,
  candidates: SupportPickCandidate[],
  chosen: SupportPickCandidate | undefined,
) {
  try {
    const seen = new Set<string>();
    const rows = [];
    for (const c of candidates) {
      const key = `${c.fixtureId}|${c.market}|${c.selection}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        slate_date: date,
        slate_id: slateId,
        fixture_id: c.fixtureId,
        home_team: c.home,
        away_team: c.away,
        league: c.league,
        league_id: c.leagueId,
        kickoff: c.kickoff,
        market: c.market,
        selection: c.selection,
        odds: Math.round(c.odds * 100) / 100,
        bookmaker: c.bookmaker,
        bookmaker_count: c.bookmakerCount,
        confidence: c.confidence,
        implied_probability: Number.isFinite(c.impliedProbability) ? Math.round(c.impliedProbability * 100) / 100 : null,
        edge: Number.isFinite(c.edge) ? Math.round(c.edge * 100) / 100 : null,
        blocked: BLOCKED_MARKETS.has(c.market),
        chosen: !!chosen && chosen.fixtureId === c.fixtureId && chosen.market === c.market && chosen.selection === c.selection,
      });
    }
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabaseAdmin
        .from("support_pick_candidates")
        .upsert(rows.slice(i, i + 500), { onConflict: "slate_date,fixture_id,market,selection" });
      if (error) throw error;
    }
    console.log(`[GET_SUPPORT_PICK] 📝 Saved ${rows.length} candidates (${rows.filter((r) => r.blocked).length} winner-type bets marked as blocked)`);
  } catch (err) {
    console.error("[GET_SUPPORT_PICK] ⚠️ Could not save the candidates (the pick itself is fine):", err);
  }
}


function todayWAT(): string {
  // West Africa Time (Lagos, UTC+1) calendar date, YYYY-MM-DD
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

/** Today's Support slip if it's been made. Only reads: a page can never start a search. */
export const getTodaySupportPick = createServerFn({ method: "GET" }).handler(async () => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  const { data: slate, error } = await supabaseAdmin
    .from("support_pick_slates")
    .select("*")
    .eq("slate_date", todayWAT())
    .maybeSingle();
  if (error) throw new Error(`Couldn't read today's Support slip: ${error.message}`);
  if (!slate) return { slate: null, picks: [] };
  const { data: picks } = await supabaseAdmin
    .from("support_picks")
    .select("*")
    .eq("slate_id", slate.id)
    .order("kickoff", { ascending: true });
  return { slate, picks: picks ?? [] };
});

/** Makes today's Support slip when Generate is pressed. Super admins only, signed in with 2-step. */
export const generateSupportPick = createServerFn({ method: "POST" }).handler(async () => {
  const { requireSuperAdmin } = await import("./admin-staff.server");
  await requireSuperAdmin(getRequest().headers.get("authorization"));
  const { recordSlipSearch } = await import("./slip-runs.server");
  const { status, picks } = await recordSlipSearch("support", todaysSupportPick);
  return { status, games: picks.length };
});

/** Reads today's Support slip, or makes it if there isn't one yet. */
async function todaysSupportPick() {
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

    await saveSupportPickCandidates(date, newSlate.id, everyCandidate, combo[0]);

    // Then settle earlier days' saved candidates (one API call a day, never the real pick). Never throws.
    const { settleEarlierSupportCandidates } = await import("./support-candidates-settle.server");
    await settleEarlierSupportCandidates(apiKey, date);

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
}

export const getSupportPickHistory = createServerFn({ method: "GET" }).handler(async () => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  // Every slip and every game: the list used to stop at the latest 60 slips
  try {
    const slates = await everyRow((from, to) =>
      supabaseAdmin
        .from("support_pick_slates")
        .select("*")
        .order("slate_date", { ascending: false })
        .range(from, to),
    );
    try {
      const picks = await everyRow((from, to) =>
        supabaseAdmin.from("support_picks").select("*").order("id").range(from, to),
      );
      return { slates, picks };
    } catch (error) {
      console.error("[GET_SUPPORT_PICK_HISTORY] Error fetching picks:", error);
      return { slates, picks: [] };
    }
  } catch (error) {
    console.error("[GET_SUPPORT_PICK_HISTORY] Error fetching slates:", error);
    return { slates: [], picks: [] };
  }
});

export const getPendingSupportPickSlates = createServerFn({ method: "GET" }).handler(async () => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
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
