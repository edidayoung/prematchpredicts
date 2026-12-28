/**
 * Support Pick System - Single High-Confidence Football Pick
 * 
 * Strategy:
 * 1. Fetch odds from multiple football markets using margin-removal
 * 2. Calculate fair probability (remove bookmaker margin)
 * 3. Find picks with 1.30-1.50 odds
 * 4. Select SINGLE game with highest odds among qualified candidates,
 *    never a winner-type bet (see BLOCKED_MARKETS)
 * 
 * Based on Combo Picks logic (which is on a 5-game winning streak)
 */

const MIN_PICK_ODDS = 1.30;
const MAX_PICK_ODDS = 1.50;
const DEFAULT_MIN_CONFIDENCE = 70;

const DEFAULT_MIN_BOOKMAKERS = 5;

// Bet types the Support Pick never chooses. Match Winner picks won 11 of 24 when they needed about
// 68%, and the half-winner bets are the same kind of risk. They are still fetched (so they can be
// saved and studied later); they just can't be the pick.
export const BLOCKED_MARKETS = new Set(["Match Winner", "First Half Winner", "Second Half Winner", "To Win Either Half"]);

// Top leagues to prioritize
const TOP_LEAGUES = [
  "Premier League", "La Liga", "Serie A", "Bundesliga", "Ligue 1",
  "Championship", "Eredivisie", "Liga Portugal", "Belgian Pro League",
  "Major League Soccer", "Scottish Premiership", "UEFA Champions League",
  "UEFA Europa League"
];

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

export type SupportPickCandidate = {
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
  bookmaker: string;
  confidence: number;
  reasoning: string;
  bookmakerCount: number;
  impliedProbability: number;
  edge: number;
};

/**
 * Remove bookmaker margin and calculate fair probability
 */
function removeBookmakerMargin(odds: number[]): number[] {
  if (odds.length === 0) return [];
  
  const rawProbs = odds.map(o => 1 / o);
  const totalProb = rawProbs.reduce((sum, p) => sum + p, 0);
  
  if (Math.abs(totalProb - 1) < 0.001) return rawProbs;
  
  const fairProbs = rawProbs.map(p => p / totalProb);
  
  return fairProbs;
}

/**
 * Calculate confidence based on fair probability from market consensus
 */
function calculateMarketConfidence(
  selectionOdds: number,
  complementOdds: number,
  bookmakerCount: number,
  isTopLeague: boolean,
): { confidence: number; fairProbability: number; impliedProb: number } {
  const [fairSelectionProb, fairComplementProb] = removeBookmakerMargin([selectionOdds, complementOdds]);
  
  let confidence = (fairSelectionProb || 0) * 100;
  
  if (bookmakerCount > 3) {
    const consensusBonus = Math.min(5, (bookmakerCount - 3) * 1);
    confidence += consensusBonus;
  }
  
  if (isTopLeague) {
    confidence += 2;
  }
  
  confidence = Math.min(100, confidence);
  
  const impliedProb = (1 / selectionOdds) * 100;
  
  return {
    confidence: Math.round(confidence),
    fairProbability: fairSelectionProb || 0,
    impliedProb,
  };
}

/**
 * Calculate expected value (EV) for a selection
 */
function calculateExpectedValue(fairProbability: number, bestOdds: number): number {
  return (fairProbability * bestOdds) - 1;
}

/**
 * Check price consistency across bookmakers
 */
function isPriceConsistent(odds: number[]): boolean {
  if (odds.length < 3) return false;
  
  const mean = odds.reduce((sum, o) => sum + o, 0) / odds.length;
  const variance = odds.reduce((sum, o) => sum + Math.pow(o - mean, 2), 0) / odds.length;
  const stdDev = Math.sqrt(variance);
  
  const cv = stdDev / mean;
  
  return cv <= 0.10;
}

/**
 * Fetch football odds from multiple markets using margin-removal strategy
 * Same logic as Combo Picks (winning system)
 */
async function fetchFootballAllMarkets(
  apiKey: string,
  date: string,
  minConfidence: number,
  minBookmakers: number,
): Promise<SupportPickCandidate[]> {
  console.log(`[SUPPORT_PICK] 🎯 Fetching football odds for ${date} (min confidence: ${minConfidence}%, min bookmakers: ${minBookmakers})...`);
  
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
      league: `${f.league.country} — ${f.league.name}`,
      leagueId: f.league.id,
      kickoff: f.fixture.date,
      status: f.fixture.status.short,
    });
  }
  
  console.log(`[SUPPORT_PICK] Fetched ${fixtures.size} football fixtures`);
  
  // 2. Get odds (up to 7 pages)
  const allOddsData: Array<{
    fixture: { id: number };
    bookmakers?: Array<{
      name: string;
      bets?: Array<{ 
        name: string; 
        values?: Array<{ value: string; odd: string }> 
      }>;
    }>;
  }> = [];
  
  const maxPages = 7;
  let currentPage = 1;
  
  while (currentPage <= maxPages) {
    console.log(`[SUPPORT_PICK] Fetching odds page ${currentPage}...`);
    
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
            name: string; 
            values?: Array<{ value: string; odd: string }> 
          }>;
        }>;
      }>;
      paging?: { current: number; total: number };
    };
    
    if (oddsJson.response && oddsJson.response.length > 0) {
      allOddsData.push(...oddsJson.response);
      console.log(`[SUPPORT_PICK] Page ${currentPage}: Got ${oddsJson.response.length} games (total: ${allOddsData.length})`);
    }
    
    if (!oddsJson.paging || currentPage >= oddsJson.paging.total) {
      console.log(`[SUPPORT_PICK] Reached last page (${currentPage})`);
      break;
    }
    
    currentPage++;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  
  console.log(`[SUPPORT_PICK] Processing ${allOddsData.length} football games...`);
  
  const candidates: SupportPickCandidate[] = [];
  
  for (const item of allOddsData) {
    const fixtureInfo = fixtures.get(item.fixture.id);
    if (!fixtureInfo) continue;
    
    const { home, away, homeLogo, awayLogo, league, leagueId, kickoff, status } = fixtureInfo;

    if (isFixtureVoided(status)) {
      console.log(`[SUPPORT_PICK] ⛔ VOIDED: Skipping ${home} vs ${away} - Status: ${status}`);
      continue;
    }
    
    // Skip games starting within 1 hour
    const now = new Date();
    const kickoffTime = new Date(kickoff);
    const minBuffer = 60 * 60 * 1000;
    
    if (kickoffTime.getTime() - now.getTime() < minBuffer) {
      continue;
    }
    
    if (!item.bookmakers || item.bookmakers.length < 3) continue;
    
    const isTopLeague = TOP_LEAGUES.some(tl => league.includes(tl));
    
    // Collect data for ALL supported markets (same as Combo Picks)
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
      // 1. Goals Over/Under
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
      if (selectionOdds.length === 0 || complementOdds.length === 0) return;
      
      const bookmakerCount = Math.min(selectionOdds.length, complementOdds.length);
      if (bookmakerCount < minBookmakers) return;
      
      const sortedSelection = [...selectionOdds].sort((a, b) => a - b);
      const sortedComplement = [...complementOdds].sort((a, b) => a - b);
      
      const medianSelection = sortedSelection[Math.floor(sortedSelection.length / 2)]!;
      const medianComplement = sortedComplement[Math.floor(sortedComplement.length / 2)]!;
      
      // Check odds range (1.30 - 1.50 for Support Pick)
      if (medianSelection < MIN_PICK_ODDS || medianSelection > MAX_PICK_ODDS) return;
      
      if (!isPriceConsistent(selectionOdds)) return;
      
      const { confidence, fairProbability, impliedProb } = calculateMarketConfidence(
        medianSelection,
        medianComplement,
        bookmakerCount,
        isTopLeague,
      );
      
      if (confidence < minConfidence) return;
      
      const bestOdds = Math.max(...selectionOdds);
      const ev = calculateExpectedValue(fairProbability, bestOdds);
      const edgePercent = ev * 100;
      
      console.log(`[SUPPORT_PICK] ✅ ${home} vs ${away} - ${displayName} @ ${medianSelection.toFixed(2)} | ${confidence}% | ${bookmakerCount} bookies | EV: ${edgePercent.toFixed(1)}%`);
      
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
        bookmaker: "Median",
        confidence,
        reasoning: `${confidence}% fair probability | ${bookmakerCount} bookmakers | ${edgePercent.toFixed(1)}% EV`,
        bookmakerCount,
        impliedProbability: impliedProb,
        edge: edgePercent,
      });
    };
    
    // Process all markets (same as Combo Picks)
    for (const [line, data] of overUnderLines) {
      if (["1.5", "2.5", "3.5"].includes(line)) {
        processSelection("Goals Over/Under", `Over ${line}`, data.overOdds, data.underOdds, `Over ${line}`);
        processSelection("Goals Over/Under", `Under ${line}`, data.underOdds, data.overOdds, `Under ${line}`);
      }
    }
    
    if (bttsData.yesOdds.length > 0 && bttsData.noOdds.length > 0) {
      processSelection("Both Teams Score", "Yes", bttsData.yesOdds, bttsData.noOdds, "BTTS Yes");
      processSelection("Both Teams Score", "No", bttsData.noOdds, bttsData.yesOdds, "BTTS No");
    }
    
    if (matchWinnerData.homeOdds.length > 0 && matchWinnerData.drawOdds.length > 0 && matchWinnerData.awayOdds.length > 0) {
      const medianHome = [...matchWinnerData.homeOdds].sort((a, b) => a - b)[Math.floor(matchWinnerData.homeOdds.length / 2)]!;
      const medianAway = [...matchWinnerData.awayOdds].sort((a, b) => a - b)[Math.floor(matchWinnerData.awayOdds.length / 2)]!;
      
      if (medianHome >= MIN_PICK_ODDS && medianHome <= MAX_PICK_ODDS) {
        const complementOdds = matchWinnerData.drawOdds.concat(matchWinnerData.awayOdds);
        processSelection("Match Winner", "Home", matchWinnerData.homeOdds, complementOdds, `${home} to win`);
      }
      
      if (medianAway >= MIN_PICK_ODDS && medianAway <= MAX_PICK_ODDS) {
        const complementOdds = matchWinnerData.homeOdds.concat(matchWinnerData.drawOdds);
        processSelection("Match Winner", "Away", matchWinnerData.awayOdds, complementOdds, `${away} to win`);
      }
    }
    
    if (doubleChanceData.homeDrawOdds.length > 0 && doubleChanceData.drawAwayOdds.length > 0) {
      processSelection("Double Chance", "Home/Draw", doubleChanceData.homeDrawOdds, doubleChanceData.drawAwayOdds, `${home} or Draw`);
      processSelection("Double Chance", "Draw/Away", doubleChanceData.drawAwayOdds, doubleChanceData.homeDrawOdds, `${away} or Draw`);
    }
    
    if (cleanSheetData.homeOdds.length > 0 && bttsData.yesOdds.length > 0) {
      processSelection("Clean Sheet", "Home", cleanSheetData.homeOdds, bttsData.yesOdds, `${home} Clean Sheet`);
    }
    if (cleanSheetData.awayOdds.length > 0 && bttsData.yesOdds.length > 0) {
      processSelection("Clean Sheet", "Away", cleanSheetData.awayOdds, bttsData.yesOdds, `${away} Clean Sheet`);
    }
    
    if (teamScoreData.homeOdds.length > 0 && cleanSheetData.awayOdds.length > 0) {
      processSelection("Team Score", "Home", teamScoreData.homeOdds, cleanSheetData.awayOdds, `${home} to Score`);
    }
    if (teamScoreData.awayOdds.length > 0 && cleanSheetData.homeOdds.length > 0) {
      processSelection("Team Score", "Away", teamScoreData.awayOdds, cleanSheetData.homeOdds, `${away} to Score`);
    }
    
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
    
    if (oddEvenData.oddOdds.length > 0 && oddEvenData.evenOdds.length > 0) {
      processSelection("Odd/Even", "Odd", oddEvenData.oddOdds, oddEvenData.evenOdds, "Odd Goals");
      processSelection("Odd/Even", "Even", oddEvenData.evenOdds, oddEvenData.oddOdds, "Even Goals");
    }
    
    if (toWinEitherHalfData.homeOdds.length > 0 && toWinEitherHalfData.awayOdds.length > 0) {
      processSelection("To Win Either Half", "Home", toWinEitherHalfData.homeOdds, toWinEitherHalfData.awayOdds, `${home} Win Either Half`);
      processSelection("To Win Either Half", "Away", toWinEitherHalfData.awayOdds, toWinEitherHalfData.homeOdds, `${away} Win Either Half`);
    }
    
    if (teamScoreFirstData.homeOdds.length > 0 && teamScoreFirstData.awayOdds.length > 0) {
      processSelection("Team To Score First", "Home", teamScoreFirstData.homeOdds, teamScoreFirstData.awayOdds, `${home} Score First`);
      processSelection("Team To Score First", "Away", teamScoreFirstData.awayOdds, teamScoreFirstData.homeOdds, `${away} Score First`);
    }
    
    if (winToNilData.homeOdds.length > 0 && teamScoreData.awayOdds.length > 0) {
      processSelection("Win To Nil", "Home", winToNilData.homeOdds, teamScoreData.awayOdds, `${home} Win to Nil`);
    }
    if (winToNilData.awayOdds.length > 0 && teamScoreData.homeOdds.length > 0) {
      processSelection("Win To Nil", "Away", winToNilData.awayOdds, teamScoreData.homeOdds, `${away} Win to Nil`);
    }
  }
  
  console.log(`[SUPPORT_PICK] ✅ Found ${candidates.length} candidates across all markets`);
  
  return candidates;
}

/**
 * Main function: Fetch football odds with fallback thresholds
 */
export async function fetchTodaysSupportPickOdds(
  apiKey: string, 
  date: string, 
  minConfidence: number = DEFAULT_MIN_CONFIDENCE,
  minBookmakers: number = DEFAULT_MIN_BOOKMAKERS,
): Promise<SupportPickCandidate[]> {
  console.log(`[SUPPORT_PICK] 🎯 Starting Support Pick generation for ${date} (min confidence: ${minConfidence}%, min bookmakers: ${minBookmakers})...`);
  
  const candidates = await fetchFootballAllMarkets(apiKey, date, minConfidence, minBookmakers);
  
  if (candidates.length === 0) {
    console.log(`[SUPPORT_PICK] ❌ No candidates found`);
  }
  
  return candidates;
}

/**
 * Select SINGLE game with highest odds (Support Pick strategy)
 * Fallback: If no candidates at 70%, try 65%, 60%, 55%, 50%, 45%
 */
export function buildTwoOddsCombo(candidates: SupportPickCandidate[]): SupportPickCandidate[] {
  const allowed = candidates.filter((c) => !BLOCKED_MARKETS.has(c.market));
  if (allowed.length === 0) {
    const blocked = candidates.length - allowed.length;
    console.log(`[SUPPORT_PICK] ❌ No candidates available${blocked ? ` (${blocked} skipped: winner-type bets)` : ""}`);
    return [];
  }

  console.log(`[SUPPORT_PICK] 🎯 Selecting single highest-odds pick from ${allowed.length} candidates (${candidates.length - allowed.length} winner-type bets skipped)...`);

  // Sort by odds (highest first)
  const sorted = [...allowed].sort((a, b) => b.odds - a.odds);
  
  const best = sorted[0]!;
  
  console.log(`[SUPPORT_PICK] ✅ Selected single pick:`);
  console.log(`[SUPPORT_PICK]    ${best.home} vs ${best.away}`);
  console.log(`[SUPPORT_PICK]    ${best.selection} @ ${best.odds.toFixed(2)}`);
  console.log(`[SUPPORT_PICK]    Confidence: ${best.confidence}%`);
  console.log(`[SUPPORT_PICK]    League: ${best.league}`);
  console.log(`[SUPPORT_PICK]    Bookmakers: ${best.bookmakerCount}`);
  console.log(`[SUPPORT_PICK]    Edge: ${best.edge.toFixed(1)}%`);
  
  return [best];
}
