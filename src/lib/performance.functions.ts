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
  commence_time: string;
};

export type SlipRow = {
  id: string;
  slate_date: string;
  status: string;
  total_odds: number;
  profit: number | null;
};

/** One game inside a Support or Combo slip. */
export type SlipGame = {
  slate_id: string;
  home_team: string;
  away_team: string;
  league: string;
  kickoff: string;
  market: string;
  selection: string;
  odds: number;
  status: string;
  /** The model's confidence in this game, 0–100. */
  confidence: number | null;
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
        "id, pick_date, status, odds, profit, stake, confidence, sport_title, home_team, away_team, selection, line, commence_time",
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

const PAGE = 1000; // the most rows the database sends at once

/** The games in every slip of one model, for its CSV. Read only when it's downloaded. */
export const getSlipGames = createServerFn({ method: "GET" })
  .validator((data: { model: "support" | "combo" }) => data)
  .handler(async ({ data }): Promise<SlipGame[]> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;

    const games: SlipGame[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data: rows, error } = await db
        .from(data.model === "combo" ? "combo_picks" : "support_picks")
        .select(
          "slate_id, home_team, away_team, league, kickoff, market, selection, odds, status, confidence",
        )
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw new Error(`Couldn't read the games: ${error.message}`);
      games.push(
        ...(rows as SlipGame[]).map((g) => ({
          ...g,
          odds: Number(g.odds),
          confidence: g.confidence == null ? null : Number(g.confidence),
        })),
      );
      if (rows.length < PAGE) return games;
    }
  });
