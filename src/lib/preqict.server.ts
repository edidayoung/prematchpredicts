/**
 * PreQict - Intelligent Sports Research Agent
 * Server-side logic for web search and AI reasoning
 */

export type SearchResult = {
  title: string;
  url: string;
  snippet: string;
  source: string;
  date?: string;
};

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type IntentDetection = {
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
  confidence: "high" | "medium" | "low"; // How confident we are in the detection
  context?: string; // e.g., sport name, team name, etc.
};

/**
 * Intelligent intent detection with proper conversation context
 * Determines what the user wants without unnecessary data fetching
 */
export function detectIntent(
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
        confidence: "high",
        context: mentionedSport,
      };
    }

    return {
      type: "betting_stats",
      needsWebSearch: false,
      needsBettingData: true,
      needsTodaysPicks: false,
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
        confidence: "high",
        context: mentionedSport,
      };
    }

    return {
      type: "betting_stats",
      needsWebSearch: false,
      needsBettingData: true,
      needsTodaysPicks: false,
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
    confidence: "low", // We're unsure what the user wants
  };
}

/**
 * Search the web using Tavily API with improved error handling
 * Returns clean search results with sources or empty array on failure
 */
export async function searchWeb(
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
 * Format search results for AI context (compact for token efficiency)
 */
export function formatSearchResults(results: SearchResult[]): string {
  if (results.length === 0) {
    return "";
  }

  return (
    "\n\n📰 Current Information:\n" +
    results
      .map(
        (r, i) =>
          `${i + 1}. ${r.title} (${r.source})${r.date ? ` - ${r.date}` : ""}
   ${r.snippet}
   ${r.url}`
      )
      .join("\n\n")
  );
}
