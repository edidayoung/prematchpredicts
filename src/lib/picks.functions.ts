import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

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
  const settled = picks.filter((p) => p.status === "won" || p.status === "lost" || p.status === "push" || p.status === "void");
  const wins = settled.filter((p) => p.status === "won").length;
  const losses = settled.filter((p) => p.status === "lost").length;
  const pushes = settled.filter((p) => p.status === "push" || p.status === "void").length;
  const decided = wins + losses;
  const profit = settled.reduce((sum, p) => sum + Number(p.profit ?? 0), 0);
  const staked = settled.reduce((sum, p) => sum + Number(p.stake ?? 0), 0);

  // Current run of wins (positive) or losses (negative), newest first.

  let streak = 0;
  for (const p of settled) {
    if (p.status === "push" || p.status === "void") continue; 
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

/**
 * Makes today's Daily Pick: the admin page's button, and the only way it gets made. It checks the
 * admin session first. GET, like the board, as this app's POST calls don't survive Vercel.
 */
export const generateTodayPick = createServerFn({ method: "GET" }).handler(async () => {
  // The same search as before; each run is also kept in generation_runs
  const { generateAndRecord } = await import("./generation-runs.server");
  return generateAndRecord(todayIso());
});

export const getBoard = createServerFn({ method: "GET" }).handler(async (): Promise<BoardData> => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const day = todayIso();
    let message: string | null = null;

    // 1) CHECK DATABASE FIRST — never spam the API
    console.log(`[GET_BOARD] Checking database for pick on ${day}...`);
    const { data: existingToday, error: dbError } = await supabaseAdmin
      .from("daily_picks")
      .select("*")
      .eq("pick_date", day)
      .maybeSingle();

    if (dbError) {
      console.error("[GET_BOARD] Database error:", dbError);
      throw new Error(`Database error: ${dbError.message}`);
    }

    // 2) Opening a page never generates the pick. On a day with no good game nothing gets saved,
    // so every visit would search every sport again and drain the odds credits. Only the 6am job
    // or the admin's button makes it, through /api/picks/generate.
    if (!existingToday) {
      console.log(`[GET_BOARD] No pick saved for ${day} yet. Not generating from a page visit.`);
      message = "Today's pick isn't ready yet. It appears here once it has been made.";
    } else {
      console.log(`[GET_BOARD] ✅ Pick already exists for ${day}. Returning from database (no API call).`);
    }

    // 3) Read all picks from database for display
    const { data: rows, error: fetchError } = await supabaseAdmin
      .from("daily_picks")
      .select("*")
      .order("pick_date", { ascending: false })
      .limit(120);

    if (fetchError) {
      console.error("[GET_BOARD] Error fetching picks:", fetchError);
      throw new Error(`Failed to fetch picks: ${fetchError.message}`);
    }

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
  } catch (error) {
    console.error("[GET_BOARD] Fatal error:", error);
    
    // Determine error type for better user messaging
    let errorType = "unknown";
    if (error instanceof Error) {
      if (error.message.includes("Database")) errorType = "database";
      else if (error.message.includes("network") || error.message.includes("fetch")) errorType = "network";
      else if (error.message.includes("timeout")) errorType = "timeout";
    }
    
    // Return safe defaults instead of crashing
    return {
      today: null,
      history: [],
      stats: {
        settled: 0,
        wins: 0,
        losses: 0,
        pushes: 0,
        winRate: 0,
        profit: 0,
        staked: 0,
        roi: 0,
        bankroll: STARTING_BANKROLL,
        streak: 0,
      },
      message: errorType === "database" 
        ? "Database connection failed. Please check your Supabase configuration."
        : errorType === "network"
        ? "Network error. Please check your internet connection."
        : errorType === "timeout"
        ? "Request timed out. Please try again."
        : `System error: ${error instanceof Error ? error.message : "Unknown error"}`,
    };
  }
});

export const settlePick = createServerFn({ method: "POST" })
  .validator((data) => {
    return data as { pickId: string; status: string };
  })
  .handler(async ({ data }) => {
    // Super admins only, signed in with 2-step
    const { requireSuperAdmin } = await import("./admin-staff.server");
    await requireSuperAdmin(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    
    const { data: pick, error: fetchError } = await supabaseAdmin
      .from("daily_picks")
      .select("*")
      .eq("id", data.pickId)
      .single();

    if (fetchError || !pick) {
      throw new Error("Pick not found");
    }

    let profit = 0;
    if (data.status === "won") {
      profit = Number(pick.stake) * (Number(pick.odds) - 1);
    } else if (data.status === "lost") {
      profit = -Number(pick.stake);
    } else if (data.status === "push" || data.status === "void") {
      profit = 0;
    }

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

    return { success: true, profit };
  });


