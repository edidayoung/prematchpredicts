/**
 * API Endpoint: Generate Daily Pick (2-Odds)
 * Called automatically by loader or manually for testing
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

const STAKE = 100;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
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
    return handleDeleteDailyPick(req, res);
  }

  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const oddsApiKey = process.env.ODDS_API_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("Missing Supabase credentials");
      return res.status(500).json({ error: "Server configuration error" });
    }

    if (!oddsApiKey) {
      console.log("[GENERATE_PICK] ❌ ODDS_API_KEY is missing");
      return res.status(200).json({
        success: false,
        message: "The odds feed key is missing, so today's pick could not be generated.",
        pick: null,
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const day = todayIso();

    // Check if today already has a pick
    console.log(`[GENERATE_PICK] Checking database for pick on ${day}...`);
    const { data: existing } = await supabase
      .from("daily_picks")
      .select("*")
      .eq("pick_date", day)
      .maybeSingle();

    if (existing) {
      console.log(`[GENERATE_PICK] ✅ Pick already exists for ${day}`);
      return res.status(200).json({
        success: true,
        message: "Pick already exists for today",
        pick: existing,
      });
    }

    // Generate new pick
    console.log(`[GENERATE_PICK] ✅ No pick found for ${day}. Generating new pick...`);
    
    const { findCandidates } = await import("../../src/lib/odds.server");
    const candidates = await findCandidates(oddsApiKey, day);
    
    console.log(`[GENERATE_PICK] findCandidates returned ${candidates.length} candidates`);

    if (candidates.length === 0) {
      console.log("[GENERATE_PICK] ❌ No candidates found");
      return res.status(200).json({
        success: true,
        message: "No high-confidence pick available today. Our AI model only selects games with 80%+ confidence.",
        pick: null,
      });
    }

    // Pick the best candidate (already sorted by confidence)
    candidates.sort((a, b) => b.confidence - a.confidence);
    const best = candidates[0]!;

    console.log(`[GENERATE_PICK] ✅ Best pick: ${best.sportTitle} - ${best.awayTeam} @ ${best.homeTeam}`);
    console.log(`[GENERATE_PICK]    ${best.selection} ${best.line} @ ${best.odds} (${best.confidence}% confidence)`);

    // Insert pick
    const { data: newPick, error } = await supabase.from("daily_picks").insert({
      pick_date: day,
      sport_key: best.sportKey,
      sport_title: best.sportTitle,
      event_id: best.eventId,
      home_team: best.homeTeam,
      away_team: best.awayTeam,
      commence_time: best.commenceTime,
      selection: best.selection,
      line: best.line,
      odds: best.odds,
      bookmaker: best.bookmaker,
      confidence: best.confidence,
      reasoning: best.reasoning,
      stake: STAKE,
      edge: best.edge,
      adjusted_win_prob: best.adjustedWinProb,
      line_edge: best.lineEdge,
      bookmaker_spread: best.bookmakerSpread,
    }).select().single();

    if (error) {
      console.error("[GENERATE_PICK] ❌ Database error:", error);
      throw error;
    }

    console.log(`[GENERATE_PICK] ✅ Pick saved to database with date ${day}`);

    return res.status(200).json({
      success: true,
      message: "Pick generated successfully",
      pick: newPick,
    });
  } catch (error: any) {
    console.error("[GENERATE_PICK] ❌ CRITICAL ERROR:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Internal server error",
    });
  }
}

async function handleDeleteDailyPick(req: VercelRequest, res: VercelResponse) {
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

    const day = todayIso();
    const displayDate = formatDateForDisplay(day);

    console.log(`[DELETE_DAILY_PICK] Attempting to delete pick for ${day}...`);

    const { data: existingPick } = await supabase
      .from("daily_picks")
      .select("*")
      .eq("pick_date", day)
      .maybeSingle();

    if (!existingPick) {
      console.log(`[DELETE_DAILY_PICK] ℹ️ No pick found for ${day}`);
      return res.status(200).json({
        success: true,
        message: `No pick found for ${displayDate}`,
        deletedDate: day,
        displayDate,
      });
    }

    const { error: deleteError } = await supabase
      .from("daily_picks")
      .delete()
      .eq("pick_date", day);

    if (deleteError) throw deleteError;

    const deletedAt = new Date().toLocaleString('en-US', { timeZone: 'UTC' });

    console.log(`[DELETE_DAILY_PICK] ✅ Deleted daily pick for ${day} at ${deletedAt}`);

    return res.status(200).json({
      success: true,
      message: `Daily pick for ${displayDate} deleted successfully`,
      deletedDate: day,
      displayDate,
      deletedAt,
    });
  } catch (error: any) {
    console.error("[DELETE_DAILY_PICK] ❌ ERROR:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Failed to delete daily pick",
    });
  }
}
