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

  // Determine action from body
  const { action, name, startingBankroll, trackerId } = req.body;

  if (action === "create") {
    // CREATE TRACKER
    const MIN_BASE_STAKE = 100;
    
    // Level multipliers for calculating minimum bankroll
    const LEVEL_MULTIPLIERS = {
      6: [1, 3, 7, 15, 31, 63],           // Sum: 120
      7: [1, 3, 7, 15, 31, 63, 127],      // Sum: 247
      8: [1, 3, 7, 15, 31, 63, 127, 255], // Sum: 502
    };

    const { name, startingBankroll, maxLevel = 6 } = req.body;

    if (!name || !startingBankroll) {
      return res.status(400).json({ error: "Missing name or startingBankroll" });
    }

    const selectedMaxLevel = Number(maxLevel);
    
    if (![6, 7, 8].includes(selectedMaxLevel)) {
      return res.status(400).json({ error: "maxLevel must be 6, 7, or 8" });
    }

    const multipliers = LEVEL_MULTIPLIERS[selectedMaxLevel as 6 | 7 | 8];
    const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
    const minBankroll = multiplierSum * MIN_BASE_STAKE;

    const bankroll = Number(startingBankroll);

    if (bankroll < minBankroll) {
      return res.status(400).json({
        error: `Minimum bankroll for ${selectedMaxLevel} levels is ₦${minBankroll.toLocaleString()}`,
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
          is_active: true,
        })
        .select()
        .single();

      if (error) throw error;

      console.log(`[EDIDANGLE] ✅ Created tracker: ${name} (₦${bankroll} → Base ₦${baseStake}, Max Level ${selectedMaxLevel})`);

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
  } else {
    return res.status(400).json({ error: "Invalid action. Use 'create', 'delete', or 'montecarlo'" });
  }
}
