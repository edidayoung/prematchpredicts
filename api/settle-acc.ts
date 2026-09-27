/**
 * API Route: Settle ACC Slate
 * Updates ACC slate and individual pick statuses
 * Calculates profit based on Kelly Criterion and updates bankroll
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

    // 3. Get all active Kelly trackers (same as settle-pick)
    const { data: trackers } = await supabase
      .from("kelly_trackers")
      .select("*")
      .eq("is_active", true);

    if (!trackers || trackers.length === 0) {
      console.error("[SETTLE_ACC_API] No active trackers found");
      return res.status(404).json({ error: "No active Kelly tracker found" });
    }

    // Use first active tracker for main profit calculation
    const tracker = trackers[0];

    // 4. Calculate profit based on Kelly Criterion
    let profit = 0;
    const bankroll = Number(tracker.current_bankroll);
    const kellyFraction = Number(tracker.kelly_fraction);
    const totalOdds = Number(slate.total_odds);

    // Use average confidence of all picks
    const avgConfidence = picks.reduce((sum: number, p: any) => sum + (p.confidence || 70), 0) / picks.length;
    const winProbability = avgConfidence / 100;

    // Kelly Criterion: f* = (bp - q) / b
    // where b = odds - 1, p = win prob, q = 1 - p
    const b = totalOdds - 1;
    const q = 1 - winProbability;
    const kellyPercent = Math.max(0, (b * winProbability - q) / b);
    const stake = bankroll * kellyPercent * kellyFraction;

    if (slateStatus === "won") {
      profit = stake * (totalOdds - 1); // Net profit
    } else if (slateStatus === "lost") {
      profit = -stake; // Lost the stake
    }

    // 5. Update individual pick statuses
    for (const pickResult of pickResults) {
      await supabase
        .from("acc_picks")
        .update({ status: pickResult.status })
        .eq("id", pickResult.pickId);
    }

    // 6. Update slate with final status and profit
    await supabase
      .from("acc_slates")
      .update({
        status: slateStatus,
        profit: Math.round(profit * 100) / 100,
      })
      .eq("id", slateId);

    // 7. Update ALL active Kelly trackers (same as settle-pick)
    for (const t of trackers) {
      const trackerBankroll = Number(t.current_bankroll);
      const trackerKellyFraction = Number(t.kelly_fraction);
      
      // Calculate Kelly bet for this tracker
      const trackerKellyPercent = Math.max(0, (b * winProbability - q) / b);
      const trackerStake = trackerBankroll * trackerKellyPercent * trackerKellyFraction;
      
      let trackerProfit = 0;
      if (slateStatus === "won") {
        trackerProfit = trackerStake * (totalOdds - 1);
      } else if (slateStatus === "lost") {
        trackerProfit = -trackerStake;
      }
      
      const newBankroll = trackerBankroll + trackerProfit;
      const wins = slateStatus === "won" ? t.wins + 1 : t.wins;
      const losses = slateStatus === "lost" ? t.losses + 1 : t.losses;

      await supabase
        .from("kelly_trackers")
        .update({
          current_bankroll: Math.round(newBankroll * 100) / 100,
          total_bets: t.total_bets + 1,
          wins,
          losses,
        })
        .eq("id", t.id);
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
