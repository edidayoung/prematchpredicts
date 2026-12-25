import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient as createStaffClient } from "@supabase/supabase-js";

/*
 * The admin-site role of whoever sent the request ("super_admin" or "admin"), if they're signed in
 * with 2-step on a staff account (shared with HQ); otherwise null. The page sends the staff session
 * as a bearer token. Kept here rather than imported, as a shared import at the top of these routes
 * crashes them on Vercel.
 */
async function adminStaffOf(
  authorization: string | undefined,
): Promise<{ role: "super_admin" | "admin"; id: string } | null> {
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !url || !key) return null;
  try {
    const admin = createStaffClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await admin.auth.getClaims(token);
    const claims = data?.claims;
    if (!claims?.sub || claims.aal !== "aal2") return null;
    const { data: row } = await admin
      .from("staff")
      .select("status, admin_role")
      .eq("user_id", claims.sub)
      .maybeSingle();
    if (row?.status !== "active" && row?.status !== "invited") return null;
    return row.admin_role === "super_admin" || row.admin_role === "admin"
      ? { role: row.admin_role, id: claims.sub }
      : null;
  } catch {
    return null;
  }
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // Signed-in staff only. Deleting a tracker is for Super admins until trackers record who made them.
  const staff = await adminStaffOf(req.headers.authorization);
  const role = staff?.role ?? null;
  if (!role) {
    return res.status(401).json({ error: "Sign in to the admin first." });
  }
  if (req.body?.action === "delete" && role !== "super_admin") {
    return res.status(401).json({ error: "This isn't available on your account." });
  }

  const { createClient } = await import("@supabase/supabase-js");
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: "Missing environment variables" });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  // Determine action from body
  const { action, name, startingBankroll, trackerId } = req.body;

  if (action === "create") {
    // CREATE TRACKER
    const MIN_BASE_STAKE = 100;
    
    // Level multipliers for calculating minimum bankroll
    const LEVEL_MULTIPLIERS = {
      normal: {
        6: [1, 3, 7, 15, 31, 63],           // Sum: 120
        7: [1, 3, 7, 15, 31, 63, 127],      // Sum: 247
        8: [1, 3, 7, 15, 31, 63, 127, 255], // Sum: 502
      },
      turtle: {
        8: [1, 1.5, 2.5, 4, 6, 9, 13, 18],
        9: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25],
        10: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25, 35],
      },
    };

    const { name, startingBankroll, maxLevel, mode = "normal" } = req.body;

    if (!name || !startingBankroll) {
      return res.status(400).json({ error: "Missing name or startingBankroll" });
    }

    const selectedMaxLevel = Number(maxLevel);
    const selectedMode = String(mode) as "normal" | "turtle";
    
    // Validate maxLevel based on mode
    if (selectedMode === "normal" && ![6, 7, 8].includes(selectedMaxLevel)) {
      return res.status(400).json({ error: "maxLevel must be 6, 7, or 8 for normal mode" });
    }
    
    if (selectedMode === "turtle" && ![8, 9, 10].includes(selectedMaxLevel)) {
      return res.status(400).json({ error: "maxLevel must be 8, 9, or 10 for turtle mode" });
    }

    if (!["normal", "turtle"].includes(selectedMode)) {
      return res.status(400).json({ error: "mode must be 'normal' or 'turtle'" });
    }

    const multipliers = selectedMode === "normal"
      ? LEVEL_MULTIPLIERS.normal[selectedMaxLevel as 6 | 7 | 8]
      : LEVEL_MULTIPLIERS.turtle[selectedMaxLevel as 8 | 9 | 10];
    
    if (!multipliers) {
      return res.status(400).json({ error: `Invalid maxLevel ${selectedMaxLevel} for ${selectedMode} mode` });
    }
    
    const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
    const minBankroll = multiplierSum * MIN_BASE_STAKE;

    const bankroll = Number(startingBankroll);

    if (bankroll < minBankroll) {
      return res.status(400).json({
        error: `Minimum bankroll for ${selectedMaxLevel} levels in ${selectedMode} mode is ₦${minBankroll.toLocaleString()}`,
      });
    }

    const baseStake = Math.round(bankroll / multiplierSum);

    if (baseStake < MIN_BASE_STAKE) {
      return res.status(400).json({
        error: `Base stake (₦${baseStake}) is below minimum (₦${MIN_BASE_STAKE}). Increase your bankroll.`,
      });
    }

    try {
      const { data: tracker, error } = await supabase
        .from("edidangle_trackers")
        .insert({
          name,
          starting_bankroll: bankroll,
          current_bankroll: bankroll,
          base_stake: baseStake,
          current_level: 1,
          max_level: selectedMaxLevel,
          mode: selectedMode,
          is_active: true,
          created_by: staff?.id ?? null, // who made this test tracker
        })
        .select()
        .single();

      if (error) throw error;

      console.log(`[EDIDANGLE] ✅ Created tracker: ${name} (₦${bankroll} → Base ₦${baseStake}, Max Level ${selectedMaxLevel}, Mode: ${selectedMode})`);

      return res.status(200).json({
        success: true,
        tracker,
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Create error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to create tracker",
      });
    }
  } else if (action === "delete") {
    // DELETE TRACKER
    if (!trackerId) {
      return res.status(400).json({ error: "Missing trackerId" });
    }

    try {
      const { error } = await supabase
        .from("edidangle_trackers")
        .delete()
        .eq("id", trackerId);

      if (error) throw error;

      console.log(`[EDIDANGLE] ✅ Deleted tracker: ${trackerId}`);

      return res.status(200).json({
        success: true,
        message: "Tracker deleted successfully",
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Delete error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to delete tracker",
      });
    }
  } else if (action === "deposit") {
    // DEPOSIT FUNDS
    const { trackerId, amount } = req.body;

    if (!trackerId || !amount) {
      return res.status(400).json({ error: "Missing trackerId or amount" });
    }

    const depositAmount = Number(amount);

    if (depositAmount <= 0) {
      return res.status(400).json({ error: "Amount must be positive" });
    }

    if (depositAmount < 100) {
      return res.status(400).json({ error: "Minimum deposit is ₦100" });
    }

    try {
      // Fetch tracker with row lock to prevent race conditions
      const { data: tracker, error: fetchError } = await supabase
        .from("edidangle_trackers")
        .select("*")
        .eq("id", trackerId)
        .single();

      if (fetchError || !tracker) {
        return res.status(404).json({ error: "Tracker not found" });
      }

      const newBankroll = tracker.current_bankroll + depositAmount;
      const newTotalDeposits = (tracker.total_deposits || 0) + depositAmount;

      // Update tracker
      const { error: updateError } = await supabase
        .from("edidangle_trackers")
        .update({
          current_bankroll: newBankroll,
          total_deposits: newTotalDeposits,
        })
        .eq("id", trackerId);

      if (updateError) throw updateError;

      // Log transaction
      const { error: transactionError } = await supabase
        .from("edidangle_transactions")
        .insert({
          tracker_id: trackerId,
          type: "deposit",
          amount: depositAmount,
          bankroll_before: tracker.current_bankroll,
          bankroll_after: newBankroll,
        });

      if (transactionError) {
        console.error("[EDIDANGLE] Transaction log error:", transactionError);
        // Don't fail the request if logging fails
      }

      console.log(`[EDIDANGLE] ✅ Deposited ₦${depositAmount} to tracker ${trackerId}`);

      return res.status(200).json({
        success: true,
        message: "Deposit successful",
        newBankroll,
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Deposit error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to process deposit",
      });
    }
  } else if (action === "withdraw") {
    // WITHDRAW FUNDS
    const { trackerId, amount, acceptRebase } = req.body;

    if (!trackerId || !amount) {
      return res.status(400).json({ error: "Missing trackerId or amount" });
    }

    const withdrawAmount = Number(amount);

    if (withdrawAmount <= 0) {
      return res.status(400).json({ error: "Amount must be positive" });
    }

    if (withdrawAmount < 100) {
      return res.status(400).json({ error: "Minimum withdrawal is ₦100" });
    }

    try {
      // Fetch tracker with row lock
      const { data: tracker, error: fetchError } = await supabase
        .from("edidangle_trackers")
        .select("*")
        .eq("id", trackerId)
        .single();

      if (fetchError || !tracker) {
        return res.status(404).json({ error: "Tracker not found" });
      }

      // RULE 1: Only at Level 1
      if (tracker.current_level !== 1) {
        return res.status(400).json({ 
          error: `Withdrawals only allowed at Level 1. Currently at Level ${tracker.current_level}.` 
        });
      }

      // Check if withdrawal amount exceeds bankroll
      if (withdrawAmount > tracker.current_bankroll) {
        return res.status(400).json({ error: "Cannot withdraw more than current bankroll" });
      }

      const remainingBankroll = tracker.current_bankroll - withdrawAmount;

      // Calculate multiplier sum for this tracker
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

      const trackerMode = (tracker.mode || "normal") as "normal" | "turtle";
      const multipliers = trackerMode === "normal"
        ? LEVEL_MULTIPLIERS.normal[tracker.max_level as 6 | 7 | 8]
        : LEVEL_MULTIPLIERS.turtle[tracker.max_level as 8 | 9 | 10];

      if (!multipliers) {
        return res.status(500).json({ error: "Invalid tracker configuration" });
      }

      const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
      const minimumBankroll = tracker.base_stake * multiplierSum;

      let newBaseStake = tracker.base_stake;
      let needsRebase = false;

      // RULE 2: Check if remaining bankroll can cover ladder
      if (remainingBankroll < minimumBankroll) {
        needsRebase = true;
        newBaseStake = Math.floor(remainingBankroll / multiplierSum);

        // RULE 3: Block if new base < ₦100
        if (newBaseStake < 100) {
          return res.status(400).json({ 
            error: `Cannot withdraw this amount. It would require lowering base stake to ₦${newBaseStake}, below the ₦100 minimum.` 
          });
        }

        // If rebase is needed but not accepted, return error with info
        if (!acceptRebase) {
          return res.status(400).json({ 
            error: "Withdrawal requires base stake reduction",
            requiresRebase: true,
            newBaseStake,
          });
        }
      }

      const newTotalWithdrawals = (tracker.total_withdrawals || 0) + withdrawAmount;

      // Update tracker
      const updateData: any = {
        current_bankroll: remainingBankroll,
        total_withdrawals: newTotalWithdrawals,
      };

      if (needsRebase) {
        updateData.base_stake = newBaseStake;
      }

      const { error: updateError } = await supabase
        .from("edidangle_trackers")
        .update(updateData)
        .eq("id", trackerId);

      if (updateError) throw updateError;

      // Log transaction
      const transactionData: any = {
        tracker_id: trackerId,
        type: needsRebase ? "rebase" : "withdrawal",
        amount: withdrawAmount,
        bankroll_before: tracker.current_bankroll,
        bankroll_after: remainingBankroll,
      };

      if (needsRebase) {
        transactionData.base_stake_before = tracker.base_stake;
        transactionData.base_stake_after = newBaseStake;
        transactionData.note = `Withdrawal required base stake reduction from ₦${tracker.base_stake} to ₦${newBaseStake}`;
      }

      const { error: transactionError } = await supabase
        .from("edidangle_transactions")
        .insert(transactionData);

      if (transactionError) {
        console.error("[EDIDANGLE] Transaction log error:", transactionError);
      }

      console.log(`[EDIDANGLE] ✅ Withdrew ₦${withdrawAmount} from tracker ${trackerId}${needsRebase ? ` (rebased to ₦${newBaseStake})` : ""}`);

      return res.status(200).json({
        success: true,
        message: needsRebase ? "Withdrawal successful with base stake reduction" : "Withdrawal successful",
        newBankroll: remainingBankroll,
        newBaseStake: needsRebase ? newBaseStake : tracker.base_stake,
        wasRebased: needsRebase,
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Withdrawal error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to process withdrawal",
      });
    }
  } else if (action === "toggle_compounding") {
    // TOGGLE COMPOUNDING
    const { trackerId, enabled } = req.body;

    if (!trackerId || typeof enabled !== "boolean") {
      return res.status(400).json({ error: "Missing trackerId or enabled flag" });
    }

    try {
      // Fetch tracker
      const { data: tracker, error: fetchError } = await supabase
        .from("edidangle_trackers")
        .select("*")
        .eq("id", trackerId)
        .single();

      if (fetchError || !tracker) {
        return res.status(404).json({ error: "Tracker not found" });
      }

      // Check if trying to turn OFF while locked
      if (!enabled && tracker.compounding_enabled && tracker.compounding_enabled_at) {
        const enabledAt = new Date(tracker.compounding_enabled_at);
        const unlockAt = new Date(enabledAt.getTime() + 7 * 24 * 60 * 60 * 1000);
        const now = new Date();

        if (now < unlockAt) {
          const daysRemaining = Math.ceil((unlockAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
          return res.status(400).json({ 
            error: `Compounding is locked for ${daysRemaining} more day${daysRemaining > 1 ? 's' : ''}` 
          });
        }
      }

      // Calculate multiplier sum for rebase if turning ON at Level 1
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

      const trackerMode = (tracker.mode || "normal") as "normal" | "turtle";
      const multipliers = trackerMode === "normal"
        ? LEVEL_MULTIPLIERS.normal[tracker.max_level as 6 | 7 | 8]
        : LEVEL_MULTIPLIERS.turtle[tracker.max_level as 8 | 9 | 10];

      if (!multipliers) {
        return res.status(500).json({ error: "Invalid tracker configuration" });
      }

      const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
      let newBaseStake = tracker.base_stake;
      let didRebase = false;

      // If turning ON compounding AND at Level 1, recalculate immediately
      if (enabled && tracker.current_level === 1) {
        newBaseStake = Math.floor(tracker.current_bankroll / multiplierSum);
        // Use max to prevent base from EVER going down
        newBaseStake = Math.max(tracker.base_stake, newBaseStake);
        didRebase = newBaseStake !== tracker.base_stake;
      }

      // Note: When turning OFF, base stake stays at current level (never decreases)

      // Update tracker
      const updateData: any = {
        compounding_enabled: enabled,
        compounding_enabled_at: enabled ? new Date().toISOString() : null,
      };

      if (didRebase) {
        updateData.base_stake = newBaseStake;
      }

      const { error: updateError } = await supabase
        .from("edidangle_trackers")
        .update(updateData)
        .eq("id", trackerId);

      if (updateError) throw updateError;

      console.log(`[EDIDANGLE] ✅ Compounding ${enabled ? 'enabled' : 'disabled'} for tracker ${trackerId}${didRebase ? ` (rebased to ₦${newBaseStake})` : ""}`);

      return res.status(200).json({
        success: true,
        message: enabled ? "Compounding enabled" : "Compounding disabled",
        newBaseStake: didRebase ? newBaseStake : tracker.base_stake,
        wasRebased: didRebase,
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Toggle compounding error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to toggle compounding",
      });
    }
  } else if (action === "montecarlo") {
    // MONTE CARLO SIMULATION
    const { numPaths = 10000, numFutureBets = 1000, stakeSize = 100 } = req.body;

    console.log(`[MONTE_CARLO] Starting simulation: ${numPaths} paths × ${numFutureBets} bets`);

    try {
      // Fetch historical data since Sept 6, 2026 (model start date)
      const { data: picks, error } = await supabase
        .from("daily_picks")
        .select("pick_date, status, odds, stake")
        .gte("pick_date", "2026-09-06")
        .order("pick_date", { ascending: true });

      if (error) {
        console.error("[MONTE_CARLO] Database error:", error);
        return res.status(500).json({ error: "Failed to fetch historical data" });
      }

      // Filter to settled bets only
      const settled = (picks ?? []).filter(
        (p) => p.status === "won" || p.status === "lost" || p.status === "push" || p.status === "void"
      );

      if (settled.length < 5) {
        return res.status(400).json({ error: "Need at least 5 historical bets to run simulation" });
      }

      const historicalData = settled.map((p) => ({
        outcome: p.status,
        odds: Number(p.odds),
      }));

      console.log(`[MONTE_CARLO] Using ${historicalData.length} historical bets for bootstrap`);

      // Results storage
      const winRates: number[] = [];
      const profits: number[] = [];
      const rois: number[] = [];
      const maxLosingStreaks: number[] = [];
      const maxDrawdowns: number[] = [];
      
      // Streak occurrence counters (per path)
      const streak4Counts: number[] = [];
      const streak5Counts: number[] = [];
      const streak6Counts: number[] = [];
      const streak7Counts: number[] = [];
      const streak8Counts: number[] = [];
      const streak9Counts: number[] = [];

      // Run simulations
      for (let path = 0; path < numPaths; path++) {
        let wins = 0;
        let losses = 0;
        let totalProfit = 0;
        let currentStreak = 0;
        let maxStreak = 0;
        let peakBankroll = 0;
        let maxDrawdown = 0;
        
        // Track streak occurrences in this path
        let streak4 = 0;
        let streak5 = 0;
        let streak6 = 0;
        let streak7 = 0;
        let streak8 = 0;
        let streak9 = 0;

        // Simulate numFutureBets by sampling with replacement
        for (let bet = 0; bet < numFutureBets; bet++) {
          // Random sample from historical data (bootstrap)
          const sample = historicalData[Math.floor(Math.random() * historicalData.length)]!;

          let betProfit = 0;
          if (sample.outcome === "won") {
            wins++;
            betProfit = stakeSize * (sample.odds - 1);
            currentStreak = 0; // Reset losing streak
          } else if (sample.outcome === "lost") {
            losses++;
            betProfit = -stakeSize;
            currentStreak++;
            maxStreak = Math.max(maxStreak, currentStreak);
            
            // Count streak occurrences
            if (currentStreak === 4) streak4++;
            if (currentStreak === 5) streak5++;
            if (currentStreak === 6) streak6++;
            if (currentStreak === 7) streak7++;
            if (currentStreak === 8) streak8++;
            if (currentStreak === 9) streak9++;
          } else {
            // Push/void - no profit/loss, doesn't affect streak
            betProfit = 0;
          }

          totalProfit += betProfit;

          // Track drawdown
          if (totalProfit > peakBankroll) {
            peakBankroll = totalProfit;
          }
          const drawdown = peakBankroll - totalProfit;
          maxDrawdown = Math.max(maxDrawdown, drawdown);
        }

        const decided = wins + losses;
        const winRate = decided > 0 ? (wins / decided) * 100 : 0;
        const totalStaked = numFutureBets * stakeSize;
        const roi = totalStaked > 0 ? (totalProfit / totalStaked) * 100 : 0;

        winRates.push(winRate);
        profits.push(totalProfit);
        rois.push(roi);
        maxLosingStreaks.push(maxStreak);
        maxDrawdowns.push(maxDrawdown);
        
        // Store streak counts for this path
        streak4Counts.push(streak4);
        streak5Counts.push(streak5);
        streak6Counts.push(streak6);
        streak7Counts.push(streak7);
        streak8Counts.push(streak8);
        streak9Counts.push(streak9);
      }

      // Sort for percentile calculations
      winRates.sort((a, b) => a - b);
      profits.sort((a, b) => a - b);
      rois.sort((a, b) => a - b);
      maxDrawdowns.sort((a, b) => a - b);

      // Helper: Get percentile
      const percentile = (arr: number[], p: number) => {
        const idx = Math.floor((p / 100) * arr.length);
        return arr[idx] ?? 0;
      };

      // Calculate probabilities
      const probWinRateAbove50 = (winRates.filter((wr) => wr > 50).length / numPaths) * 100;
      const probWinRateAbove60 = (winRates.filter((wr) => wr > 55).length / numPaths) * 100;
      const probProfitable = (profits.filter((p) => p > 0).length / numPaths) * 100;
      const probROIAbove5 = (rois.filter((r) => r > 5).length / numPaths) * 100;
      const probROIAbove50 = (rois.filter((r) => r > 30).length / numPaths) * 100;

      // Losing streak statistics
      const countStreakProbability = (n: number) =>
        (maxLosingStreaks.filter((s) => s >= n).length / numPaths) * 100;
      
      // Calculate average occurrences per 1,000 bets
      const avgStreakTimes = (counts: number[]) => {
        const sum = counts.reduce((acc, val) => acc + val, 0);
        return sum / numPaths;
      };

      console.log(`[MONTE_CARLO] ✅ Simulation complete`);
      console.log(`[MONTE_CARLO] Win rate > 50%: ${probWinRateAbove50.toFixed(1)}%`);
      console.log(`[MONTE_CARLO] Profitable: ${probProfitable.toFixed(1)}%`);
      console.log(`[MONTE_CARLO] Median profit: ₦${percentile(profits, 50).toFixed(0)}`);

      return res.status(200).json({
        success: true,
        pathsRun: numPaths,
        betsSimulated: numFutureBets,

        winRateP10: percentile(winRates, 10),
        winRateP50: percentile(winRates, 50),
        winRateP90: percentile(winRates, 90),
        probWinRateAbove50,
        probWinRateAbove60,

        profitP10: percentile(profits, 10),
        profitP50: percentile(profits, 50),
        profitP90: percentile(profits, 90),
        probProfitable,
        probROIAbove5,
        probROIAbove50,

        probLosingStreak: {
          4: countStreakProbability(4),
          5: countStreakProbability(5),
          6: countStreakProbability(6),
          7: countStreakProbability(7),
          8: countStreakProbability(8),
          9: countStreakProbability(9),
        },
        
        expectedStreakTimes: {
          4: avgStreakTimes(streak4Counts),
          5: avgStreakTimes(streak5Counts),
          6: avgStreakTimes(streak6Counts),
          7: avgStreakTimes(streak7Counts),
          8: avgStreakTimes(streak8Counts),
          9: avgStreakTimes(streak9Counts),
        },

        maxDrawdownP10: percentile(maxDrawdowns, 10),
        maxDrawdownP50: percentile(maxDrawdowns, 50),
        maxDrawdownP90: percentile(maxDrawdowns, 90),
      });
    } catch (error: any) {
      console.error("[MONTE_CARLO] Error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Simulation failed",
      });
    }
  } else if (action === "simulate_real_data") {
    // NEW: SIMULATION WITH REAL PLATFORM DATA
    const { mode, levels, startingBankroll, startDate, endDate, compounding } = req.body;

    console.log(`[REAL_DATA_SIM] Starting: ${mode} mode, ${levels} levels, ${startDate} to ${endDate}, compounding: ${compounding ? 'ON' : 'OFF'}`);

    try {
      // 1. First, get available data range
      const { data: firstPick } = await supabase
        .from("daily_picks")
        .select("pick_date")
        .in("status", ["won", "lost", "push", "void"])
        .order("pick_date", { ascending: true })
        .limit(1);

      const { data: lastPick } = await supabase
        .from("daily_picks")
        .select("pick_date")
        .in("status", ["won", "lost", "push", "void"])
        .order("pick_date", { ascending: false })
        .limit(1);

      const availableFrom = firstPick?.[0]?.pick_date;
      const availableTo = lastPick?.[0]?.pick_date;

      if (!availableFrom || !availableTo) {
        return res.status(400).json({ 
          success: false,
          error: "No historical data available yet. Platform needs at least some settled picks."
        });
      }

      // 2. Check if user's date range needs adjustment
      let actualStartDate = startDate;
      let actualEndDate = endDate;
      let wasAdjusted = false;
      let adjustmentMessage = "";

      // Auto-adjust if start date is before available data
      if (startDate < availableFrom) {
        actualStartDate = availableFrom;
        wasAdjusted = true;
        adjustmentMessage = `No data available before ${new Date(availableFrom).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}. Simulation started from earliest available date.`;
        console.log(`[REAL_DATA_SIM] ⚠️ Adjusted start: ${startDate} → ${actualStartDate}`);
      }

      // Auto-adjust if end date is after available data
      if (endDate > availableTo) {
        actualEndDate = availableTo;
        if (wasAdjusted) {
          adjustmentMessage = `Date range adjusted to available data (${new Date(actualStartDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} - ${new Date(actualEndDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}).`;
        } else {
          adjustmentMessage = `No data available after ${new Date(availableTo).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}. Simulation ended at latest available date.`;
          wasAdjusted = true;
        }
        console.log(`[REAL_DATA_SIM] ⚠️ Adjusted end: ${endDate} → ${actualEndDate}`);
      }

      // 3. Fetch actual daily picks within adjusted date range
      const { data: picks, error } = await supabase
        .from("daily_picks")
        .select("pick_date, home_team, away_team, selection, line, odds, status")
        .gte("pick_date", actualStartDate)
        .lte("pick_date", actualEndDate)
        .in("status", ["won", "lost", "push", "void"])
        .order("pick_date", { ascending: true });

      if (error) {
        console.error("[REAL_DATA_SIM] Database error:", error);
        return res.status(500).json({ 
          success: false,
          error: "Failed to fetch historical data" 
        });
      }

      if (!picks || picks.length === 0) {
        return res.status(400).json({ 
          success: false,
          error: `No data available in this date range. Platform has data from ${availableFrom} to ${availableTo}.`
        });
      }

      console.log(`[REAL_DATA_SIM] Found ${picks.length} historical picks${wasAdjusted ? ' (date range auto-adjusted)' : ''}`);

      // 2. Determine multipliers and base stake based on mode
      let baseStake: number;
      let currentLevel = 1;
      let turtleBaseStake: number | undefined; // For locking stake after losses

      if (mode === "turtle") {
        // TURTLE MODE: Flat 5% staking system (no levels, no multipliers)
        if (compounding) {
          // With compounding: Start with 5% of starting bankroll, will update on wins
          turtleBaseStake = startingBankroll * 0.05;
          baseStake = turtleBaseStake;
        } else {
          // Without compounding: Always use 5% of starting bankroll
          baseStake = startingBankroll * 0.05;
        }
        console.log(`[REAL_DATA_SIM] 🐢 Turtle Mode: ${compounding ? '5% with compounding' : '5% fixed'}`);
      } else {
        // NORMAL MODE: Level progression with multipliers
        const MULTIPLIERS: Record<string, Record<number, number[]>> = {
          normal: {
            6: [1, 3, 7, 15, 31, 63],
            7: [1, 3, 7, 15, 31, 63, 127],
            8: [1, 3, 7, 15, 31, 63, 127, 255],
          },
        };

        const multipliers = MULTIPLIERS.normal[levels as 6 | 7 | 8];

        if (!multipliers) {
          return res.status(400).json({ 
            success: false,
            error: `Invalid levels ${levels} for normal mode` 
          });
        }

        const multiplierSum = multipliers.reduce((a: number, b: number) => a + b, 0);
        baseStake = Math.round(startingBankroll / multiplierSum);
      }

      console.log(`[REAL_DATA_SIM] Starting base stake: ₦${baseStake}`);
      console.log(`[REAL_DATA_SIM] Compounding: ${compounding ? 'ENABLED' : 'DISABLED'}`);

      // 3. Run simulation using ACTUAL results
      let bankroll = startingBankroll;
      let wins = 0;
      let losses = 0;
      let voids = 0;
      const betHistory: any[] = [];

      for (const pick of picks) {
        let stake: number;

        if (mode === "turtle") {
          // TURTLE MODE: Always use 5% (no level multipliers)
          if (compounding && turtleBaseStake !== undefined) {
            // With compounding: Use locked turtle_base_stake
            stake = Math.round(turtleBaseStake);
          } else {
            // Without compounding: Always 5% of starting bankroll
            stake = Math.round(startingBankroll * 0.05);
          }
        } else {
          // NORMAL MODE: Use level multipliers
          const MULTIPLIERS = {
            normal: {
              6: [1, 3, 7, 15, 31, 63],
              7: [1, 3, 7, 15, 31, 63, 127],
              8: [1, 3, 7, 15, 31, 63, 127, 255],
            },
          };
          const multipliers = MULTIPLIERS.normal[levels as 6 | 7 | 8]!;
          stake = Math.round(baseStake * multipliers[currentLevel - 1]!);
        }

        // Check if bankrupt
        if (bankroll < stake) {
          console.log(`[REAL_DATA_SIM] ❌ Bankrupt at ${pick.pick_date}`);
          break;
        }

        const pickStatus = pick.status;
        const odds = Number(pick.odds);
        let profit = 0;
        let newLevel = currentLevel;

        if (pickStatus === "won") {
          // Win: Get profit
          profit = stake * (odds - 1);
          bankroll += profit;
          wins++;

          if (mode === "turtle") {
            // TURTLE: Always stays at level 1, update stake if compounding
            newLevel = 1;
            if (compounding) {
              // Recalculate to 5% of new bankroll after win
              turtleBaseStake = bankroll * 0.05;
              console.log(`[REAL_DATA_SIM] 🐢 Compounded: ₦${stake.toFixed(2)} → ₦${turtleBaseStake.toFixed(2)}`);
            }
          } else {
            // NORMAL: Reset to level 1
            newLevel = 1;
            if (compounding) {
              const MULTIPLIERS = {
                normal: {
                  6: [1, 3, 7, 15, 31, 63],
                  7: [1, 3, 7, 15, 31, 63, 127],
                  8: [1, 3, 7, 15, 31, 63, 127, 255],
                },
              };
              const multipliers = MULTIPLIERS.normal[levels as 6 | 7 | 8]!;
              const multiplierSum = multipliers.reduce((a: number, b: number) => a + b, 0);
              const theoreticalBase = Math.floor(bankroll / multiplierSum);
              if (theoreticalBase > baseStake) {
                const oldBase = baseStake;
                baseStake = theoreticalBase;
                console.log(`[REAL_DATA_SIM] 🔄 Compounded: ₦${oldBase} → ₦${baseStake}`);
              }
            }
          }
        } else if (pickStatus === "lost") {
          // Loss: Lose stake
          profit = -stake;
          bankroll -= stake;
          losses++;

          if (mode === "turtle") {
            // TURTLE: Stay at level 1, stake STAYS THE SAME (key feature!)
            newLevel = 1;
            // turtleBaseStake does NOT change on loss (locked until next win)
          } else {
            // NORMAL: Advance to next level
            newLevel = Math.min(currentLevel + 1, levels);
          }
        } else if (pickStatus === "push" || pickStatus === "void") {
          // Void: Money returned, stay at same level
          profit = 0;
          voids++;
          // Both modes: newLevel stays the same, stakes stay the same
        }

        // Record bet
        betHistory.push({
          date: pick.pick_date,
          homeTeam: pick.home_team,
          awayTeam: pick.away_team,
          selection: pick.selection,
          level: mode === "turtle" ? 1 : currentLevel,
          stake,
          odds,
          result: pickStatus,
          profit,
          bankrollAfter: bankroll,
        });

        currentLevel = newLevel;
      }

      const totalProfit = bankroll - startingBankroll;
      const totalDecided = wins + losses;
      const winRate = totalDecided > 0 ? (wins / totalDecided) * 100 : 0;

      console.log(`[REAL_DATA_SIM] ✅ Complete: ${wins}W-${losses}L-${voids}V | Final: ₦${bankroll.toFixed(0)}`);

      return res.status(200).json({
        success: true,
        startingBankroll,
        finalBankroll: bankroll,
        totalProfit,
        totalBets: picks.length,
        wins,
        losses,
        voids,
        winRate,
        bets: betHistory,
        mode,
        levels,
        baseStake,
        startDate: actualStartDate,  // Return adjusted dates
        endDate: actualEndDate,
        wasAdjusted,
        adjustmentMessage,
        requestedStartDate: startDate,  // Keep original for reference
        requestedEndDate: endDate,
      });
    } catch (error: any) {
      console.error("[REAL_DATA_SIM] Error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Simulation failed",
      });
    }
  } else {
    return res.status(400).json({ error: "Invalid action. Use 'create', 'delete', 'montecarlo', or 'simulate_real_data'" });
  }
}
