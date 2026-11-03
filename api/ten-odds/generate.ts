/**
 * API Endpoint: Generate 10-Odds Accumulator Slate
 * Called automatically by loader or manually for testing
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

function todayWAT(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

function formatDateForDisplay(dateStr: string): string {
  // Convert YYYY-MM-DD to MM-DD-YYYY
  const [year, month, day] = dateStr.split('-');
  return `${month}-${day}-${year}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Allow both GET and POST for flexibility
  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // Handle DELETE action
  if (req.method === "POST" && req.body?.action === "delete") {
    return handleDeleteTenOddsSlate(req, res);
  }

  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const apiFootballKey = process.env.API_FOOTBALL_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("[TEN_ODDS_GENERATE] Missing Supabase credentials");
      return res.status(500).json({ error: "Server configuration error" });
    }

    if (!apiFootballKey) {
      console.log("[TEN_ODDS_GENERATE] ❌ API_FOOTBALL_KEY is missing");
      return res.status(200).json({
        success: false,
        message: "API Football key is missing",
        slate: null,
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const date = todayWAT();

    // Check if today already has a slate
    console.log(`[TEN_ODDS_GENERATE] Checking database for slate on ${date}...`);
    const { data: existingSlate } = await supabase
      .from("ten_odds_slates")
      .select("*")
      .eq("slate_date", date)
      .maybeSingle();

    if (existingSlate) {
      console.log(`[TEN_ODDS_GENERATE] ✅ Slate already exists for ${date}`);
      
      // Fetch picks for this slate
      const { data: picks } = await supabase
        .from("ten_odds_picks")
        .select("*")
        .eq("slate_id", existingSlate.id)
        .order("kickoff", { ascending: true });

      return res.status(200).json({
        success: true,
        message: "Slate already exists for today",
        slate: existingSlate,
        picks: picks || [],
      });
    }

    // Generate new 10-Odds slate
    console.log(`[TEN_ODDS_GENERATE] ✅ No slate found for ${date}. Generating new 10-Odds...`);

    const { fetchTodaysTenOddsGames, buildTenOddsCombo } = await import("../../src/lib/ten-odds.server");
    
    const candidates = await fetchTodaysTenOddsGames(apiFootballKey, date);
    const combo = buildTenOddsCombo(candidates);
    const totalOdds = combo.reduce((acc, c) => acc * c.odds, 1);

    console.log(`[TEN_ODDS_GENERATE] Generated ${combo.length} picks with total odds ${totalOdds.toFixed(2)}`);

    // Save slate even if no picks (marks day as attempted)
    const { data: newSlate, error: slateError } = await supabase
      .from("ten_odds_slates")
      .insert({
        slate_date: date,
        total_odds: Math.round(totalOdds * 100) / 100,
        api_called: true,
        status: "pending",
      })
      .select()
      .single();

    if (slateError || !newSlate) {
      console.error("[TEN_ODDS_GENERATE] ❌ Error saving slate:", slateError);
      throw slateError || new Error("Failed to save slate");
    }

    // Save picks
    if (combo.length > 0) {
      const { error: picksError } = await supabase
        .from("ten_odds_picks")
        .insert(
          combo.map((c) => ({
            slate_id: newSlate.id,
            home_team: c.home,
            away_team: c.away,
            league: c.league,
            kickoff: c.kickoff,
            market: c.market,
            selection: c.selection,
            odds: c.odds,
            confidence: c.confidence,
            bookmaker_count: c.bookmakerCount,
            implied_probability: c.impliedProbability,
            edge: c.edge,
            reason: c.reason,
          }))
        );

      if (picksError) {
        console.error("[TEN_ODDS_GENERATE] ❌ Error saving picks:", picksError);
        throw picksError;
      }
    }

    // Fetch the saved picks
    const { data: savedPicks } = await supabase
      .from("ten_odds_picks")
      .select("*")
      .eq("slate_id", newSlate.id)
      .order("kickoff", { ascending: true });

    console.log(`[TEN_ODDS_GENERATE] ✅ Slate saved to database with date ${date}`);

    return res.status(200).json({
      success: true,
      message: combo.length > 0 ? "10-Odds slate generated successfully" : "No qualifying picks found",
      slate: newSlate,
      picks: savedPicks || [],
    });
  } catch (error: any) {
    console.error("[TEN_ODDS_GENERATE] ❌ CRITICAL ERROR:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Internal server error",
    });
  }
}

async function handleDeleteTenOddsSlate(req: VercelRequest, res: VercelResponse) {
  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("Missing Supabase credentials");
      return res.status(500).json({ error: "Server configuration error" });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const date = todayWAT();
    const displayDate = formatDateForDisplay(date);

    console.log(`[DELETE_TEN_ODDS] Attempting to delete Expert Pick slate for ${date}...`);

    // Get the slate to check if it exists
    const { data: existingSlate } = await supabase
      .from("ten_odds_slates")
      .select("id")
      .eq("slate_date", date)
      .maybeSingle();

    if (!existingSlate) {
      console.log(`[DELETE_TEN_ODDS] ℹ️ No Expert Pick slate found for ${date}`);
      return res.status(200).json({
        success: true,
        message: `No Expert Pick slate found for ${displayDate}`,
        deletedDate: date,
        displayDate,
      });
    }

    // Delete picks first (foreign key constraint)
    const { error: deletePicksError } = await supabase
      .from("ten_odds_picks")
      .delete()
      .eq("slate_id", existingSlate.id);

    if (deletePicksError) throw deletePicksError;

    // Delete slate
    const { error: deleteSlateError } = await supabase
      .from("ten_odds_slates")
      .delete()
      .eq("slate_date", date);

    if (deleteSlateError) throw deleteSlateError;

    const deletedAt = new Date().toLocaleString('en-US', { timeZone: 'Africa/Lagos' });

    console.log(`[DELETE_TEN_ODDS] ✅ Deleted Expert Pick slate for ${date} at ${deletedAt}`);

    return res.status(200).json({
      success: true,
      message: `Expert Pick slate for ${displayDate} deleted successfully`,
      deletedDate: date,
      displayDate,
      deletedAt,
    });
  } catch (error: any) {
    console.error("[DELETE_TEN_ODDS] ❌ ERROR:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Failed to delete Expert Pick slate",
    });
  }
}
