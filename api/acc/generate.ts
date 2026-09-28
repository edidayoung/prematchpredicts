/**
 * API Endpoint: Generate ACC (Accumulator) Slate
 * Called automatically by loader or manually for testing
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

function todayWAT(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Allow both GET and POST for flexibility
  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const apiFootballKey = process.env.API_FOOTBALL_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("[ACC_GENERATE] Missing Supabase credentials");
      return res.status(500).json({ error: "Server configuration error" });
    }

    if (!apiFootballKey) {
      console.log("[ACC_GENERATE] ❌ API_FOOTBALL_KEY is missing");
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
    console.log(`[ACC_GENERATE] Checking database for slate on ${date}...`);
    const { data: existingSlate } = await supabase
      .from("acc_slates")
      .select("*")
      .eq("slate_date", date)
      .maybeSingle();

    if (existingSlate) {
      console.log(`[ACC_GENERATE] ✅ Slate already exists for ${date}`);
      
      // Fetch picks for this slate
      const { data: picks } = await supabase
        .from("acc_picks")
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

    // Generate new ACC slate
    console.log(`[ACC_GENERATE] ✅ No slate found for ${date}. Generating new ACC...`);

    const { generateAccumulatorPicks } = await import("../../src/lib/acc.server");
    const result = await generateAccumulatorPicks(apiFootballKey, date);

    console.log(`[ACC_GENERATE] Generated ${result.picks.length} picks with total odds ${result.totalOdds}`);

    if (result.picks.length === 0) {
      console.log("[ACC_GENERATE] ❌ No qualifying picks found");
      return res.status(200).json({
        success: true,
        message: "No high-confidence accumulator available today",
        slate: null,
        picks: [],
      });
    }

    // Save slate
    const { data: newSlate, error: slateError } = await supabase
      .from("acc_slates")
      .insert({
        slate_date: date,
        total_odds: result.totalOdds,
        api_called: true,
        status: "pending",
      })
      .select()
      .single();

    if (slateError || !newSlate) {
      console.error("[ACC_GENERATE] ❌ Error saving slate:", slateError);
      throw slateError || new Error("Failed to save slate");
    }

    // Save picks
    if (result.picks.length > 0) {
      const { error: picksError } = await supabase
        .from("acc_picks")
        .insert(
          result.picks.map((p) => ({
            slate_id: newSlate.id,
            home_team: p.homeTeam,
            away_team: p.awayTeam,
            league: p.league,
            kickoff: p.kickoff,
            market: p.market,
            selection: p.selection,
            odds: p.odds,
            confidence: p.confidence,
            reason: p.reason,
          }))
        );

      if (picksError) {
        console.error("[ACC_GENERATE] ❌ Error saving picks:", picksError);
        throw picksError;
      }
    }

    // Fetch the saved picks
    const { data: savedPicks } = await supabase
      .from("acc_picks")
      .select("*")
      .eq("slate_id", newSlate.id)
      .order("kickoff", { ascending: true });

    console.log(`[ACC_GENERATE] ✅ Slate saved to database with date ${date}`);

    return res.status(200).json({
      success: true,
      message: "ACC slate generated successfully",
      slate: newSlate,
      picks: savedPicks || [],
    });
  } catch (error: any) {
    console.error("[ACC_GENERATE] ❌ CRITICAL ERROR:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Internal server error",
    });
  }
}
