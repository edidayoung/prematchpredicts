import type { SupabaseClient } from "@supabase/supabase-js";
import { SECOND_SINCE, secondOf } from "./second-picks";

const ODDS = "https://api.the-odds-api.com/v4/sports";
const PATIENCE = 6000;

const LOOK_BACK = 14 * 86_400_000;

/**
 * Saves the 2nd game of each recent search that made a pick and has none saved yet, read from the
 * search's own log. If a day's pick was made again, its 2nd game follows the newer search while it
 * still has no result.
 */
export async function syncSecondPicks(db: SupabaseClient): Promise<void> {
  await saveNewGames(db);
  await saveKickoffs(db);
}

async function saveNewGames(db: SupabaseClient): Promise<void> {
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
        .upsert(
          { pick_date: day, run_id: id, ...game, commence_time: null },
          { onConflict: "pick_date" },
        );
      if (saveError) throw new Error(saveError.message);
    } else if (have.has(day)) {
      // The newer search ranked only one game, so that day has no 2nd game any more
      await db.from("second_picks").delete().eq("pick_date", day).eq("status", "pending");
    }
  }
}

/**
 * Kick-off times for games still to be played that don't have one. A search's log doesn't say when
 * a game starts, but the Odds API lists its games for free: neither call here spends a credit.
 */
async function saveKickoffs(db: SupabaseClient): Promise<void> {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const { data: rows, error } = await db
    .from("second_picks")
    .select("pick_date, sport_title, away_team, home_team")
    .eq("status", "pending")
    .is("commence_time", null)
    .gte("pick_date", yesterday);
  if (error) throw new Error(error.message);
  if (!rows?.length) return;

  const sports = await oddsApi<{ key: string; title: string }[]>("");
  for (const row of rows) {
    const key = sports?.find((s) => s.title === row.sport_title)?.key;
    const games = key
      ? await oddsApi<{ away_team: string; home_team: string; commence_time: string }[]>(
          `/${key}/events`,
        )
      : null;
    // The same two teams can meet again soon, so it's the earliest game listed
    const game = games
      ?.filter((g) => g.away_team === row.away_team && g.home_team === row.home_team)
      .sort((a, b) => a.commence_time.localeCompare(b.commence_time))[0];
    if (!game) continue;
    const { error: saveError } = await db
      .from("second_picks")
      .update({ commence_time: game.commence_time })
      .eq("pick_date", row.pick_date);
    if (saveError) throw new Error(saveError.message);
  }
}

/** A free Odds API list, or null when it can't be read. */
async function oddsApi<T>(path: string): Promise<T | null> {
  const key = process.env["ODDS_API_KEY"];
  if (!key) return null;
  try {
    const answer = await fetch(`${ODDS}${path}?apiKey=${encodeURIComponent(key)}`, {
      signal: AbortSignal.timeout(PATIENCE),
    });
    return answer.ok ? ((await answer.json()) as T) : null;
  } catch {
    return null;
  }
}
