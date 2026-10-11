/**
 * Simple REST API endpoint for settling picks
 * This bypasses TanStack Start server functions completely
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Only allow POST
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { createClient } = await import("@supabase/supabase-js");
    
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({ error: "Missing environment variables" });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    // Get data from request body
    const { pickId, status, finalTotal } = req.body;

    console.log("[SETTLE_PICK_API] Received:", { pickId, status, finalTotal });

    if (!pickId || !status) {
      return res.status(400).json({ error: "Missing pickId or status" });
    }

    // Get the pick
    const { data: pick, error: fetchError } = await supabase
      .from("daily_picks")
      .select("*")
      .eq("id", pickId)
      .single();

    if (fetchError || !pick) {
      console.error("[SETTLE_PICK_API] Pick not found:", fetchError);
      return res.status(404).json({ error: "Pick not found" });
    }

    // Calculate profit
    let profit = 0;
    console.log("[SETTLE_PICK_API] Status received:", status, "Type:", typeof status);
    
    if (status === "won") {
      profit = Number(pick.stake) * (Number(pick.odds) - 1);
      console.log("[SETTLE_PICK_API] Won: profit =", profit);
    } else if (status === "lost") {
      profit = -Number(pick.stake);
      console.log("[SETTLE_PICK_API] Lost: profit =", profit);
    } else if (status === "push" || status === "void") {
      profit = 0;
      console.log("[SETTLE_PICK_API] Void/Push: profit = 0");
    } else {
      console.error("[SETTLE_PICK_API] UNKNOWN STATUS:", status);
    }

    // Update the pick
    const { error: updateError } = await supabase
      .from("daily_picks")
      .update({
        status,
        profit,
        final_total: finalTotal || null,
        settled_at: new Date().toISOString(),
      })
      .eq("id", pickId);

    if (updateError) {
      console.error("[SETTLE_PICK_API] Update error:", updateError);
      console.error("[SETTLE_PICK_API] Failed values:", { status, profit, finalTotal, pickId });
      return res.status(500).json({ error: "Failed to update pick", details: updateError.message });
    }

    console.log("[SETTLE_PICK_API] ✅ Success:", { pickId, status, profit });

    // Apply Rollover bets for picks that have been selected by trackers
    try {
      const { applyRolloverBetByPickId } = await import("../src/lib/rollover.functions");
      
      await applyRolloverBetByPickId(
        pickId,
        status as "won" | "lost" | "void",
        Number(pick.odds),
        {
          slateDate: pick.slate_date,
          homeTeam: pick.home_team,
          awayTeam: pick.away_team,
          league: pick.league,
          market: pick.market,
          selection: pick.selection,
          confidence: pick.confidence || 0,
        }
      );
      
      console.log("[SETTLE_PICK_API] ✅ Rollover processing complete");
    } catch (rolloverError) {
      console.error("[SETTLE_PICK_API] Rollover error (non-fatal):", rolloverError);
    }

    // Apply Edidangle bets for ALL daily picks (Today's Pick only)
    try {
      const { createClient: createAdminClient } = await import("@supabase/supabase-js");
      const adminSupabase = createAdminClient(supabaseUrl, supabaseKey);
      
      // Get all active Edidangle trackers
      const { data: edidangleTrackers } = await adminSupabase
        .from("edidangle_trackers")
        .select("*")
        .eq("is_active", true);

      if (edidangleTrackers && edidangleTrackers.length > 0) {
        console.log(`[EDIDANGLE] Applying to ${edidangleTrackers.length} trackers for pick ${pickId}`);

        const pickOdds = Number(pick.odds);

        for (const tracker of edidangleTrackers) {
          const LEVEL_MULTIPLIERS = [1, 3, 7, 15, 31, 63];
          const currentLevel = Number(tracker.current_level);
          const baseStake = Number(tracker.base_stake);
          const currentBankroll = Number(tracker.current_bankroll);
          
          // Calculate stake for current level
          const stake = Math.round(baseStake * LEVEL_MULTIPLIERS[currentLevel - 1]);
          
          // Calculate profit/loss based on actual odds
          let betProfit = 0;
          if (status === "won") {
            betProfit = stake * (pickOdds - 1); // Actual profit from odds
          } else if (status === "lost") {
            betProfit = -stake;
          } else if (status === "void" || status === "push") {
            betProfit = 0; // Money returned
          }

          const bankrollBefore = currentBankroll;
          const bankrollAfter = currentBankroll + betProfit;

          // Insert bet record
          await adminSupabase.from("edidangle_bets").insert({
            tracker_id: tracker.id,
            pick_id: pickId,
            level: currentLevel,
            stake: stake,
            result: status,
            profit: betProfit,
            bankroll_before: bankrollBefore,
            bankroll_after: bankrollAfter,
            settled_at: new Date().toISOString(),
          });

          // Determine next level
          let nextLevel = currentLevel;
          if (status === "won") {
            nextLevel = 1; // Reset to level 1
          } else if (status === "lost") {
            nextLevel = Math.min(currentLevel + 1, 6); // Advance (max 6)
          } else if (status === "void" || status === "push") {
            nextLevel = currentLevel; // Stay at same level
          }

          // Update tracker
          const wins = status === "won" ? tracker.wins + 1 : tracker.wins;
          const losses = status === "lost" ? tracker.losses + 1 : tracker.losses;
          const voids = (status === "void" || status === "push") ? tracker.voids + 1 : tracker.voids;
          const totalProfit = Number(tracker.total_profit) + betProfit;

          await adminSupabase
            .from("edidangle_trackers")
            .update({
              current_bankroll: bankrollAfter,
              current_level: nextLevel,
              total_bets: tracker.total_bets + 1,
              wins,
              losses,
              voids,
              total_profit: totalProfit,
            })
            .eq("id", tracker.id);

          console.log(`[EDIDANGLE] ✅ Tracker ${tracker.name}: L${currentLevel} ₦${stake} @ ${pickOdds.toFixed(2)} → ${status} → L${nextLevel}`);
        }
      }
    } catch (edidangleError) {
      console.error("[SETTLE_PICK_API] Edidangle error (non-fatal):", edidangleError);
    }

    return res.status(200).json({
      success: true,
      profit,
      message: "Pick settled successfully",
    });
  } catch (error: any) {
    console.error("[SETTLE_PICK_API] Error:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Internal server error",
    });
  }
}
