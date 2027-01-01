import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { matchName } from "./pick-format";

/** One tracker following the Daily Pick: a customer's (user_id set) or one of the admin's tests. */
export type TrackerRow = {
  id: string;
  name: string;
  user_id: string | null;
  mode: string | null;
  starting_bankroll: number;
  current_bankroll: number;
  base_stake: number;
  turtle_base_stake: number | null;
  current_level: number;
  max_level: number;
  total_bets: number;
  wins: number;
  losses: number;
  voids: number;
  total_profit: number;
  total_deposits: number;
  total_withdrawals: number;
  compounding_enabled: boolean;
  compounding_enabled_at: string | null;
  is_active: boolean;
  created_at: string;
  /** The staff member who made a test tracker (null on customers') */
  created_by: string | null;
  /** Set while staff have it paused */
  paused_at: string | null;
};

/** Staff emails by user id, for "made by". */
async function makersOf(db: SupabaseClient, ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const found = await Promise.all(
    unique.map((id) =>
      db.auth.admin
        .getUserById(id)
        .then(({ data }) => [id, data.user?.email ?? "a staff member"] as const),
    ),
  );
  return Object.fromEntries(found) as Record<string, string>;
}

/** Every tracker, its owner's name and maker, and the odds of the next pick. Any signed-in staff member. */
export const getTrackersOverview = createServerFn({ method: "GET" }).handler(async () => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient;

  const { data: trackers, error } = await db
    .from("edidangle_trackers")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) throw new Error(`Couldn't read the trackers: ${error.message}`);
  const list = (trackers ?? []) as TrackerRow[];

  const ids = [...new Set(list.map((t) => t.user_id).filter((id): id is string => Boolean(id)))];
  const { data: profiles } = ids.length
    ? await db.from("user_profiles").select("id, display_name, username").in("id", ids)
    : { data: [] as { id: string; display_name: string | null; username: string | null }[] };
  const owners: Record<string, string> = {};
  for (const p of profiles ?? []) owners[p.id] = p.display_name || p.username || "A customer";

  // The next pick: today's Daily Pick once it's made and not started yet. Otherwise the usual
  // winning odds stand in for it.
  const [{ data: upcoming }, { data: wins }] = await Promise.all([
    db
      .from("daily_picks")
      .select("odds, commence_time")
      .eq("status", "pending")
      .gt("commence_time", new Date().toISOString())
      .order("commence_time", { ascending: true })
      .limit(1)
      .maybeSingle(),
    db.from("daily_picks").select("odds").eq("status", "won"),
  ]);
  const winOdds = (wins ?? []).map((p) => Number(p.odds)).filter((o) => o > 1);
  const usualOdds = winOdds.length ? winOdds.reduce((sum, o) => sum + o, 0) / winOdds.length : 2;

  const makers = await makersOf(
    db,
    list.map((t) => t.created_by),
  );

  return {
    trackers: list,
    owners,
    makers,
    nextOdds: upcoming ? Number(upcoming.odds) : null,
    usualOdds,
  };
});

export type TrackerBet = {
  id: string;
  level: number;
  stake: number;
  result: string;
  profit: number;
  bankroll_before: number;
  bankroll_after: number;
  created_at: string;
  settled_at: string | null;
  pick: {
    home_team: string;
    away_team: string;
    selection: string;
    line: number;
    odds: number;
    pick_date: string;
  } | null;
};

export type TrackerMove = {
  id: string;
  type: string;
  amount: number;
  bankroll_before: number;
  bankroll_after: number;
  note: string | null;
  /** manual, take_profit or auto */
  source: string | null;
  created_at: string;
};

/** One tracker with its owner, every bet (and the pick it was on) and every deposit or withdrawal. */
export const getTrackerDetail = createServerFn({ method: "GET" })
  .validator((data: { trackerId: string }) => data)
  .handler(async ({ data }) => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;

    const { data: tracker, error } = await db
      .from("edidangle_trackers")
      .select("*")
      .eq("id", data.trackerId)
      .maybeSingle();
    if (error) throw new Error(`Couldn't read the tracker: ${error.message}`);
    if (!tracker) throw new Error("This tracker wasn't found.");

    const [{ data: bets }, { data: moves }, owner, { data: history }] = await Promise.all([
      db
        .from("edidangle_bets")
        .select(
          "id, level, stake, result, profit, bankroll_before, bankroll_after, created_at, settled_at, pick:daily_picks(home_team, away_team, selection, line, odds, pick_date)",
        )
        .eq("tracker_id", data.trackerId)
        .order("created_at", { ascending: true }),
      db
        .from("edidangle_transactions")
        .select("id, type, amount, bankroll_before, bankroll_after, note, source, created_at")
        .eq("tracker_id", data.trackerId)
        .order("created_at", { ascending: true }),
      tracker.user_id
        ? db
            .from("user_profiles")
            .select("display_name, username")
            .eq("id", tracker.user_id)
            .maybeSingle()
            .then(({ data: p }) => p?.display_name || p?.username || "A customer")
        : Promise.resolve(null),
      // Every settled Daily Pick (result and odds), for the "next picks" replay
      db.from("daily_picks").select("status, odds").neq("status", "pending"),
    ]);

    const makers = await makersOf(db, [tracker.created_by]);
    return {
      tracker: tracker as TrackerRow,
      owner: owner as string | null,
      maker: tracker.created_by ? (makers[tracker.created_by] ?? null) : null,
      bets: (bets ?? []) as unknown as TrackerBet[],
      moves: (moves ?? []) as TrackerMove[],
      history: ((history ?? []) as { status: string; odds: number }[]).map((p) => ({
        status: p.status,
        odds: Number(p.odds),
      })),
    };
  });

export type DailyResult = { date: string; status: string; odds: number; label: string };

/** Every settled Daily Pick, oldest first, for the simulator. */
export const getDailyResults = createServerFn({ method: "GET" }).handler(
  async (): Promise<DailyResult[]> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    const { data, error } = await db
      .from("daily_picks")
      .select("pick_date, status, odds, home_team, away_team, selection, line")
      .in("status", ["won", "lost", "push", "void"])
      .order("pick_date", { ascending: true });
    if (error) throw new Error(`Couldn't read the Daily Picks: ${error.message}`);
    return (data ?? []).map((p) => ({
      date: String(p.pick_date),
      status: String(p.status),
      odds: Number(p.odds),
      label: `${matchName(p.home_team, p.away_team)} · ${p.selection} ${p.line}`,
    }));
  },
);
