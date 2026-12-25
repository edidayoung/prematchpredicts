import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

export type DailyRow = {
  id: string;
  pick_date: string;
  status: string;
  odds: number;
  profit: number | null;
  stake: number;
  confidence: number;
  sport_title: string;
  home_team: string;
  away_team: string;
  selection: string;
  line: number;
};

export type SlipRow = {
  id: string;
  slate_date: string;
  status: string;
  total_odds: number;
  profit: number | null;
};

/** Everything the Performance page needs: every Daily Pick, Support slip and Combo slip. */
export const getPerformance = createServerFn({ method: "GET" }).handler(async () => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient;

  const [daily, support, combo] = await Promise.all([
    db
      .from("daily_picks")
      .select(
        "id, pick_date, status, odds, profit, stake, confidence, sport_title, home_team, away_team, selection, line",
      )
      .order("pick_date", { ascending: true }),
    db
      .from("support_pick_slates")
      .select("id, slate_date, status, total_odds, profit")
      .order("slate_date", { ascending: true }),
    db
      .from("combo_pick_slates")
      .select("id, slate_date, status, total_odds, profit")
      .order("slate_date", { ascending: true }),
  ]);
  if (daily.error) throw new Error(`Couldn't read the Daily Picks: ${daily.error.message}`);

  const num = <T extends Record<string, unknown>>(rows: T[] | null, keys: (keyof T)[]) =>
    (rows ?? []).map((row) => {
      const copy = { ...row };
      for (const key of keys) {
        if (copy[key] !== null && copy[key] !== undefined)
          (copy as Record<keyof T, unknown>)[key] = Number(copy[key]);
      }
      return copy;
    });

  return {
    daily: num(daily.data as DailyRow[] | null, [
      "odds",
      "profit",
      "stake",
      "confidence",
      "line",
    ]) as DailyRow[],
    support: num(support.data as SlipRow[] | null, ["total_odds", "profit"]) as SlipRow[],
    combo: num(combo.data as SlipRow[] | null, ["total_odds", "profit"]) as SlipRow[],
  };
});
