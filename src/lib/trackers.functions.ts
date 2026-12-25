import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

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
  is_active: boolean;
  created_at: string;
};

export type LastResult = {
  pick_date: string;
  status: string;
  home_team: string;
  away_team: string;
  selection: string;
  line: number;
  odds: number;
};

/** Every tracker, its owner's name, and the last settled Daily Pick. Any signed-in staff member. */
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

  const { data: last } = await db
    .from("daily_picks")
    .select("pick_date, status, home_team, away_team, selection, line, odds")
    .neq("status", "pending")
    .order("pick_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  return { trackers: list, owners, last: (last as LastResult | null) ?? null };
});
