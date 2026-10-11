// Rollover betting system - compound wins on ACC Pick 1
import { createServerFn } from "@tanstack/react-start";

export type RolloverTracker = {
  id: string;
  name: string;
  starting_balance: number;
  current_balance: number;
  target_amount: number;
  estimated_days: number | null;
  estimated_avg_odds: number | null;
  total_bets: number;
  wins: number;
  losses: number;
  voids: number;
  is_active: boolean;
  is_busted: boolean;
  target_reached_at: string | null;
  busted_at: string | null;
  selected_pick_id: string | null;
  created_at: string;
};

export type RolloverBet = {
  id: string;
  tracker_id: string;
  acc_pick_id: string;
  slate_date: string;
  stake: number;
  odds: number;
  result: "won" | "lost" | "void" | "pending";
  profit: number | null;
  balance_before: number;
  balance_after: number | null;
  home_team: string;
  away_team: string;
  league: string;
  market: string;
  selection: string;
  confidence: number;
  created_at: string;
  settled_at: string | null;
};

/**
 * Get all rollover trackers (active and busted)
 */
export const getRolloverTrackers = createServerFn({ method: "GET" }).handler(
  async (): Promise<RolloverTracker[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data, error } = await supabaseAdmin
      .from("rollover_trackers")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[GET_ROLLOVER_TRACKERS] Error:", error);
      throw new Error(`Failed to fetch rollover trackers: ${error.message}`);
    }

    return data || [];
  }
);

/**
 * Get single rollover tracker with all its bets
 */
export const getRolloverTracker = createServerFn({ method: "GET" })
  .validator((data: { trackerId: string }) => data)
  .handler(
    async ({ data }): Promise<{ tracker: RolloverTracker; bets: RolloverBet[] }> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { data: tracker, error: trackerError } = await supabaseAdmin
        .from("rollover_trackers")
        .select("*")
        .eq("id", data.trackerId)
        .single();

      if (trackerError) {
        console.error("[GET_ROLLOVER_TRACKER] Error:", trackerError);
        throw new Error(`Failed to fetch tracker: ${trackerError.message}`);
      }

      const { data: bets, error: betsError } = await supabaseAdmin
        .from("rollover_bets")
        .select("*")
        .eq("tracker_id", data.trackerId)
        .order("created_at", { ascending: false });

      if (betsError) {
        console.error("[GET_ROLLOVER_BETS] Error:", betsError);
        throw new Error(`Failed to fetch bets: ${betsError.message}`);
      }

      return { tracker, bets: bets || [] };
    }
  );

/**
 * Calculate estimated days to reach goal
 */
export function calculateEstimatedDays(
  startingBalance: number,
  targetAmount: number,
  avgOdds: number
): number {
  if (startingBalance >= targetAmount) return 0;
  if (avgOdds <= 1) return 999;

  let balance = startingBalance;
  let days = 0;

  while (balance < targetAmount && days < 365) {
    balance = balance * avgOdds;
    days++;
  }

  return days;
}

/**
 * Get average ACC Pick 1 odds from historical data
 */
export async function getAvgAccPick1Odds(): Promise<number> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: picks } = await supabaseAdmin
    .from("acc_picks")
    .select("odds")
    .in("status", ["won", "lost"])
    .order("created_at", { ascending: true });

  if (!picks || picks.length === 0) {
    return 1.15; // Default fallback
  }

  // Group by slate_id to get Pick 1 only (first pick of each slate)
  const { data: slates } = await supabaseAdmin
    .from("acc_picks")
    .select("slate_id, odds, created_at")
    .in("status", ["won", "lost"])
    .order("created_at", { ascending: true });

  if (!slates || slates.length === 0) {
    return 1.15;
  }

  // Get first pick of each slate (Pick 1)
  const slateMap = new Map<string, number>();
  for (const pick of slates) {
    if (!slateMap.has(pick.slate_id)) {
      slateMap.set(pick.slate_id, Number(pick.odds));
    }
  }

  const pick1Odds = Array.from(slateMap.values());
  const avgOdds = pick1Odds.reduce((sum, odds) => sum + odds, 0) / pick1Odds.length;

  console.log(`[AVG_PICK1_ODDS] Calculated from ${pick1Odds.length} picks: ${avgOdds.toFixed(3)}`);
  return avgOdds;
}

/**
 * Create a new rollover tracker (called from API route)
 */
export async function createRolloverTracker(
  name: string,
  startingBalance: number,
  targetAmount: number
): Promise<RolloverTracker> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const estimatedAvgOdds = await getAvgAccPick1Odds();
  const estimatedDays = calculateEstimatedDays(startingBalance, targetAmount, estimatedAvgOdds);
  console.log(`[CREATE_ROLLOVER_TRACKER] Goal: ₦${startingBalance} → ₦${targetAmount} in ~${estimatedDays} days @ ${estimatedAvgOdds.toFixed(2)} avg odds`);

  const { data, error } = await supabaseAdmin
    .from("rollover_trackers")
    .insert({
      name,
      starting_balance: startingBalance,
      current_balance: startingBalance,
      is_active: true,
      is_busted: false,
      target_amount: targetAmount,
      estimated_days: estimatedDays,
      estimated_avg_odds: estimatedAvgOdds,
    })
    .select()
    .single();

  if (error) {
    console.error("[CREATE_ROLLOVER_TRACKER] Error:", error);
    throw new Error(`Failed to create tracker: ${error.message}`);
  }

  console.log(`[CREATE_ROLLOVER_TRACKER] Created: ${name} with ₦${startingBalance}`);
  return data;
}

/**
 * Apply rollover bet when a daily pick is settled (called from settle-pick API)
 * This checks if any active rollover trackers have selected this specific pick
 */
export async function applyRolloverBetByPickId(
  pickId: string,
  status: "won" | "lost" | "void",
  odds: number,
  pickData: {
    slateDate: string;
    homeTeam: string;
    awayTeam: string;
    league: string;
    market: string;
    selection: string;
    confidence: number;
  }
): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  console.log(`[APPLY_ROLLOVER_BY_PICK] Processing pick settlement: ${pickId} - ${status} @ ${odds}`);

  // Get all active trackers that have selected THIS specific pick
  const { data: trackers, error: trackersError } = await supabaseAdmin
    .from("rollover_trackers")
    .select("*")
    .eq("is_active", true)
    .eq("is_busted", false)
    .eq("selected_pick_id", pickId);

  if (trackersError) {
    console.error("[APPLY_ROLLOVER_BY_PICK] Error fetching trackers:", trackersError);
    throw new Error(`Failed to fetch trackers: ${trackersError.message}`);
  }

  if (!trackers || trackers.length === 0) {
    console.log("[APPLY_ROLLOVER_BY_PICK] No active trackers following this pick");
    return;
  }

  console.log(`[APPLY_ROLLOVER_BY_PICK] Found ${trackers.length} tracker(s) following pick ${pickId}`);

  // Apply to each tracker
  for (const tracker of trackers) {
    const stake = tracker.current_balance;
    const balanceBefore = tracker.current_balance;
    let balanceAfter: number;
    let profit: number;
    let newWins = tracker.wins;
    let newLosses = tracker.losses;
    let newVoids = tracker.voids;
    let isBusted = false;
    let goalReached = false;

    if (status === "won") {
      profit = stake * (odds - 1);
      balanceAfter = stake * odds;
      newWins += 1;
      console.log(`[ROLLOVER_WIN] ${tracker.name}: ₦${balanceBefore.toFixed(2)} × ${odds} = ₦${balanceAfter.toFixed(2)}`);
      
      // Check if goal reached
      if (tracker.target_amount && balanceAfter >= tracker.target_amount && !tracker.target_reached_at) {
        console.log(`[ROLLOVER_GOAL] 🎉 ${tracker.name} reached goal! ₦${balanceAfter.toFixed(2)} >= ₦${tracker.target_amount}`);
        goalReached = true;
      }
    } else if (status === "lost") {
      profit = -stake;
      balanceAfter = 0;
      newLosses += 1;
      isBusted = true;
      console.log(`[ROLLOVER_LOSS] ${tracker.name}: BUSTED - Lost ₦${stake.toFixed(2)}`);
    } else {
      profit = 0;
      balanceAfter = balanceBefore;
      newVoids += 1;
      console.log(`[ROLLOVER_VOID] ${tracker.name}: Balance unchanged at ₦${balanceBefore.toFixed(2)}`);
    }

    // Insert rollover bet record (now using daily_picks instead of acc_pick_id)
    const { error: betError } = await supabaseAdmin.from("rollover_bets").insert({
      tracker_id: tracker.id,
      acc_pick_id: pickId, // Reusing this column for the daily pick ID
      slate_date: pickData.slateDate,
      stake,
      odds,
      result: status,
      profit,
      balance_before: balanceBefore,
      balance_after: balanceAfter,
      home_team: pickData.homeTeam,
      away_team: pickData.awayTeam,
      league: pickData.league,
      market: pickData.market,
      selection: pickData.selection,
      confidence: pickData.confidence,
      settled_at: new Date().toISOString(),
    });

    if (betError) {
      console.error(`[APPLY_ROLLOVER_BY_PICK] Error inserting bet for ${tracker.name}:`, betError);
      continue;
    }

    // Update tracker
    const updateData: any = {
      current_balance: balanceAfter,
      total_bets: tracker.total_bets + 1,
      wins: newWins,
      losses: newLosses,
      voids: newVoids,
      selected_pick_id: null, // Clear the selected pick after it's settled
    };

    if (isBusted) {
      updateData.is_busted = true;
      updateData.is_active = false;
      updateData.busted_at = new Date().toISOString();
    }

    if (goalReached) {
      updateData.target_reached_at = new Date().toISOString();
    }

    const { error: updateError } = await supabaseAdmin
      .from("rollover_trackers")
      .update(updateData)
      .eq("id", tracker.id);

    if (updateError) {
      console.error(`[APPLY_ROLLOVER_BY_PICK] Error updating tracker ${tracker.name}:`, updateError);
    } else {
      console.log(`[APPLY_ROLLOVER_BY_PICK] ✅ Updated tracker ${tracker.name}`);
    }
  }

  console.log("[APPLY_ROLLOVER_BY_PICK] ✅ Applied to all matching trackers");
}

/**
 * Update selected pick for a rollover tracker
 */
export const updateRolloverPickSelection = createServerFn({ method: "POST" })
  .validator((data: { trackerId: string; pickId: string | null }) => data)
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    console.log(`[UPDATE_ROLLOVER_PICK] Tracker ${data.trackerId} -> Pick ${data.pickId}`);

    const { error } = await supabaseAdmin
      .from("rollover_trackers")
      .update({ selected_pick_id: data.pickId })
      .eq("id", data.trackerId);

    if (error) {
      console.error("[UPDATE_ROLLOVER_PICK] Error:", error);
      throw new Error(`Failed to update pick selection: ${error.message}`);
    }

    console.log("[UPDATE_ROLLOVER_PICK] ✅ Updated successfully");
    return { success: true };
  });

/**
 * Apply rollover bet to all active trackers (called from settle-acc API)
 * DEPRECATED: Use applyRolloverBetByPickId instead
 */
export async function applyRolloverBet(
  accPickId: string,
  status: "won" | "lost" | "void",
  odds: number,
  pickData: {
    slateDate: string;
    homeTeam: string;
    awayTeam: string;
    league: string;
    market: string;
    selection: string;
    confidence: number;
  }
): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  console.log(`[APPLY_ROLLOVER_BET] Processing ACC Pick 1 settlement: ${status} @ ${odds}`);

  // Get all active trackers
  const { data: trackers, error: trackersError } = await supabaseAdmin
    .from("rollover_trackers")
    .select("*")
    .eq("is_active", true)
    .eq("is_busted", false);

  if (trackersError) {
    console.error("[APPLY_ROLLOVER_BET] Error fetching trackers:", trackersError);
    throw new Error(`Failed to fetch trackers: ${trackersError.message}`);
  }

  if (!trackers || trackers.length === 0) {
    console.log("[APPLY_ROLLOVER_BET] No active trackers found");
    return;
  }

  console.log(`[APPLY_ROLLOVER_BET] Applying to ${trackers.length} active tracker(s)`);

  // Apply to each tracker
  for (const tracker of trackers) {
    const stake = tracker.current_balance;
    const balanceBefore = tracker.current_balance;
    let balanceAfter: number;
    let profit: number;
    let newWins = tracker.wins;
    let newLosses = tracker.losses;
    let newVoids = tracker.voids;
    let isBusted = false;
    let goalReached = false;

    if (status === "won") {
      profit = stake * (odds - 1);
      balanceAfter = stake * odds;
      newWins += 1;
      console.log(`[ROLLOVER_WIN] ${tracker.name}: ₦${balanceBefore} × ${odds} = ₦${balanceAfter}`);
      
      // Check if goal reached
      if (tracker.target_amount && balanceAfter >= tracker.target_amount && !tracker.target_reached_at) {
        console.log(`[ROLLOVER_GOAL] 🎉 ${tracker.name} reached goal! ₦${balanceAfter} >= ₦${tracker.target_amount}`);
        goalReached = true;
      }
    } else if (status === "lost") {
      profit = -stake;
      balanceAfter = 0;
      newLosses += 1;
      isBusted = true;
      console.log(`[ROLLOVER_LOSS] ${tracker.name}: BUSTED - Lost ₦${stake}`);
    } else {
      profit = 0;
      balanceAfter = balanceBefore;
      newVoids += 1;
      console.log(`[ROLLOVER_VOID] ${tracker.name}: Balance unchanged at ₦${balanceBefore}`);
    }

    // Insert rollover bet record
    const { error: betError } = await supabaseAdmin.from("rollover_bets").insert({
      tracker_id: tracker.id,
      acc_pick_id: accPickId,
      slate_date: pickData.slateDate,
      stake,
      odds,
      result: status,
      profit,
      balance_before: balanceBefore,
      balance_after: balanceAfter,
      home_team: pickData.homeTeam,
      away_team: pickData.awayTeam,
      league: pickData.league,
      market: pickData.market,
      selection: pickData.selection,
      confidence: pickData.confidence,
      settled_at: new Date().toISOString(),
    });

    if (betError) {
      console.error(`[APPLY_ROLLOVER_BET] Error inserting bet for ${tracker.name}:`, betError);
      continue;
    }

    // Update tracker
    const updateData: any = {
      current_balance: balanceAfter,
      total_bets: tracker.total_bets + 1,
      wins: newWins,
      losses: newLosses,
      voids: newVoids,
    };

    if (isBusted) {
      updateData.is_busted = true;
      updateData.is_active = false;
      updateData.busted_at = new Date().toISOString();
    }

    if (goalReached) {
      updateData.target_reached_at = new Date().toISOString();
    }

    const { error: updateError } = await supabaseAdmin
      .from("rollover_trackers")
      .update(updateData)
      .eq("id", tracker.id);

    if (updateError) {
      console.error(`[APPLY_ROLLOVER_BET] Error updating tracker ${tracker.name}:`, updateError);
    }
  }

  console.log("[APPLY_ROLLOVER_BET] ✅ Applied to all trackers");
}

/**
 * Delete a rollover tracker (called from API route)
 */
export async function deleteRolloverTracker(trackerId: string): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { error } = await supabaseAdmin
    .from("rollover_trackers")
    .delete()
    .eq("id", trackerId);

  if (error) {
    console.error("[DELETE_ROLLOVER_TRACKER] Error:", error);
    throw new Error(`Failed to delete tracker: ${error.message}`);
  }

  console.log(`[DELETE_ROLLOVER_TRACKER] Deleted tracker: ${trackerId}`);
}
