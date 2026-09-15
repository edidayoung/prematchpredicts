import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { findDoubleChanceAccumulator, type DoubleChanceCandidate } from "./handicaps.server";

const STAKE = 1000;

/**
 * Get today's handicap accumulator board
 */
export const getHandicapBoard = createServerFn({ method: "GET" }).handler(
  async () => {
    const today = new Date().toISOString().split("T")[0];

    // Check if accumulator already exists for today
    const { data: existing } = await supabaseAdmin
      .from("handicap_accumulators")
      .select(
        `
        *,
        handicap_picks (*)
      `
      )
      .eq("pick_date", today)
      .single();

    if (existing) {
      console.log("[HANDICAP_BOARD] Found existing accumulator for today");
      return {
        accumulator: existing,
        picks: existing.handicap_picks,
      };
    }

    // Generate new accumulator
    console.log("[HANDICAP_BOARD] Generating new accumulator...");
    const result = await findDoubleChanceAccumulator();

    if (!result) {
      console.log("[HANDICAP_BOARD] No accumulator available today");
      return null;
    }

    // Save accumulator to database
    const { data: accumulator, error: accError } = await supabaseAdmin
      .from("handicap_accumulators")
      .insert({
        pick_date: today,
        combined_odds: result.combinedOdds,
        stake: STAKE,
        status: "pending",
      })
      .select()
      .single();

    if (accError || !accumulator) {
      console.error("[HANDICAP_BOARD] Error creating accumulator:", accError);
      throw new Error("Failed to create accumulator");
    }

    // Save individual picks
    const picksToInsert = result.picks.map((pick) => ({
      accumulator_id: accumulator.id,
      sport_key: pick.sportKey,
      sport_title: pick.sportTitle,
      event_id: pick.eventId,
      home_team: pick.homeTeam,
      away_team: pick.awayTeam,
      commence_time: pick.commenceTime,
      selection: pick.selection, // "Real Madrid or Draw", etc.
      handicap: 0, // Not used for double chance
      odds: pick.odds,
      bookmaker: pick.bookmaker,
      confidence: pick.confidence,
      status: "pending",
    }));

    const { data: picks, error: picksError } = await supabaseAdmin
      .from("handicap_picks")
      .insert(picksToInsert)
      .select();

    if (picksError) {
      console.error("[HANDICAP_BOARD] Error creating picks:", picksError);
      throw new Error("Failed to create picks");
    }

    console.log("[HANDICAP_BOARD] ✅ Accumulator created successfully!");

    return {
      accumulator,
      picks,
    };
  }
);

/**
 * Get handicap history (past accumulators)
 */
export const getHandicapHistory = createServerFn({ method: "GET" }).handler(
  async () => {
    const { data, error } = await supabaseAdmin
      .from("handicap_accumulators")
      .select(
        `
        *,
        handicap_picks (*)
      `
      )
      .order("pick_date", { ascending: false })
      .limit(20);

    if (error) {
      console.error("[HANDICAP_HISTORY] Error:", error);
      throw new Error("Failed to fetch history");
    }

    return data;
  }
);

/**
 * Settle a handicap accumulator (admin only)
 */
export const settleHandicapAccumulator = createServerFn({
  method: "POST",
}).handler(
  async (ctx: {
    accumulatorId: string;
    picks: {
      pickId: string;
      status: "won" | "lost" | "void";
      finalScore?: string;
    }[];
  }) => {
    const { accumulatorId, picks } = ctx;

    console.log(`[SETTLE_HANDICAP] Settling accumulator ${accumulatorId}`);

    // Update individual pick statuses
    for (const pick of picks) {
      const { error } = await supabaseAdmin
        .from("handicap_picks")
        .update({
          status: pick.status,
          final_score: pick.finalScore || null,
          settled_at: new Date().toISOString(),
        })
        .eq("id", pick.pickId);

      if (error) {
        console.error(`[SETTLE_HANDICAP] Error updating pick ${pick.pickId}:`, error);
        throw new Error("Failed to update pick");
      }
    }

    // Determine accumulator outcome
    const hasLost = picks.some((p) => p.status === "lost");
    const hasVoid = picks.some((p) => p.status === "void");
    const allWon = picks.every((p) => p.status === "won");

    let accStatus: "won" | "lost" | "pending";
    let profit = 0;

    if (hasLost) {
      // Any lost pick = lost accumulator
      accStatus = "lost";
      profit = -STAKE;
    } else if (hasVoid) {
      // Void picks = refund (keep pending for now or handle separately)
      accStatus = "pending";
      profit = 0;
    } else if (allWon) {
      // All won = accumulator wins!
      accStatus = "won";
      
      // Get accumulator to calculate profit
      const { data: acc } = await supabaseAdmin
        .from("handicap_accumulators")
        .select("combined_odds")
        .eq("id", accumulatorId)
        .single();

      if (acc) {
        profit = STAKE * acc.combined_odds - STAKE;
      }
    } else {
      // Still pending
      accStatus = "pending";
    }

    // Update accumulator
    const { error: accError } = await supabaseAdmin
      .from("handicap_accumulators")
      .update({
        status: accStatus,
        profit: profit,
        settled_at: new Date().toISOString(),
      })
      .eq("id", accumulatorId);

    if (accError) {
      console.error("[SETTLE_HANDICAP] Error updating accumulator:", accError);
      throw new Error("Failed to update accumulator");
    }

    console.log(`[SETTLE_HANDICAP] ✅ Accumulator settled: ${accStatus} | Profit: ₦${profit}`);

    return { status: accStatus, profit };
  }
);

/**
 * Get handicap statistics
 */
export const getHandicapStats = createServerFn({ method: "GET" }).handler(
  async () => {
    const { data: accumulators } = await supabaseAdmin
      .from("handicap_accumulators")
      .select("status, profit, stake")
      .in("status", ["won", "lost"]);

    if (!accumulators || accumulators.length === 0) {
      return {
        totalBets: 0,
        wins: 0,
        losses: 0,
        winRate: 0,
        totalProfit: 0,
        roi: 0,
      };
    }

    const wins = accumulators.filter((a) => a.status === "won").length;
    const losses = accumulators.filter((a) => a.status === "lost").length;
    const totalProfit = accumulators.reduce((sum, a) => sum + (a.profit || 0), 0);
    const totalStaked = accumulators.reduce((sum, a) => sum + a.stake, 0);

    return {
      totalBets: accumulators.length,
      wins,
      losses,
      winRate: Math.round((wins / accumulators.length) * 100),
      totalProfit,
      roi: totalStaked > 0 ? Math.round((totalProfit / totalStaked) * 100) : 0,
    };
  }
);
