import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { everyRow } from "./every-row";
import type { SportBest } from "./generation-runs.server";
import { matchName } from "./pick-format";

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

/** Every Generate run, newest first, without their logs (those load one at a time). */
export const getRecentRuns = createServerFn({ method: "GET" }).handler(
  async (): Promise<PastRun[]> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    const runs = await everyRow<Omit<GenerationRun, "log"> & { pick_id: string | null }>(
      (from, to) =>
        db
          .from("generation_runs")
          .select(
            "id, run_date, started_at, finished_at, actor_email, outcome, message, credits_after, credits_used, best_by_sport, pick_id",
          )
          .order("started_at", { ascending: false })
          .range(from, to),
    ).catch((error: { message?: string }) => {
      throw new Error(`Couldn't read the searches: ${error?.message ?? "no answer"}`);
    });

    const ids = [...new Set(runs.map((r) => r.pick_id).filter((id): id is string => !!id))];
    const picks = new Map<string, string>();
    // A hundred at a time, so the request never gets too long
    for (let from = 0; from < ids.length; from += 100) {
      const { data: rows } = await db
        .from("daily_picks")
        .select("id, away_team, home_team, selection, line, odds")
        .in("id", ids.slice(from, from + 100));
      for (const p of rows ?? []) {
        picks.set(
          String(p.id),
          `${matchName(p.home_team, p.away_team)} · ${p.selection} ${p.line} @ ${Number(p.odds).toFixed(2)}`,
        );
      }
    }
    return runs.map(({ pick_id, ...run }) => ({
      ...run,
      pick: pick_id ? (picks.get(pick_id) ?? null) : null,
    }));
  },
);

/** One run's full log, when it's opened: a Daily search, or with `slip` a Support or Combo one. */
export const getRunLog = createServerFn({ method: "GET" })
  .validator((data: { id: string; slip?: boolean }) => data)
  .handler(async ({ data }): Promise<string[]> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await (supabaseAdmin as unknown as SupabaseClient)
      .from(data.slip ? "slip_runs" : "generation_runs")
      .select("log")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(`Couldn't read the log: ${error.message}`);
    return ((row?.log as string[] | null) ?? []).flatMap((entry) => String(entry).split("\n"));
  });

export type SlipRun = {
  id: string;
  run_date: string;
  started_at: string;
  actor_email: string | null;
  outcome: "pick_saved" | "no_pick" | "failed";
  /** The slip it made, or what went wrong */
  summary: string | null;
  /** How many bets were good enough to choose from */
  candidates: number | null;
};

/** Every Support or Combo search, newest first, without their logs. */
export const getSlipRuns = createServerFn({ method: "GET" })
  .validator((data: { model: "support" | "combo" }) => data)
  .handler(async ({ data }): Promise<SlipRun[]> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    return everyRow<SlipRun>((from, to) =>
      db
        .from("slip_runs")
        .select("id, run_date, started_at, actor_email, outcome, summary, candidates")
        .eq("model", data.model === "combo" ? "combo" : "support")
        .order("started_at", { ascending: false })
        .range(from, to),
    );
  });

/** The pick a search made, to mark it among the odds. */
export type RunPick = {
  eventId: string;
  bookmaker: string;
  selection: string;
  line: number;
  odds: number;
} | null;

/**
 * Every odds list a Daily search downloaded (kept since 1 Jan 2027), with the pick it made. Null
 * when the search kept none (it was made before, or nothing was downloaded). Admins only.
 */
export const getRunOdds = createServerFn({ method: "GET" })
  .validator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { RUN_ODDS_BUCKET } = await import("./generation-runs.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    const { data: run, error } = await db
      .from("generation_runs")
      .select("run_date, pick_id")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(`Couldn't read the search: ${error.message}`);
    if (!run) return null;
    const { data: file, error: fileError } = await db.storage
      .from(RUN_ODDS_BUCKET)
      .download(`${(run as { run_date: string }).run_date}/${data.id}.json`);
    if (fileError || !file) return null;
    const odds = JSON.parse(await file.text()) as import("./run-odds").RunOdds;
    let pick: RunPick = null;
    const pickId = (run as { pick_id: string | null }).pick_id;
    if (pickId) {
      const { data: p } = await db
        .from("daily_picks")
        .select("event_id, bookmaker, selection, line, odds")
        .eq("id", pickId)
        .maybeSingle();
      if (p) {
        const r = p as {
          event_id: string;
          bookmaker: string;
          selection: string;
          line: number;
          odds: number;
        };
        pick = {
          eventId: r.event_id,
          bookmaker: r.bookmaker,
          selection: r.selection,
          line: Number(r.line),
          odds: Number(r.odds),
        };
      }
    }
    return { odds, pick };
  });
