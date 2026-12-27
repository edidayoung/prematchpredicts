import type { SupabaseClient } from "@supabase/supabase-js";
import { SECOND_SINCE, secondOf } from "./second-picks";

const LOOK_BACK = 14 * 86_400_000;

/**
 * Saves the 2nd game of each recent search that made a pick and has none saved yet, read from the
 * search's own log. If a day's pick was made again, its 2nd game follows the newer search while it
 * still has no result.
 */
export async function syncSecondPicks(db: SupabaseClient): Promise<void> {
  const recent = new Date(Date.now() - LOOK_BACK).toISOString().slice(0, 10);
  const from = recent > SECOND_SINCE ? recent : SECOND_SINCE;
  const [runs, saved] = await Promise.all([
    db
      .from("generation_runs")
      .select("id, run_date")
      .eq("outcome", "pick_saved")
      .gte("run_date", from)
      .order("started_at"),
    db.from("second_picks").select("pick_date, run_id, status").gte("pick_date", from),
  ]);
  if (runs.error) throw new Error(runs.error.message);
  if (saved.error) throw new Error(saved.error.message);

  const latest = new Map((runs.data ?? []).map((r) => [String(r.run_date), String(r.id)]));
  const have = new Map((saved.data ?? []).map((s) => [String(s.pick_date), s]));
  const missing = [...latest].filter(([day, id]) => {
    const row = have.get(day);
    return !row || (row.status === "pending" && row.run_id !== id);
  });
  if (!missing.length) return;

  const { data: logs, error } = await db
    .from("generation_runs")
    .select("id, log")
    .in(
      "id",
      missing.map(([, id]) => id),
    );
  if (error) throw new Error(error.message);
  const logOf = new Map((logs ?? []).map((l) => [String(l.id), (l.log ?? []) as string[]]));

  for (const [day, id] of missing) {
    const game = secondOf(logOf.get(id) ?? []);
    if (game) {
      const { error: saveError } = await db
        .from("second_picks")
        .upsert({ pick_date: day, run_id: id, ...game }, { onConflict: "pick_date" });
      if (saveError) throw new Error(saveError.message);
    } else if (have.has(day)) {
      // The newer search ranked only one game, so that day has no 2nd game any more
      await db.from("second_picks").delete().eq("pick_date", day).eq("status", "pending");
    }
  }
}
