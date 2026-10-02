/**
 * 10-Odds System - API-Football Integration
 * 
 * Strategy:
 * 1. Use same pre-filtering and confidence scoring as ACC
 * 2. Build combo targeting 10+ total odds
 * 3. Respect minimum confidence threshold (70%)
 * 4. If can't reach 10 odds, return whatever quality games found
 */

const MIN_CONFIDENCE = 70; // Same as ACC - only quality picks
const TARGET_TOTAL = 10.0;
const MIN_TOTAL = 8.0; // Minimum acceptable if can't reach 10

// Reuse ACC types and functions
import type { AccCandidateBet } from "./acc.server";
import { fetchTodaysAccOdds } from "./acc.server";

/** 
 * Fetch today's games (reuse ACC logic)
 */
export async function fetchTodaysTenOddsGames(apiKey: string, date: string): Promise<AccCandidateBet[]> {
  console.log(`[TEN_ODDS] 🎯 Fetching games for ${date}...`);
  
  // Reuse ACC's smart filtering and confidence scoring
  const candidates = await fetchTodaysAccOdds(apiKey, date);
  
  console.log(`[TEN_ODDS] ✅ Found ${candidates.length} quality candidates (${MIN_CONFIDENCE}%+ confidence)`);
  
  return candidates;
}

/** 
 * Build combo targeting 10+ total odds
 * Strategy: Start with highest confidence picks, keep adding until we hit/exceed 10 odds
 * If can't reach 10, return the best combo we can build
 */
export function buildTenOddsCombo(candidates: AccCandidateBet[]): AccCandidateBet[] {
  if (candidates.length === 0) {
    console.log(`[TEN_ODDS COMBO] ❌ No candidates available`);
    return [];
  }
  
  // Sort by confidence (highest first)
  const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence);
  
  console.log(`[TEN_ODDS COMBO] Building from ${sorted.length} candidates (confidence: ${sorted[0]?.confidence}-${sorted[sorted.length-1]?.confidence})`);
  
  let bestCombo: AccCandidateBet[] = [];
  let bestTotalOdds = 0;
  let bestAvgConfidence = 0;

  // Try building combos starting from each high-confidence pick
  for (let startIdx = 0; startIdx < Math.min(sorted.length, 10); startIdx++) {
    const first = sorted[startIdx];
    if (!first) continue;
    
    const combo: AccCandidateBet[] = [first];
    let product = first.odds;
    
    // Keep adding picks until we hit/exceed 10 odds
    for (let j = startIdx + 1; j < sorted.length && combo.length < 20; j++) {
      const leg = sorted[j];
      if (!leg) continue;
      
      const next = product * leg.odds;
      
      combo.push(leg);
      product = next;
      
      const avgConfidence = combo.reduce((sum, c) => sum + c.confidence, 0) / combo.length;
      
      // Update best combo if:
      // 1. We hit 10+ odds (best case)
      // 2. OR this is better than our current best
      if (product >= TARGET_TOTAL) {
        // Hit target! Prefer higher confidence if multiple combos reach 10+
        if (product >= bestTotalOdds && avgConfidence >= bestAvgConfidence) {
          bestCombo = [...combo];
          bestTotalOdds = product;
          bestAvgConfidence = avgConfidence;
        }
        break; // Stop adding to this combo
      } else if (product > bestTotalOdds) {
        // Didn't hit 10 yet, but better than current best
        bestCombo = [...combo];
        bestTotalOdds = product;
        bestAvgConfidence = avgConfidence;
      }
    }
    
    // If we found a combo that hit 10+ with very high confidence, stop searching
    if (bestTotalOdds >= TARGET_TOTAL && bestAvgConfidence >= 80) {
      break;
    }
  }

  if (bestCombo.length > 0) {
    const avgConfidence = bestCombo.reduce((sum, c) => sum + c.confidence, 0) / bestCombo.length;
    const minConfidence = Math.min(...bestCombo.map(c => c.confidence));
    
    console.log(`[TEN_ODDS COMBO] ✅ Built combo: ${bestCombo.length} picks`);
    console.log(`[TEN_ODDS COMBO]    Total odds: ${bestTotalOdds.toFixed(2)}${bestTotalOdds >= TARGET_TOTAL ? " (TARGET HIT! 🎯)" : " (best available)"}`);
    console.log(`[TEN_ODDS COMBO]    Avg confidence: ${avgConfidence.toFixed(1)}%`);
    console.log(`[TEN_ODDS COMBO]    Min confidence: ${minConfidence}%`);
    console.log(`[TEN_ODDS COMBO]    Picks: ${bestCombo.map(r => `${r.confidence}%`).join(", ")}`);
  } else {
    console.log(`[TEN_ODDS COMBO] ❌ Could not build any valid combo`);
  }
  
  return bestCombo;
}
