/**
 * Simple REST API endpoint for settling picks
 * This bypasses TanStack Start server functions completely
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient as createStaffClient } from "@supabase/supabase-js";

/*
 * Whether a request comes from a Super admin who finished 2-step (the staff accounts shared with
 * HQ). The page sends the staff session as a bearer token. Kept here rather than imported, as a
 * shared import at the top of these routes crashes them on Vercel.
 */
async function isSuperAdmin(authorization: string | undefined): Promise<boolean> {
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !url || !key) return false;
  try {
    const admin = createStaffClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await admin.auth.getClaims(token);
    const claims = data?.claims;
    if (!claims?.sub || claims.aal !== "aal2") return false;
    const { data: row } = await admin
      .from("staff")
      .select("status, admin_role")
      .eq("user_id", claims.sub)
      .maybeSingle();
    return row?.admin_role === "super_admin" && (row.status === "active" || row.status === "invited");
  } catch {
    return false;
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Only allow POST
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!(await isSuperAdmin(req.headers.authorization))) {
    return res.status(401).json({ error: "This isn't available on your account." });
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
          // Get current bankroll (needed for both modes)
          const currentBankroll = Number(tracker.current_bankroll);
          
          // Check if this is Turtle mode
          const isTurtleMode = tracker.mode === "turtle";

          if (isTurtleMode) {
            // ============================================================
            // TURTLE MODE: Flat 5% stake system
            // ============================================================
            console.log(`[EDIDANGLE] 🐢 Processing Turtle tracker: ${tracker.name}`);

            let stake: number;

            if (tracker.compounding_enabled) {
              // With compounding: Use turtle_base_stake (locked rate until next win)
              if (tracker.turtle_base_stake && tracker.turtle_base_stake > 0) {
                stake = Math.round(tracker.turtle_base_stake);
              } else {
                // Fallback: calculate from current bankroll
                stake = Math.round(currentBankroll * 0.05);
              }
            } else {
              // Without compounding: Always use 5% of STARTING bankroll
              stake = Math.round(Number(tracker.starting_bankroll) * 0.05);
            }

            // Safety check: Deactivate tracker if stake exceeds bankroll
            if (stake > currentBankroll) {
              console.error(`[EDIDANGLE] 🚨 ${tracker.name}: Stake ₦${stake} exceeds bankroll ₦${currentBankroll} - DEACTIVATING TRACKER`);
              
              await adminSupabase
                .from("edidangle_trackers")
                .update({ is_active: false })
                .eq("id", tracker.id);
              
              console.log(`[EDIDANGLE] ❌ Tracker ${tracker.name} deactivated - user needs to restart with fresh bankroll`);
              continue; // Skip this bet
            }

            // Calculate profit
            let betProfit = 0;
            if (status === "won") {
              betProfit = stake * (pickOdds - 1);
            } else if (status === "lost") {
              betProfit = -stake;
            } else if (status === "void" || status === "push") {
              betProfit = 0;
            }

            const bankrollBefore = currentBankroll;
            const bankrollAfter = currentBankroll + betProfit;

            // Insert bet record
            await adminSupabase.from("edidangle_bets").insert({
              tracker_id: tracker.id,
              pick_id: pickId,
              level: 1, 
              stake: stake,
              result: status,
              profit: betProfit,
              bankroll_before: bankrollBefore,
              bankroll_after: bankrollAfter,
              settled_at: new Date().toISOString(),
            });

            // Update turtle_base_stake if compounding is ON and we WON
            let newTurtleBaseStake = tracker.turtle_base_stake;
            if (tracker.compounding_enabled && status === "won") {
              // Recalculate from new bankroll after win
              newTurtleBaseStake = bankrollAfter * 0.05;
              console.log(`[EDIDANGLE] 🐢 Compounding: Base stake ₦${tracker.turtle_base_stake?.toFixed(2)} → ₦${newTurtleBaseStake.toFixed(2)}`);
            }
            // Note: On loss with compounding, turtle_base_stake STAYS the same (key feature!)

            // Update tracker
            const wins = status === "won" ? tracker.wins + 1 : tracker.wins;
            const losses = status === "lost" ? tracker.losses + 1 : tracker.losses;
            const voids = (status === "void" || status === "push") ? tracker.voids + 1 : tracker.voids;
            const totalProfit = Number(tracker.total_profit) + betProfit;

            await adminSupabase
              .from("edidangle_trackers")
              .update({
                current_bankroll: bankrollAfter,
                turtle_base_stake: newTurtleBaseStake,
                current_level: 1, // Always stays 1 for Turtle
                total_bets: tracker.total_bets + 1,
                wins,
                losses,
                voids,
                total_profit: totalProfit,
              })
              .eq("id", tracker.id);

            console.log(`[EDIDANGLE] 🐢 Turtle ${tracker.name}: ₦${stake} @ ${pickOdds.toFixed(2)} → ${status} → Profit: ₦${betProfit.toFixed(2)}`);
          } else {
            // ============================================================
            // NORMAL MODE: Traditional level progression system
            // ============================================================
            console.log(`[EDIDANGLE] 🔥 Processing Normal tracker: ${tracker.name}`);

            // Dynamic multipliers based on tracker mode and max_level
            const LEVEL_MULTIPLIERS = {
              normal: {
                6: [1, 3, 7, 15, 31, 63],
                7: [1, 3, 7, 15, 31, 63, 127],
                8: [1, 3, 7, 15, 31, 63, 127, 255],
              },
            };
            
            const trackerMaxLevel = tracker.max_level || 6;
            const currentLevel = Number(tracker.current_level);
            const baseStake = Number(tracker.base_stake);
            
            // Get correct multipliers for this tracker
            const multipliers = LEVEL_MULTIPLIERS.normal[trackerMaxLevel as 6 | 7 | 8];
            
            if (!multipliers) {
              console.error(`[EDIDANGLE] Invalid config: mode=normal, maxLevel=${trackerMaxLevel}`);
              continue;
            }
            
            // Calculate stake for current level
            const stake = Math.round(baseStake * multipliers[currentLevel - 1]);
            
            // Safety check: Deactivate tracker if stake exceeds bankroll
            if (stake > currentBankroll) {
              console.error(`[EDIDANGLE] 🚨 ${tracker.name}: Stake ₦${stake} exceeds bankroll ₦${currentBankroll} - DEACTIVATING TRACKER`);
              
              await adminSupabase
                .from("edidangle_trackers")
                .update({ is_active: false })
                .eq("id", tracker.id);
              
              console.log(`[EDIDANGLE] ❌ Tracker ${tracker.name} deactivated - user needs to restart with fresh bankroll`);
              continue; // Skip this bet
            }
            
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
              nextLevel = Math.min(currentLevel + 1, trackerMaxLevel);
            } else if (status === "void" || status === "push") {
              nextLevel = currentLevel; // Stay at same level
            }

            let newBaseStake = baseStake;
            let didCompound = false;

            if (tracker.compounding_enabled && status === "won") {
              // Calculate multiplier sum for this tracker
              const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
              const theoreticalBase = Math.floor(bankrollAfter / multiplierSum);
              
              // Only increase base, never decrease
              if (theoreticalBase > baseStake) {
                newBaseStake = theoreticalBase;
                didCompound = true;
                console.log(`[EDIDANGLE] 🔄 Compounding at L${currentLevel}: ${tracker.name} base stake ₦${baseStake} → ₦${newBaseStake}`);
              }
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
                base_stake: newBaseStake,
                total_bets: tracker.total_bets + 1,
                wins,
                losses,
                voids,
                total_profit: totalProfit,
              })
              .eq("id", tracker.id);

            console.log(`[EDIDANGLE] 🔥 Normal ${tracker.name}: L${currentLevel} ₦${stake} @ ${pickOdds.toFixed(2)} → ${status} → L${nextLevel}${didCompound ? ` (Compounded to ₦${newBaseStake})` : ''}`);
          }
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
