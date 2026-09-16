import type { OddsResponse } from "./odds.server";

const ODDS_API_KEY = process.env.ODDS_API_KEY;
const ODDS_API_BASE = "https://api.the-odds-api.com/v4/sports";

type DoubleChanceOutcome = {
  name: string; // "Home or Draw", "Away or Draw", "Home or Away", or single outcomes
  price: number;
};

type Market = {
  key: string;
  last_update: string;
  outcomes: DoubleChanceOutcome[];
};

type DoubleChanceOdds = {
  id: string;
  sport_key: string;
  sport_title: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: {
    key: string;
    title: string;
    markets: Market[];
  }[];
};

export type DoubleChanceCandidate = {
  sportKey: string;
  sportTitle: string;
  eventId: string;
  homeTeam: string;
  awayTeam: string;
  commenceTime: string;
  selection: string; // "Home or Draw", "Away or Draw", etc.
  odds: number;
  bookmaker: string;
  confidence: number; // Bookmaker consensus confidence
};

// Target odds range: 1.05 - 1.50 (widened to get more games)
const MIN_ODDS = 1.05;
const MAX_ODDS = 1.50;

/**
 * Fetch double chance odds for all soccer leagues (parallel batch)
 */
async function fetchSoccerDoubleChanceOdds(): Promise<DoubleChanceOdds[]> {
  // TODO: Fix timeout issues - currently disabled
  console.log("[DOUBLE_CHANCE] Currently disabled - under maintenance");
  return [];
  
  /* eslint-disable */
  if (!ODDS_API_KEY) {
    console.error("[DOUBLE_CHANCE] Missing ODDS_API_KEY");
    return [];
  }

  try {
    // Get all sports (1 API call)
    const sportsRes = await fetch(`${ODDS_API_BASE}?apiKey=${ODDS_API_KEY}`);
    const sports: { key: string; title: string; group: string; active: boolean }[] =
      await sportsRes.json();

    const soccerSports = sports.filter((s) => s.group === "Soccer" && s.active);

    console.log(
      `[DOUBLE_CHANCE] Found ${soccerSports.length} active soccer leagues`
    );

    if (soccerSports.length === 0) {
      return [];
    }

    // Fetch in smaller batches to avoid timeout (10 leagues at a time)
    console.log(`[DOUBLE_CHANCE] Fetching odds in batches to avoid timeout...`);
    
    const BATCH_SIZE = 10;
    const allOdds: DoubleChanceOdds[] = [];
    
    for (let i = 0; i < soccerSports.length; i += BATCH_SIZE) {
      const batch = soccerSports.slice(i, i + BATCH_SIZE);
      console.log(`[DOUBLE_CHANCE] Fetching batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(soccerSports.length / BATCH_SIZE)} (${batch.length} leagues)`);
      
      const results = await Promise.allSettled(
        batch.map((sport) =>
          fetch(
            `${ODDS_API_BASE}/${sport.key}/odds?apiKey=${ODDS_API_KEY}&regions=us,us2,uk,eu&markets=h2h&oddsFormat=decimal`,
            { signal: AbortSignal.timeout(15000) } // 15 second timeout per request
          ).then((res) => {
            if (!res.ok) throw new Error(`${sport.title}: ${res.status}`);
            return res.json() as Promise<DoubleChanceOdds[]>;
          })
        )
      );

      // Collect successful responses from this batch
      for (const result of results) {
        if (result.status === "fulfilled") {
          allOdds.push(...result.value);
        }
      }
      
      // Small delay between batches to be nice to the API
      if (i + BATCH_SIZE < soccerSports.length) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }

    console.log(`[DOUBLE_CHANCE] Fetched odds for ${allOdds.length} total games`);
    
    return allOdds;
  } catch (error) {
    console.error("[DOUBLE_CHANCE] Error fetching soccer odds:", error);
    return [];
  }
}

/**
 * Calculate consensus confidence from bookmaker odds
 */
function calculateConfidence(bookmakerOdds: number[]): number {
  if (bookmakerOdds.length === 0) return 0;

  // Convert odds to implied probabilities
  const impliedProbs = bookmakerOdds.map((odds) => 1 / odds);

  // Average implied probability
  const avgProb = impliedProbs.reduce((a, b) => a + b, 0) / impliedProbs.length;

  // Confidence is the average probability scaled to percentage
  return Math.round(avgProb * 100);
}

/**
 * Extract double chance candidates from odds data
 * 
 * Double chance outcomes from h2h market:
 * - We look for outcomes with "or" in the name (e.g., "Brighton or Draw")
 * - Target: Strong favorites with low odds (1.10-1.35 range)
 */
function extractCandidates(oddsData: DoubleChanceOdds[]): DoubleChanceCandidate[] {
  const candidates: DoubleChanceCandidate[] = [];

  console.log(`[DOUBLE_CHANCE_EXTRACT] Processing ${oddsData.length} games...`);

  for (const game of oddsData) {
    for (const bookmaker of game.bookmakers) {
      const h2hMarket = bookmaker.markets.find((m) => m.key === "h2h");
      
      if (!h2hMarket) continue;

      // Log first game for debugging
      if (candidates.length === 0) {
        console.log(`[DOUBLE_CHANCE_DEBUG] Example: ${game.home_team} vs ${game.away_team}`);
        console.log(`[DOUBLE_CHANCE_DEBUG] Bookmaker: ${bookmaker.title}`);
        console.log(`[DOUBLE_CHANCE_DEBUG] Outcomes:`, h2hMarket.outcomes.map(o => `${o.name} @ ${o.price}`).join(', '));
      }

      // Check all outcomes - looking for strong favorites (low odds)
      // In h2h market: Home, Draw, Away
      // We'll identify "implied double chance" from single outcomes
      for (const outcome of h2hMarket.outcomes) {
        const odds = outcome.price;
        const name = outcome.name;

        // Filter by odds range (strong favorites only)
        if (odds < MIN_ODDS || odds > MAX_ODDS) continue;

        // Create "implied double chance" selection
        // If home team has low odds, we bet "Home or Draw"
        // If away team has low odds, we bet "Away or Draw"
        let selection: string;
        
        if (name === game.home_team) {
          selection = `${game.home_team} or Draw`;
        } else if (name === game.away_team) {
          selection = `${game.away_team} or Draw`;
        } else if (name === "Draw") {
          // Skip draw-only bets
          continue;
        } else {
          continue;
        }

        candidates.push({
          sportKey: game.sport_key,
          sportTitle: game.sport_title,
          eventId: game.id,
          homeTeam: game.home_team,
          awayTeam: game.away_team,
          commenceTime: game.commence_time,
          selection: selection,
          odds: odds,
          bookmaker: bookmaker.title,
          confidence: 0, // Will be calculated below
        });
      }
    }
  }

  console.log(`[DOUBLE_CHANCE_EXTRACT] Found ${candidates.length} raw candidates`);

  // Group by event + selection to calculate consensus confidence
  const grouped = new Map<string, DoubleChanceCandidate[]>();

  for (const candidate of candidates) {
    const key = `${candidate.eventId}-${candidate.selection}`;
    if (!grouped.has(key)) {
      grouped.set(key, []);
    }
    grouped.get(key)!.push(candidate);
  }

  // Calculate confidence and pick best bookmaker for each group
  const finalCandidates: DoubleChanceCandidate[] = [];

  for (const [_, group] of grouped) {
    const allOdds = group.map((c) => c.odds);
    const confidence = calculateConfidence(allOdds);

    // Pick the bookmaker with best odds (lowest for favorites)
    const best = group.reduce((prev, curr) =>
      curr.odds < prev.odds ? curr : prev
    );

    finalCandidates.push({
      ...best,
      confidence,
    });
  }

  console.log(`[DOUBLE_CHANCE_EXTRACT] After grouping: ${finalCandidates.length} unique candidates`);
  
  // Log best examples
  if (finalCandidates.length > 0) {
    const sorted = [...finalCandidates].sort((a, b) => b.confidence - a.confidence);
    console.log(`[DOUBLE_CHANCE_EXAMPLES] Top candidates:`);
    sorted.slice(0, 5).forEach(c => {
      console.log(`  ${c.selection} @ ${c.odds.toFixed(2)} (${c.confidence}% confidence)`);
    });
  }

  return finalCandidates;
}

/**
 * Select top 2 double chance picks by confidence
 */
function selectTopPicks(candidates: DoubleChanceCandidate[]): DoubleChanceCandidate[] {
  console.log(`[DOUBLE_CHANCE] Analyzing ${candidates.length} candidates`);

  if (candidates.length < 2) {
    console.log(`[DOUBLE_CHANCE] Not enough candidates (found ${candidates.length}, need 2) ❌`);
    return [];
  }

  // Sort by confidence (highest first)
  const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence);

  console.log(`[DOUBLE_CHANCE] Selected top 2 picks ✅`);
  return sorted.slice(0, 2);
}

/**
 * Find today's double chance accumulator picks
 */
export async function findDoubleChanceAccumulator(): Promise<{
  picks: DoubleChanceCandidate[];
  combinedOdds: number;
} | null> {
  console.log("[DOUBLE_CHANCE] Starting double chance accumulator search...");

  const oddsData = await fetchSoccerDoubleChanceOdds();

  if (oddsData.length === 0) {
    console.log("[DOUBLE_CHANCE] No odds data available");
    return null;
  }

  // Filter games: TODAY ONLY (same as 2-odds system)
  const now = Date.now();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);
  
  const todayGames = oddsData.filter(game => {
    const gameTime = new Date(game.commence_time).getTime();
    // Games happening today OR in next 12 hours (to catch early morning games)
    return gameTime >= now && gameTime <= todayEnd.getTime() + (12 * 60 * 60 * 1000);
  });

  console.log(`[DOUBLE_CHANCE] Filtered to ${todayGames.length} games happening today`);

  const candidates = extractCandidates(todayGames);

  if (candidates.length === 0) {
    console.log("[DOUBLE_CHANCE] No candidates found matching criteria");
    console.log("[DOUBLE_CHANCE] Tip: Try widening odds range or checking if there are soccer games today");
    return null;
  }

  const topPicks = selectTopPicks(candidates);

  if (topPicks.length < 2) {
    console.log("[DOUBLE_CHANCE] Could not find 2 qualifying picks");
    return null;
  }

  const combinedOdds = topPicks.reduce((acc, pick) => acc * pick.odds, 1);

  console.log("[DOUBLE_CHANCE] ✅ Accumulator created successfully!");
  console.log(`[DOUBLE_CHANCE] Pick 1: ${topPicks[0].selection} @ ${topPicks[0].odds.toFixed(2)}`);
  console.log(`[DOUBLE_CHANCE] Pick 2: ${topPicks[1].selection} @ ${topPicks[1].odds.toFixed(2)}`);
  console.log(`[DOUBLE_CHANCE] Combined Odds: ${combinedOdds.toFixed(2)}`);

  return {
    picks: topPicks,
    combinedOdds: Number(combinedOdds.toFixed(2)),
  };
}
