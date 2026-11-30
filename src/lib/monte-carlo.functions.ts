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

