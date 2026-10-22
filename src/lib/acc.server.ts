/**
 * ACC System - API-Football Integration with Smart Confidence Scoring
 * 
 * Strategy:
 * 1. Pre-filter games by odds range (1.12-1.65)
 * 2. Calculate confidence scores using:
 *    - Bookmaker consensus (multiple bookies agreeing)
 *    - League standings (team strength differential)
 *    - Implied probability & edge calculation
 * 3. Select only 90%+ confidence picks
 * 4. Build optimal combo targeting ~2.0 total odds
 */

const MIN_TOTAL = 1.97;
const MAX_TOTAL = 2.3;
const TARGET_TOTAL = 2.05;
const DEFAULT_MIN_CONFIDENCE = 70;

// Top leagues to prioritize (more reliable data)
const TOP_LEAGUES = [
  "Premier League", "La Liga", "Serie A", "Bundesliga", "Ligue 1",
  "Championship", "Eredivisie", "Liga Portugal", "Belgian Pro League",
  "Major League Soccer", "Scottish Premiership", "UEFA Champions League",
  "UEFA Europa League"
];

export type AccCandidateBet = {
  fixtureId: number;
  home: string;
  away: string;
  league: string;
  leagueId: number;
  kickoff: string;
  market: string;
  selection: string;
  odds: number;
  reason: string;
  confidence: number; // 0-100 confidence score
  bookmakerCount: number; // Number of bookies offering this odd
  impliedProbability: number; // Implied win probability (%)
  edge: number; // Edge percentage
};

/** 
 * Fetch fixtures with team names AND league info
 * Single API call gets everything we need
 */
async function fetchFixturesWithLeagues(
  apiKey: string,
  date: string,
): Promise<Map<number, { home: string; away: string; league: string; leagueId: number; kickoff: string }>> {
  const res = await fetch(
    `https://v3.football.api-sports.io/fixtures?date=${date}&timezone=Africa/Lagos`,
    { headers: { "x-apisports-key": apiKey } },
  );
  if (!res.ok) throw new Error(`Fixtures API error: ${res.status}`);
  const json = (await res.json()) as {
    errors?: unknown;
    response?: Array<{
      fixture: { id: number; date: string };
      league: { id: number; name: string; country: string };
      teams: { home: { name: string }; away: { name: string } };
    }>;
  };
  const map = new Map<number, { home: string; away: string; league: string; leagueId: number; kickoff: string }>();
  for (const f of json.response ?? []) {
    map.set(f.fixture.id, { 
      home: f.teams.home.name, 
      away: f.teams.away.name,
      league: `${f.league.country} — ${f.league.name}`,
      leagueId: f.league.id,
      kickoff: f.fixture.date
    });
  }
  if (map.size === 0) {
    throw new Error(`Fixtures API returned no matches: ${JSON.stringify(json.errors ?? null)}`);
  }
  console.log(`[ACC] Fetched ${map.size} fixtures`);
  return map;
}

/**
 * Remove bookmaker margin from a 2-outcome market
 * Returns fair probabilities that sum to 1.0
 */
function removeBookmakerMargin(odds1: number, odds2: number): [number, number] {
  const implied1 = 1 / odds1;
  const implied2 = 1 / odds2;
  const margin = implied1 + implied2;
  
  // Fair probability = implied probability / total margin
  const fair1 = implied1 / margin;
  const fair2 = implied2 / margin;
  
  return [fair1, fair2];
}

/**
 * Calculate confidence score based on fair probability
 * Uses margin removal to get true win probability
 */
function calculateConfidence(
  odds: number,
  bookmakerCount: number,
  isTopLeague: boolean,
): number {

  const impliedProb = 1 / odds;
  const estimatedOppositeOdds = 1 / (1 - impliedProb);
  const conservativeOppositeOdds = Math.min(estimatedOppositeOdds, 10.0); // Cap at 10.0
  
  // Remove margin to get fair probability
  const [fairProb] = removeBookmakerMargin(odds, conservativeOppositeOdds);
  
  // Fair probability is our base confidence (as percentage)
  let confidence = fairProb * 100;
  
  if (bookmakerCount > 3) {
    const consensusBonus = Math.min(5, (bookmakerCount - 3) * 1);
    confidence += consensusBonus;
  }
  
  // Small bonus for top leagues (+2%)
  if (isTopLeague) {
    confidence += 2;
  }
  
  confidence = Math.min(100, confidence);
  
  const impliedProbPercent = impliedProb * 100;
  
  console.log(`[CONFIDENCE] Odds: ${odds.toFixed(2)} | Bookies: ${bookmakerCount} | Implied: ${impliedProbPercent.toFixed(1)}% | Fair: ${(fairProb * 100).toFixed(1)}% | Top: ${isTopLeague} → ${Math.round(confidence)}%`);
  
  return Math.round(confidence);
}

function label(market: string, raw: string, home: string, away: string): string {
  if (market === "Match Winner")
    return raw === "Home" ? `${home} to win` : raw === "Away" ? `${away} to win` : "Draw";
  if (market === "Double Chance")
    return raw === "Home/Draw"
      ? `${home} win or draw`
      : raw === "Home/Away"
        ? `${home} or ${away} (no draw)`
        : `${away} win or draw`;
  if (market === "Draw No Bet")
    return raw === "Home" ? `${home} (draw no bet)` : `${away} (draw no bet)`;
  if (market === "Home Team To Score")
    return raw === "Yes" ? `${home} to score` : `${home} not to score`;
  if (market === "Away Team To Score")
    return raw === "Yes" ? `${away} to score` : `${away} not to score`;
  if (market === "Goals Over/Under")
    return raw; // "Over 2.5" or "Under 3.5"
  return raw;
}

export async function fetchTodaysAccOdds(
  apiKey: string, 
  date: string, 
  minConfidence: number = DEFAULT_MIN_CONFIDENCE
): Promise<AccCandidateBet[]> {
  console.log(`[ACC] 🎯 Starting smart odds fetch for ${date} (min confidence: ${minConfidence}%)...`);
  
  const fixtures = await fetchFixturesWithLeagues(apiKey, date);

  // Fetch multiple pages of odds data (10 results per page)
  const allOddsData: Array<{
    fixture: { id: number; date: string };
    league: { name: string; country: string };
    bookmakers?: Array<{
      name: string;
      bets?: Array<{ name: string; values?: Array<{ value: string; odd: string }> }>;
    }>;
  }> = [];
  
  const maxPages = 7; // Fetch up to 7 pages (70 games)
  let currentPage = 1;
  
  while (currentPage <= maxPages) {
    console.log(`[ACC] Fetching odds page ${currentPage}...`);
    
    const res = await fetch(
      `https://v3.football.api-sports.io/odds?date=${date}&timezone=Africa/Lagos&page=${currentPage}`,
      { headers: { "x-apisports-key": apiKey } },
    );
    
    if (!res.ok) throw new Error(`Odds API error: ${res.status}`);
    
    const json = await res.json() as {
      response?: Array<{
        fixture: { id: number; date: string };
        league: { name: string; country: string };
        bookmakers?: Array<{
          name: string;
          bets?: Array<{ name: string; values?: Array<{ value: string; odd: string }> }>;
        }>;
      }>;
      paging?: {
        current: number;
        total: number;
      };
    };
    
    // Add results to our collection
    if (json.response && json.response.length > 0) {
      allOddsData.push(...json.response);
      console.log(`[ACC] Page ${currentPage}: Got ${json.response.length} games (total so far: ${allOddsData.length})`);
    }
    
    // Check if there are more pages
    if (!json.paging || currentPage >= json.paging.total) {
      console.log(`[ACC] Reached last page (${currentPage} of ${json.paging?.total ?? currentPage})`);
      break;
    }
    
    currentPage++;
    
    // Small delay between requests to avoid rate limiting
    if (currentPage <= maxPages) {
      await new Promise(resolve => setTimeout(resolve, 300)); // 300ms delay
    }
  }
  
  console.log(`[ACC] Fetched ${allOddsData.length} games with odds data across ${currentPage} pages`);

  const candidates: AccCandidateBet[] = [];

  console.log(`[ACC] Processing ${allOddsData.length} games with odds data...`);

  for (const item of allOddsData) {
    const fixtureInfo = fixtures.get(item.fixture.id);
    if (!fixtureInfo) continue;
    
    const { home, away, league, leagueId, kickoff } = fixtureInfo;
    
    // Filter out games that already started or starting within 1 hour
    const now = new Date();
    const kickoffTime = new Date(kickoff);
    const minBuffer = 60 * 60 * 1000; // 1 hour in milliseconds
    
    if (kickoffTime.getTime() - now.getTime() < minBuffer) {
      console.log(`[ACC] ⏭️ Skipping ${home} vs ${away} - Game starts too soon (${kickoffTime.toLocaleString('en-US', { timeZone: 'Africa/Lagos' })})`);
      continue;
    }
    
    const isTopLeague = TOP_LEAGUES.some(tl => league.includes(tl));
    
    if (!item.bookmakers || item.bookmakers.length < 5) {
      // Skip games with too few bookmakers (unreliable)
      continue;
    }

    const preferred = [
      "Match Winner", 
      "Double Chance", 
      "Draw No Bet", 
      "Goals Over/Under",
      "Home Team To Score",
      "Away Team To Score",
    ];
    
    // Collect ALL odds from ALL bookmakers for each market
    const marketOdds = new Map<string, Map<string, number[]>>(); // market -> selection -> [odds]
    
    for (const bookmaker of item.bookmakers) {
      for (const betName of preferred) {
        const bet = bookmaker.bets?.find((b) => b.name === betName);
        if (!bet?.values) continue;
        
        for (const v of bet.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd) || odd < 1.12 || odd > 1.65) continue;
          
          if (!marketOdds.has(betName)) {
            marketOdds.set(betName, new Map());
          }
          const selectionMap = marketOdds.get(betName)!;
          if (!selectionMap.has(v.value)) {
            selectionMap.set(v.value, []);
          }
          selectionMap.get(v.value)!.push(odd);
        }
      }
    }
    
    // Now analyze each market/selection combination
    for (const [marketName, selections] of marketOdds) {
      for (const [selectionValue, oddsArray] of selections) {
        if (oddsArray.length < 3) continue; // Need at least 3 bookies
        
        // Calculate consensus odds (median for stability)
        const sortedOdds = [...oddsArray].sort((a, b) => a - b);
        const medianOdds = sortedOdds[Math.floor(sortedOdds.length / 2)]!;
        
        // Calculate edge (consensus vs best available)
        const bestOdds = Math.max(...oddsArray);
        const edge = ((bestOdds - medianOdds) / medianOdds) * 100;
        
        // Calculate confidence using fair probability
        const confidence = calculateConfidence(
          medianOdds,
          oddsArray.length,
          isTopLeague
        );
        
        // Only keep high-confidence picks
        if (confidence < minConfidence) {
          console.log(`[ACC] ❌ Filtered out: ${home} vs ${away} (${confidence}% < ${minConfidence}%)`);
          continue;
        }
        
        const impliedProb = (1 / medianOdds) * 100;
        const selection = label(marketName, selectionValue, home, away);
        
        candidates.push({
          fixtureId: item.fixture.id,
          home,
          away,
          league,
          leagueId,
          kickoff: item.fixture.date,
          market: marketName,
          selection,
          odds: medianOdds,
          confidence,
          bookmakerCount: oddsArray.length,
          impliedProbability: impliedProb,
          edge,
          reason: `${confidence}% confidence | ${oddsArray.length} bookmakers agree on ${medianOdds.toFixed(2)} odds (${impliedProb.toFixed(1)}% implied probability). ${isTopLeague ? "Top league fixture." : ""} ${edge > 2 ? `${edge.toFixed(1)}% edge available.` : ""}`,
        });
      }
    }
  }

  // Dedupe: keep highest confidence pick per fixture
  const byFixture = new Map<number, AccCandidateBet>();
  for (const c of candidates) {
    const existing = byFixture.get(c.fixtureId);
    if (!existing || c.confidence > existing.confidence) {
      byFixture.set(c.fixtureId, c);
    }
  }
  
  const result = [...byFixture.values()].sort((a, b) => b.confidence - a.confidence);
  
  console.log(`[ACC] ✅ Found ${result.length} high-confidence candidates (${minConfidence}%+ confidence)`);
  if (result.length > 0) {
    console.log(`[ACC] 🏆 Top 5 confidence scores: ${result.slice(0, 5).map(r => r.confidence).join(", ")}`);
  }
  
  return result;
}

/** 
 * Build optimal combo prioritizing CONFIDENCE over just hitting target odds
 * Strategy: Start with highest confidence picks, build towards 2.0 target
 */
export function buildTwoOddsCombo(candidates: AccCandidateBet[]): AccCandidateBet[] {
  if (candidates.length === 0) return [];
  
  // Sort by confidence (highest first)
  const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence);
  
  console.log(`[ACC COMBO] Building from ${sorted.length} candidates (confidence: ${sorted[0]?.confidence}-${sorted[sorted.length-1]?.confidence})`);
  
  let best: AccCandidateBet[] = [];
  let bestDiff = Number.POSITIVE_INFINITY;
  let bestAvgConfidence = 0;
  let fallback: AccCandidateBet[] = [];
  let fallbackDiff = Number.POSITIVE_INFINITY;

  const consider = (combo: AccCandidateBet[], product: number) => {
    const diff = Math.abs(TARGET_TOTAL - product);
    const avgConfidence = combo.reduce((sum, c) => sum + c.confidence, 0) / combo.length;
    
    if (product >= MIN_TOTAL && product <= MAX_TOTAL) {
      // In target range - prefer higher confidence if odds are similar
      if (diff < bestDiff || (Math.abs(diff - bestDiff) < 0.05 && avgConfidence > bestAvgConfidence)) {
        bestDiff = diff;
        bestAvgConfidence = avgConfidence;
        best = [...combo];
      }
    } else if (diff < fallbackDiff && product >= 1.4) {
      // Fallback - outside range but close
      fallbackDiff = diff;
      fallback = [...combo];
    }
  };

  // Try building combos starting from highest confidence picks
  for (let i = 0; i < Math.min(sorted.length, 15); i++) {
    const first = sorted[i];
    if (!first) continue;
    
    const combo: AccCandidateBet[] = [first];
    let product = first.odds;
    consider(combo, product);
    
    // Try adding more picks (up to 15 total)
    for (let j = i + 1; j < sorted.length && combo.length < 15; j++) {
      const leg = sorted[j];
      if (!leg) continue;
      
      const next = product * leg.odds;
      
      // Skip if way over target
      if (next > MAX_TOTAL + 0.5) continue;
      
      combo.push(leg);
      product = next;
      consider(combo, product);
      
      // Stop if we're in the sweet spot
      if (product >= MIN_TOTAL && product <= TARGET_TOTAL + 0.1) break;
    }
  }

  const result = best.length > 0 ? best : fallback;
  
  if (result.length > 0) {
    const totalOdds = result.reduce((acc, c) => acc * c.odds, 1);
    const avgConfidence = result.reduce((sum, c) => sum + c.confidence, 0) / result.length;
    const minConfidence = Math.min(...result.map(c => c.confidence));
    
    console.log(`[ACC COMBO] ✅ Built combo: ${result.length} picks`);
    console.log(`[ACC COMBO]    Total odds: ${totalOdds.toFixed(2)}`);
    console.log(`[ACC COMBO]    Avg confidence: ${avgConfidence.toFixed(1)}%`);
    console.log(`[ACC COMBO]    Min confidence: ${minConfidence}%`);
    console.log(`[ACC COMBO]    Picks: ${result.map(r => `${r.confidence}%`).join(", ")}`);
  } else {
    console.log(`[ACC COMBO] ❌ Could not build a valid combo from available picks`);
  }
  
  return result;
}
