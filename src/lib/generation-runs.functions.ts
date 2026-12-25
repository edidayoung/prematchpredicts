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
