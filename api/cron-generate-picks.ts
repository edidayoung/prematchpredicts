/**
 * Automated Daily Pick Generation Endpoint
 * 
 * Called by GitHub Actions daily at 12:01 AM WAT to generate:
 * 1. 2-Odds Daily Pick (main system)
 * 2. Expert Pick (10-odds accumulator)
 * 
 * Secured with CRON_SECRET environment variable.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Only allow POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Verify secret key
  const cronSecret = process.env.CRON_SECRET;
  const providedSecret = req.headers['x-cron-secret'];

  if (!cronSecret) {
    console.error('[CRON] CRON_SECRET not configured in environment');
    return res.status(500).json({ error: 'Server configuration error' });
  }

  if (providedSecret !== cronSecret) {
    console.error('[CRON] Invalid secret provided');
    return res.status(401).json({ error: 'Unauthorized' });
  }

  console.log('[CRON] ✅ Authenticated. Starting daily pick generation...');

  const results = {
    timestamp: new Date().toISOString(),
    timezone: 'WAT (UTC+1)',
    twoOdds: { status: 'pending' as 'pending' | 'success' | 'failed' | 'no_games', error: null as string | null },
    expertPick: { status: 'pending' as 'pending' | 'success' | 'failed' | 'no_games', error: null as string | null },
    acc: { status: 'pending' as 'pending' | 'success' | 'failed' | 'no_games', error: null as string | null },
  };

  // Generate 2-Odds Daily Pick
  console.log('[CRON] Generating 2-Odds pick...');
  try {
    const { getBoard } = await import('../src/lib/picks.functions');
    const result = await getBoard();
    
    if (result.today) {
      results.twoOdds.status = 'success';
      console.log(`[CRON] ✅ 2-Odds pick generated: ${result.today.sport_title} - ${result.today.home_team} vs ${result.today.away_team}`);
    } else if (result.message) {
      results.twoOdds.status = 'no_games';
      results.twoOdds.error = result.message;
      console.log(`[CRON] ⚠️ 2-Odds: ${result.message}`);
    } else {
      results.twoOdds.status = 'no_games';
      console.log('[CRON] ⚠️ 2-Odds: No qualifying games found');
    }
  } catch (error) {
    results.twoOdds.status = 'failed';
    results.twoOdds.error = error instanceof Error ? error.message : 'Unknown error';
    console.error('[CRON] ❌ 2-Odds generation failed:', error);
  }

  // Generate Expert Pick (10-Odds)
  console.log('[CRON] Generating Expert pick...');
  try {
    const { getTodayTenOdds } = await import('../src/lib/ten-odds.functions');
    const result = await getTodayTenOdds();
    
    if (result.status === 'ok') {
      results.expertPick.status = 'success';
      console.log(`[CRON] ✅ Expert pick generated: ${result.picks.length} games, ${result.slate?.total_odds}x odds`);
    } else if (result.status === 'no_games') {
      results.expertPick.status = 'no_games';
      results.expertPick.error = 'No qualifying games for Expert pick today';
      console.log('[CRON] ⚠️ Expert pick: No qualifying games found');
    } else {
      results.expertPick.status = 'no_games';
      results.expertPick.error = result.status;
      console.log(`[CRON] ⚠️ Expert pick: ${result.status}`);
    }
  } catch (error) {
    results.expertPick.status = 'failed';
    results.expertPick.error = error instanceof Error ? error.message : 'Unknown error';
    console.error('[CRON] ❌ Expert pick generation failed:', error);
  }

  // Generate ACC (2-Odds Accumulator)
  console.log('[CRON] Generating ACC...');
  try {
    const { getTodayAcc } = await import('../src/lib/acc.functions');
    const result = await getTodayAcc();
    
    if (result.status === 'ok') {
      results.acc.status = 'success';
      console.log(`[CRON] ✅ ACC generated: ${result.picks.length} games, ${result.slate?.total_odds}x odds`);
    } else if (result.status === 'no_games') {
      results.acc.status = 'no_games';
      results.acc.error = 'No qualifying games for ACC today';
      console.log('[CRON] ⚠️ ACC: No qualifying games found');
    } else {
      results.acc.status = 'no_games';
      results.acc.error = result.status;
      console.log(`[CRON] ⚠️ ACC: ${result.status}`);
    }
  } catch (error) {
    results.acc.status = 'failed';
    results.acc.error = error instanceof Error ? error.message : 'Unknown error';
    console.error('[CRON] ❌ ACC generation failed:', error);
  }

  // Summary
  const successCount = [results.twoOdds, results.expertPick, results.acc].filter(r => r.status === 'success').length;
  const failedCount = [results.twoOdds, results.expertPick, results.acc].filter(r => r.status === 'failed').length;

  console.log('[CRON] ==========================================');
  console.log(`[CRON] Summary: ${successCount} succeeded, ${failedCount} failed`);
  console.log('[CRON] ==========================================');

  // Return 200 even if some failed (so GitHub Actions doesn't retry unnecessarily)
  return res.status(200).json({
    success: failedCount === 0,
    summary: {
      total: 3,
      succeeded: successCount,
      failed: failedCount,
    },
    details: results,
  });
}
