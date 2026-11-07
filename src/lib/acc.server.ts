/**
 * ACC System - Football Multi-Market 4-Game Accumulator
 * 
 * Strategy:
 * 1. Fetch odds from football markets (excluding corners, goal scorers, player singles, home/away)
 * 2. Find individual picks with 1.20-2.00 odds each
 * 3. Build 4-game combos that multiply to 1.99-2.20 total odds
 * 4. Select combo with highest combined confidence
 */

const MIN_TOTAL_ODDS = 1.99;
const MAX_TOTAL_ODDS = 2.20; // Reduced from 2.70 to 2.20
const MIN_SINGLE_ODDS = 1.20; // Increased from 1.10 to avoid super safe picks
const MAX_SINGLE_ODDS = 2.00; // Increased from 1.90 to allow bigger individual picks
const DEFAULT_MIN_CONFIDENCE = 70;
const COMBO_SIZE = 4;

// Markets to EXCLUDE (corners, goal scorers, player singles, home/away)
const EXCLUDED_MARKETS = [
  "corners",
  "corner",
  "goal scorer",
  "first goal scorer",
  "last goal scorer",
  "anytime goal scorer",
  "player shots",
  "player",
  "home",
  "away",
];

const PREFERRED_MARKETS = [
  "first half - both teams score",
  "second half - both teams score",
  "asian handicap",
  "handicap",
  "both teams to score",
  "btts",
  "home team score",
  "away team score",
  "double chance",
];

function getMarketTier(marketName: string): number {
  const lower = marketName.toLowerCase();
  const isPreferred = PREFERRED_MARKETS.some(preferred => lower.includes(preferred));
  return isPreferred ? 1 : 0;
}

function isFixtureVoided(status: string): boolean {
  const voidedStatuses = [
    "PST",
    "CAN",
    "ABD", 
    "TBD", 
    "VOID", 
  ];
  
  return voidedStatuses.includes(status.toUpperCase());
}

export type AccCandidateBet = {
  fixtureId: number;
  home: string;
  away: string;
  homeLogoUrl?: string;
  awayLogoUrl?: string;
  league: string;
  leagueId: number;
  kickoff: string;
  market: string; // e.g., "Goals Over/Under", "Both Teams Score", etc.
  selection: string; // e.g., "Over 2.5", "Yes", "Home", etc.
  odds: number;
  bookmaker: string;
  confidence: number;
  reasoning: string;
  bookmakerCount: number;
  marketTier: number
};

/**
 * Calculate confidence for a single pick
 * Higher bookmaker consensus = higher confidence
 */
function calculateConfidence(odds: number, bookmakerCount: number): number {
  const impliedProb = (1 / odds) * 100;
  
  let confidence = impliedProb;
  
  // Bonus for more bookmakers (consensus)
  if (bookmakerCount > 3) {
    const consensusBonus = Math.min(5, (bookmakerCount - 3) * 1);
    confidence += consensusBonus;
  }
  
  return Math.min(100, Math.round(confidence));
}

/**
 * Check if market should be excluded
 */
function isMarketExcluded(marketName: string): boolean {
  const lower = marketName.toLowerCase();
  return EXCLUDED_MARKETS.some(excluded => lower.includes(excluded));
}

/**
 * Fetch football odds from ALL markets (excluding corners & goal scorers)
 */
async function fetchFootballAllMarkets(
  apiKey: string,
  date: string,
  minConfidence: number,
): Promise<AccCandidateBet[]> {
  console.log(`[ACC] 🎯 Fetching football odds for ${date} (min confidence: ${minConfidence}%)...`);
  
  // 1. Get fixtures with team logos
  const fixturesRes = await fetch(
    `https://v3.football.api-sports.io/fixtures?date=${date}&timezone=Africa/Lagos`,
    { headers: { "x-apisports-key": apiKey } },
  );
  if (!fixturesRes.ok) throw new Error(`Fixtures API error: ${fixturesRes.status}`);
  
  const fixturesJson = await fixturesRes.json() as {
    response?: Array<{
      fixture: { id: number; date: string; status: { short: string } };
      league: { id: number; name: string; country: string };
      teams: { 
        home: { name: string; logo: string }; 
        away: { name: string; logo: string } 
      };
    }>;
  };
  
  const fixtures = new Map<number, { 
    home: string; 
    away: string; 
    homeLogo: string;
    awayLogo: string;
    league: string; 
    leagueId: number; 
    kickoff: string;
    status: string;
  }>();
  
  for (const f of fixturesJson.response ?? []) {
    fixtures.set(f.fixture.id, {
      home: f.teams.home.name,
      away: f.teams.away.name,
      homeLogo: f.teams.home.logo,
      awayLogo: f.teams.away.logo,
      league: `${f.league.name} - ${f.league.country}`,
      leagueId: f.league.id,
      kickoff: f.fixture.date,
      status: f.fixture.status.short,
    });
  }
  
  console.log(`[ACC] Fetched ${fixtures.size} football fixtures`);
  
  // 2. Get odds (up to 7 pages)
  const allOddsData: Array<{
    fixture: { id: number };
    bookmakers?: Array<{
      name: string;
      bets?: Array<{ 
        id: number;
        name: string; 
        values?: Array<{ value: string; odd: string }> 
      }>;
    }>;
  }> = [];
  
  const maxPages = 7;
  let currentPage = 1;
  
  while (currentPage <= maxPages) {
    console.log(`[ACC] Fetching odds page ${currentPage}...`);
    
    const oddsRes = await fetch(
      `https://v3.football.api-sports.io/odds?date=${date}&timezone=Africa/Lagos&page=${currentPage}`,
      { headers: { "x-apisports-key": apiKey } },
    );
    
    if (!oddsRes.ok) throw new Error(`Odds API error: ${oddsRes.status}`);
    
    const oddsJson = await oddsRes.json() as {
      response?: Array<{
        fixture: { id: number };
        bookmakers?: Array<{
          name: string;
          bets?: Array<{ 
            id: number;
            name: string; 
            values?: Array<{ value: string; odd: string }> 
          }>;
        }>;
      }>;
      paging?: { current: number; total: number };
    };
    
    if (oddsJson.response && oddsJson.response.length > 0) {
      allOddsData.push(...oddsJson.response);
      console.log(`[ACC] Page ${currentPage}: Got ${oddsJson.response.length} games (total: ${allOddsData.length})`);
    }
    
    if (!oddsJson.paging || currentPage >= oddsJson.paging.total) {
      console.log(`[ACC] Reached last page (${currentPage})`);
      break;
    }
    
    currentPage++;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  
  console.log(`[ACC] Processing ${allOddsData.length} football games...`);
  
  const candidates: AccCandidateBet[] = [];
  let skippedTooSoon = 0;
  let skippedNoBookmakers = 0;
  let skippedVoided = 0;
  let excludedMarkets = 0;
  let processedMarkets = 0;
  
  for (const item of allOddsData) {
    const fixtureInfo = fixtures.get(item.fixture.id);
    if (!fixtureInfo) continue;
    
    const { home, away, homeLogo, awayLogo, league, leagueId, kickoff, status } = fixtureInfo;

    if (isFixtureVoided(status)) {
      console.log(`[ACC] ⛔ VOIDED: Skipping ${home} vs ${away} - Status: ${status}`);
      skippedVoided++;
      continue;
    }
    
    // Skip games starting within 1 hour
    const now = new Date();
    const kickoffTime = new Date(kickoff);
    const minBuffer = 60 * 60 * 1000;
    
    if (kickoffTime.getTime() - now.getTime() < minBuffer) {
      skippedTooSoon++;
      continue;
    }
    
    if (!item.bookmakers || item.bookmakers.length < 3) {
      skippedNoBookmakers++;
      continue;
    }
    
    // Process ALL markets (excluding corners & goal scorers)
    for (const bookmaker of item.bookmakers) {
      if (!bookmaker.bets) continue;
      
      for (const bet of bookmaker.bets) {
        // Skip excluded markets
        if (isMarketExcluded(bet.name)) {
          excludedMarkets++;
          continue;
        }
        
        if (!bet.values || bet.values.length === 0) continue;
        
        processedMarkets++;
        
        // Process each selection in this market
        for (const selection of bet.values) {
          const odds = parseFloat(selection.odd);
          if (!Number.isFinite(odds)) continue;
          
          // Filter by odds range for individual picks
          if (odds < MIN_SINGLE_ODDS || odds > MAX_SINGLE_ODDS) continue;
          
          // Simple confidence based on odds + bookmaker count
          const confidence = calculateConfidence(odds, item.bookmakers.length);
          
          if (confidence < minConfidence) continue;
          
          candidates.push({
            fixtureId: item.fixture.id,
            home,
            away,
            homeLogoUrl: homeLogo,
            awayLogoUrl: awayLogo,
            league,
            leagueId,
            kickoff,
            market: bet.name,
            selection: selection.value,
            odds,
            bookmaker: bookmaker.name,
            confidence,
            reasoning: `${confidence}% confidence based on ${item.bookmakers.length} bookmakers`,
            bookmakerCount: item.bookmakers.length,
            marketTier: getMarketTier(bet.name),
          });
        }
      }
    }
  }
  
  console.log(`[ACC] 📊 Summary:`);
  console.log(`[ACC]    Total games fetched: ${allOddsData.length}`);
  console.log(`[ACC]    Skipped (too soon): ${skippedTooSoon}`);
  console.log(`[ACC]    Skipped (no bookmakers): ${skippedNoBookmakers}`);
  console.log(`[ACC]    Skipped (voided/cancelled): ${skippedVoided}`);
  console.log(`[ACC]    Excluded markets (corners/scorers/players/home-away): ${excludedMarkets}`);
  console.log(`[ACC]    Processed markets: ${processedMarkets}`);
  console.log(`[ACC] ✅ Found ${candidates.length} candidates`);
  
  return candidates;
}

/**
 * Main function: Fetch football odds from all markets
 */
export async function fetchTodaysAccOdds(
  apiKey: string, 
  date: string, 
  minConfidence: number = DEFAULT_MIN_CONFIDENCE
): Promise<AccCandidateBet[]> {
  console.log(`[ACC] 🎯 Starting ACC generation for ${date} (min confidence: ${minConfidence}%)...`);
  
  const candidates = await fetchFootballAllMarkets(apiKey, date, minConfidence);
  
  if (candidates.length === 0) {
    console.log(`[ACC] ❌ No candidates found`);
  }
  
  return candidates;
}

/**
 * Build 4-game combo with total odds 1.99-2.20
 * Select combo with highest combined confidence
 */
export function buildTwoOddsCombo(candidates: AccCandidateBet[]): AccCandidateBet[] {
  if (candidates.length < COMBO_SIZE) {
    console.log(`[ACC] ❌ Not enough candidates (need ${COMBO_SIZE}, have ${candidates.length})`);
    return [];
  }
  
  console.log(`[ACC] 🔨 Building 4-game combos from ${candidates.length} candidates...`);
  
  const preferredCandidates = candidates.filter(c => c.marketTier === 1);
  const fallbackCandidates = candidates.filter(c => c.marketTier === 0);
  
  console.log(`[ACC]    Preferred markets: ${preferredCandidates.length}`);
  console.log(`[ACC]    Fallback markets: ${fallbackCandidates.length}`);

  const sortedPreferred = [...preferredCandidates].sort((a, b) => b.confidence - a.confidence);
  const sortedFallback = [...fallbackCandidates].sort((a, b) => b.confidence - a.confidence);
  
  // Try to find best comb0
  let bestCombo: AccCandidateBet[] = [];
  let bestTotalConfidence = 0;
  let bestTotalOdds = 0;
  let bestComboTier = 0;
  
  // Try combinations (limit search to avoid timeout)
  const maxCombos = 10000;
  let tested = 0;

  console.log(`[ACC] 🎯 Phase 1: Trying to build from PREFERRED markets...`);
  
  for (let i = 0; i < sortedPreferred.length && tested < maxCombos; i++) {
    for (let j = i + 1; j < sortedPreferred.length && tested < maxCombos; j++) {
      for (let k = j + 1; k < sortedPreferred.length && tested < maxCombos; k++) {
        for (let l = k + 1; l < sortedPreferred.length && tested < maxCombos; l++) {
          tested++;
          
          const combo = [sortedPreferred[i]!, sortedPreferred[j]!, sortedPreferred[k]!, sortedPreferred[l]!];
          
          const fixtureIds = combo.map(c => c.fixtureId);
          if (new Set(fixtureIds).size !== COMBO_SIZE) continue;
          
          const totalOdds = combo.reduce((acc, c) => acc * c.odds, 1);
          const totalConfidence = combo.reduce((acc, c) => acc + c.confidence, 0);
          
          if (totalOdds >= MIN_TOTAL_ODDS && totalOdds <= MAX_TOTAL_ODDS) {
            if (totalConfidence > bestTotalConfidence) {
              bestCombo = combo;
              bestTotalConfidence = totalConfidence;
              bestTotalOdds = totalOdds;
              bestComboTier = 1;
            }
          }
        }
      }
    }
  }
  
  if (bestCombo.length > 0) {
    console.log(`[ACC] ✅ Found preferred combo in Phase 1 (tested ${tested} combinations)`);
    console.log(`[ACC]    Total odds: ${bestTotalOdds.toFixed(2)}`);
    console.log(`[ACC]    Total confidence: ${bestTotalConfidence}`);
    bestCombo.forEach((pick, idx) => {
      console.log(`[ACC]    ${idx + 1}. ${pick.home} vs ${pick.away} - ${pick.market}: ${pick.selection} @ ${pick.odds.toFixed(2)} (${pick.confidence}%)`);
    });
    return bestCombo;
  }
  
  console.log(`[ACC] ⚠️ No combo found in preferred markets. Phase 2: Trying mixed (preferred + fallback)...`);
  tested = 0;
  
  const allSorted = [...candidates].sort((a, b) => {
    if (b.marketTier !== a.marketTier) return b.marketTier - a.marketTier;
    return b.confidence - a.confidence;
  });
  
  for (let i = 0; i < allSorted.length && tested < maxCombos; i++) {
    for (let j = i + 1; j < allSorted.length && tested < maxCombos; j++) {
      for (let k = j + 1; k < allSorted.length && tested < maxCombos; k++) {
        for (let l = k + 1; l < allSorted.length && tested < maxCombos; l++) {
          tested++;
          
          const combo = [allSorted[i]!, allSorted[j]!, allSorted[k]!, allSorted[l]!];
          
          // Skip if same fixture appears twice
          const fixtureIds = combo.map(c => c.fixtureId);
          if (new Set(fixtureIds).size !== COMBO_SIZE) continue;
          
          const totalOdds = combo.reduce((acc, c) => acc * c.odds, 1);
          const totalConfidence = combo.reduce((acc, c) => acc + c.confidence, 0);
          
          if (totalOdds >= MIN_TOTAL_ODDS && totalOdds <= MAX_TOTAL_ODDS) {
            if (totalConfidence > bestTotalConfidence) {
              bestCombo = combo;
              bestTotalConfidence = totalConfidence;
              bestTotalOdds = totalOdds;
              bestComboTier = combo.filter(c => c.marketTier === 1).length;
            }
          }
        }
      }
    }
  }
  
  if (bestCombo.length > 0) {
    console.log(`[ACC] ✅ Found mixed combo in Phase 2 (tested ${tested} combinations)`);
    console.log(`[ACC]    Preferred picks: ${bestComboTier}/4`);
    console.log(`[ACC]    Total odds: ${bestTotalOdds.toFixed(2)}`);
    console.log(`[ACC]    Total confidence: ${bestTotalConfidence}`);
    bestCombo.forEach((pick, idx) => {
      const tier = pick.marketTier === 1 ? "⭐ PREFERRED" : "📊 FALLBACK";
      console.log(`[ACC]    ${idx + 1}. [${tier}] ${pick.home} vs ${pick.away} - ${pick.market}: ${pick.selection} @ ${pick.odds.toFixed(2)} (${pick.confidence}%)`);
    });
    return bestCombo;
  }
  
  console.log(`[ACC] ⚠️ No combo found in target range (tested ${tested} combinations in Phase 2)`);
  console.log(`[ACC] 🔄 Fallback: Picking best 4-game combo regardless of total odds...`);
  
  // Fallback: Pick top 4 by tier priority + confidence from different fixtures
  const fallbackCombo: AccCandidateBet[] = [];
  const usedFixtures = new Set<number>();
  
  for (const candidate of allSorted) {
    if (!usedFixtures.has(candidate.fixtureId)) {
      fallbackCombo.push(candidate);
      usedFixtures.add(candidate.fixtureId);
    }
    if (fallbackCombo.length === COMBO_SIZE) break;
  }
  
  if (fallbackCombo.length < COMBO_SIZE) {
    console.log(`[ACC] ❌ Not enough fixtures to build fallback combo`);
    return [];
  }
  
  const fallbackOdds = fallbackCombo.reduce((acc, c) => acc * c.odds, 1);
  const fallbackConfidence = fallbackCombo.reduce((acc, c) => acc + c.confidence, 0);
  const preferredCount = fallbackCombo.filter(c => c.marketTier === 1).length;
  
  console.log(`[ACC] ✅ Fallback combo (outside target range):`);
  console.log(`[ACC]    Preferred picks: ${preferredCount}/4`);
  console.log(`[ACC]    Total odds: ${fallbackOdds.toFixed(2)} (target: 1.99-2.20)`);
  console.log(`[ACC]    Total confidence: ${fallbackConfidence}`);
  fallbackCombo.forEach((pick, idx) => {
    const tier = pick.marketTier === 1 ? "⭐ PREFERRED" : "📊 FALLBACK";
    console.log(`[ACC]    ${idx + 1}. [${tier}] ${pick.home} vs ${pick.away} - ${pick.market}: ${pick.selection} @ ${pick.odds.toFixed(2)} (${pick.confidence}%)`);
  });
  
  return fallbackCombo;
}
