/**
 * API Endpoint: Generate Combo Pick Accumulator Slate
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

/*
 * The admin-site role of whoever sent the request ("super_admin" or "admin"), if they're signed in
 * with 2-step on a staff account (shared with HQ); otherwise null. The page sends the staff session
 * as a bearer token. Kept here rather than imported, as a shared import at the top of these routes
 * crashes them on Vercel.
 */
async function adminRoleOf(authorization: string | undefined): Promise<"super_admin" | "admin" | null> {
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !url || !key) return null;
  try {
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await admin.auth.getClaims(token);
    const claims = data?.claims;
    if (!claims?.sub || claims.aal !== "aal2") return null;
    const { data: row } = await admin
      .from("staff")
      .select("status, admin_role")
      .eq("user_id", claims.sub)
      .maybeSingle();
    if (row?.status !== "active" && row?.status !== "invited") return null;
    return row.admin_role === "super_admin" || row.admin_role === "admin" ? row.admin_role : null;
  } catch {
    return null;
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Allow both GET and POST for flexibility
  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // Only signed-in staff; deleting is for Super admins
  const role = await adminRoleOf(req.headers.authorization);
  if (!role) {
    return res.status(401).json({ error: "Sign in to the admin first." });
  }

  // Handle DELETE action
  if (req.method === "POST" && req.body?.action === "delete") {
    if (role !== "super_admin") {
      return res.status(401).json({ error: "This isn't available on your account." });
    }
    return handleDeleteComboPickSlate(req, res);
  }

  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const apiFootballKey = process.env.API_FOOTBALL_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("[COMBO_PICK_GENERATE] Missing Supabase credentials");
      return res.status(500).json({ error: "Server configuration error" });
    }

    if (!apiFootballKey) {
      console.log("[COMBO_PICK_GENERATE] ❌ API_FOOTBALL_KEY is missing");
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
    console.log(`[COMBO_PICK_GENERATE] Checking database for slate on ${date}...`);
    const { data: existingSlate } = await supabase
      .from("combo_pick_slates")
      .select("*")
      .eq("slate_date", date)
      .maybeSingle();

    if (existingSlate) {
      console.log(`[COMBO_PICK_GENERATE] ✅ Slate already exists for ${date}`);
      
      // Fetch picks for this slate
      const { data: picks } = await supabase
        .from("combo_picks")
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

    // Generate new Combo Pick slate
    console.log(`[COMBO_PICK_GENERATE] ✅ No slate found for ${date}. Generating new Combo Pick...`);

    const { fetchTodaysComboPickGames, buildComboPick } = await import("../../src/lib/combo-pick.server");
    
    const candidates = await fetchTodaysComboPickGames(apiFootballKey, date);
    const combo = buildComboPick(candidates);
    const totalOdds = combo.reduce((acc, c) => acc * c.odds, 1);

    console.log(`[COMBO_PICK_GENERATE] Generated ${combo.length} picks with total odds ${totalOdds.toFixed(2)}`);

    // Save slate even if no picks (marks day as attempted)
    const { data: newSlate, error: slateError } = await supabase
      .from("combo_pick_slates")
      .insert({
        slate_date: date,
        total_odds: Math.round(totalOdds * 100) / 100,
        api_called: true,
        status: "pending",
      })
      .select()
      .single();

    if (slateError || !newSlate) {
      console.error("[COMBO_PICK_GENERATE] ❌ Error saving slate:", slateError);
      throw slateError || new Error("Failed to save slate");
    }

    // Save picks
    if (combo.length > 0) {
      const { error: picksError } = await supabase
        .from("combo_picks")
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
        console.error("[COMBO_PICK_GENERATE] ❌ Error saving picks:", picksError);
        throw picksError;
      }
    }

    // Fetch the saved picks
    const { data: savedPicks } = await supabase
      .from("combo_picks")
      .select("*")
      .eq("slate_id", newSlate.id)
      .order("kickoff", { ascending: true });

    console.log(`[COMBO_PICK_GENERATE] ✅ Slate saved to database with date ${date}`);

    return res.status(200).json({
      success: true,
      message: combo.length > 0 ? "Combo Pick slate generated successfully" : "No qualifying picks found",
      slate: newSlate,
      picks: savedPicks || [],
    });
  } catch (error: any) {
    console.error("[COMBO_PICK_GENERATE] ❌ CRITICAL ERROR:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Internal server error",
    });
  }
}

async function handleDeleteComboPickSlate(req: VercelRequest, res: VercelResponse) {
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

    console.log(`[DELETE_COMBO_PICK] Attempting to delete Combo Pick slate for ${date}...`);

    // Get the slate to check if it exists
    const { data: existingSlate } = await supabase
      .from("combo_pick_slates")
      .select("id, status")
      .eq("slate_date", date)
      .maybeSingle();

    if (!existingSlate) {
      console.log(`[DELETE_COMBO_PICK] ℹ️ No Combo Pick slate found for ${date}`);
      return res.status(200).json({
        success: true,
        message: `No Combo Pick slate found for ${displayDate}`,
        deletedDate: date,
        displayDate,
      });
    }

    // A settled pick can't be deleted (it would leave records out of step): change its result on Picks instead
    if (existingSlate.status !== "pending") {
      return res.status(400).json({
        success: false,
        error: "Today's Combo Pick is already settled, so it can't be deleted. Change its result on Picks instead.",
      });
    }

    // Delete picks first (foreign key constraint)
    const { error: deletePicksError } = await supabase
      .from("combo_picks")
      .delete()
      .eq("slate_id", existingSlate.id);

    if (deletePicksError) throw deletePicksError;

    // Delete slate
    const { error: deleteSlateError } = await supabase
      .from("combo_pick_slates")
      .delete()
      .eq("slate_date", date);

    if (deleteSlateError) throw deleteSlateError;

    const deletedAt = new Date().toLocaleString('en-US', { timeZone: 'Africa/Lagos' });

    console.log(`[DELETE_COMBO_PICK] ✅ Deleted Combo Pick slate for ${date} at ${deletedAt}`);

    return res.status(200).json({
      success: true,
      message: `Combo Pick slate for ${displayDate} deleted successfully`,
      deletedDate: date,
      displayDate,
      deletedAt,
    });
  } catch (error: any) {
    console.error("[DELETE_COMBO_PICK] ❌ ERROR:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Failed to delete Combo Pick slate",
    });
  }
}
