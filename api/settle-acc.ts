/**
 * API Route: Settle ACC Slate
 * Updates ACC slate and individual pick statuses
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
    const { slateId, slateStatus, pickResults } = req.body;

    console.log("[SETTLE_ACC_API] Received:", { slateId, slateStatus, pickResults });

    if (!slateId || !slateStatus || !pickResults) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    // 1. Get the slate details
    const { data: slate, error: slateError } = await supabase
      .from("acc_slates")
      .select("*")
      .eq("id", slateId)
      .single();

    if (slateError || !slate) {
      console.error("[SETTLE_ACC_API] Slate not found:", slateError);
      return res.status(404).json({ error: "Slate not found" });
    }

    // 2. Get all picks for this slate
    const { data: picks } = await supabase
      .from("acc_picks")
      .select("*")
      .eq("slate_id", slateId);

    if (!picks || picks.length === 0) {
      console.error("[SETTLE_ACC_API] No picks found");
      return res.status(404).json({ error: "No picks found for this slate" });
    }

    // 3. Calculate profit with fixed ₦100 stake
    const FIXED_STAKE = 100;
    let profit = 0;
    const totalOdds = Number(slate.total_odds);

    if (slateStatus === "won") {
      profit = FIXED_STAKE * (totalOdds - 1); // Net profit
    } else if (slateStatus === "lost") {
      profit = -FIXED_STAKE; // Lost the stake
    }

    // 4. Update individual pick statuses
    for (const pickResult of pickResults) {
      await supabase
        .from("acc_picks")
        .update({ status: pickResult.status })
        .eq("id", pickResult.pickId);
    }

    // 5. Update slate with final status and profit
    await supabase
      .from("acc_slates")
      .update({
        status: slateStatus,
        profit: Math.round(profit * 100) / 100,
      })
      .eq("id", slateId);

    // 6. Apply rollover bet (if Pick 1 exists and is settled)
    const pick1 = picks[0]; // First pick in the ACC slate
    if (pick1) {
      try {
        const { applyRolloverBet } = await import("../src/lib/rollover.functions");
        
        // Get Pick 1 status from pickResults
        const pick1Result = pickResults.find((pr: any) => pr.pickId === pick1.id);
        if (pick1Result && pick1Result.status) {
          console.log("[SETTLE_ACC_API] Applying rollover for Pick 1:", pick1Result.status);
          
          await applyRolloverBet(
            pick1.id,
            pick1Result.status as "won" | "lost" | "void",
            Number(pick1.odds),
            {
              slateDate: slate.slate_date,
              homeTeam: pick1.home_team,
              awayTeam: pick1.away_team,
              league: pick1.league,
              market: pick1.market,
              selection: pick1.selection,
              confidence: pick1.confidence,
            }
          );
          
          console.log("[SETTLE_ACC_API] ✅ Rollover applied successfully");
        }
      } catch (rolloverError: any) {
        console.error("[SETTLE_ACC_API] Rollover error (non-fatal):", rolloverError);
        // Don't fail the whole settlement if rollover fails
      }
    }

    console.log("[SETTLE_ACC_API] ✅ Success:", { slateStatus, profit });

    return res.status(200).json({
      success: true,
      profit: Math.round(profit * 100) / 100,
      status: slateStatus,
    });
  } catch (error: any) {
    console.error("[SETTLE_ACC_API] Error:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Settlement failed",
    });
  }
}
