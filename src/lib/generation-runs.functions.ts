import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type { SportBest } from "./generation-runs.server";

export type GenerationRun = {
  id: string;
  run_date: string;
  started_at: string;
  finished_at: string | null;
  actor_email: string | null;
  outcome: "pick_saved" | "no_pick" | "already_made" | "failed";
  message: string | null;
  credits_after: number | null;
  credits_used: number | null;
  best_by_sport: SportBest[];
  log: string[];
};

/** The most recent Generate run, for Today. Any signed-in staff member can read it. */
export const getLatestRun = createServerFn({ method: "GET" }).handler(
  async (): Promise<GenerationRun | null> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as unknown as SupabaseClient)
      .from("generation_runs")
      .select(
        "id, run_date, started_at, finished_at, actor_email, outcome, message, credits_after, credits_used, best_by_sport, log",
      )
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Couldn't read the last search: ${error.message}`);
    return (data as GenerationRun | null) ?? null;
  },
);

export type PastRun = Omit<GenerationRun, "log"> & {
  /** The pick it made, as "Away @ Home · Over 4.5 @ 2.06", when it made one */
  pick: string | null;
};

/** The last 60 Generate runs, newest first, without their logs (those load one at a time). */
export const getRecentRuns = createServerFn({ method: "GET" }).handler(
  async (): Promise<PastRun[]> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    const { data, error } = await db
      .from("generation_runs")
      .select(
        "id, run_date, started_at, finished_at, actor_email, outcome, message, credits_after, credits_used, best_by_sport, pick_id",
      )
      .order("started_at", { ascending: false })
      .limit(60);
    if (error) throw new Error(`Couldn't read the searches: ${error.message}`);
    const runs = (data ?? []) as (Omit<GenerationRun, "log"> & { pick_id: string | null })[];

    const ids = [...new Set(runs.map((r) => r.pick_id).filter((id): id is string => !!id))];
    const picks = new Map<string, string>();
    if (ids.length) {
      const { data: rows } = await db
        .from("daily_picks")
        .select("id, away_team, home_team, selection, line, odds")
        .in("id", ids);
      for (const p of rows ?? []) {
        picks.set(
          String(p.id),
          `${p.away_team} @ ${p.home_team} · ${p.selection} ${p.line} @ ${Number(p.odds).toFixed(2)}`,
        );
      }
    }
    return runs.map(({ pick_id, ...run }) => ({
      ...run,
      pick: pick_id ? (picks.get(pick_id) ?? null) : null,
    }));
  },
);

/** One run's full log, when it's opened. */
export const getRunLog = createServerFn({ method: "GET" })
  .validator((data: { id: string }) => data)
  .handler(async ({ data }): Promise<string[]> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await (supabaseAdmin as unknown as SupabaseClient)
      .from("generation_runs")
      .select("log")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(`Couldn't read the log: ${error.message}`);
    return ((row?.log as string[] | null) ?? []).flatMap((entry) => String(entry).split("\n"));
  });
