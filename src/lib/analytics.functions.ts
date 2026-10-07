import { createServerFn } from "@tanstack/react-start";
import type { Pick } from "./picks.functions";

export type TimeRange = "7d" | "30d" | "all";

export type OverviewStats = {
  totalPicks: number;
  wins: number;
  losses: number;
  voids: number;
  winRate: number;
  totalProfit: number;
  totalStaked: number;
  roi: number;
  currentStreak: number; // positive = wins, negative = losses
  longestWinStreak: number;
  longestLossStreak: number;
};

export type DailyPickDataPoint = {
  date: string;
  cumulativeProfit: number;
  winRate: number;
  pick: Pick;
};

export type AccStats = {
  totalSlates: number;
  won: number;
  lost: number;
  pending: number;
  winRate: number;
  avgOdds: number;
};

export type AccDataPoint = {
  date: string;
  cumulativeWins: number;
  cumulativeLosses: number;
  winRate: number;
};

export type AccPickPositionStats = {
  position: number;
  total: number;
  wins: number;
  losses: number;
  winRate: number;
  games: Array<{
    id: string;
    home_team: string;
    away_team: string;
    league: string;
    market: string;
    selection: string;
    odds: number;
    status: string;
    slate_date: string;
  }>;
};

export type AnalyticsData = {
  overview: OverviewStats;
  dailyPicksChart: DailyPickDataPoint[];
  accStats: AccStats;
  accChart: AccDataPoint[];
  accPickPositions: AccPickPositionStats[];
};

function calculateStreak(picks: Pick[]): number {
  let streak = 0;
  for (const p of picks) {
    if (p.status === "push" || p.status === "void") continue;
    if (p.status === "won" && streak >= 0) streak += 1;
    else if (p.status === "lost" && streak <= 0) streak -= 1;
    else break;
  }
  return streak;
}

function calculateLongestStreaks(picks: Pick[]): { wins: number; losses: number } {
  let longestWin = 0;
  let longestLoss = 0;
  let currentWin = 0;
  let currentLoss = 0;

  for (const p of picks) {
    if (p.status === "push" || p.status === "void") continue;
    
    if (p.status === "won") {
      currentWin++;
      currentLoss = 0;
      longestWin = Math.max(longestWin, currentWin);
    } else if (p.status === "lost") {
      currentLoss++;
      currentWin = 0;
      longestLoss = Math.max(longestLoss, currentLoss);
    }
  }

  return { wins: longestWin, losses: longestLoss };
}

function filterByTimeRange(picks: Pick[], range: TimeRange): Pick[] {
  if (range === "all") return picks;

  const now = new Date();
  const cutoff = new Date();
  
  if (range === "7d") {
    cutoff.setDate(now.getDate() - 7);
  } else if (range === "30d") {
    cutoff.setDate(now.getDate() - 30);
  }

  return picks.filter(p => new Date(p.pick_date) >= cutoff);
}

function buildOverviewStats(picks: Pick[]): OverviewStats {
  const settled = picks.filter(p => p.status !== "pending");
  const wins = settled.filter(p => p.status === "won").length;
  const losses = settled.filter(p => p.status === "lost").length;
  const voids = settled.filter(p => p.status === "void" || p.status === "push").length;
  const decided = wins + losses;

  const totalProfit = settled.reduce((sum, p) => sum + Number(p.profit ?? 0), 0);
  const totalStaked = settled.reduce((sum, p) => sum + Number(p.stake ?? 0), 0);
  const roi = totalStaked > 0 ? (totalProfit / totalStaked) * 100 : 0;

  const currentStreak = calculateStreak(settled);
  const { wins: longestWinStreak, losses: longestLossStreak } = calculateLongestStreaks(settled);

  return {
    totalPicks: settled.length,
    wins,
    losses,
    voids,
    winRate: decided > 0 ? (wins / decided) * 100 : 0,
    totalProfit,
    totalStaked,
    roi,
    currentStreak,
    longestWinStreak,
    longestLossStreak,
  };
}

function buildDailyPicksChart(picks: Pick[]): DailyPickDataPoint[] {
  const settled = picks
    .filter(p => p.status !== "pending")
    .sort((a, b) => new Date(a.pick_date).getTime() - new Date(b.pick_date).getTime()); // Sort oldest to newest
  
  let cumulativeProfit = 0;
  let totalDecided = 0;
  let totalWins = 0;

  return settled.map(pick => {
    cumulativeProfit += Number(pick.profit ?? 0);
    
    if (pick.status === "won") {
      totalWins++;
      totalDecided++;
    } else if (pick.status === "lost") {
      totalDecided++;
    }

    const winRate = totalDecided > 0 ? (totalWins / totalDecided) * 100 : 0;

    return {
      date: pick.pick_date,
      cumulativeProfit,
      winRate,
      pick,
    };
  });
}

async function buildAccStats(): Promise<{ stats: AccStats; chart: AccDataPoint[] }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: slates } = await supabaseAdmin
    .from("acc_slates")
    .select("*")
    .order("created_at", { ascending: true }); // Oldest to newest for chart

  if (!slates || slates.length === 0) {
    return {
      stats: {
        totalSlates: 0,
        won: 0,
        lost: 0,
        pending: 0,
        winRate: 0,
        avgOdds: 0,
      },
      chart: [],
    };
  }

  const won = slates.filter(s => s.status === "won").length;
  const lost = slates.filter(s => s.status === "lost").length;
  const pending = slates.filter(s => s.status === "pending").length;
  const decided = won + lost;

  const avgOdds = decided > 0
    ? slates
        .filter(s => s.status !== "pending")
        .reduce((sum, s) => sum + Number(s.total_odds ?? 0), 0) / decided
    : 0;

  // Build chart data
  let cumulativeWins = 0;
  let cumulativeLosses = 0;
  
  const chart: AccDataPoint[] = slates
    .filter(s => s.status !== "pending")
    .map(slate => {
      if (slate.status === "won") {
        cumulativeWins++;
      } else if (slate.status === "lost") {
        cumulativeLosses++;
      }

      const totalDecided = cumulativeWins + cumulativeLosses;
      const winRate = totalDecided > 0 ? (cumulativeWins / totalDecided) * 100 : 0;

      return {
        date: new Date(slate.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        cumulativeWins,
        cumulativeLosses,
        winRate,
      };
    });

  return {
    stats: {
      totalSlates: slates.length,
      won,
      lost,
      pending,
      winRate: decided > 0 ? (won / decided) * 100 : 0,
      avgOdds,
    },
    chart,
  };
}

async function buildAccPickPositions(): Promise<AccPickPositionStats[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  // Get ALL ACC picks (including pending)
  const { data: picks } = await supabaseAdmin
    .from("acc_picks")
    .select("*, acc_slates!inner(slate_date)")
    .order("created_at", { ascending: true });

  if (!picks || picks.length === 0) {
    return [];
  }

  // Group picks by slate_id to determine position
  const slateGroups = new Map<string, any[]>();
  
  for (const pick of picks) {
    if (!slateGroups.has(pick.slate_id)) {
      slateGroups.set(pick.slate_id, []);
    }
    slateGroups.get(pick.slate_id)!.push(pick);
  }

  // Calculate stats and collect games for each position
  const positionData = new Map<number, { wins: number; losses: number; games: any[] }>();

  for (const [slateId, slatePicks] of slateGroups) {
    // Sort picks by created_at to get position
    slatePicks.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    slatePicks.forEach((pick, index) => {
      const position = index + 1; // 1-indexed
      
      if (!positionData.has(position)) {
        positionData.set(position, { wins: 0, losses: 0, games: [] });
      }

      const data = positionData.get(position)!;
      
      // Track stats (only for settled games)
      if (pick.status === "won") {
        data.wins++;
      } else if (pick.status === "lost") {
        data.losses++;
      }
      
      // Collect game details (all games including pending)
      data.games.push({
        id: pick.id,
        home_team: pick.home_team,
        away_team: pick.away_team,
        league: pick.league,
        market: pick.market,
        selection: pick.selection,
        odds: pick.odds,
        status: pick.status,
        slate_date: pick.acc_slates?.slate_date || pick.created_at,
      });
    });
  }

  // Convert to array format
  const result: AccPickPositionStats[] = [];
  
  for (const [position, data] of positionData) {
    const total = data.wins + data.losses;
    const winRate = total > 0 ? (data.wins / total) * 100 : 0;
    
    result.push({
      position,
      total,
      wins: data.wins,
      losses: data.losses,
      winRate,
      games: data.games.sort((a, b) => new Date(b.slate_date).getTime() - new Date(a.slate_date).getTime()), // Most recent first
    });
  }

  return result.sort((a, b) => a.position - b.position);
}

export const getAnalytics = createServerFn({ method: "GET" })
  .validator((data: { range?: TimeRange }) => data)
  .handler(async ({ data }): Promise<AnalyticsData> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const range = data?.range || "all";

    // Fetch all daily picks
    const { data: rows } = await supabaseAdmin
      .from("daily_picks")
      .select("*")
      .order("pick_date", { ascending: false });

    const allPicks = (rows ?? []) as unknown as Pick[];
    const filteredPicks = filterByTimeRange(allPicks, range);

    const overview = buildOverviewStats(filteredPicks);
    const dailyPicksChart = buildDailyPicksChart(filteredPicks);
    const { stats: accStats, chart: accChart } = await buildAccStats();
    const accPickPositions = await buildAccPickPositions();

    return {
      overview,
      dailyPicksChart,
      accStats,
      accChart,
      accPickPositions,
    };
  });
