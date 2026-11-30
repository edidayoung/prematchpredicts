import { createServerFn } from "@tanstack/react-start";

export type HistoricalBet = {
  date: string;
  outcome: "won" | "lost" | "push" | "void";
  odds: number;
  stake: number;
};

export type MonteCarloInput = {
  historicalData: HistoricalBet[];
  numPaths: number;
  numFutureBets: number;
  stakeSize: number;
};

export type MonteCarloResult = {
  pathsRun: number;
  betsSimulated: number;
  
  // Win rate distribution
  winRateP10: number;
  winRateP50: number;
  winRateP90: number;
  probWinRateAbove50: number;
  
  // Profit distribution
  profitP10: number;
  profitP50: number;
  profitP90: number;
  probProfitable: number;
  probROIAbove5: number;
  
  // Losing streaks
  probLosingStreak: {
    4: number;
    5: number;
    6: number;
    7: number;
    8: number;
    9: number;
  };
  
  expectedStreakTimes: {
    4: number;
    5: number;
    6: number;
    7: number;
    8: number;
    9: number;
  };
  
  // Max drawdown
  maxDrawdownP10: number;
  maxDrawdownP50: number;
  maxDrawdownP90: number;
};

export type EdidangleSimInput = {
  mode: "normal" | "turtle";
  levels: 6 | 7 | 8;
  startingBankroll: number;
  winRateMode: "platform" | "custom";
  customWinRate?: number;
  maxStreak: number;
  days: number;
  numPaths?: number;
};

export type EdidangleSimResult = {
  bestCase: number;
  bestCaseROI: number;
  avgCase: number;
  avgCaseROI: number;
  worstCase: number;
  worstCaseROI: number;
  bustRisk: number;
  maxLevelReached: number;
  baseStake: number;
  winRate: number;
  avgOdds: number;
  days: number;
  pathsRun: number;
};

/**
 * Fetch historical betting data since September 17, 2026 (frozen model)
 */
export const getMonteCarloData = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  
  // Fetch all picks since model was frozen (Sept 6, 2026)
  const { data: picks, error } = await supabaseAdmin
    .from("daily_picks")
    .select("pick_date, status, odds, stake, profit")
    .gte("pick_date", "2026-09-06")
    .order("pick_date", { ascending: true });
  
  if (error) {
    console.error("[MONTE_CARLO] Database error:", error);
    throw new Error(`Failed to fetch historical data: ${error.message}`);
  }
  
  // Filter to settled bets only
  const settled = (picks ?? []).filter(
    (p) => p.status === "won" || p.status === "lost" || p.status === "push" || p.status === "void"
  );
  
  const historicalData: HistoricalBet[] = settled.map((p) => ({
    date: p.pick_date,
    outcome: p.status as "won" | "lost" | "push" | "void",
    odds: Number(p.odds),
    stake: Number(p.stake),
  }));
  
  // Calculate summary stats
  const wins = settled.filter((p) => p.status === "won").length;
  const losses = settled.filter((p) => p.status === "lost").length;
  const pushes = settled.filter((p) => p.status === "push" || p.status === "void").length;
  const decided = wins + losses;
  const winRate = decided > 0 ? (wins / decided) * 100 : 0;
  
  const profit = settled.reduce((sum, p) => sum + Number(p.profit ?? 0), 0);
  const staked = settled.reduce((sum, p) => sum + Number(p.stake ?? 0), 0);
  const roi = staked > 0 ? (profit / staked) * 100 : 0;
  
  const oddsArray = settled.map((p) => Number(p.odds));
  const avgOdds = oddsArray.reduce((sum, o) => sum + o, 0) / oddsArray.length;
  const medianOdds = [...oddsArray].sort((a, b) => a - b)[Math.floor(oddsArray.length / 2)] ?? 0;
  
  console.log(`[MONTE_CARLO] Loaded ${settled.length} settled bets since Sept 6, 2026`);
  console.log(`[MONTE_CARLO] Win rate: ${winRate.toFixed(1)}% | ROI: ${roi.toFixed(1)}% | Avg odds: ${avgOdds.toFixed(2)}`);
  
  return {
    historicalData,
    settled: settled.length,
    wins,
    losses,
    pushes,
    winRate,
    avgOdds,
    medianOdds,
    profit,
    roi,
  };
});

/**
 * Run Monte Carlo simulation
 */
export const runMonteCarloSimulation = createServerFn({ method: "POST" })
  .validator((input: MonteCarloInput) => {
    console.log("[MONTE_CARLO] Validator received:", input);
    return input;
  })
  .handler(async ({ data }): Promise<MonteCarloResult> => {
    console.log("[MONTE_CARLO] Handler received data:", data);
    const { historicalData, numPaths, numFutureBets, stakeSize } = data;
    
    console.log(`[MONTE_CARLO] Running ${numPaths} simulations of ${numFutureBets} bets each...`);
    console.log(`[MONTE_CARLO] Using ${historicalData.length} historical bets for bootstrap`);
    
    if (historicalData.length < 5) {
      throw new Error("Need at least 5 historical bets to run simulation");
    }
    
    // Results storage
    const winRates: number[] = [];
    const profits: number[] = [];
    const rois: number[] = [];
    const maxLosingStreaks: number[] = [];
    const maxDrawdowns: number[] = [];
    
    // Run simulations
    for (let path = 0; path < numPaths; path++) {
      let wins = 0;
      let losses = 0;
      let totalProfit = 0;
      let currentStreak = 0;
      let maxStreak = 0;
      let peakBankroll = 0;
      let maxDrawdown = 0;
      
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
    const probProfitable = (profits.filter((p) => p > 0).length / numPaths) * 100;
    const probROIAbove5 = (rois.filter((r) => r > 5).length / numPaths) * 100;
    
    // Losing streak probabilities
    const countStreaks = (n: number) => 
      (maxLosingStreaks.filter((s) => s >= n).length / numPaths) * 100;
    
    console.log(`[MONTE_CARLO] ✅ Simulation complete`);
    console.log(`[MONTE_CARLO] Win rate > 50%: ${probWinRateAbove50.toFixed(1)}%`);
    console.log(`[MONTE_CARLO] Profitable: ${probProfitable.toFixed(1)}%`);
    console.log(`[MONTE_CARLO] Median profit: ₦${percentile(profits, 50).toFixed(0)}`);
    
    return {
      pathsRun: numPaths,
      betsSimulated: numFutureBets,
      
      winRateP10: percentile(winRates, 10),
      winRateP50: percentile(winRates, 50),
      winRateP90: percentile(winRates, 90),
      probWinRateAbove50,
      
      profitP10: percentile(profits, 10),
      profitP50: percentile(profits, 50),
      profitP90: percentile(profits, 90),
      probProfitable,
      probROIAbove5,
      
      probLosingStreak: {
        4: countStreaks(4),
        5: countStreaks(5),
        6: countStreaks(6),
        7: countStreaks(7),
      },
      
      maxDrawdownP10: percentile(maxDrawdowns, 10),
      maxDrawdownP50: percentile(maxDrawdowns, 50),
      maxDrawdownP90: percentile(maxDrawdowns, 90),
    };
  });

/**
 * Run Edidangle simulation with real historical data
 */
export const runEdidangleSimulation = createServerFn({ method: "POST" })
  .validator((input: EdidangleSimInput) => {
    console.log("[EDIDANGLE_SIM] Validator received:", input);
    return input;
  })
  .handler(async ({ data }): Promise<EdidangleSimResult> => {
    console.log("[EDIDANGLE_SIM] Starting simulation with:", data);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    
    // Fetch real historical data from daily_picks
    const { data: picks, error } = await supabaseAdmin
      .from("daily_picks")
      .select("status, odds")
      .gte("pick_date", "2026-09-06")
      .in("status", ["won", "lost", "push", "void"]);
    
    if (error || !picks || picks.length === 0) {
      console.error("[EDIDANGLE_SIM] Failed to fetch historical data:", error);
      throw new Error("Failed to fetch historical data");
    }
    
    // Calculate actual win rate and average odds from historical data
    const wins = picks.filter(p => p.status === "won").length;
    const losses = picks.filter(p => p.status === "lost").length;
    const decided = wins + losses;
    const actualWinRate = decided > 0 ? (wins / decided) * 100 : 55;
    
    const avgOdds = picks.reduce((sum, p) => sum + Number(p.odds), 0) / picks.length;
    
    console.log(`[EDIDANGLE_SIM] Historical data: ${picks.length} picks, ${actualWinRate.toFixed(1)}% win rate, ${avgOdds.toFixed(2)} avg odds`);
    
    // Use platform win rate or custom
    const winRate = data.winRateMode === "platform" ? actualWinRate : (data.customWinRate ?? 55);
    
    // Multipliers for Edidangle levels
    const MULTIPLIERS = {
      normal: {
        6: [1, 3, 7, 15, 31, 63],
        7: [1, 3, 7, 15, 31, 63, 127],
        8: [1, 3, 7, 15, 31, 63, 127, 255],
      },
      turtle: {
        6: [1, 1.5, 2.5, 4, 6, 9],
        7: [1, 1.5, 2.5, 4, 6, 9, 13],
        8: [1, 1.5, 2.5, 4, 6, 9, 13, 18],
      },
    };
    
    const multipliers = MULTIPLIERS[data.mode][data.levels];
    const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
    const baseStake = Math.round(data.startingBankroll / multiplierSum);
    
    const numPaths = data.numPaths ?? 1000;
    const finalBankrolls: number[] = [];
    const maxLevelsHit: number[] = [];
    let bustedCount = 0;
    
    console.log(`[EDIDANGLE_SIM] Running ${numPaths} paths over ${data.days} days...`);
    
    // Run simulation paths
    for (let path = 0; path < numPaths; path++) {
      let bankroll = data.startingBankroll;
      let currentLevel = 1;
      let consecutiveLosses = 0;
      let maxLevelReached = 1;
      let busted = false;
      
      for (let day = 0; day < data.days; day++) {
        const stake = baseStake * multipliers[currentLevel - 1]!;
        
        // Check bankruptcy
        if (bankroll < stake) {
          busted = true;
          bustedCount++;
          finalBankrolls.push(0);
          break;
        }
        
        // Sample a random historical pick for odds (bootstrap)
        const historicalPick = picks[Math.floor(Math.random() * picks.length)]!;
        const odds = Number(historicalPick.odds);
        
        // Simulate win/loss based on win rate
        const random = Math.random() * 100;
        const won = random < winRate;
        
        if (won) {
          // Win: profit is stake * (odds - 1)
          bankroll += stake * (odds - 1);
          currentLevel = 1;
          consecutiveLosses = 0;
        } else {
          consecutiveLosses++;
          
          // Apply streak limiter for BOTH modes
          // The difference: platform uses default 5, custom uses user input
          if (consecutiveLosses >= data.maxStreak) {
            // Force a win to prevent going beyond max streak
            bankroll += stake * (odds - 1);
            currentLevel = 1;
            consecutiveLosses = 0;
          } else {
            // Normal loss
            bankroll -= stake;
            currentLevel = Math.min(currentLevel + 1, data.levels);
            maxLevelReached = Math.max(maxLevelReached, currentLevel);
          }
        }
      }
      
      if (!busted) {
        finalBankrolls.push(bankroll);
      }
      maxLevelsHit.push(maxLevelReached);
    }
    
    // Calculate percentiles
    finalBankrolls.sort((a, b) => a - b);
    const p10 = finalBankrolls[Math.floor(numPaths * 0.1)] ?? 0;
    const p50 = finalBankrolls[Math.floor(numPaths * 0.5)] ?? 0;
    const p90 = finalBankrolls[Math.floor(numPaths * 0.9)] ?? 0;
    
    const maxLevel = Math.max(...maxLevelsHit);
    const bustRisk = (bustedCount / numPaths) * 100;
    
    console.log(`[EDIDANGLE_SIM] ✅ Complete! Bust risk: ${bustRisk.toFixed(1)}%, Median: ₦${p50.toFixed(0)}`);
    
    return {
      bestCase: p90,
      bestCaseROI: ((p90 - data.startingBankroll) / data.startingBankroll) * 100,
      avgCase: p50,
      avgCaseROI: ((p50 - data.startingBankroll) / data.startingBankroll) * 100,
      worstCase: p10,
      worstCaseROI: ((p10 - data.startingBankroll) / data.startingBankroll) * 100,
      bustRisk,
      maxLevelReached: maxLevel,
      baseStake,
      winRate,
      avgOdds,
      days: data.days,
      pathsRun: numPaths,
    };
  });
