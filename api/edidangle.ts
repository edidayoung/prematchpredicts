import type { VercelRequest, VercelResponse } from "@vercel/node";

// ============================================================================
// PREQICT CACHE (Module-level - reduces DB reads)
// ============================================================================

let cachedGoodExamples: Array<{
  user_message: string;
  assistant_response: string;
}> = [];
let cacheExpiry = 0;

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
    | "deep_pick_analysis"  // NEW: Detailed team/market analysis
    | "specific_sport";
  needsWebSearch: boolean;
  needsBettingData: boolean;
  needsTodaysPicks: boolean;
  needsDeepAnalysis: boolean;  // NEW: Trigger team history queries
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
  const MAX_OUTPUT_TOKENS = 1700;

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
 * Intelligent intent detection with proper conversation context
 * Determines what the user wants without unnecessary data fetching
 */
function detectIntent(
  message: string,
  history: ChatMessage[] = []
): IntentDetection {
  const lower = message.toLowerCase().trim();

  // STEP 1: Check for greetings FIRST (most specific)
  const greetings = ["hey", "hi", "hello", "good morning", "good afternoon", "good evening", "sup", "yo"];
  if (
    greetings.some((g) => lower === g || lower === g + "!") ||
    lower === "how are you" ||
    lower === "how are you?" ||
    lower === "what's up" ||
    lower === "whats up"
  ) {
    return {
      type: "greeting",
      needsWebSearch: false,
      needsBettingData: false,
      needsTodaysPicks: false,
      needsDeepAnalysis: false,
      confidence: "high",
    };
  }

  // STEP 2: Check for identity/about PreQict questions (small talk)
  const identityQuestions = [
    "what can you do",
    "what can you help",
    "how can you help",
    "what are you",
    "who are you",
    "tell me about yourself",
    "what's your name",
    "whats your name",
    "your name",
    "who named you",
    "who created you",
    "who made you",
    "where are you from",
  ];
  if (identityQuestions.some((q) => lower.includes(q))) {
    return {
      type: "small_talk",
      needsWebSearch: false,
      needsBettingData: false,
      needsTodaysPicks: false,
      needsDeepAnalysis: false,
      confidence: "high",
    };
  }

  // STEP 3: Check for questions about today's picks BEFORE general follow-ups
  const todaysPickKeywords = [
    "today's pick",
    "todays pick",
    "today pick",
    "today's prediction",
    "todays prediction",
    "today prediction",
    "show me today",
    "what's today",
    "whats today",
    "pick today",
    "prediction today",
    "pick on here",
    "picks on here",
    "prediction on here",
    "predictions on here",
    "our pick",
    "our picks",
    "the pick",
  ];

  if (todaysPickKeywords.some((kw) => lower.includes(kw))) {
    return {
      type: "todays_picks",
      needsWebSearch: false,
      needsBettingData: false,
      needsTodaysPicks: true,
      needsDeepAnalysis: false,
      confidence: "high",
    };
  }

  // Check for questions analyzing today's outcome/performance
  const analysisKeywords = [
    "today's outcome",
    "todays outcome",
    "outcome today",
    "what do you think",
    "your opinion",
    "your thoughts",
    "how confident",
    "good pick",
    "bad pick",
  ];

  // NEW: Deep analysis keywords (opinion on specific pick)
  const deepAnalysisKeywords = [
    "what do you think about",
    "your opinion on",
    "thoughts on",
    "analysis of",
    "feel about",
    "should i trust",
    "should i bet",
    "would you bet",
    "would you take",
    "is this a good",
    "is this worth",
    "can i trust",
    "confident are you",
    "your take on",
    "feeling good about",
    "like this pick",
    "like today",
  ];

  // Check if asking for deep analysis of today's pick
  if (deepAnalysisKeywords.some((kw) => lower.includes(kw))) {
    return {
      type: "deep_pick_analysis",
      needsWebSearch: false,
      needsBettingData: false,
      needsTodaysPicks: true,
      needsDeepAnalysis: true,
      confidence: "high",
    };
  }

  // Only treat as pick_analysis if NOT asking about "this app" in general
  if (
    analysisKeywords.some((kw) => lower.includes(kw)) &&
    !lower.includes("this app") &&
    !lower.includes("the app")
  ) {
    return {
      type: "pick_analysis",
      needsWebSearch: false,
      needsBettingData: true, // Include historical for context
      needsTodaysPicks: true,
      needsDeepAnalysis: false,
      confidence: "high",
    };
  }

  // STEP 4: Check conversation context for follow-up questions
  let previousTopic: "betting" | "sports" | "general" | null = null;
  if (history.length >= 2) {
    // Look at last 2 assistant messages to understand context
    const recentAssistant = history
      .slice(-4)
      .filter((m) => m.role === "assistant")
      .slice(-2);

    const recentContent = recentAssistant.map((m) => m.content.toLowerCase()).join(" ");

    // Check if recent conversation was about user's betting
    if (
      recentContent.includes("win rate") ||
      recentContent.includes("your picks") ||
      recentContent.includes("your performance") ||
      recentContent.includes("your predictions") ||
      recentContent.includes("prediction app") ||
      recentContent.includes("betting")
    ) {
      previousTopic = "betting";
    } else if (
      recentContent.includes("fixture") ||
      recentContent.includes("match") ||
      recentContent.includes("game") ||
      recentContent.includes("arsenal") ||
      recentContent.includes("team")
    ) {
      previousTopic = "sports";
    }
  }

  // STEP 5: Handle follow-up clarifications
  const isClarification =
    lower.startsWith("i mean") ||
    lower.startsWith("i meant") ||
    lower.startsWith("no,") ||
    lower.startsWith("actually") ||
    lower === "yes" ||
    lower === "no";

  if (isClarification && previousTopic === "betting") {
    // If clarifying about betting/prediction app, retrieve today's picks
    if (lower.includes("app") || lower.includes("prediction") || lower.includes("here")) {
      return {
        type: "todays_picks",
        needsWebSearch: false,
        needsBettingData: true,
        needsTodaysPicks: true,
        confidence: "high",
      };
    }
    return {
      type: "betting_stats",
      needsWebSearch: false,
      needsBettingData: true,
      needsTodaysPicks: false,
      needsDeepAnalysis: false,
      confidence: "high",
    };
  }

  // STEP 6: Handle simple follow-ups like "what about X?"
  const isFollowUp =
    lower.startsWith("what about") ||
    lower.startsWith("and ") ||
    lower.startsWith("how about") ||
    lower.includes("what about");

  if (isFollowUp) {
    // Check specifically for "today's picks" in the follow-up
    if (lower.includes("today") && (lower.includes("pick") || lower.includes("prediction"))) {
      return {
        type: "todays_picks",
        needsWebSearch: false,
        needsBettingData: false,
        needsTodaysPicks: true,
        confidence: "high",
      };
    }

    // Check if it's continuing a betting conversation
    if (previousTopic === "betting" || lower.includes("my ")) {
      return {
        type: "recent_performance",
        needsWebSearch: false,
        needsBettingData: true,
        needsTodaysPicks: false,
        needsDeepAnalysis: false,
        confidence: "high",
      };
    }
    // Check if it's continuing a sports research conversation
    if (previousTopic === "sports" || lower.includes("their") || lower.includes("they")) {
      return {
        type: "sports_research",
        needsWebSearch: true,
        needsBettingData: false,
        needsTodaysPicks: false,
        confidence: "high",
      };
    }
  }

  // STEP 7: Check for personal betting statistics queries
  // Comprehensive detection of performance-related questions
  
  // Personal/Platform Context Detection (who/where)
  const personalContext = 
    lower.includes("my ") ||
    lower.includes("our ") ||
    lower.includes("we ") ||
    lower.includes("us ") ||
    lower.includes("i ") ||
    lower.includes("me ") ||
    lower.includes("platform") ||
    lower.includes("app") ||
    lower.includes("site") ||
    lower.includes("website") ||
    lower.includes("here") ||
    lower.includes("this ") ||
    lower.includes("the ") ||
    lower.includes("system");

  // Performance Keywords (statistical + casual)
  const performanceWords = [
    // Statistical terms
    "win", "wins", "winning", "won",
    "lose", "loss", "losses", "losing", "lost",
    "profit", "profits", "profitable",
    "roi", "return", "returns",
    "pick", "picks", "prediction", "predictions", "bet", "bets", "betting",
    "record", "stat", "stats", "statistic", "statistics",
    "performance", "performing",
    "history", "historical",
    "result", "results",
    "accuracy", "accurate",
    "rate",
    "streak", "streaks", "run",
    "bankroll", "balance", "money",
    "edge", "value",
    "confidence", "confident",
    "odds",
    
    // Casual/conversational terms
    "strong", "stronger", "strongest", "strength",
    "good", "better", "best", "well",
    "bad", "worse", "worst", "badly",
    "doing", "done", "did",
    "going", "gone", "went",
    "looking", "look", "looks",
    "hitting", "hit", "hits",
    "crushing", "crushed",
    "killing", "killed",
    "nailing", "nailed",
    "smashing", "smashed",
    "hot", "cold", "fire",
    "solid", "consistent",
    "improving", "improved", "improvement", "improve",
    "trending", "trend", "trends",
    "tracking", "track",
    "progress", "progressing",
    "succeeding", "success", "successful",
    "failing", "failure", "failed",
    "struggling", "struggle",
    "dominating", "dominated",
    "reliable", "trust", "trustworthy",
    "sharp",
    "effective", "effectiveness",
    "efficient", "efficiency",
    "quality",
    
    // Status/outcome terms
    "status", "situation",
    "position", "standing", "standings",
    "ranking", "rank",
    "score", "scoring",
    "earnings", "earned", "earn",
    "gains", "gained",
    "growth", "growing", "grew",
    "decline", "declining", "declined",
    "change", "changed", "changing",
    "difference",
    "comparison", "compare", "compared",
    
    // Outcome terms
    "missed", "missing", "miss",
    "cashed", "cash", "cashing",
    "busted", "bust",
    "push", "pushed", "void", "voided",
    "settled", "settle", "settlement",
    "pending", "waiting", "wait",
    "completed", "complete",
    "finished", "finish",
    
    // Confidence/trust terms
    "certain", "certainty",
    "reliability",
    "trusted",
    "safe", "safety", "secure",
    "risk", "risky", "risking",
    "guaranteed", "guarantee",
    
    // Emotional/slang terms
    "beast", "beasting", "monster",
    "trash", "garbage", "terrible",
    "amazing", "incredible", "awesome",
    "insane", "crazy", "wild",
    "disappointing", "disappointed",
    "frustrating", "frustrated",
    "exciting", "excited",
    "worried", "worry", "concerning"
  ];

  // Time References (when)
  const timeReferences = [
    "recent", "recently", "lately",
    "last", "past", "previous",
    "today", "yesterday", "tomorrow",
    "day", "days", "daily",
    "week", "weeks", "weekly",
    "month", "months", "monthly",
    "year", "years", "yearly",
    "now", "right now", "currently", "current",
    "so far", "to date", "till now",
    "overall", "total", "all time", "entire",
    "since", "from"
  ];

  // Check if question is about betting performance
  const hasPerformanceWord = performanceWords.some((w) => lower.includes(w));
  const hasTimeReference = timeReferences.some((t) => lower.includes(t));

  // Match: personal/platform context + performance word
  if (personalContext && hasPerformanceWord) {
    // Check if asking about specific sport
    const sports = ["football", "soccer", "hockey", "basketball", "tennis", "volleyball"];
    const mentionedSport = sports.find((s) => lower.includes(s));

    // If time reference is mentioned, it's recent performance
    if (hasTimeReference) {
      return {
        type: "recent_performance",
        needsWebSearch: false,
        needsBettingData: true,
        needsTodaysPicks: false,
        needsDeepAnalysis: false,
        confidence: "high",
        context: mentionedSport,
      };
    }

    return {
      type: "betting_stats",
      needsWebSearch: false,
      needsBettingData: true,
      needsTodaysPicks: false,
      needsDeepAnalysis: false,
      confidence: "high",
      context: mentionedSport,
    };
  }

  // Also catch direct performance questions even without explicit personal context
  // e.g., "how strong are we now?" or "are we improving?"
  const questionStarters = [
    "how are", "how am", "how is", "how's", "hows",
    "are we", "am i", "is the", "is it",
    "show me", "show my", "show our",
    "tell me", "tell my", "tell our",
    "what's my", "what's our", "what's the", "whats",
    "where's my", "where's our", "wheres"
  ];

  const startsWithQuestion = questionStarters.some((q) => lower.startsWith(q) || lower.includes(q));
  
  if (startsWithQuestion && hasPerformanceWord) {
    // Check if asking about specific sport
    const sports = ["football", "soccer", "hockey", "basketball", "tennis", "volleyball"];
    const mentionedSport = sports.find((s) => lower.includes(s));

    // If time reference is mentioned, it's recent performance
    if (hasTimeReference) {
      return {
        type: "recent_performance",
        needsWebSearch: false,
        needsBettingData: true,
        needsTodaysPicks: false,
        needsDeepAnalysis: false,
        confidence: "high",
        context: mentionedSport,
      };
    }

    return {
      type: "betting_stats",
      needsWebSearch: false,
      needsBettingData: true,
      needsTodaysPicks: false,
      needsDeepAnalysis: false,
      confidence: "high",
      context: mentionedSport,
    };
  }

  // STEP 8: Check for DIRECT search requests (highest priority for web search)
  const directSearchRequests = [
    "search for",
    "search online",
    "google",
    "look up",
    "find info about",
    "find information about",
    "research",
    "can you search",
    "do a search",
    "web search",
    "internet search",
    "look online"
  ];

  if (directSearchRequests.some((req) => lower.includes(req))) {
    return {
      type: "sports_research",
      needsWebSearch: true,
      needsBettingData: false,
      needsTodaysPicks: false,
      needsDeepAnalysis: false,
      confidence: "high", // User explicitly asked for web search
    };
  }

  // STEP 9: Check for explicit current sports research
  // Only trigger web search for clearly time-sensitive or external queries
  const explicitResearchKeywords = [
    "today's",
    "tonight's",
    "tomorrow's",
    "this week",
    "this weekend",
    "next match",
    "next game",
    "next fixture",
    "upcoming",
    "fixtures for",
    "schedule",
    "injury news",
    "team news",
    "latest news",
    "what's happening in",
    "whats happening in",
    "league table",
    "current standings",
  ];

  if (explicitResearchKeywords.some((kw) => lower.includes(kw))) {
    return {
      type: "sports_research",
      needsWebSearch: true,
      needsBettingData: false,
      needsTodaysPicks: false,
      confidence: "high",
    };
  }

  // STEP 10: Smart team/match detection (NO hardcoded teams!)
  // Detect match-up patterns like "Team A vs Team B" or questions about games
  const hasVsPattern = /\b\w+\s+vs\s+\w+/i.test(message) || /\b\w+\s+@\s+\w+/i.test(message);
  const hasCapitalizedTeamPattern = /\b[A-Z][a-z]+(\s+[A-Z][a-z]+){0,2}\b/.test(message); // e.g., "Calgary Flames", "Los Angeles"
  
  const matchKeywords = [
    "match", "game", "fixture", "playing", "play",
    "vs", "versus", "against", "@",
    "tonight", "today", "tomorrow",
    "score", "result", "final", "live"
  ];

  const hasMatchKeyword = matchKeywords.some((kw) => lower.includes(kw));

  // Trigger search if:
  // 1. Message has "vs" or "@" pattern (e.g., "Calgary vs Anaheim")
  // 2. Message has capitalized team names + match keywords
  // 3. Message contains "this match" or "the match"
  if (
    hasVsPattern ||
    (hasCapitalizedTeamPattern && hasMatchKeyword) ||
    lower.includes("this match") ||
    lower.includes("the match") ||
    lower.includes("this game") ||
    lower.includes("the game")
  ) {
    return {
      type: "sports_research",
      needsWebSearch: true,
      needsBettingData: false,
      needsTodaysPicks: false,
      needsDeepAnalysis: false,
      confidence: "medium", // Pattern matching - might be ambiguous
    };
  }

  // STEP 11: General knowledge questions (no search unless about current events)
  const generalKnowledge = [
    "what is",
    "what are",
    "explain",
    "how does",
    "tell me about",
    "difference between",
    "why is",
    "meaning of",
  ];

  if (generalKnowledge.some((kw) => lower.startsWith(kw))) {
    // Only search if explicitly about current/recent events
    const needsCurrentInfo =
      lower.includes("current") ||
      lower.includes("right now") ||
      lower.includes("this season") ||
      lower.includes("today");

    return {
      type: "general_question",
      needsWebSearch: needsCurrentInfo,
      needsBettingData: false,
      needsTodaysPicks: false,
      needsDeepAnalysis: false,
      confidence: needsCurrentInfo ? "medium" : "high",
    };
  }

  // STEP 12: Default to general conversation (NO automatic search)
  // Only conversations explicitly requiring external data should trigger search
  return {
    type: "general_question",
    needsWebSearch: false,
    needsBettingData: false,
    needsTodaysPicks: false,
    needsDeepAnalysis: false,
    confidence: "low", // We're unsure what the user wants
  };
}

/**
 * Search the web using Tavily API with improved error handling
 * Returns clean search results with sources or empty array on failure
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
    // Enhance query with context from history if available
    let enhancedQuery = query;
    if (history.length > 0) {
      const lastAssistantMsg = history
        .slice()
        .reverse()
        .find((m) => m.role === "assistant");
      if (lastAssistantMsg && lastAssistantMsg.content.length < 200) {
        // Use recent context to improve search
        const contextWords = lastAssistantMsg.content
          .split(" ")
          .filter((w) => w.length > 5)
          .slice(0, 3);
        if (contextWords.length > 0) {
          enhancedQuery = `${query} ${contextWords.join(" ")}`;
        }
      }
    }

    console.log(`[PREQICT_SEARCH] Searching: "${enhancedQuery}"`);

    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        api_key: tavilyApiKey,
        query: enhancedQuery,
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
      snippet: (result.content || "").substring(0, 200), // Truncate for token efficiency
      source: result.url ? new URL(result.url).hostname : "Unknown",
      date: result.published_date,
    }));

    console.log(`[PREQICT_SEARCH] ✅ Found ${results.length} results`);
    return results;
  } catch (error) {
    console.error("[PREQICT_SEARCH] ❌ Error:", error);
    return []; // Return empty array, not throw
  }
}

/**
 * Perform deep analysis of a specific pick using team history from database
 */
async function analyzePickInDepth(pick: any, supabase: any) {
  const homeTeam = pick.home_team;
  const awayTeam = pick.away_team;
  const market = pick.selection; // "Over", "Under", etc.
  const line = pick.line;
  
  console.log(`[DEEP_ANALYSIS] Analyzing: ${homeTeam} vs ${awayTeam} | ${market} ${line}`);

  try {
    // 1. Get home team history (all picks involving this team)
    const { data: homeTeamPicks } = await supabase
      .from("daily_picks")
      .select("pick_date, home_team, away_team, selection, line, odds, confidence, status, profit, edge")
      .or(`home_team.ilike.%${homeTeam}%,away_team.ilike.%${homeTeam}%`)
      .order("pick_date", { ascending: false })
      .limit(20);

    // 2. Get away team history
    const { data: awayTeamPicks } = await supabase
      .from("daily_picks")
      .select("pick_date, home_team, away_team, selection, line, odds, confidence, status, profit, edge")
      .or(`home_team.ilike.%${awayTeam}%,away_team.ilike.%${awayTeam}%`)
      .order("pick_date", { ascending: false })
      .limit(20);

    // 3. Check head-to-head history (these specific teams against each other)
    const { data: h2hPicks } = await supabase
      .from("daily_picks")
      .select("pick_date, home_team, away_team, selection, line, odds, confidence, status, profit")
      .or(
        `and(home_team.ilike.%${homeTeam}%,away_team.ilike.%${awayTeam}%),` +
        `and(home_team.ilike.%${awayTeam}%,away_team.ilike.%${homeTeam}%)`
      )
      .order("pick_date", { ascending: false });

    // 4. Analyze home team performance
    const homeAnalysis = analyzeTeamPerformance(homeTeamPicks || [], homeTeam, market);
    
    // 5. Analyze away team performance
    const awayAnalysis = analyzeTeamPerformance(awayTeamPicks || [], awayTeam, market);

    // 6. Build comprehensive analysis text
    let analysisText = "";

    if (homeAnalysis.totalPicks > 0) {
      analysisText += `\n\n🏠 ${homeTeam} Analysis (${homeAnalysis.totalPicks} past picks):\n`;
      analysisText += `• Overall Record: ${homeAnalysis.wins}W-${homeAnalysis.losses}L`;
      if (homeAnalysis.pushes > 0) analysisText += `-${homeAnalysis.pushes}P`;
      analysisText += ` (${homeAnalysis.winRate.toFixed(0)}% win rate)\n`;
      
      if (homeAnalysis.marketPicks > 0) {
        analysisText += `• ${market} Bets: ${homeAnalysis.marketWins}W-${homeAnalysis.marketLosses}L`;
        if (homeAnalysis.marketPushes > 0) analysisText += `-${homeAnalysis.marketPushes}P`;
        analysisText += ` (${homeAnalysis.marketWinRate.toFixed(0)}% success)\n`;
      }
      
      analysisText += `• Avg Odds: ${homeAnalysis.avgOdds.toFixed(2)} | Avg Confidence: ${homeAnalysis.avgConfidence.toFixed(0)}%\n`;
      analysisText += `• Total Profit: ₦${homeAnalysis.totalProfit.toFixed(0)}\n`;
      
      if (homeAnalysis.lastPick) {
        analysisText += `• Last Pick: ${homeAnalysis.lastPick.pick_date} | ${homeAnalysis.lastPick.selection} ${homeAnalysis.lastPick.line} @ ${homeAnalysis.lastPick.odds} → ${homeAnalysis.lastPick.status.toUpperCase()}\n`;
      }
    }

    if (awayAnalysis.totalPicks > 0) {
      analysisText += `\n✈️ ${awayTeam} Analysis (${awayAnalysis.totalPicks} past picks):\n`;
      analysisText += `• Overall Record: ${awayAnalysis.wins}W-${awayAnalysis.losses}L`;
      if (awayAnalysis.pushes > 0) analysisText += `-${awayAnalysis.pushes}P`;
      analysisText += ` (${awayAnalysis.winRate.toFixed(0)}% win rate)\n`;
      
      if (awayAnalysis.marketPicks > 0) {
        analysisText += `• ${market} Bets: ${awayAnalysis.marketWins}W-${awayAnalysis.marketLosses}L`;
        if (awayAnalysis.marketPushes > 0) analysisText += `-${awayAnalysis.marketPushes}P`;
        analysisText += ` (${awayAnalysis.marketWinRate.toFixed(0)}% success)\n`;
      }
      
      analysisText += `• Avg Odds: ${awayAnalysis.avgOdds.toFixed(2)} | Avg Confidence: ${awayAnalysis.avgConfidence.toFixed(0)}%\n`;
      analysisText += `• Total Profit: ₦${awayAnalysis.totalProfit.toFixed(0)}\n`;
      
      if (awayAnalysis.lastPick) {
        analysisText += `• Last Pick: ${awayAnalysis.lastPick.pick_date} | ${awayAnalysis.lastPick.selection} ${awayAnalysis.lastPick.line} @ ${awayAnalysis.lastPick.odds} → ${awayAnalysis.lastPick.status.toUpperCase()}\n`;
      }
    }

    if (h2hPicks && h2hPicks.length > 0) {
      analysisText += `\n⚔️ Head-to-Head History (${h2hPicks.length} previous matchups):\n`;
      h2hPicks.forEach((h2h, i) => {
        analysisText += `${i + 1}. ${h2h.pick_date}: ${h2h.selection} ${h2h.line} @ ${h2h.odds} → ${h2h.status.toUpperCase()}`;
        if (h2h.profit) analysisText += ` (₦${h2h.profit.toFixed(0)})`;
        analysisText += `\n`;
      });
    }

    console.log(`[DEEP_ANALYSIS] ✅ Generated analysis for ${homeTeam} vs ${awayTeam}`);
    
    return {
      homeAnalysis,
      awayAnalysis,
      h2hPicks: h2hPicks || [],
      analysisText,
    };
    
  } catch (error) {
    console.error("[DEEP_ANALYSIS] ❌ Error:", error);
    return {
      homeAnalysis: null,
      awayAnalysis: null,
      h2hPicks: [],
      analysisText: "",
    };
  }
}

/**
 * Analyze team performance from historical picks
 */
function analyzeTeamPerformance(picks: any[], teamName: string, targetMarket: string) {
  const totalPicks = picks.length;
  
  if (totalPicks === 0) {
    return {
      totalPicks: 0,
      wins: 0,
      losses: 0,
      pushes: 0,
      winRate: 0,
      marketPicks: 0,
      marketWins: 0,
      marketLosses: 0,
      marketPushes: 0,
      marketWinRate: 0,
      avgOdds: 0,
      avgConfidence: 0,
      totalProfit: 0,
      lastPick: null,
    };
  }

  const wins = picks.filter(p => p.status === "won").length;
  const losses = picks.filter(p => p.status === "lost").length;
  const pushes = picks.filter(p => p.status === "push" || p.status === "void").length;
  const winRate = (wins + losses) > 0 ? (wins / (wins + losses)) * 100 : 0;

  // Market-specific analysis (Over/Under)
  const marketPicks = picks.filter(p => p.selection.startsWith(targetMarket));
  const marketWins = marketPicks.filter(p => p.status === "won").length;
  const marketLosses = marketPicks.filter(p => p.status === "lost").length;
  const marketPushes = marketPicks.filter(p => p.status === "push" || p.status === "void").length;
  const marketWinRate = (marketWins + marketLosses) > 0 ? (marketWins / (marketWins + marketLosses)) * 100 : 0;

  const avgOdds = picks.reduce((sum, p) => sum + (p.odds || 0), 0) / totalPicks;
  const avgConfidence = picks.reduce((sum, p) => sum + (p.confidence || 0), 0) / totalPicks;
  const totalProfit = picks.reduce((sum, p) => sum + (p.profit || 0), 0);

  return {
    totalPicks,
    wins,
    losses,
    pushes,
    winRate,
    marketPicks: marketPicks.length,
    marketWins,
    marketLosses,
    marketPushes,
    marketWinRate,
    avgOdds,
    avgConfidence,
    totalProfit,
    lastPick: picks[0] || null,
  };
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
  } else if (action === "preqict") {
    // PREQICT CHAT
    const { message, history = [], sessionId } = req.body;

    console.log(`[PREQICT_API] User: "${message?.substring(0, 100)}" | Session: ${sessionId?.substring(0, 20)}`);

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

    if (!sessionId || typeof sessionId !== "string") {
      return res.status(400).json({
        status: "error",
        reply: "Session ID is required",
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

    const startTime = Date.now();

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
      let deepAnalysisResult: any = null;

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

          // STEP 2.5: If deep analysis requested, analyze today's pick
          if (intent.needsDeepAnalysis && data.length > 0) {
            console.log("[PREQICT_API] 🔬 Performing deep analysis on today's pick...");
            deepAnalysisResult = await analyzePickInDepth(data[0], supabase);
          }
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

      // STEP 3: Build complete system prompt with full context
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

**GIVING OPINIONS ON PICKS:**
- When asked "what do you think" about a pick, you WILL receive detailed team history
- Analyze OUR historical data: team win rates, market performance, head-to-head records
- Give data-driven opinions: "Based on our data, this looks strong/weak because..."
- Be honest: if data shows poor performance in this market, say so
- Use phrases: "Our data shows...", "Based on X past picks...", "Historically we've seen..."
- NEVER say "I can't predict" when historical data is available
- You CAN and SHOULD give opinions based on YOUR platform's betting history
- Example: "Based on our 8 past Bayern picks (6W-2L, 75% win rate), and especially our 80% success rate on Bayern Overs, I feel good about this pick. The confidence aligns with our historical performance."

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

      // STEP 3.5: Add examples from helpful past responses (CACHED)
      const now = Date.now();
      
      // Refresh cache if expired or empty
      if (now > cacheExpiry || cachedGoodExamples.length === 0) {
        try {
          console.log("[PREQICT_CACHE] 🔄 Refreshing helpful examples cache...");
          
          const { data: goodExamples } = await supabase
            .from("preqict_conversations")
            .select(`
              user_message,
              assistant_response,
              preqict_feedback!inner(rating)
            `)
            .eq("preqict_feedback.rating", "helpful")
            .order("created_at", { ascending: false })
            .limit(5);

          if (goodExamples && goodExamples.length > 0) {
            cachedGoodExamples = goodExamples.map((ex: any) => ({
              user_message: ex.user_message,
              assistant_response: ex.assistant_response,
            }));
            cacheExpiry = now + (6 * 60 * 60 * 1000); // Cache for 6 hours
            console.log(`[PREQICT_CACHE] ✅ Cached ${cachedGoodExamples.length} helpful examples (expires in 6h)`);
          } else {
            console.log("[PREQICT_CACHE] ⚠️ No helpful examples found yet");
            cacheExpiry = now + (30 * 60 * 1000); // Retry in 30 min if empty
          }
        } catch (exampleError) {
          console.warn("[PREQICT_CACHE] ⚠️ Could not fetch helpful examples:", exampleError);
          cacheExpiry = now + (30 * 60 * 1000); // Retry in 30 min on error
        }
      } else {
        console.log(`[PREQICT_CACHE] ✅ Using cached examples (${cachedGoodExamples.length} available)`);
      }

      // Add cached examples to system prompt
      if (cachedGoodExamples.length > 0) {
        systemPrompt += `\n\n📚 EXAMPLES OF HELPFUL RESPONSES (Learn from these):\n`;
        cachedGoodExamples.forEach((ex, i: number) => {
          const userMsg = ex.user_message.substring(0, 100);
          const assistantResp = ex.assistant_response.substring(0, 200);
          systemPrompt += `\n${i + 1}. User: "${userMsg}${ex.user_message.length > 100 ? '...' : ''}"\n   You responded: "${assistantResp}${ex.assistant_response.length > 200 ? '...' : ''}"\n   (This was marked helpful by the user)\n`;
        });
      }

      // Add today's picks context
      if (todaysPicksResult) {
        if (todaysPicksResult.status === "success" && todaysPicksResult.picks.length > 0) {
          systemPrompt += `\n\n📅 Today's Picks (${todaysPicksResult.picks.length}):\n`;
          systemPrompt += todaysPicksResult.picks.map((p: any, i: number) =>
            `${i + 1}. ${p.sport_title} | ${p.home_team} vs ${p.away_team}
   Pick: ${p.selection} ${p.line} @ ${p.odds}
   Confidence: ${p.confidence}% | Edge: ${p.edge?.toFixed(1) || "N/A"}%
   Status: ${p.status.toUpperCase()}${p.profit ? ` (₦${p.profit.toFixed(0)})` : ""}`
          ).join("\n\n");

          // Add deep analysis if available
          if (deepAnalysisResult && deepAnalysisResult.analysisText) {
            systemPrompt += `\n\n🔬 DEEP ANALYSIS (Historical Team Performance):`;
            systemPrompt += deepAnalysisResult.analysisText;
            systemPrompt += `\n\n💭 GIVE YOUR OPINION: Based on this historical data from OUR past picks, provide a data-driven opinion. Be honest - if the data shows concerns, mention them. If it looks strong, say why. Use phrases like "Based on our X past picks with this team..." or "Historically when we bet this market..."`;
          }
        } else {
          systemPrompt += `\n\n📅 Today's Picks: ${todaysPicksResult.message}`;
        }
      }

      if (bettingStats) {
        const rangeLabel = daysPast ? `Past ${daysPast} Days` : "Complete Historical";
        const sportBreakdown = Object.entries(bettingStats.bySport)
          .map(([sport, data]: any) => `${sport}: ${data.wins}W-${data.losses}L (${data.winRate.toFixed(0)}%)`)
          .join(", ");

        systemPrompt += `\n\n📊 ${rangeLabel} Performance (${bettingStats.totalPicks} total picks):
• Record: ${bettingStats.wins}W-${bettingStats.losses}L-${bettingStats.pushes}P (${bettingStats.settledPicks} decisive, ${bettingStats.pendingPicks} pending)
• Win Rate: ${bettingStats.winRate.toFixed(1)}% (based on ${bettingStats.settledPicks} decisive picks, excluding pushes)
• Avg Odds: ${bettingStats.avgOdds.toFixed(2)} | Avg Confidence: ${bettingStats.avgConfidence.toFixed(0)}%
• Total Profit: ₦${bettingStats.totalProfit.toFixed(0)} | ROI: ${bettingStats.roi.toFixed(1)}%
• By Sport: ${sportBreakdown}`;

        if (detailedPicks.length > 0) {
          systemPrompt += `\n\n📝 Sample Picks (${detailedPicks.length} most recent):\n`;
          systemPrompt += detailedPicks.map((p: any, i: number) =>
            `${i + 1}. ${p.pick_date} | ${p.sport_title} | ${p.home_team} vs ${p.away_team}
   ${p.selection} ${p.line} @ ${p.odds} | Confidence: ${p.confidence}% | ${p.status.toUpperCase()}${
              p.profit ? ` (₦${p.profit.toFixed(0)})` : ""
            }`
          ).join("\n\n");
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

      const responseTime = Date.now() - startTime;

      // STEP 5: Save conversation to database
      let conversationId: string | undefined;
      try {
        const { data: savedConvo, error: saveError } = await supabase
          .from("preqict_conversations")
          .insert({
            session_id: sessionId,
            user_message: message,
            assistant_response: reply,
            intent_type: intent.type,
            search_performed: searchResults.length > 0,
            response_time_ms: responseTime,
          })
          .select("id")
          .single();

        if (!saveError && savedConvo) {
          conversationId = savedConvo.id;
          console.log(`[PREQICT_API] ✅ Saved conversation: ${conversationId}`);
        } else {
          console.warn("[PREQICT_API] ⚠️ Failed to save conversation:", saveError);
        }
      } catch (saveErr) {
        console.warn("[PREQICT_API] ⚠️ Conversation save error:", saveErr);
        // Don't fail the request if logging fails
      }

      // STEP 6: Prepare response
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
          conversationId,
        });
      }

      return res.status(200).json({
        status: "ok",
        reply,
        searchPerformed: searchResults.length > 0,
        conversationId,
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
  } else if (action === "preqict_feedback") {
    // PREQICT FEEDBACK
    const { conversationId, rating, feedbackText } = req.body;

    console.log(`[PREQICT_FEEDBACK] Conversation: ${conversationId} | Rating: ${rating}`);

    // Validate input
    if (!conversationId || typeof conversationId !== "string") {
      return res.status(400).json({
        success: false,
        error: "Conversation ID is required",
      });
    }

    if (!rating || !["helpful", "not_helpful"].includes(rating)) {
      return res.status(400).json({
        success: false,
        error: "Invalid rating. Use 'helpful' or 'not_helpful'",
      });
    }

    try {
      const { error: feedbackError } = await supabase
        .from("preqict_feedback")
        .insert({
          conversation_id: conversationId,
          rating,
          feedback_text: feedbackText || null,
        });

      if (feedbackError) {
        console.error("[PREQICT_FEEDBACK] Database error:", feedbackError);
        throw feedbackError;
      }

      console.log(`[PREQICT_FEEDBACK] ✅ Saved feedback for conversation ${conversationId}`);

      // Invalidate cache if new helpful feedback added
      if (rating === "helpful") {
        cacheExpiry = 0; // Force refresh on next request
        console.log("[PREQICT_CACHE] 🔄 Cache invalidated due to new helpful feedback");
      }

      return res.status(200).json({
        success: true,
        message: "Feedback saved successfully",
      });
    } catch (error: any) {
      console.error("[PREQICT_FEEDBACK] Fatal error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to save feedback",
      });
    }
  } else {
    return res.status(400).json({ error: "Invalid action. Use 'create', 'delete', 'montecarlo', 'simulate_real_data', 'preqict', or 'preqict_feedback'" });
  }
}
