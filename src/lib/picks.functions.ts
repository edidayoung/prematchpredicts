import { createServerFn } from "@tanstack/react-start";

export type Pick = {
  id: string;
  pick_date: string;
  sport_title: string;
  home_team: string;
  away_team: string;
  commence_time: string;
  selection: string;
  line: number;
  odds: number;
  bookmaker: string;
  confidence: number;
  reasoning: string;
  status: string;
  final_total: number | null;
  stake: number;
  profit: number | null;
  edge: number | null;
  adjusted_win_prob: number | null;
  line_edge: number | null;
  bookmaker_spread: number | null;
};

export type BoardData = {
  today: Pick | null;
  history: Pick[];
  stats: {
    settled: number;
    wins: number;
    losses: number;
    pushes: number;
    winRate: number;
    profit: number;
    staked: number;
    roi: number;
    bankroll: number;
    streak: number;
  };
  message: string | null;
};

const STARTING_BANKROLL = 1000; // NGN 1,000 starting bankroll
const STAKE = 100; // NGN 100 per bet

function todayIso(): string {
  // Use local timezone instead of UTC
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const today = `${year}-${month}-${day}`;
  
  console.log(`[TODAY_ISO] Local date: ${today} | UTC: ${now.toISOString().slice(0, 10)} | Full time: ${now.toString()}`);
  return today;
}

function buildStats(picks: Pick[]): BoardData["stats"] {
  const settled = picks.filter((p) => p.status === "won" || p.status === "lost" || p.status === "push");
  const wins = settled.filter((p) => p.status === "won").length;
  const losses = settled.filter((p) => p.status === "lost").length;
  const pushes = settled.filter((p) => p.status === "push").length;
  const decided = wins + losses;
  const profit = settled.reduce((sum, p) => sum + Number(p.profit ?? 0), 0);
  const staked = settled.reduce((sum, p) => sum + Number(p.stake ?? 0), 0);

  // Current run of wins (positive) or losses (negative), newest first.
  let streak = 0;
  for (const p of settled) {
    if (p.status === "won" && streak >= 0) streak += 1;
    else if (p.status === "lost" && streak <= 0) streak -= 1;
    else break;
  }

  return {
    settled: settled.length,
    wins,
    losses,
    pushes,
    winRate: decided ? (wins / decided) * 100 : 0,
    profit,
    staked,
    roi: staked ? (profit / staked) * 100 : 0,
    bankroll: STARTING_BANKROLL + profit,
    streak,
  };
}

export const getBoard = createServerFn({ method: "GET" }).handler(async (): Promise<BoardData> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const day = todayIso();
  let message: string | null = null;

  // 1) CHECK DATABASE FIRST — never spam the API
  console.log(`[GET_BOARD] Checking database for pick on ${day}...`);
  const { data: existingToday } = await supabaseAdmin
    .from("daily_picks")
    .select("*")
    .eq("pick_date", day)
    .maybeSingle();

  // 2) If no pick exists for today, generate ONE pick (only once per day)
  if (!existingToday) {
    const oddsApiKey = process.env["ODDS_API_KEY"];
    
    if (!oddsApiKey) {
      console.log("[GET_BOARD] ❌ ODDS_API_KEY is missing from environment");
      message = "The odds feed key is missing, so today's pick could not be generated.";
    } else {
      console.log(`[GET_BOARD] ✅ No pick found for ${day}. Generating new pick...`);
      
      try {
        const { findCandidates } = await import("./odds.server");
        const candidates = await findCandidates(oddsApiKey, day);
        console.log(`[GET_BOARD] findCandidates returned ${candidates.length} candidates`);
        
        if (candidates.length === 0) {
          console.log("[GET_BOARD] ❌ No candidates found - no games meet 85% confidence threshold");
          message = "No high-confidence pick available today. Our AI model only selects games with 80%+ confidence to protect your bankroll. Check back tomorrow!";
        } else {
          // Pick the best candidate (already sorted by confidence)
          candidates.sort((a, b) => b.confidence - a.confidence);
          const best = candidates[0]!;
          
          console.log(`[GET_BOARD] ✅ Best pick selected: ${best.sportTitle} - ${best.awayTeam} @ ${best.homeTeam}`);
          console.log(`[GET_BOARD]    ${best.selection} ${best.line} @ ${best.odds} (${best.confidence}% confidence)`);

          // Save to database with today's date
          await supabaseAdmin.from("daily_picks").insert({
            pick_date: day,
            sport_key: best.sportKey,
            sport_title: best.sportTitle,
            event_id: best.eventId,
            home_team: best.homeTeam,
            away_team: best.awayTeam,
            commence_time: best.commenceTime,
            selection: best.selection,
            line: best.line,
            odds: best.odds,
            bookmaker: best.bookmaker,
            confidence: best.confidence,
            reasoning: best.reasoning,
            stake: STAKE,
            edge: best.edge,
            adjusted_win_prob: best.adjustedWinProb,
            line_edge: best.lineEdge,
            bookmaker_spread: best.bookmakerSpread,
          });
          
          console.log(`[GET_BOARD] ✅ Pick saved to database with date ${day}`);
        }
      } catch (error) {
        console.error("[GET_BOARD] ❌ CRITICAL ERROR during pick generation:");
        console.error(error);
        message = "The odds feed could not be reached just now. Try refreshing in a moment.";
      }
    }
  } else {
    console.log(`[GET_BOARD] ✅ Pick already exists for ${day}. Returning from database (no API call).`);
  }

  // 3) Read all picks from database for display
  const { data: rows } = await supabaseAdmin
    .from("daily_picks")
    .select("*")
    .order("pick_date", { ascending: false })
    .limit(120);

  const picks = (rows ?? []) as unknown as Pick[];
  
  // Separate today's pick from history based on 2-hour rule
  const now = Date.now();
  let today: Pick | null = null;
  const history: Pick[] = [];
  
  for (const pick of picks) {
    if (pick.pick_date === day) {
      // Check if game started more than 2 hours ago
      const gameStartTime = new Date(pick.commence_time).getTime();
      const twoHoursAfterStart = gameStartTime + (2 * 60 * 60 * 1000);
      
      if (now < twoHoursAfterStart) {
        // Game started less than 2 hours ago - still "today's pick"
        today = pick;
      } else {
        // Game started more than 2 hours ago - move to history for settlement
        history.push(pick);
      }
    } else {
      history.push(pick);
    }
  }

  return {
    today,
    history,
    stats: buildStats(picks),
    message,
  };
});

// Manual settlement function for admin
export const settlePick = createServerFn({ method: "POST" })
  .inputValidator((data) => {
    console.log("[SETTLE_PICK] Validator received:", JSON.stringify(data));
    console.log("[SETTLE_PICK] Data type:", typeof data);
    
    // Simple validation - just return the data
    if (!data || typeof data !== 'object') {
      console.error("[SETTLE_PICK] Invalid data type");
      throw new Error('Invalid data');
    }
    if (!data.pickId || !data.status) {
      console.error("[SETTLE_PICK] Missing fields:", { pickId: data.pickId, status: data.status });
      throw new Error('Missing pickId or status');
    }
    
    console.log("[SETTLE_PICK] Validation passed:", data);
    return data as { pickId: string; status: string };
  })
  .handler(async ({ data }) => {
    console.log("[SETTLE_PICK] Handler received:", JSON.stringify(data));
    console.log("[SETTLE_PICK] pickId:", data?.pickId);
    console.log("[SETTLE_PICK] status:", data?.status);
    
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    
    // Get the pick
    const { data: pick, error: fetchError } = await supabaseAdmin
      .from("daily_picks")
      .select("*")
      .eq("id", data.pickId)
      .single();

    if (fetchError || !pick) {
      throw new Error("Pick not found");
    }

    // Calculate profit based on status
    let profit = 0;
    if (data.status === "won") {
      profit = Number(pick.stake) * (Number(pick.odds) - 1);
    } else if (data.status === "lost") {
      profit = -Number(pick.stake);
    } else if (data.status === "push" || data.status === "void") {
      profit = 0;
    }

    // Update the pick - no final_total needed
    const { error: updateError } = await supabaseAdmin
      .from("daily_picks")
      .update({
        status: data.status,
        profit,
        settled_at: new Date().toISOString(),
      })
      .eq("id", data.pickId);

    if (updateError) {
      throw new Error("Failed to update pick");
    }

    // Apply Kelly bets to all active trackers
    console.log(`[SETTLE_PICK] Pick ${data.pickId} settled as ${data.status}. Applying to Kelly trackers...`);
    
    try {
      const { applyKellyBetToAllTrackers } = await import("@/lib/kelly.functions");
      await applyKellyBetToAllTrackers(data.pickId);
    } catch (kellyError) {
      console.error("[SETTLE_PICK] Error applying Kelly bets:", kellyError);
      // Don't fail the settlement if Kelly application fails
    }

    return { success: true, profit };
  });


