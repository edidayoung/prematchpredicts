/**
 * Quick script to check available betting markets from API-Football
 */

const API_KEY = 'ba10871ef083f424af8d3b9628a51d65';
const DATE = '2026-10-22';

async function checkMarkets() {
  const url = `https://v3.football.api-sports.io/odds?date=${DATE}&timezone=Africa/Lagos`;
  
  console.log('Fetching odds data...\n');
  
  const response = await fetch(url, {
    headers: {
      'x-apisports-key': API_KEY
    }
  });
  
  const data = await response.json();
  
  if (!data.response || data.response.length === 0) {
    console.log('No data found for this date');
    return;
  }
  
  // Collect all unique market names
  const markets = new Set();
  
  for (const game of data.response) {
    if (!game.bookmakers) continue;
    
    for (const bookmaker of game.bookmakers) {
      if (!bookmaker.bets) continue;
      
      for (const bet of bookmaker.bets) {
        markets.add(bet.name);
      }
    }
  }
  
  console.log(`Found ${data.response.length} games with odds data\n`);
  console.log('Available Markets:\n');
  
  const sortedMarkets = Array.from(markets).sort();
  sortedMarkets.forEach((market, idx) => {
    console.log(`${idx + 1}. ${market}`);
  });
  
  // Show example of first game's markets
  console.log('\n\n=== Example Game Markets ===\n');
  const firstGame = data.response[0];
  console.log(`Game: ${firstGame.league.name}`);
  console.log(`${firstGame.league.country}\n`);
  
  if (firstGame.bookmakers && firstGame.bookmakers.length > 0) {
    const firstBookmaker = firstGame.bookmakers[0];
    console.log(`Bookmaker: ${firstBookmaker.name}\n`);
    
    if (firstBookmaker.bets) {
      firstBookmaker.bets.forEach(bet => {
        console.log(`📊 ${bet.name}:`);
        if (bet.values && bet.values.length > 0) {
          bet.values.forEach(v => {
            console.log(`   ${v.value}: ${v.odd}`);
          });
        }
        console.log('');
      });
    }
  }
}

checkMarkets().catch(console.error);
