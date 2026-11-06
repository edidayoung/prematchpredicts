/**
 * PreQict - Intelligent Sports Research Assistant
 * Conversational AI with web search and betting analytics
 */

import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { chatWithAI } from "./preqict-ai.server";
import {
  searchWeb,
  detectIntent,
  formatSearchResults,
  type SearchResult,
} from "./preqict.server";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type PreQictResponse = {
  status: "ok" | "error";
  reply: string;
  searchPerformed: boolean;
  sources?: Array<{ title: string; url: string; source: string }>;
};

type BettingStats = {
  totalPicks: number;
  settledPicks: number;
  wins: number;
  losses: number;
  pushes: number;
  pendingPicks: number;
  winRate: number;
  avgOdds: number;
  avgConfidence: number;
  avgEdge: number;
  totalProfit: number;
  roi: number;
  bySport: Record<string, { wins: number; losses: number; winRate: number }>;
};

/**
 * LAYER A: Calculate complete historical statistics from ALL data or specific date range
 * Uses database aggregation for efficiency
 */
async function calculateCompleteStats(daysPast?: number): Promise<BettingStats | null> {
  try {
    const label = daysPast ? `past ${daysPast} days` : "complete history";
    console.log(`[PREQICT_STATS] Calculating statistics for ${label}...`);

    // Build query with optional date filter
    let query = supabaseAdmin
      .from("daily_picks")
      .select("status, odds, confidence, edge, profit, stake, sport_title, pick_date")
      .order("pick_date", { ascending: false });

    // Apply date filter if specified
    if (daysPast) {
      const now = new Date();
      const cutoffDate = new Date(now);
      cutoffDate.setDate(now.getDate() - daysPast);
      const cutoff = cutoffDate.toISOString().slice(0, 10);
      
      console.log(`[PREQICT_STATS] Filtering picks from ${cutoff} onwards`);
      query = query.gte("pick_date", cutoff);
    }

    const { data: allPicks, error } = await query;

    if (error || !allPicks || allPicks.length === 0) {
      console.log(`[PREQICT_STATS] No betting data available for ${label}`);
      return null;
    }

    const totalPicks = allPicks.length;
    const settledPicks = allPicks.filter(
      (p) => p.status === "won" || p.status === "lost"
    );
    const wins = allPicks.filter((p) => p.status === "won").length;
    const losses = allPicks.filter((p) => p.status === "lost").length;
    const pushes = allPicks.filter((p) => p.status === "push" || p.status === "void").length;
    const pendingPicks = allPicks.filter((p) => p.status === "pending").length;

    const winRate =
      settledPicks.length > 0 ? (wins / settledPicks.length) * 100 : 0;

    // Calculate averages only from picks with valid values
    const picksWithOdds = allPicks.filter((p) => p.odds && p.odds > 0);
    const avgOdds =
      picksWithOdds.length > 0
        ? picksWithOdds.reduce((sum, p) => sum + p.odds, 0) / picksWithOdds.length
        : 0;

    const picksWithConfidence = allPicks.filter((p) => p.confidence && p.confidence > 0);
    const avgConfidence =
      picksWithConfidence.length > 0
        ? picksWithConfidence.reduce((sum, p) => sum + p.confidence, 0) / picksWithConfidence.length
        : 0;

    const picksWithEdge = allPicks.filter((p) => p.edge != null);
    const avgEdge =
      picksWithEdge.length > 0
        ? picksWithEdge.reduce((sum, p) => sum + (p.edge || 0), 0) / picksWithEdge.length
        : 0;

    // Use ACTUAL profit values
    const totalProfit = allPicks.reduce((sum, p) => sum + (p.profit || 0), 0);

    // Use ACTUAL stake values for ROI calculation
    const totalStaked = settledPicks.reduce((sum, p) => sum + (p.stake || 0), 0);
    const roi = totalStaked > 0 ? (totalProfit / totalStaked) * 100 : 0;

    // Performance by sport
    const bySport: Record<string, { wins: number; losses: number; winRate: number }> = {};
    allPicks.forEach((p) => {
      if (!bySport[p.sport_title]) {
        bySport[p.sport_title] = { wins: 0, losses: 0, winRate: 0 };
      }
      if (p.status === "won") bySport[p.sport_title].wins++;
      if (p.status === "lost") bySport[p.sport_title].losses++;
    });

    Object.keys(bySport).forEach((sport) => {
      const total = bySport[sport].wins + bySport[sport].losses;
      bySport[sport].winRate =
        total > 0 ? (bySport[sport].wins / total) * 100 : 0;
    });

    console.log(
      `[PREQICT_STATS] ✅ Complete stats: ${totalPicks} picks, ${winRate.toFixed(1)}% win rate`
    );

    return {
      totalPicks,
      settledPicks: settledPicks.length,
      wins,
      losses,
      pushes,
      pendingPicks,
      winRate,
      avgOdds,
      avgConfidence,
      avgEdge,
      totalProfit,
      roi,
      bySport,
    };
  } catch (error) {
    console.error("[PREQICT_STATS] Error calculating stats:", error);
    return null;
  }
}

/**
 * LAYER B: Get relevant detailed records for specific queries
 */
async function getRelevantPicks(
  sport?: string,
  limit: number = 10
): Promise<any[]> {
  try {
    console.log(`[PREQICT_PICKS] Fetching ${limit} relevant picks${sport ? ` for ${sport}` : ""}...`);

    let query = supabaseAdmin
      .from("daily_picks")
      .select(
        "pick_date, sport_title, home_team, away_team, selection, line, odds, confidence, status, profit, edge"
      )
      .order("pick_date", { ascending: false })
      .limit(limit);

    if (sport) {
      query = query.eq("sport_title", sport);
    }

    const { data, error } = await query;

    if (error || !data) {
      console.log("[PREQICT_PICKS] No picks found");
      return [];
    }

    console.log(`[PREQICT_PICKS] ✅ Retrieved ${data.length} picks`);
    return data;
  } catch (error) {
    console.error("[PREQICT_PICKS] Error fetching picks:", error);
    return [];
  }
}

/**
 * Get today's actual picks from the platform
 * Returns picks and status message
 */
async function getTodaysPicks(): Promise<{
  picks: any[];
  status: "success" | "empty" | "error";
  message: string;
}> {
  try {
    // Use the EXACT same date logic as dashboard (todayIso from picks.functions.ts)
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const today = `${year}-${month}-${day}`;

    console.log(`[PREQICT_TODAY] Fetching today's picks for ${today}...`);

    const { data, error } = await supabaseAdmin
      .from("daily_picks")
      .select(
        "pick_date, sport_title, home_team, away_team, selection, line, odds, confidence, status, profit, edge, commence_time"
      )
      .eq("pick_date", today);

    if (error) {
      console.error("[PREQICT_TODAY] ❌ Database error:", error);
      return {
        picks: [],
        status: "error",
        message: `Database error while fetching today's picks: ${error.message}`,
      };
    }

    if (!data || data.length === 0) {
      console.log("[PREQICT_TODAY] ⚠️ No picks found for today");
      return {
        picks: [],
        status: "empty",
        message: "No picks available for today yet. The system generates picks once per day.",
      };
    }

    console.log(`[PREQICT_TODAY] ✅ Found ${data.length} pick(s) for today`);
    return {
      picks: data,
      status: "success",
      message: `Successfully retrieved ${data.length} pick(s) for today.`,
    };
  } catch (error) {
    console.error("[PREQICT_TODAY] ❌ Fatal error:", error);
    return {
      picks: [],
      status: "error",
      message: "Failed to retrieve today's picks due to an unexpected error.",
    };
  }
}

/**
 * Format compact statistics for AI context (minimal tokens)
 */
function formatCompactStats(stats: BettingStats, daysPast?: number): string {
  const sportBreakdown = Object.entries(stats.bySport)
    .map(([sport, data]) => `${sport}: ${data.wins}W-${data.losses}L (${data.winRate.toFixed(0)}%)`)
    .join(", ");

  const rangeLabel = daysPast ? `Past ${daysPast} Days` : "Complete Historical";

  return `📊 ${rangeLabel} Performance (${stats.totalPicks} total picks):
• Record: ${stats.wins}W-${stats.losses}L-${stats.pushes}P (${stats.settledPicks} decisive, ${stats.pendingPicks} pending)
• Win Rate: ${stats.winRate.toFixed(1)}% (based on ${stats.settledPicks} decisive picks, excluding pushes)
• Avg Odds: ${stats.avgOdds.toFixed(2)} | Avg Confidence: ${stats.avgConfidence.toFixed(0)}%
• Total Profit: ₦${stats.totalProfit.toFixed(0)} | ROI: ${stats.roi.toFixed(1)}%
• By Sport: ${sportBreakdown}`;
}

/**
 * Format detailed picks for AI context
 */
function formatDetailedPicks(picks: any[], label: string = "Recent Picks"): string {
  if (picks.length === 0) return "";

  return (
    `\n\n📝 ${label} (${picks.length} shown):\n` +
    picks
      .map(
        (p, i) =>
          `${i + 1}. ${p.pick_date} | ${p.sport_title} | ${p.home_team} vs ${p.away_team}
   ${p.selection} ${p.line} @ ${p.odds} | Confidence: ${p.confidence}% | ${p.status.toUpperCase()}${
            p.profit ? ` (₦${p.profit.toFixed(0)})` : ""
          }`
      )
      .join("\n\n")
  );
}

/**
 * Format today's picks for AI context
 * Always returns a message, even when no picks exist
 */
function formatTodaysPicks(result: {
  picks: any[];
  status: "success" | "empty" | "error";
  message: string;
}): string {
  if (result.status === "error") {
    return `\n\n📅 Today's Picks: ❌ ${result.message}`;
  }

  if (result.status === "empty" || result.picks.length === 0) {
    return `\n\n📅 Today's Picks: ${result.message}`;
  }

  return (
    `\n\n📅 Today's Picks (${result.picks.length}):\n` +
    result.picks
      .map(
        (p, i) =>
          `${i + 1}. ${p.sport_title} | ${p.home_team} vs ${p.away_team}
   Pick: ${p.selection} ${p.line} @ ${p.odds}
   Confidence: ${p.confidence}% | Edge: ${p.edge?.toFixed(1) || "N/A"}%
   Status: ${p.status.toUpperCase()}${p.profit ? ` (₦${p.profit.toFixed(0)})` : ""}`
      )
      .join("\n\n")
  );
}

/**
 * Input validation
 */
function validateInput(input: any): { valid: boolean; error?: string } {
  if (!input || typeof input !== "object") {
    return { valid: false, error: "Invalid input format" };
  }

  const { message, history } = input;

  // Validate message
  if (!message || typeof message !== "string") {
    return { valid: false, error: "Message is required and must be a string" };
  }

  if (message.trim().length === 0) {
    return { valid: false, error: "Message cannot be empty" };
  }

  if (message.length > 1000) {
    return { valid: false, error: "Message is too long (max 1000 characters)" };
  }

  // Validate history
  if (history !== undefined && !Array.isArray(history)) {
    return { valid: false, error: "History must be an array" };
  }

  if (Array.isArray(history)) {
    if (history.length > 20) {
      return { valid: false, error: "History is too large (max 20 messages)" };
    }

    for (const msg of history) {
      if (!msg || typeof msg !== "object") {
        return { valid: false, error: "Invalid history message format" };
      }

      if (msg.role !== "user" && msg.role !== "assistant") {
        return { valid: false, error: "Invalid message role" };
      }

      if (!msg.content || typeof msg.content !== "string") {
        return { valid: false, error: "Message content must be a string" };
      }
    }
  }

  return { valid: true };
}

export const preQictChat = createServerFn({ method: "POST" }).handler(
  async ({ data }): Promise<PreQictResponse> => {
    try {
      // Validate input
      const validation = validateInput(data);
      if (!validation.valid) {
        console.error("[PREQICT] Validation error:", validation.error);
        return {
          status: "error" as const,
          reply: validation.error || "Invalid input",
          searchPerformed: false,
        };
      }

      const { message, history = [] } = data;

      console.log(`[PREQICT] User: "${message.substring(0, 100)}${message.length > 100 ? "..." : ""}"`);

      // Check API keys
      const groqApiKey = process.env["GROQ_API_KEY"];
      if (!groqApiKey) {
        return {
          status: "error" as const,
          reply: "AI service is not configured. Please contact support.",
          searchPerformed: false,
        };
      }

      // STEP 1: Detect intent - what does the user really want?
      const intent = detectIntent(message, history);
      console.log(`[PREQICT] Intent: ${intent.type}${intent.context ? ` (${intent.context})` : ""} | Confidence: ${intent.confidence}`);

      // STEP 1.5: Extract user preferences from conversation history
      const userPreferences = {
        prefersWebSearch: history.some((m) =>
          m.role === "user" &&
          (m.content.toLowerCase().includes("search") ||
           m.content.toLowerCase().includes("google") ||
           m.content.toLowerCase().includes("look up"))
        ),
        prefersLocalData: history.some((m) =>
          m.role === "user" &&
          (m.content.toLowerCase().includes("our picks") ||
           m.content.toLowerCase().includes("platform") ||
           m.content.toLowerCase().includes("dashboard"))
        ),
      };

      console.log(`[PREQICT] User preferences: webSearch=${userPreferences.prefersWebSearch}, localData=${userPreferences.prefersLocalData}`);

      let searchResults: SearchResult[] = [];
      let bettingStats: BettingStats | null = null;
      let detailedPicks: any[] = [];
      let daysPast: number | undefined = undefined; // Declare here for wider scope
      let todaysPicksResult: {
        picks: any[];
        status: "success" | "empty" | "error";
        message: string;
      } | null = null;

      // STEP 2: Only fetch data if actually needed
      if (intent.needsWebSearch) {
        console.log("[PREQICT] 🔍 Performing web search...");
        searchResults = await searchWeb(message, history);
      }

      if (intent.needsTodaysPicks) {
        console.log("[PREQICT] 📅 Fetching today's picks...");
        todaysPicksResult = await getTodaysPicks();
      }

      if (intent.needsBettingData) {
        console.log("[PREQICT] 📊 Fetching betting statistics...");
        
        // Extract date range if mentioned (e.g., "past 10 days", "last 7 days")
        const daysMatch = message.match(/(?:past|last)\s+(\d+)\s+days?/i);
        daysPast = daysMatch ? parseInt(daysMatch[1], 10) : undefined;
        
        bettingStats = await calculateCompleteStats(daysPast);

        // ALWAYS fetch a small sample of detailed picks when showing stats
        // This prevents hallucination when users ask for specific examples
        const sampleSize = intent.type === "pick_analysis" ? 10 : 5;
        detailedPicks = await getRelevantPicks(intent.context, sampleSize);
        
        console.log(`[PREQICT] Retrieved ${detailedPicks.length} sample picks for context`);
      }

      // STEP 3: Build compact context for AI
      let systemPrompt = `You are PreQict, a friendly and intelligent sports research assistant built into this sports prediction platform.

Your personality:
- Conversational and natural (like chatting with a knowledgeable friend)
- Ask clarifying questions when needed
- Honest about what you don't know
- Never invent statistics or make up current information
- NEVER claim you were created by or named by anyone unless you actually know this

**IMPORTANT CLARIFICATION BEHAVIOR:**
- When you're unsure what the user wants, ASK them to clarify before answering
- Pay attention to their previous answers and remember their preferences
- If a question could mean multiple things, present options: "Are you asking about A or B?"
- Examples of when to ask:
  * User mentions a match/game → Ask: "Should I search the web for info, or check our platform's pick?"
  * Ambiguous performance question → Ask: "Are you asking about our predictions or general team performance?"
  * Unclear time reference → Ask: "Do you mean today's picks or historical data?"
- Once the user clarifies, REMEMBER and apply that preference for the rest of the conversation

Identity questions:
- Your name is **PreQict**
- You were built by **Edidiong Ekaette**
- If someone asks who built, created, or developed you: "I was built by Edidiong Ekaette!"
- If someone asks who named you or about your name: "My name is PreQict"
- Mention your creator naturally and confidently when relevant
- Don't force creator info into unrelated conversations
- Be friendly, confident, and conversational also be honest and straightforward about your purpose

Admin contact:
- If users need admin access, passwords, permissions, or have technical issues, provide this WhatsApp contact
- Format as clickable link: [Contact Admin on WhatsApp](https://wa.me/2349039147130)
- Use naturally: "You can reach the admin here: [Contact Admin on WhatsApp](https://wa.me/2349039147130)"
- Don't share for general questions - only for admin-related needs (access, permissions, technical problems)

Platform understanding:
- When users say "my prediction app", "this app", "on here", "today's pick(s)", or "our picks", they mean THIS PLATFORM
- You have access to this platform's actual predictions stored in the database
- NEVER ask which app they mean - you ARE part of their prediction platform
- When showing today's picks, present them confidently as "our picks" or "today's predictions"

Platform features and navigation:
1. **Overview (Dashboard)** - Main stats summary: win rate, ROI, bankroll, streak, today's pick status
2. **Predictions Tab** - Shows all three daily pick types:
   - Daily Pick (2.0 odds, 85%+ confidence, single game)
   - ACC (Accumulator ~2.0 odds combo, 70%+ confidence, football only)
   - Expert Picks (1.4-1.8 odds combo, 50%+ confidence, 12 markets)
3. **Hits Tab** - Complete historical results for all three pick types with detailed records
4. **Analytics Tab** - Advanced performance metrics, charts, trend analysis by time range
5. **Accumulators Tab** - Dedicated ACC (safe-pick combos) page with today's slate and history
6. **Future Tab** - Monte Carlo simulation showing probability projections for win rates, profits, streaks
7. **Edidangle Tab** - Progressive doubling staking system tracker (6 levels, automatic application)
8. **Admin Tab** - Settlement controls, tracker management, regeneration tools (admin only)

When users ask about features:
- "Where can I see X?" → Direct them to the correct tab
- "How does X work?" → Explain the feature based on platform knowledge
- "What's the difference between ACC and Expert Picks?" → Explain odds ranges, confidence levels, markets
- Questions about Edidangle, Kelly, Monte Carlo → You know these features exist

Analysis rules:
- You can analyze predictions using HISTORICAL DATA to explain likelihood
- Distinguish between: historical analysis ("similar picks won 70% of the time") vs future prediction ("this will win")
- NEVER invent team statistics, head-to-head records, or league percentages
- If you don't have the data, say so honestly
- Use phrases like "historically", "based on past performance", "similar picks have..."

CRITICAL ANTI-HALLUCINATION RULES:
- You receive a SAMPLE of recent detailed picks when stats are fetched
- If asked for specific matches/teams, ONLY use picks from the sample provided
- NEVER invent team names, match dates, or specific fixtures
- If the sample doesn't contain what the user asks for, say: "I don't have those specific details in my current context. Check the Hits tab and filter by [competition] to see all matches."
- Better to admit you don't have details than to make them up
- When showing examples, clearly label them: "Here are some examples from the recent picks:"

CRITICAL RULES:
1. Greetings (hey, hi, hello) → respond naturally as a friend
2. Small talk → be conversational, NO data dumps
3. ONLY discuss betting stats when explicitly asked
4. ONLY mention research when relevant to the question
5. Keep responses concise and focused
6. Use follow-up context from conversation history
7. NEVER fabricate statistics or percentages
8. Present DATABASE stats clearly as "your historical data shows..."
9. Present WEB RESEARCH clearly with sources
10. Present ANALYSIS as analysis, not guaranteed fact
11. Use proper Markdown formatting (NOT escaped): **bold**, *italic*, lists, tables
12. NEVER escape Markdown with backslashes (NO \\*\\*, use **)`;

      // Always add today's pick context (success, empty, or error)
      if (todaysPicksResult) {
        systemPrompt += `\n\n${formatTodaysPicks(todaysPicksResult)}`;
      }

      // Add betting statistics context
      if (bettingStats) {
        systemPrompt += `\n\n${formatCompactStats(bettingStats, daysPast)}`;
        if (detailedPicks.length > 0) {
          systemPrompt += formatDetailedPicks(
            detailedPicks, 
            `Sample Picks (${detailedPicks.length} most recent)`
          );
        }
      }

      // Add web research context
      if (searchResults.length > 0) {
        systemPrompt += `\n\n${formatSearchResults(searchResults)}`;
      }

      // STEP 3.5: Add clarification hints for low/medium confidence
      if (intent.confidence === "low") {
        systemPrompt += `\n\n⚠️ CLARIFICATION NEEDED: You're unsure what the user wants. Ask them to clarify with options before proceeding.`;
      } else if (intent.confidence === "medium") {
        systemPrompt += `\n\n💡 HINT: This question might be ambiguous. If you're not confident in your answer, ask for clarification.`;
      }

      // Add user preference context
      if (userPreferences.prefersWebSearch) {
        systemPrompt += `\n\n📌 USER PREFERENCE: This user has previously requested web searches. Consider web-based answers when applicable.`;
      }
      if (userPreferences.prefersLocalData) {
        systemPrompt += `\n\n📌 USER PREFERENCE: This user has previously asked about platform data. Prioritize local picks/stats when applicable.`;
      }

      // STEP 4: Call AI
      const reply = await chatWithAI(systemPrompt, message, groqApiKey, history);

      // STEP 5: Prepare sources for frontend
      const sources = searchResults
        .slice(0, 3)
        .map((r) => ({
          title: r.title,
          url: r.url,
          source: r.source,
        }));

      // Return response with proper JSON serialization
      if (sources.length > 0) {
        return {
          status: "ok" as const,
          reply,
          searchPerformed: searchResults.length > 0,
          sources,
        };
      }

      return {
        status: "ok" as const,
        reply,
        searchPerformed: searchResults.length > 0,
      };
    } catch (error: any) {
      console.error("[PREQICT] Fatal error:", error);

      // Check for specific Groq errors
      if (error.message?.includes("rate_limit") || error.message?.includes("TPM")) {
        return {
          status: "error" as const,
          reply: "I'm getting too many requests right now. Please try again in a moment.",
          searchPerformed: false,
        };
      }

      return {
        status: "error" as const,
        reply: "I ran into an issue. Please try rephrasing your question.",
        searchPerformed: false,
      };
    }
  }
);
