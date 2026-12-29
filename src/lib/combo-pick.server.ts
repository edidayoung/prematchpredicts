/**
 * Combo Picks System - Market-Consensus Strategy (Multiple Markets)
 * 
 * Strategy:
 * 1. Fetch MULTIPLE markets from bookmakers (not just Over 1.5)
 * 2. Remove bookmaker margin to calculate fair probability
 * 3. Use fair probability as confidence score
 * 4. Calculate expected value (EV) for price comparison
 * 5. Accept ANY market with good value (Over, Under, BTTS, Match Winner, etc.)
 * 6. Target total odds: 1.25 - 1.60 (realistic for safe accumulator)
 */

import { isCutLeg, isFavouredLeg } from "./combo-pick-rules";

const DEFAULT_MIN_CONFIDENCE_FOOTBALL = 50;
const TARGET_ODDS_MIN = 1.40;
const TARGET_ODDS_MAX = 1.80; 
const DEFAULT_MIN_BOOKMAKERS = 5; 
const MIN_PICK_ODDS = 1.10; 
const MAX_PICK_ODDS = 1.50;

// Top leagues to prioritize
const TOP_LEAGUES = [
  "Premier League", "La Liga", "Serie A", "Bundesliga", "Ligue 1",
  "Championship", "Eredivisie", "Liga Portugal", "Belgian Pro League",
  "Major League Soccer", "Scottish Premiership", "UEFA Champions League",
  "UEFA Europa League"
];

export type ComboPickCandidate = {
  fixtureId: number;
  home: string;
  away: string;
  homeLogoUrl?: string;
  awayLogoUrl?: string;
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
 * Remove bookmaker margin and calculate fair probability
 * 
 * Takes complete market odds (e.g., Over + Under for same line)
 * and returns fair probabilities after removing margin
 * 
 * Example: Over 2.5 @ 1.80, Under 2.5 @ 2.00
 * Raw probabilities: 55.56% + 50% = 105.56% (5.56% margin)
 * Fair probabilities: Over 52.63%, Under 47.37%
 */
function removeBookmakerMargin(odds: number[]): number[] {
  if (odds.length === 0) return [];
  
  // Calculate raw implied probabilities
  const rawProbs = odds.map(o => 1 / o);
  const totalProb = rawProbs.reduce((sum, p) => sum + p, 0);
  
  // If total is exactly 1, no margin (shouldn't happen in real markets)
  if (Math.abs(totalProb - 1) < 0.001) return rawProbs;
  
  // Remove margin proportionally
  const fairProbs = rawProbs.map(p => p / totalProb);
  
  return fairProbs;
}

/**
 * Calculate confidence based on fair probability from market consensus
 * 
 * This replaces the old points-based system with actual probability estimates
 * after removing bookmaker margin.
 * 
 * Returns: 0-100 scale (0 = 0% probability, 100 = 100% probability)
 */
function calculateMarketConfidence(
  overOdds: number,
  underOdds: number,
  bookmakerCount: number,
  isTopLeague: boolean,
): { confidence: number; fairProbability: number; impliedProb: number } {
  // Remove margin from complete market
  const [fairOverProb, fairUnderProb] = removeBookmakerMargin([overOdds, underOdds]);
  
  // Fair probability is our confidence (as percentage)
  let confidence = (fairOverProb || 0) * 100;
  
  // Small bonus for more bookmakers (shows consensus)
  // +1% per bookmaker above 3, max +5%
  if (bookmakerCount > 3) {
    const consensusBonus = Math.min(5, (bookmakerCount - 3) * 1);
    confidence += consensusBonus;
  }
  
  // Small bonus for top leagues (+2%)
  if (isTopLeague) {
    confidence += 2;
  }
  
  // Cap at 100
  confidence = Math.min(100, confidence);
  
  // Raw implied probability (for comparison/logging)
  const impliedProb = (1 / overOdds) * 100;
  
  return {
    confidence: Math.round(confidence),
    fairProbability: fairOverProb || 0,
    impliedProb,
  };
}

/**
 * Calculate expected value (EV) for a selection
 * 
 * EV = (fair_probability × best_odds) - 1
 * 
 * Positive EV means the bet has value after accounting for margin.
 * Returns percentage (e.g., 0.05 = 5% expected return)
 */
function calculateExpectedValue(fairProbability: number, bestOdds: number): number {
  return (fairProbability * bestOdds) - 1;
}

function isFixtureVoided(status: string): boolean {
  const voidedStatuses = [
    "PST", // Postponed
    "CAN", // Cancelled
    "ABD", // Abandoned
    "TBD", // To Be Determined
    "VOID", // Voided
  ];
  
  return voidedStatuses.includes(status.toUpperCase());
}

/**
 * Check price consistency across bookmakers
 * 
 * Returns true if odds are consistent (low standard deviation)
 * Rejects markets where bookmakers disagree significantly
 */
function isPriceConsistent(odds: number[]): boolean {
  if (odds.length < 3) return false;
  
  const mean = odds.reduce((sum, o) => sum + o, 0) / odds.length;
  const variance = odds.reduce((sum, o) => sum + Math.pow(o - mean, 2), 0) / odds.length;
  const stdDev = Math.sqrt(variance);
  
  // Coefficient of variation (relative standard deviation)
  const cv = stdDev / mean;
  
  // Reject if CV > 10% (too much disagreement)
  return cv <= 0.10;
}

/**
 * Fetch multiple markets from football matches (not just Over 1.5)
 * 
 * Supported markets:
 * - Goals Over/Under (1.5, 2.5, 3.5)
 * - Both Teams to Score (BTTS)
 * - Match Winner
 * - Double Chance
 */
async function fetchFootballMarkets(
  apiKey: string, 
  date: string,
  minConfidence: number = DEFAULT_MIN_CONFIDENCE_FOOTBALL,
  minBookmakers: number = DEFAULT_MIN_BOOKMAKERS,
): Promise<ComboPickCandidate[]> {
  console.log(`[COMBO_PICK] 🎯 Fetching multiple football markets for ${date} (min confidence: ${minConfidence}%, min bookmakers: ${minBookmakers})...`);
  
  // 1. Get fixtures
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
    status: string 
  }>();
  for (const f of fixturesJson.response ?? []) {
    fixtures.set(f.fixture.id, {
      home: f.teams.home.name,
      away: f.teams.away.name,
      homeLogo: f.teams.home.logo,
      awayLogo: f.teams.away.logo,
      league: `${f.league.country} — ${f.league.name}`,
      leagueId: f.league.id,
      kickoff: f.fixture.date,
      status: f.fixture.status.short,
    });
  }
  
  console.log(`[COMBO_PICK] Fetched ${fixtures.size} football fixtures`);
  
  // 2. Get odds - fetch multiple pages (10 results per page)
  const allOddsData: Array<{
    fixture: { id: number };
    bookmakers?: Array<{
      name: string;
      bets?: Array<{ name: string; values?: Array<{ value: string; odd: string }> }>;
    }>;
  }> = [];
  
  const maxPages = 7; // Fetch up to 7 pages (70 games)
  let currentPage = 1;
  
  while (currentPage <= maxPages) {
    console.log(`[COMBO_PICK] Fetching odds page ${currentPage}...`);
    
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
          bets?: Array<{ name: string; values?: Array<{ value: string; odd: string }> }>;
        }>;
      }>;
      paging?: {
        current: number;
        total: number;
      };
    };
    
    // Add results to our collection
    if (oddsJson.response && oddsJson.response.length > 0) {
      allOddsData.push(...oddsJson.response);
      console.log(`[COMBO_PICK] Page ${currentPage}: Got ${oddsJson.response.length} games (total so far: ${allOddsData.length})`);
    }
    
    // Check if there are more pages
    if (!oddsJson.paging || currentPage >= oddsJson.paging.total) {
      console.log(`[COMBO_PICK] Reached last page (${currentPage} of ${oddsJson.paging?.total ?? currentPage})`);
      break;
    }
    
    currentPage++;
    
    // Small delay between requests to avoid rate limiting
    if (currentPage <= maxPages) {
      await new Promise(resolve => setTimeout(resolve, 300)); // 300ms delay
    }
  }
  
  console.log(`[COMBO_PICK] Fetched ${allOddsData.length} games with odds data across ${currentPage} pages`);
  
  const candidates: ComboPickCandidate[] = [];
  
  console.log(`[COMBO_PICK] Processing ${allOddsData.length} games...`);
  
  for (const item of allOddsData) {
    const fixtureInfo = fixtures.get(item.fixture.id);
    if (!fixtureInfo) continue;
    
    const { home, away, homeLogo, awayLogo, league, leagueId, kickoff, status } = fixtureInfo;
    if (isFixtureVoided(status)) {
      console.log(`[COMBO_PICK] ⛔ VOIDED: Skipping ${home} vs ${away} - Status: ${status}`);
      continue;
    }
    
    // Filter out games that already started or starting within 1 hour
    const now = new Date();
    const kickoffTime = new Date(kickoff);
    const minBuffer = 60 * 60 * 1000; // 1 hour in milliseconds
    
    if (kickoffTime.getTime() - now.getTime() < minBuffer) {
      console.log(`[COMBO_PICK] ⏭️ Skipping ${home} vs ${away} - Game starts too soon (${kickoffTime.toLocaleString('en-US', { timeZone: 'Africa/Lagos' })})`);
      continue;
    }
    
    const isTopLeague = TOP_LEAGUES.some(tl => league.includes(tl));
    
    if (!item.bookmakers || item.bookmakers.length < 3) continue;
    
    // Collect data for ALL supported markets
    const overUnderLines = new Map<string, { overOdds: number[]; underOdds: number[] }>();
    const bttsData = { yesOdds: [] as number[], noOdds: [] as number[] };
    const matchWinnerData = { homeOdds: [] as number[], drawOdds: [] as number[], awayOdds: [] as number[] };
    const doubleChanceData = { homeDrawOdds: [] as number[], homeAwayOdds: [] as number[], drawAwayOdds: [] as number[] };
    const cleanSheetData = { homeOdds: [] as number[], awayOdds: [] as number[] };
    const teamScoreData = { homeOdds: [] as number[], awayOdds: [] as number[] };
    const firstHalfWinnerData = { homeOdds: [] as number[], drawOdds: [] as number[], awayOdds: [] as number[] };
    const secondHalfWinnerData = { homeOdds: [] as number[], drawOdds: [] as number[], awayOdds: [] as number[] };
    const oddEvenData = { oddOdds: [] as number[], evenOdds: [] as number[] };
    const toWinEitherHalfData = { homeOdds: [] as number[], awayOdds: [] as number[] };
    const teamScoreFirstData = { homeOdds: [] as number[], awayOdds: [] as number[] };
    const winToNilData = { homeOdds: [] as number[], awayOdds: [] as number[] };
    
    for (const bookmaker of item.bookmakers) {
      // 1. Goals Over/Under (all lines)
      const overUnder = bookmaker.bets?.find((b) => b.name === "Goals Over/Under");
      if (overUnder?.values) {
        for (const v of overUnder.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          
          const isOver = v.value.startsWith("Over");
          const isUnder = v.value.startsWith("Under");
          if (!isOver && !isUnder) continue;
          
          const line = v.value.replace("Over ", "").replace("Under ", "").trim();
          
          if (!overUnderLines.has(line)) {
            overUnderLines.set(line, { overOdds: [], underOdds: [] });
          }
          
          const data = overUnderLines.get(line)!;
          if (isOver) {
            data.overOdds.push(odd);
          } else {
            data.underOdds.push(odd);
          }
        }
      }
      
      // 2. Both Teams to Score
      const btts = bookmaker.bets?.find((b) => b.name === "Both Teams Score");
      if (btts?.values) {
        for (const v of btts.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          
          if (v.value === "Yes") bttsData.yesOdds.push(odd);
          if (v.value === "No") bttsData.noOdds.push(odd);
        }
      }
      
      // 3. Match Winner
      const matchWinner = bookmaker.bets?.find((b) => b.name === "Match Winner");
      if (matchWinner?.values) {
        for (const v of matchWinner.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          
          if (v.value === "Home") matchWinnerData.homeOdds.push(odd);
          if (v.value === "Draw") matchWinnerData.drawOdds.push(odd);
          if (v.value === "Away") matchWinnerData.awayOdds.push(odd);
        }
      }
      
      // 4. Double Chance
      const doubleChance = bookmaker.bets?.find((b) => b.name === "Double Chance");
      if (doubleChance?.values) {
        for (const v of doubleChance.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          
          if (v.value === "Home/Draw") doubleChanceData.homeDrawOdds.push(odd);
          if (v.value === "Home/Away") doubleChanceData.homeAwayOdds.push(odd);
          if (v.value === "Draw/Away" || v.value === "Away/Draw") doubleChanceData.drawAwayOdds.push(odd);
        }
      }
      
      // 5. Clean Sheet
      const cleanSheetHome = bookmaker.bets?.find((b) => b.name === "Clean Sheet - Home");
      if (cleanSheetHome?.values) {
        for (const v of cleanSheetHome.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          if (v.value === "Yes") cleanSheetData.homeOdds.push(odd);
        }
      }
      
      const cleanSheetAway = bookmaker.bets?.find((b) => b.name === "Clean Sheet - Away");
      if (cleanSheetAway?.values) {
        for (const v of cleanSheetAway.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          if (v.value === "Yes") cleanSheetData.awayOdds.push(odd);
        }
      }
      
      // 6. Team Score a Goal
      const homeScore = bookmaker.bets?.find((b) => b.name === "Home Team Score a Goal");
      if (homeScore?.values) {
        for (const v of homeScore.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          if (v.value === "Yes") teamScoreData.homeOdds.push(odd);
        }
      }
      
      const awayScore = bookmaker.bets?.find((b) => b.name === "Away Team Score a Goal");
      if (awayScore?.values) {
        for (const v of awayScore.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          if (v.value === "Yes") teamScoreData.awayOdds.push(odd);
        }
      }
      
      // 7. First Half Winner
      const firstHalfWinner = bookmaker.bets?.find((b) => b.name === "First Half Winner");
      if (firstHalfWinner?.values) {
        for (const v of firstHalfWinner.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          
          if (v.value === "Home") firstHalfWinnerData.homeOdds.push(odd);
          if (v.value === "Draw") firstHalfWinnerData.drawOdds.push(odd);
          if (v.value === "Away") firstHalfWinnerData.awayOdds.push(odd);
        }
      }
      
      // 8. Second Half Winner
      const secondHalfWinner = bookmaker.bets?.find((b) => b.name === "Second Half Winner");
      if (secondHalfWinner?.values) {
        for (const v of secondHalfWinner.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          
          if (v.value === "Home") secondHalfWinnerData.homeOdds.push(odd);
          if (v.value === "Draw") secondHalfWinnerData.drawOdds.push(odd);
          if (v.value === "Away") secondHalfWinnerData.awayOdds.push(odd);
        }
      }
      
      // 9. Odd/Even
      const oddEven = bookmaker.bets?.find((b) => b.name === "Odd/Even");
      if (oddEven?.values) {
        for (const v of oddEven.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          
          if (v.value === "Odd") oddEvenData.oddOdds.push(odd);
          if (v.value === "Even") oddEvenData.evenOdds.push(odd);
        }
      }
      
      // 10. To Win Either Half
      const toWinEitherHalf = bookmaker.bets?.find((b) => b.name === "To Win Either Half");
      if (toWinEitherHalf?.values) {
        for (const v of toWinEitherHalf.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          
          if (v.value === "Home") toWinEitherHalfData.homeOdds.push(odd);
          if (v.value === "Away") toWinEitherHalfData.awayOdds.push(odd);
        }
      }
      
      // 11. Team To Score First
      const teamScoreFirst = bookmaker.bets?.find((b) => b.name === "Team To Score First");
      if (teamScoreFirst?.values) {
        for (const v of teamScoreFirst.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          
          if (v.value === "Home") teamScoreFirstData.homeOdds.push(odd);
          if (v.value === "Away") teamScoreFirstData.awayOdds.push(odd);
        }
      }
      
      // 12. Win To Nil
      const winToNilHome = bookmaker.bets?.find((b) => b.name === "Win to Nil - Home");
      if (winToNilHome?.values) {
        for (const v of winToNilHome.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          if (v.value === "Yes") winToNilData.homeOdds.push(odd);
        }
      }
      
      const winToNilAway = bookmaker.bets?.find((b) => b.name === "Win to Nil - Away");
      if (winToNilAway?.values) {
        for (const v of winToNilAway.values) {
          const odd = parseFloat(v.odd);
          if (!Number.isFinite(odd)) continue;
          if (v.value === "Yes") winToNilData.awayOdds.push(odd);
        }
      }
    }
    
    // Helper function to process a market selection
    const processSelection = (
      marketName: string,
      selectionName: string,
      selectionOdds: number[],
      complementOdds: number[],
      displayName: string,
    ) => {
      // Must have BOTH sides for margin removal
      if (selectionOdds.length === 0 || complementOdds.length === 0) return;
      
      const bookmakerCount = Math.min(selectionOdds.length, complementOdds.length);
      if (bookmakerCount < minBookmakers) return;
      
      // Calculate median odds
      const sortedSelection = [...selectionOdds].sort((a, b) => a - b);
      const sortedComplement = [...complementOdds].sort((a, b) => a - b);
      
      const medianSelection = sortedSelection[Math.floor(sortedSelection.length / 2)]!;
      const medianComplement = sortedComplement[Math.floor(sortedComplement.length / 2)]!;
      
      // Check odds range
      if (medianSelection < MIN_PICK_ODDS || medianSelection > MAX_PICK_ODDS) return;
      
      // Check price consistency
      if (!isPriceConsistent(selectionOdds)) return;
      
      // Calculate fair probability and confidence
      const { confidence, fairProbability, impliedProb } = calculateMarketConfidence(
        medianSelection,
        medianComplement,
        bookmakerCount,
        isTopLeague,
      );
      
      // Check confidence threshold
      if (confidence < minConfidence) return;
      
      // Calculate EV
      const bestOdds = Math.max(...selectionOdds);
      const ev = calculateExpectedValue(fairProbability, bestOdds);
      const edgePercent = ev * 100;
      
      console.log(`[COMBO_PICK] ✅ ${home} vs ${away} - ${displayName} @ ${medianSelection.toFixed(2)} | ${confidence}% fair prob | ${bookmakerCount} bookies | EV: ${edgePercent.toFixed(1)}%`);
      
      candidates.push({
        fixtureId: item.fixture.id,
        home,
        away,
        homeLogoUrl: homeLogo,
        awayLogoUrl: awayLogo,
        league,
        leagueId,
        kickoff,
        market: marketName,
        selection: displayName,
        odds: medianSelection,
        reason: `${confidence}% fair probability | ${bookmakerCount} bookmakers | ${edgePercent.toFixed(1)}% EV`,
        confidence,
        bookmakerCount,
        impliedProbability: impliedProb,
        edge: edgePercent,
        sportType: "football",
      });
    };
    
    // Process Over/Under markets (1.5, 2.5, 3.5)
    for (const [line, data] of overUnderLines) {
      if (["1.5", "2.5", "3.5"].includes(line)) {
        processSelection("Goals Over/Under", `Over ${line}`, data.overOdds, data.underOdds, `Over ${line}`);
        processSelection("Goals Over/Under", `Under ${line}`, data.underOdds, data.overOdds, `Under ${line}`);
      }
    }
    
    // Process BTTS
    if (bttsData.yesOdds.length > 0 && bttsData.noOdds.length > 0) {
      processSelection("Both Teams Score", "Yes", bttsData.yesOdds, bttsData.noOdds, "BTTS Yes");
      processSelection("Both Teams Score", "No", bttsData.noOdds, bttsData.yesOdds, "BTTS No");
    }
    
    // Process Match Winner (only clear favorites - odds < 1.50)
    if (matchWinnerData.homeOdds.length > 0 && matchWinnerData.drawOdds.length > 0 && matchWinnerData.awayOdds.length > 0) {
      // For 3-way markets, we need all three outcomes to remove margin properly
      // For now, only process if one team is clear favorite (odds < 1.50)
      const medianHome = [...matchWinnerData.homeOdds].sort((a, b) => a - b)[Math.floor(matchWinnerData.homeOdds.length / 2)]!;
      const medianAway = [...matchWinnerData.awayOdds].sort((a, b) => a - b)[Math.floor(matchWinnerData.awayOdds.length / 2)]!;
      const medianDraw = [...matchWinnerData.drawOdds].sort((a, b) => a - b)[Math.floor(matchWinnerData.drawOdds.length / 2)]!;
      
      // Simple approach: if home < 1.50, consider it (using draw+away as "complement")
      if (medianHome >= MIN_PICK_ODDS && medianHome <= MAX_PICK_ODDS) {
        // Combine draw + away odds as complement (simplified)
        const complementOdds = matchWinnerData.drawOdds.concat(matchWinnerData.awayOdds);
        processSelection("Match Winner", "Home", matchWinnerData.homeOdds, complementOdds, `${home} to win`);
      }
      
      if (medianAway >= MIN_PICK_ODDS && medianAway <= MAX_PICK_ODDS) {
        const complementOdds = matchWinnerData.homeOdds.concat(matchWinnerData.drawOdds);
        processSelection("Match Winner", "Away", matchWinnerData.awayOdds, complementOdds, `${away} to win`);
      }
    }
    
    // Process Double Chance
    if (doubleChanceData.homeDrawOdds.length > 0 && doubleChanceData.drawAwayOdds.length > 0) {
      processSelection("Double Chance", "Home/Draw", doubleChanceData.homeDrawOdds, doubleChanceData.drawAwayOdds, `${home} or Draw`);
      processSelection("Double Chance", "Draw/Away", doubleChanceData.drawAwayOdds, doubleChanceData.homeDrawOdds, `${away} or Draw`);
    }
    
    // Process Clean Sheet (need "No" as complement - use BTTS "Yes" as proxy)
    if (cleanSheetData.homeOdds.length > 0 && bttsData.yesOdds.length > 0) {
      processSelection("Clean Sheet", "Home", cleanSheetData.homeOdds, bttsData.yesOdds, `${home} Clean Sheet`);
    }
    if (cleanSheetData.awayOdds.length > 0 && bttsData.yesOdds.length > 0) {
      processSelection("Clean Sheet", "Away", cleanSheetData.awayOdds, bttsData.yesOdds, `${away} Clean Sheet`);
    }
    
    // Process Team Score a Goal (use opposite team score as complement)
    if (teamScoreData.homeOdds.length > 0 && cleanSheetData.awayOdds.length > 0) {
      processSelection("Team Score", "Home", teamScoreData.homeOdds, cleanSheetData.awayOdds, `${home} to Score`);
    }
    if (teamScoreData.awayOdds.length > 0 && cleanSheetData.homeOdds.length > 0) {
      processSelection("Team Score", "Away", teamScoreData.awayOdds, cleanSheetData.homeOdds, `${away} to Score`);
    }
    
    // Process First Half Winner
    if (firstHalfWinnerData.homeOdds.length > 0 && firstHalfWinnerData.drawOdds.length > 0 && firstHalfWinnerData.awayOdds.length > 0) {
      const medianHome = [...firstHalfWinnerData.homeOdds].sort((a, b) => a - b)[Math.floor(firstHalfWinnerData.homeOdds.length / 2)]!;
      const medianAway = [...firstHalfWinnerData.awayOdds].sort((a, b) => a - b)[Math.floor(firstHalfWinnerData.awayOdds.length / 2)]!;
      
      if (medianHome >= MIN_PICK_ODDS && medianHome <= MAX_PICK_ODDS) {
        const complementOdds = firstHalfWinnerData.drawOdds.concat(firstHalfWinnerData.awayOdds);
        processSelection("First Half Winner", "Home", firstHalfWinnerData.homeOdds, complementOdds, `${home} 1H Win`);
      }
      
      if (medianAway >= MIN_PICK_ODDS && medianAway <= MAX_PICK_ODDS) {
        const complementOdds = firstHalfWinnerData.homeOdds.concat(firstHalfWinnerData.drawOdds);
        processSelection("First Half Winner", "Away", firstHalfWinnerData.awayOdds, complementOdds, `${away} 1H Win`);
      }
    }
    
    // Process Second Half Winner
    if (secondHalfWinnerData.homeOdds.length > 0 && secondHalfWinnerData.drawOdds.length > 0 && secondHalfWinnerData.awayOdds.length > 0) {
      const medianHome = [...secondHalfWinnerData.homeOdds].sort((a, b) => a - b)[Math.floor(secondHalfWinnerData.homeOdds.length / 2)]!;
      const medianAway = [...secondHalfWinnerData.awayOdds].sort((a, b) => a - b)[Math.floor(secondHalfWinnerData.awayOdds.length / 2)]!;
      
      if (medianHome >= MIN_PICK_ODDS && medianHome <= MAX_PICK_ODDS) {
        const complementOdds = secondHalfWinnerData.drawOdds.concat(secondHalfWinnerData.awayOdds);
        processSelection("Second Half Winner", "Home", secondHalfWinnerData.homeOdds, complementOdds, `${home} 2H Win`);
      }
      
      if (medianAway >= MIN_PICK_ODDS && medianAway <= MAX_PICK_ODDS) {
        const complementOdds = secondHalfWinnerData.homeOdds.concat(secondHalfWinnerData.drawOdds);
        processSelection("Second Half Winner", "Away", secondHalfWinnerData.awayOdds, complementOdds, `${away} 2H Win`);
      }
    }
    
    // Process Odd/Even
    if (oddEvenData.oddOdds.length > 0 && oddEvenData.evenOdds.length > 0) {
      processSelection("Odd/Even", "Odd", oddEvenData.oddOdds, oddEvenData.evenOdds, "Odd Goals");
      processSelection("Odd/Even", "Even", oddEvenData.evenOdds, oddEvenData.oddOdds, "Even Goals");
    }
    
    // Process To Win Either Half
    if (toWinEitherHalfData.homeOdds.length > 0 && toWinEitherHalfData.awayOdds.length > 0) {
      processSelection("To Win Either Half", "Home", toWinEitherHalfData.homeOdds, toWinEitherHalfData.awayOdds, `${home} Win Either Half`);
      processSelection("To Win Either Half", "Away", toWinEitherHalfData.awayOdds, toWinEitherHalfData.homeOdds, `${away} Win Either Half`);
    }
    
    // Process Team To Score First
    if (teamScoreFirstData.homeOdds.length > 0 && teamScoreFirstData.awayOdds.length > 0) {
      processSelection("Team To Score First", "Home", teamScoreFirstData.homeOdds, teamScoreFirstData.awayOdds, `${home} Score First`);
      processSelection("Team To Score First", "Away", teamScoreFirstData.awayOdds, teamScoreFirstData.homeOdds, `${away} Score First`);
    }
    
    // Process Win To Nil (use opponent scoring as complement)
    if (winToNilData.homeOdds.length > 0 && teamScoreData.awayOdds.length > 0) {
      processSelection("Win To Nil", "Home", winToNilData.homeOdds, teamScoreData.awayOdds, `${home} Win to Nil`);
    }
    if (winToNilData.awayOdds.length > 0 && teamScoreData.homeOdds.length > 0) {
      processSelection("Win To Nil", "Away", winToNilData.awayOdds, teamScoreData.homeOdds, `${away} Win to Nil`);
    }
  }
  
  console.log(`[COMBO_PICK] ✅ Found ${candidates.length} validated picks across all markets (${minConfidence}%+ confidence, ${minBookmakers}+ bookies)`);
  
  return candidates;
}

/** 
 * Fetch today's combo picks with market-consensus strategy
 * Includes fallback for confidence and bookmaker thresholds
 */
export async function fetchTodaysComboPickGames(
  apiKey: string, 
  date: string,
  minConfidence: number = DEFAULT_MIN_CONFIDENCE_FOOTBALL,
  minBookmakers: number = DEFAULT_MIN_BOOKMAKERS,
): Promise<ComboPickCandidate[]> {
  // Fetch all markets with specified thresholds
  const picks = await fetchFootballMarkets(apiKey, date, minConfidence, minBookmakers);
  
  console.log(`[COMBO_PICK] Total candidates: ${picks.length} picks across all markets`);
  
  return picks;
}

/** 
 * Build combo targeting 1.40 - 1.80 total odds (good profit with safety)
 * Strategy: Add highest confidence picks until we hit the target range
 */
export function buildComboPick(candidates: ComboPickCandidate[]): ComboPickCandidate[] {
  if (candidates.length === 0) {
    console.log(`[COMBO_PICK] ❌ No candidates available`);
    return [];
  }
  
  // Cut legs are never used (see combo-pick-rules.ts); there's no going back to them
  const footballPicks = candidates.filter(c => c.sportType === "football" && !isCutLeg(c));
  
  console.log(`[COMBO_PICK] Building from ${footballPicks.length} candidates (${candidates.length - footballPicks.length} cut)`);
  
  // Favoured legs first (Under 3.5 up to 1.30, home team to win at 1.10–1.35), then by confidence
  const sorted = [...footballPicks].sort(
    (a, b) => Number(isFavouredLeg(b)) - Number(isFavouredLeg(a)) || b.confidence - a.confidence,
  );
  
  let bestCombo: ComboPickCandidate[] = [];
  let bestTotalOdds = 0;
  
  console.log(`[COMBO_PICK] Strategy: Building combo with target ${TARGET_ODDS_MIN}-${TARGET_ODDS_MAX}...`);
  console.log(`[COMBO_PICK] Available picks with odds: ${sorted.slice(0, 10).map(p => p.odds.toFixed(2)).join(", ")}${sorted.length > 10 ? '...' : ''}`);
  
  // Check for single-pick acceptance (odds 1.35-1.50)
  if (sorted.length > 0) {
    const best = sorted[0];
    if (best && best.odds >= 1.35 && best.odds <= 1.50) {
      console.log(`[COMBO_PICK] 🎯 Single pick acceptance: ${best.selection} @ ${best.odds.toFixed(2)} (${best.confidence}%)`);
      console.log(`[COMBO_PICK]    ${best.home} vs ${best.away} | ${best.league}`);
      console.log(`[COMBO_PICK] ✅ Accepting as single-pick slate`);
      return [best];
    }
  }
  
  // Build combo by adding picks one by one
  const combo: ComboPickCandidate[] = [];
  const usedFixtures = new Set<number>();
  let product = 1.0;
  
  for (let i = 0; i < sorted.length && combo.length < 10; i++) {
    const pick = sorted[i];
    if (!pick) continue;
    
    if (usedFixtures.has(pick.fixtureId)) {
      console.log(`[COMBO_PICK] ⏭️ Skipping duplicate fixture: ${pick.home} vs ${pick.away}`);
      continue;
    }
    
    const nextTotal = product * pick.odds;
    
    // If adding this would exceed max, check if we're already in range
    if (nextTotal > TARGET_ODDS_MAX) {
      console.log(`[COMBO_PICK] ⚠️ Would exceed ${TARGET_ODDS_MAX} with ${nextTotal.toFixed(2)}`);
      
      if (product >= TARGET_ODDS_MIN && product <= TARGET_ODDS_MAX) {
        bestCombo = [...combo];
        bestTotalOdds = product;
        console.log(`[COMBO_PICK] ✅ Stopping at ${product.toFixed(2)}`);
      }
      break;
    }
    
    // Add this pick
    combo.push(pick);
    usedFixtures.add(pick.fixtureId);
    product = nextTotal;
    
    console.log(`[COMBO_PICK] ➕ Pick ${combo.length}: ${pick.selection} (${pick.home} vs ${pick.away}) @ ${pick.odds.toFixed(2)} → Total: ${product.toFixed(2)}`);
    
    // Check if we're in the target range
    if (product >= TARGET_ODDS_MIN && product <= TARGET_ODDS_MAX) {
      bestCombo = [...combo];
      bestTotalOdds = product;
      console.log(`[COMBO_PICK] 🎯 In range! ${product.toFixed(2)} with ${combo.length} picks`);
      
      // If close to middle of range (1.60), stop
      if (product >= 1.55 && product <= 1.65) {
        console.log(`[COMBO_PICK] ✅ Perfect! Stopping at ${product.toFixed(2)}`);
        break;
      }
    }
  }
  
  if (bestCombo.length > 0 && bestTotalOdds >= TARGET_ODDS_MIN && bestTotalOdds <= TARGET_ODDS_MAX) {
    const avgConfidence = bestCombo.reduce((sum, c) => sum + c.confidence, 0) / bestCombo.length;
    const minConfidence = Math.min(...bestCombo.map(c => c.confidence));
    
    console.log(`[COMBO_PICK] ✅ Built optimal combo: ${bestCombo.length} picks`);
    console.log(`[COMBO_PICK]    Total odds: ${bestTotalOdds.toFixed(2)} (TARGET: ${TARGET_ODDS_MIN}-${TARGET_ODDS_MAX})`);
    console.log(`[COMBO_PICK]    Avg confidence: ${avgConfidence.toFixed(1)}%`);
    console.log(`[COMBO_PICK]    Min confidence: ${minConfidence}%`);
    
    // Log each pick
    bestCombo.forEach((pick, idx) => {
      console.log(`[COMBO_PICK]    ${idx + 1}. ⚽ ${pick.selection} - ${pick.home} vs ${pick.away} @ ${pick.odds.toFixed(2)} (${pick.confidence}%)`);
      console.log(`[COMBO_PICK]       ${pick.league} | ${pick.bookmakerCount} bookies`);
    });
    
    return bestCombo;
  }
  
  if (combo.length > 0) {
    const finalOdds = combo.reduce((acc, c) => acc * c.odds, 1);
    const avgConfidence = combo.reduce((sum, c) => sum + c.confidence, 0) / combo.length;
    const minConfidence = Math.min(...combo.map(c => c.confidence));
    
    console.log(`[COMBO_PICK] ⚠️ No combo in optimal range, accepting best available combo`);
    console.log(`[COMBO_PICK] ✅ Built fallback combo: ${combo.length} picks`);
    console.log(`[COMBO_PICK]    Total odds: ${finalOdds.toFixed(2)} (TARGET was: ${TARGET_ODDS_MIN}-${TARGET_ODDS_MAX})`);
    console.log(`[COMBO_PICK]    Avg confidence: ${avgConfidence.toFixed(1)}%`);
    console.log(`[COMBO_PICK]    Min confidence: ${minConfidence}%`);
    
    combo.forEach((pick, idx) => {
      console.log(`[COMBO_PICK]    ${idx + 1}. ⚽ ${pick.selection} - ${pick.home} vs ${pick.away} @ ${pick.odds.toFixed(2)} (${pick.confidence}%)`);
      console.log(`[COMBO_PICK]       ${pick.league} | ${pick.bookmakerCount} bookies`);
    });
    
    return combo;
  }
  
  if (sorted.length > 0) {
    const lastResort = sorted[0];
    console.log(`[COMBO_PICK] ⚠️ No valid combo found, using single highest-confidence pick as last resort`);
    console.log(`[COMBO_PICK] ✅ Single pick: ${lastResort.selection} @ ${lastResort.odds.toFixed(2)} (${lastResort.confidence}%)`);
    console.log(`[COMBO_PICK]    ${lastResort.home} vs ${lastResort.away} | ${lastResort.league}`);
    return [lastResort];
  }
  
  console.log(`[COMBO_PICK] ❌ No candidates available at all`);
  return [];
}
