import type { VercelRequest, VercelResponse } from "@vercel/node";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { createClient } = await import("@supabase/supabase-js");
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: "Missing environment variables" });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  const { action, name, startingBalance, targetAmount, trackerId, pickId } = req.body;

  if (action === "create") {
    // CREATE ROLLOVER TRACKER
    const MIN_BALANCE = 1000;

    if (!name || !startingBalance || !targetAmount) {
      return res.status(400).json({ error: "Missing required fields: name, startingBalance, or targetAmount" });
    }

    const balance = Number(startingBalance);
    const target = Number(targetAmount);

    if (balance < MIN_BALANCE) {
      return res.status(400).json({
        error: `Minimum starting balance is ₦${MIN_BALANCE.toLocaleString()}`,
      });
    }

    if (target <= balance) {
      return res.status(400).json({
        error: "Target amount must be greater than starting balance",
      });
    }

    try {
      // Calculate estimated days and avg odds
      const { data: picks } = await supabase
        .from("acc_picks")
        .select("slate_id, odds, created_at")
        .in("status", ["won", "lost"])
        .order("created_at", { ascending: true });

      let avgOdds = 1.15; // Default
      if (picks && picks.length > 0) {
        const slateMap = new Map<string, number>();
        for (const pick of picks) {
          if (!slateMap.has(pick.slate_id)) {
            slateMap.set(pick.slate_id, Number(pick.odds));
          }
        }
        const pick1Odds = Array.from(slateMap.values());
        avgOdds = pick1Odds.reduce((sum, odds) => sum + odds, 0) / pick1Odds.length;
      }

      // Calculate estimated days
      let tempBalance = balance;
      let days = 0;
      while (tempBalance < target && days < 365) {
        tempBalance = tempBalance * avgOdds;
        days++;
      }

      const { data: tracker, error } = await supabase
        .from("rollover_trackers")
        .insert({
          name,
          starting_balance: balance,
          current_balance: balance,
          target_amount: target,
          estimated_days: days,
          estimated_avg_odds: avgOdds,
          is_active: true,
          is_busted: false,
        })
        .select()
        .single();

      if (error) throw error;

      console.log(`[ROLLOVER] ✅ Created tracker: ${name} (₦${balance} → ₦${target})`);

      return res.status(200).json({
        success: true,
        tracker,
      });
    } catch (error: any) {
      console.error("[ROLLOVER] Create error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to create tracker",
      });
    }
  } else if (action === "delete") {
    // DELETE ROLLOVER TRACKER
    if (!trackerId) {
      return res.status(400).json({ error: "Missing trackerId" });
    }

    try {
      const { error } = await supabase
        .from("rollover_trackers")
        .delete()
        .eq("id", trackerId);

      if (error) throw error;

      console.log(`[ROLLOVER] ✅ Deleted tracker: ${trackerId}`);

      return res.status(200).json({ success: true });
    } catch (error: any) {
      console.error("[ROLLOVER] Delete error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to delete tracker",
      });
    }
  } else if (action === "update-pick") {
    // UPDATE SELECTED PICK FOR ROLLOVER TRACKER
    if (!trackerId) {
      return res.status(400).json({ error: "Missing trackerId" });
    }

    try {
      // Verify tracker exists and is active
      const { data: tracker, error: trackerError } = await supabase
        .from("rollover_trackers")
        .select("*")
        .eq("id", trackerId)
        .single();

      if (trackerError || !tracker) {
        console.error("[ROLLOVER] Tracker not found:", trackerError);
        return res.status(404).json({ error: "Tracker not found" });
      }

      if (tracker.is_busted) {
        return res.status(400).json({ error: "Cannot update busted tracker" });
      }

      // If pickId is provided, verify it exists and is pending (check all pick tables)
      if (pickId) {
        // Try to find pick in any of the three tables
        let pick = null;
        let pickError = null;
        
        // Check daily_picks first
        const dailyResult = await supabase
          .from("daily_picks")
          .select("*")
          .eq("id", pickId)
          .single();
        
        if (dailyResult.data) {
          pick = dailyResult.data;
        } else {
          // Check acc_picks
          const accResult = await supabase
            .from("acc_picks")
            .select("*")
            .eq("id", pickId)
            .single();
          
          if (accResult.data) {
            pick = accResult.data;
          } else {
            // Check ten_odds_picks
            const tenOddsResult = await supabase
              .from("ten_odds_picks")
              .select("*")
              .eq("id", pickId)
              .single();
            
            if (tenOddsResult.data) {
              pick = tenOddsResult.data;
            } else {
              pickError = tenOddsResult.error;
            }
          }
        }

        if (!pick) {
          console.error("[ROLLOVER] Pick not found in any table:", pickError);
          return res.status(404).json({ error: "Pick not found" });
        }

        if (pick.status !== "pending") {
          return res.status(400).json({ 
            error: "Pick must be pending (not yet settled)",
            pickStatus: pick.status 
          });
        }
      }

      // Update the tracker
      const { error: updateError } = await supabase
        .from("rollover_trackers")
        .update({ selected_pick_id: pickId })
        .eq("id", trackerId);

      if (updateError) {
        console.error("[ROLLOVER] Update error:", updateError);
        return res.status(500).json({ error: "Failed to update tracker" });
      }

      console.log(`[ROLLOVER] ✅ Updated pick selection for tracker: ${trackerId} -> ${pickId || "cleared"}`);

      return res.status(200).json({
        success: true,
        message: pickId ? "Pick selected successfully" : "Pick selection cleared",
      });
    } catch (error: any) {
      console.error("[ROLLOVER] Update pick error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to update pick selection",
      });
    }
  }

  return res.status(400).json({ error: "Invalid action" });
}

