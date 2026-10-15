/**
 * Expert Picks System - Ultra Safe Over 1.5 Goals (with Over 2.5 Market Validation)
 * 
 * Strategy:
 * 1. ONLY Over 1.5 goals at low odds (1.10-1.40)
 * 2. MUST also have Over 2.5 market available (proves high-scoring expected)
 * 3. Target total odds: 1.40 - 1.80 (flexible range)
 * 4. Flexible number of games (3-5 picks typically)
 * 5. Min 3 bookmakers agreement
 * 6. Ultra safe - bookies expect goals!
 * 
 * KEY INSIGHT: Games where bookies offer BOTH Over 1.5 AND Over 2.5 markets
 * are high-scoring games. Over 1.5 wins reliably in these situations.
 */

const MIN_CONFIDENCE_FOOTBALL = 50; // Lower to get more Over 1.5 options
const MIN_CONFIDENCE_TENNIS = 65; 
const TARGET_ODDS_MIN = 1.40; // Relaxed from 1.50
const TARGET_ODDS_MAX = 1.80; // Tight range: 1.40-1.80 total
const MIN_BOOKMAKERS = 3; // At least 3 bookies
const MIN_FOOTBALL_ODDS = 1.10; // Include Over 1.5 @ 1.10+
const MAX_FOOTBALL_ODDS = 1.40; // ONLY low odds Over 1.5 games (typically 1.15-1.35)
const MIN_TENNIS_ODDS = 1.30;
const MAX_TENNIS_ODDS = 2.20;

// Top leagues to prioritize
const TOP_LEAGUES = [
  "Premier League", "La Liga", "Serie A", "Bundesliga", "Ligue 1",
  "Championship", "Eredivisie", "Liga Portugal", "Belgian Pro League",
  "Major League Soccer", "Scottish Premiership", "UEFA Champions League",
  "UEFA Europa League"
];

export type ExpertPickCandidate = {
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
  confidence: number;
  bookmakerCount: number;
  impliedProbability: number;
  edge: number;
  sportType: "football" | "tennis"; // NEW: Identify sport
};

/**
 * Calculate confidence score for Over goals and Tennis
 */
function calculateConfidence(
  odds: number,
  bookmakerCount: number,
  isTopLeague: boolean,
  impliedProb: number,
): number {
  let confidence = 0;
  
  // 1. Implied Probability (60 points max)
  if (impliedProb >= 50) {
    const probScore = ((impliedProb - 50) / 40) * 60; // Scale 50-90% to 0-60 points
    confidence += Math.min(60, probScore);
  }
  
  // 2. Bookmaker Consensus (25 points max)
  const consensusScore = Math.min(25, bookmakerCount * 3);
  confidence += consensusScore;
  
  // 3. Odds Sweet Spot (10 points max)
  let oddsScore = 0;
  if (odds >= 1.30 && odds <= 1.60) {
    oddsScore = 10; // Sweet spot
  } else if (odds >= 1.20 && odds <= 1.30) {
    oddsScore = 8;
  } else if (odds >= 1.60 && odds <= 1.85) {
    oddsScore = 6;
  } else {
    oddsScore = 4;
  }
  confidence += oddsScore;
  
  // 4. Top League Bonus (5 points)
  if (isTopLeague) {
    confidence += 5;
  }
  
  confidence = Math.round(Math.max(0, Math.min(100, confidence)));
  
  return confidence;
}

/**
 * Fetch ONLY Over goals from football matches
 */
async function fetchFootballOvers(apiKey: string, date: string): Promise<ExpertPickCandidate[]> {
  console.log(`[EXPERT_PICKS] 🎯 Fetching football Over goals for ${date}...`);
  
  // 1. Get fixtures
  const fixturesRes = await fetch(
    `https://v3.football.api-sports.io/fixtures?date=${date}&timezone=Africa/Lagos`,
    { headers: { "x-apisports-key": apiKey } },
  );
  if (!fixturesRes.ok) throw new Error(`Fixtures API error: ${fixturesRes.status}`);
  
  const fixturesJson = await fixturesRes.json() as {
    response?: Array<{
      fixture: { id: number; date: string };
      league: { id: number; name: string; country: string };
      teams: { home: { name: string }; away: { name: string } };
    }>;
  };
  
  const fixtures = new Map<number, { home: string; away: string; league: string; leagueId: number; kickoff: string }>();
  for (const f of fixturesJson.response ?? []) {
    fixtures.set(f.fixture.id, {
      home: f.teams.home.name,
      away: f.teams.away.name,
      league: `${f.league.country} — ${f.league.name}`,
      leagueId: f.league.id,
      kickoff: f.fixture.date,
    });
  }
  
  console.log(`[EXPERT_PICKS] Fetched ${fixtures.size} football fixtures`);
  
  // 2. Get odds (NO pre-filtering on odds range like ACC does)
  const oddsRes = await fetch(
    `https://v3.football.api-sports.io/odds?date=${date}&timezone=Africa/Lagos`,
    { headers: { "x-apisports-key": apiKey } },
  );
  if (!oddsRes.ok) throw new Error(`Odds API error: ${oddsRes.status}`);
  
  const oddsJson = await oddsRes.json() as {
    response?: Array<{
      fixture: { id: number };
      bookmakers?: Array<{
        name: string;
        bets?: Array<{ name: string; values?: Array<{ value: string; odd: string }> }>;
      }>;
    }>;
  };
  
  const candidates: ExpertPickCandidate[] = [];
  
  console.log(`[EXPERT_PICKS] Processing ${(oddsJson.response ?? []).length} games...`);
  
  for (const item of oddsJson.response ?? []) {
    const fixtureInfo = fixtures.get(item.fixture.id);
    if (!fixtureInfo) continue;
    
    const { home, away, league, leagueId, kickoff } = fixtureInfo;
    const isTopLeague = TOP_LEAGUES.some(tl => league.includes(tl));
    
    if (!item.bookmakers || item.bookmakers.length < 3) continue;
    
    // Collect ALL Over markets for this game (to check if Over 2.5 exists)
    const allOverMarkets = new Map<string, number[]>(); // "Over 1.5" -> [odds]
    
    for (const bookmaker of item.bookmakers) {
      const overUnderBet = bookmaker.bets?.find((b) => b.name === "Goals Over/Under");
      if (!overUnderBet?.values) continue;
      
      for (const v of overUnderBet.values) {
        // Collect ALL "Over" selections (not just 1.10-1.40 range)
        if (!v.value.startsWith("Over")) continue;
        
        const odd = parseFloat(v.odd);
        if (!Number.isFinite(odd)) continue;
        
        if (!allOverMarkets.has(v.value)) {
          allOverMarkets.set(v.value, []);
        }
        allOverMarkets.get(v.value)!.push(odd);
      }
    }
    
    // VALIDATION CHECK: Does this game have BOTH Over 1.5 AND Over 2.5?
    const hasOver15 = allOverMarkets.has("Over 1.5");
    const hasOver25 = allOverMarkets.has("Over 2.5");
    
    if (!hasOver15 || !hasOver25) {
      console.log(`[EXPERT_PICKS] ❌ ${home} vs ${away}: Missing required markets (Over 1.5: ${hasOver15}, Over 2.5: ${hasOver25})`);
      continue;
    }
    
    console.log(`[EXPERT_PICKS] ✅ ${home} vs ${away}: Has BOTH Over 1.5 and Over 2.5 (high-scoring expected)`);
    
    // Now process only Over 1.5 market for this game
    const over15Odds = allOverMarkets.get("Over 1.5")!;
    
    if (over15Odds.length < MIN_BOOKMAKERS) {
      console.log(`[EXPERT_PICKS] ⏭️ Skipping ${home} vs ${away} - Over 1.5: Only ${over15Odds.length} bookies (need ${MIN_BOOKMAKERS})`);
      continue;
    }
    
    // Calculate consensus odds (median)
    const sortedOdds = [...over15Odds].sort((a, b) => a - b);
    const medianOdds = sortedOdds[Math.floor(sortedOdds.length / 2)]!;
    
    // Check odds range (1.10-1.40)
    if (medianOdds < MIN_FOOTBALL_ODDS || medianOdds > MAX_FOOTBALL_ODDS) {
      console.log(`[EXPERT_PICKS] ⏭️ Skipping ${home} vs ${away} - Over 1.5 @ ${medianOdds.toFixed(2)} (outside ${MIN_FOOTBALL_ODDS}-${MAX_FOOTBALL_ODDS} range)`);
      continue;
    }
    
    const impliedProb = (1 / medianOdds) * 100;
    const bestOdds = Math.max(...over15Odds);
    const edge = ((bestOdds - medianOdds) / medianOdds) * 100;
    
    const confidence = calculateConfidence(medianOdds, over15Odds.length, isTopLeague, impliedProb);
    
    if (confidence < MIN_CONFIDENCE_FOOTBALL) {
      console.log(`[EXPERT_PICKS] ❌ ${home} vs ${away} - Over 1.5: ${confidence}% confidence (need ${MIN_CONFIDENCE_FOOTBALL}%+)`);
      continue;
    }
    
    const over25Odds = allOverMarkets.get("Over 2.5")!;
    const over25Median = over25Odds.length > 0 
      ? [...over25Odds].sort((a, b) => a - b)[Math.floor(over25Odds.length / 2)]!
      : 0;
    
    console.log(`[EXPERT_PICKS] ✅ ${home} vs ${away} - Over 1.5 @ ${medianOdds.toFixed(2)} | ${confidence}% confidence | ${over15Odds.length} bookies | Over 2.5 @ ${over25Median.toFixed(2)} available`);
    
    candidates.push({
      fixtureId: item.fixture.id,
      home,
      away,
      league,
      leagueId,
      kickoff,
      market: "Goals Over/Under",
      selection: "Over 1.5",
      odds: medianOdds,
      reason: `Over 1.5 - ${over15Odds.length} bookies agree | Over 2.5 also available @ ${over25Median.toFixed(2)}`,
      confidence,
      bookmakerCount: over15Odds.length,
      impliedProbability: impliedProb,
      edge,
      sportType: "football",
    });
  }
  
  console.log(`[EXPERT_PICKS] ✅ Found ${candidates.length} validated Over 1.5 games (with Over 2.5 market confirmation)`);
  
  return candidates;
}

/** 
 * Fetch today's expert picks: Over 1.5 goals only (with Over 2.5 validation)
 */
export async function fetchTodaysTenOddsGames(apiKey: string, date: string): Promise<ExpertPickCandidate[]> {
  // Fetch football overs (no H2H validation)
  const footballOvers = await fetchFootballOvers(apiKey, date);
  
  console.log(`[EXPERT_PICKS] Total candidates: ${footballOvers.length} football overs`);
  
  return footballOvers;
}

/** 
 * Build combo targeting 1.50 - 2.30 total odds (prefer closer to 1.50)
 * Tennis is optional - football-only combos are fine
 * Strategy: Add highest confidence picks until we hit the target range
 */
export function buildTenOddsCombo(candidates: ExpertPickCandidate[]): ExpertPickCandidate[] {
  if (candidates.length === 0) {
    console.log(`[EXPERT_PICKS COMBO] ❌ No candidates available`);
    return [];
  }
  
  const footballPicks = candidates.filter(c => c.sportType === "football");
  const tennisPicks = candidates.filter(c => c.sportType === "tennis");
  
  console.log(`[EXPERT_PICKS COMBO] Building from ${footballPicks.length} football + ${tennisPicks.length} tennis candidates`);
  
  // Sort by confidence (highest first)
  const sortedFootball = [...footballPicks].sort((a, b) => b.confidence - a.confidence);
  const sortedTennis = [...tennisPicks].sort((a, b) => b.confidence - a.confidence);
  
  let bestCombo: ExpertPickCandidate[] = [];
  let bestTotalOdds = 0;
  
  // Strategy 1: Try football-only combos first
  console.log(`[EXPERT_PICKS COMBO] Strategy 1: Building combo with target ${TARGET_ODDS_MIN}-${TARGET_ODDS_MAX}...`);
  console.log(`[EXPERT_PICKS COMBO] Available picks with odds: ${sortedFootball.map(p => p.odds.toFixed(2)).join(", ")}`);
  
  // Build combo by adding picks one by one
  const combo: ExpertPickCandidate[] = [];
  let product = 1.0;
  
  for (let i = 0; i < sortedFootball.length && combo.length < 15; i++) {
    const pick = sortedFootball[i];
    if (!pick) continue;
    
    const nextTotal = product * pick.odds;
    
    // If adding this would exceed max, stop
    if (nextTotal > TARGET_ODDS_MAX) {
      console.log(`[EXPERT_PICKS COMBO] ⚠️ Would exceed ${TARGET_ODDS_MAX} with ${nextTotal.toFixed(2)}`);
      
      // If we're already in range, use current combo
      if (product >= TARGET_ODDS_MIN && product <= TARGET_ODDS_MAX) {
        bestCombo = [...combo];
        bestTotalOdds = product;
        console.log(`[EXPERT_PICKS COMBO] ✅ Stopping at ${product.toFixed(2)}`);
      }
      break;
    }
    
    // Add this pick
    combo.push(pick);
    product = nextTotal;
    
    console.log(`[EXPERT_PICKS COMBO] ➕ Pick ${combo.length}: ${pick.selection} (${pick.home} vs ${pick.away}) @ ${pick.odds.toFixed(2)} → Total: ${product.toFixed(2)}`);
    
    // Check if we're in the target range
    if (product >= TARGET_ODDS_MIN && product <= TARGET_ODDS_MAX) {
      bestCombo = [...combo];
      bestTotalOdds = product;
      console.log(`[EXPERT_PICKS COMBO] 🎯 In range! ${product.toFixed(2)} with ${combo.length} picks`);
      
      // If close to 1.50, stop
      if (product >= 1.48 && product <= 1.55) {
        console.log(`[EXPERT_PICKS COMBO] ✅ Perfect! Stopping at ${product.toFixed(2)}`);
        break;
      }
    }
  }
  
  // Strategy 2: If we have tennis and no good combo yet, try with tennis
  if (tennisPicks.length > 0 && (bestTotalOdds === 0 || bestTotalOdds > 2.00)) {
    console.log(`[EXPERT_PICKS COMBO] Strategy 2: Trying combos with tennis...`);
    
    const bestTennis = sortedTennis[0]!;
    
    for (let startIdx = 0; startIdx < Math.min(sortedFootball.length, 5); startIdx++) {
      const combo: ExpertPickCandidate[] = [bestTennis];
      let product = bestTennis.odds;
      
      // Add football picks (no league restriction)
      for (let j = startIdx; j < sortedFootball.length && combo.length < 10; j++) {
        const pick = sortedFootball[j];
        if (!pick) continue;
        
        const nextTotal = product * pick.odds;
        if (nextTotal > TARGET_ODDS_MAX) break;
        
        combo.push(pick);
        product = nextTotal;
        
        if (product >= TARGET_ODDS_MIN && product <= TARGET_ODDS_MAX) {
          if (bestTotalOdds === 0 || Math.abs(product - 1.50) < Math.abs(bestTotalOdds - 1.50)) {
            bestCombo = [...combo];
            bestTotalOdds = product;
          }
          break;
        }
      }
      
      if (bestTotalOdds >= TARGET_ODDS_MIN && bestTotalOdds <= 1.70) {
        break;
      }
    }
  }
  if (bestCombo.length > 0 && bestTotalOdds >= TARGET_ODDS_MIN && bestTotalOdds <= TARGET_ODDS_MAX) {
    const avgConfidence = bestCombo.reduce((sum, c) => sum + c.confidence, 0) / bestCombo.length;
    const minConfidence = Math.min(...bestCombo.map(c => c.confidence));
    const footballCount = bestCombo.filter(c => c.sportType === "football").length;
    const tennisCount = bestCombo.filter(c => c.sportType === "tennis").length;
    
    console.log(`[EXPERT_PICKS COMBO] ✅ Built combo: ${bestCombo.length} picks (${footballCount} football${tennisCount > 0 ? ` + ${tennisCount} tennis` : ''})`);
    console.log(`[EXPERT_PICKS COMBO]    Total odds: ${bestTotalOdds.toFixed(2)} (TARGET: ${TARGET_ODDS_MIN}-${TARGET_ODDS_MAX}, prefer ~1.50)`);
    console.log(`[EXPERT_PICKS COMBO]    Avg confidence: ${avgConfidence.toFixed(1)}%`);
    console.log(`[EXPERT_PICKS COMBO]    Min confidence: ${minConfidence}%`);
    
    // Log each pick
    bestCombo.forEach((pick, idx) => {
      const sport = pick.sportType === "tennis" ? "🎾" : "⚽";
      console.log(`[EXPERT_PICKS COMBO]    ${idx + 1}. ${sport} ${pick.selection} - ${pick.home} vs ${pick.away} @ ${pick.odds.toFixed(2)} (${pick.confidence}%)`);
      console.log(`[EXPERT_PICKS COMBO]       ${pick.league} | ${pick.bookmakerCount} bookies`);
    });
  } else if (bestCombo.length > 0) {
    console.log(`[EXPERT_PICKS COMBO] ⚠️ Best combo found but outside target range: ${bestTotalOdds.toFixed(2)} (need ${TARGET_ODDS_MIN}-${TARGET_ODDS_MAX})`);
    // Return empty - we only want combos in range
    return [];
  } else {
    console.log(`[EXPERT_PICKS COMBO] ❌ Could not build any valid combo in target range`);
  }
  
  return bestCombo;
}
