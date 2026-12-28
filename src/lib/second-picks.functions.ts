import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { everyRow } from "./every-row";
import { resultFor, type SecondPick } from "./second-picks";

const COLUMNS =
  "pick_date, sport_title, away_team, home_team, selection, line, odds, confidence, commence_time, status, final_total";

/** Every 2nd game followed so far, oldest first. Any staff member can read it. */
export const getSecondPicks = createServerFn({ method: "GET" }).handler(
  async (): Promise<SecondPick[]> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;

    const { syncSecondPicks } = await import("./second-picks.server");
    await syncSecondPicks(db).catch((error) =>
      console.error("[SECOND_PICKS] Not brought up to date:", error),
    );
    const rows = await everyRow<SecondPick>((from, to) =>
      db.from("second_picks").select(COLUMNS).order("pick_date").range(from, to),
    );
    return rows.map((r) => ({
      ...r,
      line: Number(r.line),
      odds: Number(r.odds),
      confidence: Number(r.confidence),
      final_total: r.final_total === null ? null : Number(r.final_total),
    }));
  },
);

/** Save a game's final total, which decides its result; null puts it back to waiting. */
export const settleSecondPick = createServerFn({ method: "POST" })
  .validator((data: { date: string; total: number | null }) => data)
  .handler(async ({ data }) => {
    const { requireSuperAdmin } = await import("./admin-staff.server");
    const staff = await requireSuperAdmin(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    const { total } = data;
    if (total !== null && (!Number.isInteger(total) || total < 0 || total > 500)) {
      throw new Error("Enter the final total as a whole number.");
    }

    const { data: row, error } = await db
      .from("second_picks")
      .select("selection, line")
      .eq("pick_date", data.date)
      .maybeSingle();
    if (error) throw new Error(`Couldn't read the game: ${error.message}`);
    if (!row) throw new Error("That game wasn't found.");

    const status = total === null ? "pending" : resultFor(row.selection, Number(row.line), total);
    const { error: saveError } = await db
      .from("second_picks")
      .update({
        status,
        final_total: total,
        settled_at: total === null ? null : new Date().toISOString(),
        settled_by: total === null ? null : staff.userId,
      })
      .eq("pick_date", data.date);
    if (saveError) throw new Error(`Not saved: ${saveError.message}`);
    return { status };
  });
