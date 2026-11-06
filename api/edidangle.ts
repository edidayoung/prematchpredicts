import type { VercelRequest, VercelResponse } from "@vercel/node";

// ============================================================================
// PREQICT HELPER FUNCTIONS (Inlined to avoid import issues in Vercel)
// ============================================================================

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type SearchResult = {
  title: string;
  url: string;
  snippet: string;
  source: string;
  date?: string;
};

type IntentDetection = {
  type:
    | "greeting"
    | "small_talk"
    | "general_question"
    | "sports_research"
    | "betting_stats"
    | "recent_performance"
    | "todays_picks"
    | "pick_analysis"
    | "specific_sport";
  needsWebSearch: boolean;
  needsBettingData: boolean;
  needsTodaysPicks: boolean;
  confidence: "high" | "medium" | "low";
  context?: string;
};

/**
 * Estimate token count (rough approximation: 1 token ≈ 4 characters)
 */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Truncate conversation history to fit within token budget
 */
function truncateHistory(
  history: ChatMessage[],
  maxTokens: number = 1500
): ChatMessage[] {
  const truncated: ChatMessage[] = [];
  let currentTokens = 0;

  for (let i = history.length - 1; i >= 0; i--) {
    const msgTokens = estimateTokens(history[i].content);
    if (currentTokens + msgTokens > maxTokens) {
      break;
    }
    truncated.unshift(history[i]);
    currentTokens += msgTokens;
  }

  return truncated;
}

/**
 * Chat with AI using Groq
 */
async function chatWithAI(
  systemPrompt: string,
  userMessage: string,
  groqApiKey: string,
  history: ChatMessage[] = []
): Promise<string> {
  const MAX_INPUT_TOKENS = 6000;
  const MAX_OUTPUT_TOKENS = 500;

  const systemTokens = estimateTokens(systemPrompt);
  const userTokens = estimateTokens(userMessage);

  const availableForHistory = MAX_INPUT_TOKENS - systemTokens - userTokens - 200;
  const truncatedHistory = truncateHistory(history, Math.max(0, availableForHistory));

  const messages = [
    { role: "system" as const, content: systemPrompt },
    ...truncatedHistory.map((msg) => ({
      role: msg.role,
      content: msg.content,
    })),
    { role: "user" as const, content: userMessage },
  ];

  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${groqApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        messages,
        temperature: 0.7,
        max_tokens: MAX_OUTPUT_TOKENS,
        top_p: 0.9,
      }),
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`[PREQICT_AI] ❌ Groq error ${response.status}:`, errorText);

    if (errorText.includes("rate_limit") || errorText.includes("TPM")) {
      throw new Error("rate_limit");
    }

    throw new Error(`Groq API error: ${response.status}`);
  }

  const data = (await response.json()) as any;
  return String(
    data.choices?.[0]?.message?.content || "I couldn't generate a response."
  );
}

/**
 * Detect user intent from message
 */
function detectIntent(
  message: string,
  history: ChatMessage[] = []
): IntentDetection {
  const lower = message.toLowerCase().trim();

  // Greetings
  const greetings = ["hey", "hi", "hello", "good morning", "good afternoon", "good evening", "sup", "yo"];
  if (
    greetings.some((g) => lower === g || lower === g + "!") ||
    lower === "how are you" ||
    lower === "how are you?"
  ) {
    return {
      type: "greeting",
      needsWebSearch: false,
      needsBettingData: false,
      needsTodaysPicks: false,
      confidence: "high",
    };
  }

  // Identity questions
  const identityQuestions = [
    "what can you do",
    "what can you help",
    "who are you",
    "tell me about yourself",
  ];
  if (identityQuestions.some((q) => lower.includes(q))) {
    return {
      type: "small_talk",
      needsWebSearch: false,
      needsBettingData: false,
      needsTodaysPicks: false,
      confidence: "high",
    };
  }

  // Today's picks
  const todaysPickKeywords = [
    "today's pick",
    "todays pick",
    "today pick",
    "what's today",
    "whats today",
    "pick today",
    "our pick",
    "the pick",
  ];

  if (todaysPickKeywords.some((kw) => lower.includes(kw))) {
    return {
      type: "todays_picks",
      needsWebSearch: false,
      needsBettingData: false,
      needsTodaysPicks: true,
      confidence: "high",
    };
  }

  // Performance/stats questions
  const performanceWords = [
    "win", "wins", "winning", "won",
    "lose", "loss", "losses",
    "profit", "roi", "record", "stats",
    "performance", "history", "results",
  ];

  const personalContext = 
    lower.includes("my ") ||
    lower.includes("our ") ||
    lower.includes("platform") ||
    lower.includes("here");

  const hasPerformanceWord = performanceWords.some((w) => lower.includes(w));

  if (personalContext && hasPerformanceWord) {
    return {
      type: "betting_stats",
      needsWebSearch: false,
      needsBettingData: true,
      needsTodaysPicks: false,
      confidence: "high",
    };
  }

  // Direct search requests
  const directSearchRequests = [
    "search for",
    "google",
    "look up",
    "find info about",
    "research",
  ];

  if (directSearchRequests.some((req) => lower.includes(req))) {
    return {
      type: "sports_research",
      needsWebSearch: true,
      needsBettingData: false,
      needsTodaysPicks: false,
      confidence: "high",
    };
  }

  // Default
  return {
    type: "general_question",
    needsWebSearch: false,
    needsBettingData: false,
    needsTodaysPicks: false,
    confidence: "low",
  };
}

/**
 * Search web using Tavily API
 */
async function searchWeb(
  query: string,
  history: ChatMessage[] = []
): Promise<SearchResult[]> {
  const tavilyApiKey = process.env["TAVILY_API_KEY"];

  if (!tavilyApiKey) {
    console.log("[PREQICT_SEARCH] ⚠️ TAVILY_API_KEY not configured");
    return [];
  }

  try {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        api_key: tavilyApiKey,
        query,
        max_results: 5,
        include_answer: false,
        include_images: false,
        search_depth: "basic",
      }),
    });

    if (!response.ok) {
      console.error(`[PREQICT_SEARCH] ❌ API error: ${response.status}`);
      return [];
    }

    const data = (await response.json()) as any;

    if (!data.results || data.results.length === 0) {
      console.log("[PREQICT_SEARCH] ⚠️ No results found");
      return [];
    }

    const results: SearchResult[] = data.results.map((result: any) => ({
      title: result.title || "Untitled",
      url: result.url || "",
      snippet: (result.content || "").substring(0, 200),
      source: result.url ? new URL(result.url).hostname : "Unknown",
      date: result.published_date,
    }));

    console.log(`[PREQICT_SEARCH] ✅ Found ${results.length} results`);
    return results;
  } catch (error) {
    console.error("[PREQICT_SEARCH] ❌ Error:", error);
    return [];
  }
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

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
  } else if (action === "preqict") {
    // PREQICT CHAT
    const { message, history = [] } = req.body;

    console.log(`[PREQICT_API] User: "${message?.substring(0, 100)}"`);

    // Validate input
    if (!message || typeof message !== "string") {
      return res.status(400).json({
        status: "error",
        reply: "Message is required",
        searchPerformed: false,
      });
    }

    if (message.length > 1000) {
      return res.status(400).json({
        status: "error",
        reply: "Message is too long (max 1000 characters)",
        searchPerformed: false,
      });
    }

    if (!Array.isArray(history)) {
      return res.status(400).json({
        status: "error",
        reply: "Invalid history format",
        searchPerformed: false,
      });
    }

    // Check API keys
    const groqApiKey = process.env.GROQ_API_KEY;
    if (!groqApiKey) {
      return res.status(500).json({
        status: "error",
        reply: "AI service is not configured. Please contact support.",
        searchPerformed: false,
      });
    }

    try {
      // STEP 1: Detect intent
      const intent = detectIntent(message, history);
      console.log(`[PREQICT_API] Intent: ${intent.type} | Confidence: ${intent.confidence}`);

      // STEP 1.5: Extract user preferences
      const userPreferences = {
        prefersWebSearch: history.some((m: any) =>
          m.role === "user" &&
          (m.content.toLowerCase().includes("search") ||
           m.content.toLowerCase().includes("google") ||
           m.content.toLowerCase().includes("look up"))
        ),
        prefersLocalData: history.some((m: any) =>
          m.role === "user" &&
          (m.content.toLowerCase().includes("our picks") ||
           m.content.toLowerCase().includes("platform") ||
           m.content.toLowerCase().includes("dashboard"))
        ),
      };

      let searchResults: any[] = [];
      let bettingStats: any = null;
      let detailedPicks: any[] = [];
      let todaysPicksResult: any = null;
      let daysPast: number | undefined = undefined;

      // STEP 2: Fetch data based on intent
      if (intent.needsWebSearch) {
        console.log("[PREQICT_API] 🔍 Performing web search...");
        searchResults = await searchWeb(message, history);
      }

      if (intent.needsTodaysPicks) {
        console.log("[PREQICT_API] 📅 Fetching today's picks...");
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, "0");
        const day = String(now.getDate()).padStart(2, "0");
        const today = `${year}-${month}-${day}`;

        const { data, error } = await supabase
          .from("daily_picks")
          .select("pick_date, sport_title, home_team, away_team, selection, line, odds, confidence, status, profit, edge, commence_time")
          .eq("pick_date", today);

        if (!error && data && data.length > 0) {
          todaysPicksResult = {
            picks: data,
            status: "success",
            message: `Successfully retrieved ${data.length} pick(s) for today.`,
          };
        } else {
          todaysPicksResult = {
            picks: [],
            status: "empty",
            message: "No picks available for today yet.",
          };
        }
      }

      if (intent.needsBettingData) {
        console.log("[PREQICT_API] 📊 Fetching betting statistics...");
        
        // Extract date range
        const daysMatch = message.match(/(?:past|last)\s+(\d+)\s+days?/i);
        daysPast = daysMatch ? parseInt(daysMatch[1], 10) : undefined;

        // Build query
        let query = supabase
          .from("daily_picks")
          .select("status, odds, confidence, edge, profit, stake, sport_title, pick_date")
          .order("pick_date", { ascending: false });

        if (daysPast) {
          const now = new Date();
          const cutoffDate = new Date(now);
          cutoffDate.setDate(now.getDate() - daysPast);
          const cutoff = cutoffDate.toISOString().slice(0, 10);
          query = query.gte("pick_date", cutoff);
        }

        const { data: allPicks } = await query;

        if (allPicks && allPicks.length > 0) {
          const settledPicks = allPicks.filter((p: any) => p.status === "won" || p.status === "lost");
          const wins = allPicks.filter((p: any) => p.status === "won").length;
          const losses = allPicks.filter((p: any) => p.status === "lost").length;
          const pushes = allPicks.filter((p: any) => p.status === "push" || p.status === "void").length;
          const pendingPicks = allPicks.filter((p: any) => p.status === "pending").length;

          const winRate = settledPicks.length > 0 ? (wins / settledPicks.length) * 100 : 0;

          const picksWithOdds = allPicks.filter((p: any) => p.odds && p.odds > 0);
          const avgOdds = picksWithOdds.length > 0
            ? picksWithOdds.reduce((sum: number, p: any) => sum + p.odds, 0) / picksWithOdds.length
            : 0;

          const picksWithConfidence = allPicks.filter((p: any) => p.confidence && p.confidence > 0);
          const avgConfidence = picksWithConfidence.length > 0
            ? picksWithConfidence.reduce((sum: number, p: any) => sum + p.confidence, 0) / picksWithConfidence.length
            : 0;

          const totalProfit = allPicks.reduce((sum: number, p: any) => sum + (p.profit || 0), 0);
          const totalStaked = settledPicks.reduce((sum: number, p: any) => sum + (p.stake || 0), 0);
          const roi = totalStaked > 0 ? (totalProfit / totalStaked) * 100 : 0;

          const bySport: any = {};
          allPicks.forEach((p: any) => {
            if (!bySport[p.sport_title]) {
              bySport[p.sport_title] = { wins: 0, losses: 0, winRate: 0 };
            }
            if (p.status === "won") bySport[p.sport_title].wins++;
            if (p.status === "lost") bySport[p.sport_title].losses++;
          });

          Object.keys(bySport).forEach((sport) => {
            const total = bySport[sport].wins + bySport[sport].losses;
            bySport[sport].winRate = total > 0 ? (bySport[sport].wins / total) * 100 : 0;
          });

          bettingStats = {
            totalPicks: allPicks.length,
            settledPicks: settledPicks.length,
            wins,
            losses,
            pushes,
            pendingPicks,
            winRate,
            avgOdds,
            avgConfidence,
            totalProfit,
            roi,
            bySport,
          };

          // Fetch sample picks
          const sampleSize = intent.type === "pick_analysis" ? 10 : 5;
          let sampleQuery = supabase
            .from("daily_picks")
            .select("pick_date, sport_title, home_team, away_team, selection, line, odds, confidence, status, profit, edge")
            .order("pick_date", { ascending: false })
            .limit(sampleSize);

          if (intent.context) {
            sampleQuery = sampleQuery.eq("sport_title", intent.context);
          }

          const { data: samples } = await sampleQuery;
          detailedPicks = samples || [];
        }
      }

      // STEP 3: Build system prompt (truncated for brevity - using short version)
      let systemPrompt = `You are PreQict, a friendly sports research assistant. When unsure, ask clarifying questions. Never invent statistics.

Identity: PreQict, built by Edidiong Ekaette.
Admin contact: [Contact Admin on WhatsApp](https://wa.me/2349039147130) for access/technical issues only.

CRITICAL: Never invent team names or match details. Only use data provided below.`;

      // Add context
      if (todaysPicksResult) {
        if (todaysPicksResult.status === "success") {
          systemPrompt += `\n\n📅 Today's Picks (${todaysPicksResult.picks.length}):\n`;
          systemPrompt += todaysPicksResult.picks.map((p: any, i: number) =>
            `${i + 1}. ${p.sport_title} | ${p.home_team} vs ${p.away_team} - ${p.selection} ${p.line} @ ${p.odds}`
          ).join("\n");
        } else {
          systemPrompt += `\n\n📅 ${todaysPicksResult.message}`;
        }
      }

      if (bettingStats) {
        const rangeLabel = daysPast ? `Past ${daysPast} Days` : "Complete Historical";
        const sportBreakdown = Object.entries(bettingStats.bySport)
          .map(([sport, data]: any) => `${sport}: ${data.wins}W-${data.losses}L (${data.winRate.toFixed(0)}%)`)
          .join(", ");

        systemPrompt += `\n\n📊 ${rangeLabel} Performance:
• Record: ${bettingStats.wins}W-${bettingStats.losses}L-${bettingStats.pushes}P
• Win Rate: ${bettingStats.winRate.toFixed(1)}%
• ROI: ${bettingStats.roi.toFixed(1)}%
• By Sport: ${sportBreakdown}`;

        if (detailedPicks.length > 0) {
          systemPrompt += `\n\n📝 Sample Picks (${detailedPicks.length}):\n`;
          systemPrompt += detailedPicks.map((p: any, i: number) =>
            `${i + 1}. ${p.pick_date} | ${p.sport_title} - ${p.home_team} vs ${p.away_team} @ ${p.odds} (${p.status})`
          ).join("\n");
        }
      }

      if (searchResults.length > 0) {
        systemPrompt += `\n\n📰 Web Search Results:\n`;
        systemPrompt += searchResults.map((r: any, i: number) =>
          `${i + 1}. ${r.title} (${r.source})\n${r.snippet}\n${r.url}`
        ).join("\n\n");
      }

      // Add clarification hints
      if (intent.confidence === "low") {
        systemPrompt += `\n\n⚠️ CLARIFICATION NEEDED: Ask the user to clarify what they want.`;
      } else if (intent.confidence === "medium") {
        systemPrompt += `\n\n💡 This question might be ambiguous. Consider asking for clarification.`;
      }

      // STEP 4: Call AI
      const reply = await chatWithAI(systemPrompt, message, groqApiKey, history);

      // STEP 5: Prepare response
      const sources = searchResults
        .slice(0, 3)
        .map((r: any) => ({
          title: r.title,
          url: r.url,
          source: r.source,
        }));

      if (sources.length > 0) {
        return res.status(200).json({
          status: "ok",
          reply,
          searchPerformed: searchResults.length > 0,
          sources,
        });
      }

      return res.status(200).json({
        status: "ok",
        reply,
        searchPerformed: searchResults.length > 0,
      });

    } catch (error: any) {
      console.error("[PREQICT_API] Fatal error:", error);

      if (error.message?.includes("rate_limit") || error.message?.includes("TPM")) {
        return res.status(429).json({
          status: "error",
          reply: "I'm getting too many requests right now. Please try again in a moment.",
          searchPerformed: false,
        });
      }

      return res.status(500).json({
        status: "error",
        reply: "I ran into an issue. Please try rephrasing your question.",
        searchPerformed: false,
      });
    }
  } else {
    return res.status(400).json({ error: "Invalid action. Use 'create', 'delete', 'montecarlo', or 'preqict'" });
  }
}
