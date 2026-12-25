/**
 * Edidangle Strategy Functionss
 * Progressive doubling stake system for 2-odds daily picks
 */

import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type EdidangleTracker = {
  id: string;
  name: string;
  starting_bankroll: number;
  current_bankroll: number;
  base_stake: number;
  current_level: number;
  max_level: number;
  mode?: string;
  total_bets: number;
  wins: number;
  losses: number;
  voids: number;
  total_profit: number;
  total_deposits: number;
  total_withdrawals: number;
  compounding_enabled: boolean;
  compounding_enabled_at: string | null;
  is_active: boolean;
  created_at: string;
};

export type EdidangleBet = {
  id: string;
  tracker_id: string;
  pick_id: string;
  level: number;
  stake: number;
  result: string;
  profit: number | null;
  bankroll_before: number;
  bankroll_after: number | null;
  created_at: string;
  settled_at: string | null;
};

export type EdidangleTransaction = {
  id: string;
  tracker_id: string;
  type: "deposit" | "withdrawal" | "rebase";
  amount: number;
  bankroll_before: number;
  bankroll_after: number;
  base_stake_before: number | null;
  base_stake_after: number | null;
  note: string | null;
  created_at: string;
};

const LEVEL_MULTIPLIERS = {
  normal: {
    6: [1, 3, 7, 15, 31, 63],
    7: [1, 3, 7, 15, 31, 63, 127],
    8: [1, 3, 7, 15, 31, 63, 127, 255],
  },
  turtle: {
    8: [1, 1.5, 2.5, 4, 6, 9, 13, 18],
    9: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25],
    10: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25, 35],
  },
};

/**
 * Calculate stake for a specific level
 */
export function calculateLevelStake(
  baseStake: number, 
  level: number, 
  mode: "normal" | "turtle" = "normal", 
  maxLevel: number = 6
): number {
  const multipliers = mode === "normal" 
    ? LEVEL_MULTIPLIERS.normal[maxLevel as 6 | 7 | 8]
    : LEVEL_MULTIPLIERS.turtle[maxLevel as 8 | 9 | 10];
  
  if (!multipliers) {
    throw new Error(`Invalid maxLevel ${maxLevel} for ${mode} mode`);
  }
  
  if (level < 1 || level > maxLevel) {
    throw new Error(`Level must be between 1 and ${maxLevel}`);
  }
  
  return Math.round(baseStake * multipliers[level - 1]!);
}

/**
 * Get all Edidangle trackers
 */
export const getEdidangleTrackers = createServerFn({ method: "GET" }).handler(async () => {
  const { data, error } = await supabaseAdmin
    .from("edidangle_trackers")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[GET_EDIDANGLE_TRACKERS] Error:", error);
    throw new Error("Failed to fetch trackers");
  }

  return (data ?? []) as EdidangleTracker[];
});

/**
 * Get a single tracker with bet history
 */
export const getEdidangleTracker = createServerFn({ method: "GET" })
  .validator((data: { trackerId: string }) => data)
  .handler(async ({ data }) => {
    const { data: tracker, error: trackerError } = await supabaseAdmin
      .from("edidangle_trackers")
      .select("*")
      .eq("id", data.trackerId)
      .single();

    if (trackerError) {
      console.error("[GET_EDIDANGLE_TRACKER] Error:", trackerError);
      throw new Error("Tracker not found");
    }

    const { data: bets, error: betsError } = await supabaseAdmin
      .from("edidangle_bets")
      .select(`
        *,
        daily_picks (
          pick_date,
          home_team,
          away_team,
          sport_title,
          selection,
          line,
          odds
        )
      `)
      .eq("tracker_id", data.trackerId)
      .order("created_at", { ascending: false });

    if (betsError) {
      console.error("[GET_EDIDANGLE_TRACKER] Error fetching bets:", betsError);
    }

    return {
      tracker: tracker as EdidangleTracker,
      bets: (bets ?? []) as any[],
    };
  });

/**
 * Apply Edidangle bet when a 2-odds pick is settled
 * Called automatically after pick settlement
 */
export const applyEdidangleBet = createServerFn({ method: "POST" })
  .validator((data: { pickId: string; pickStatus: string; pickOdds: number }) => data)
  .handler(async ({ data }) => {
    // Signed-in staff only (Super admin or Admin, with 2-step)
    const { requireTwoStep, verifyAdminStaff } = await import("./admin-staff.server");
    requireTwoStep(await verifyAdminStaff(getRequest().headers.get("authorization")));

    const { pickId, pickStatus, pickOdds } = data;

    console.log(`[APPLY_EDIDANGLE] Processing pick ${pickId} with status ${pickStatus}`);

    // Get all active trackers
    const { data: trackers } = await supabaseAdmin
      .from("edidangle_trackers")
      .select("*")
      .eq("is_active", true);

    if (!trackers || trackers.length === 0) {
      console.log("[APPLY_EDIDANGLE] No active trackers found");
      return { applied: 0 };
    }

    let applied = 0;

    for (const tracker of trackers as EdidangleTracker[]) {
      const trackerMode = (tracker.mode || "normal") as "normal" | "turtle";
      const trackerMaxLevel = tracker.max_level || (trackerMode === "turtle" ? 8 : 6);
      
      const currentStake = calculateLevelStake(
        tracker.base_stake, 
        tracker.current_level, 
        trackerMode, 
        trackerMaxLevel
      );
      
      let profit = 0;
      let newBankroll = tracker.current_bankroll;
      let newLevel = tracker.current_level;
      let result = pickStatus;

      if (pickStatus === "won") {
        // Win: Get profit and reset to level 1
        profit = currentStake * (pickOdds - 1);
        newBankroll = tracker.current_bankroll + profit;
        newLevel = 1;
      } else if (pickStatus === "lost") {
        // Loss: Lose stake and move to next level
        profit = -currentStake;
        newBankroll = tracker.current_bankroll - currentStake;
        newLevel = Math.min(tracker.current_level + 1, trackerMaxLevel);
      } else if (pickStatus === "push" || pickStatus === "void") {
        // Void: Money returned, stay at same level
        profit = 0;
        result = "void";
        // newLevel stays the same
      }

      // Record the bet
      await supabaseAdmin.from("edidangle_bets").insert({
        tracker_id: tracker.id,
        pick_id: pickId,
        level: tracker.current_level,
        stake: currentStake,
        result,
        profit,
        bankroll_before: tracker.current_bankroll,
        bankroll_after: newBankroll,
        settled_at: new Date().toISOString(),
      });

      // Calculate new base stake if compounding is enabled and we won at ANY level
      let newBaseStake = tracker.base_stake;
      let didCompound = false;

      if (pickStatus === "won" && tracker.compounding_enabled) {
        // Get multipliers for this tracker
        const multipliers = trackerMode === "normal"
          ? LEVEL_MULTIPLIERS.normal[trackerMaxLevel as 6 | 7 | 8]
          : LEVEL_MULTIPLIERS.turtle[trackerMaxLevel as 8 | 9 | 10];

        if (multipliers) {
          const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
          const theoreticalBase = Math.floor(newBankroll / multiplierSum);
          
          // Only increase base, never decrease
          if (theoreticalBase > tracker.base_stake) {
            newBaseStake = theoreticalBase;
            didCompound = true;
            console.log(`[APPLY_EDIDANGLE] 🔄 Compounding at Level ${tracker.current_level}: ${tracker.name} base stake ₦${tracker.base_stake} → ₦${newBaseStake}`);
          }
        }
      }

      // Update tracker
      const updates: any = {
        current_bankroll: newBankroll,
        current_level: newLevel,
        total_bets: tracker.total_bets + 1,
        total_profit: tracker.total_profit + profit,
      };

      if (didCompound) {
        updates.base_stake = newBaseStake;
      }

      if (pickStatus === "won") {
        updates.wins = tracker.wins + 1;
      } else if (pickStatus === "lost") {
        updates.losses = tracker.losses + 1;
      } else {
        updates.voids = tracker.voids + 1;
      }

      await supabaseAdmin
        .from("edidangle_trackers")
        .update(updates)
        .eq("id", tracker.id);

      console.log(`[APPLY_EDIDANGLE] Applied to tracker ${tracker.name}: Level ${tracker.current_level} → ${newLevel}, Profit: ₦${profit}${didCompound ? ` (Compounded to ₦${newBaseStake})` : ''}`);
      applied++;
    }

    return { applied };
  });
