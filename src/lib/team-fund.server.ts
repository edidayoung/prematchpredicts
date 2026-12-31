import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { dayOfDate, todayWAT } from "./wat-time";
import {
  addDays,
  shiftedEnd,
  TEAM_FUND_BUCKET,
  resultOf,
  settle,
  type TeamFundPick,
  type TeamFundTracker,
  type TrackerStatus,
} from "./team-fund-rules";

/*
 * Server side of the team fund. Its tables (team_fund_*) are its own on purpose: the
 * Daily Pick settle route gives a bet to every active Edidangle tracker at the model's odds, and
 * this one must only ever use the SportyBet odds the owner typed. So it never touches that code:
 * a placed bet settles here, the next time anyone opens the tracker after the Daily Pick has a result.
 */

/** The team_fund_* tables aren't in the generated types. */
export const db = () => supabaseAdmin as unknown as SupabaseClient;

type Row = Record<string, unknown>;
const num = (v: unknown) => (v == null ? null : Number(v));

export function toTracker(r: Row): TeamFundTracker {
  return {
    id: String(r.id),
    name: String(r.name),
    bookmaker: String(r.bookmaker),
    starting_bankroll: Number(r.starting_bankroll),
    current_bankroll: Number(r.current_bankroll),
    base_stake: Number(r.base_stake),
    current_level: Number(r.current_level),
    start_date: String(r.start_date),
    end_date: String(r.end_date),
    status: r.status as TrackerStatus,
    created_at: String(r.created_at),
  };
}

const TRACKER_COLUMNS =
  "id, name, bookmaker, starting_bankroll, current_bankroll, base_stake, current_level, start_date, end_date, status, created_at";

/** One fund by its id, or null when there's no such fund. */
export async function loadTrackerById(id: string): Promise<TeamFundTracker | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data, error } = await db()
    .from("team_fund_trackers")
    .select(TRACKER_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Couldn't read the team fund: ${error.message}`);
  return data ? toTracker(data as Row) : null;
}

/** Every team fund, newest first. */
export async function listFunds(): Promise<TeamFundTracker[]> {
  const { data, error } = await db()
    .from("team_fund_trackers")
    .select(TRACKER_COLUMNS)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Couldn't read the team funds: ${error.message}`);
  return (data ?? []).map((r) => toTracker(r as Row));
}

/** The running tracker, or else the newest one (so a failed or finished test still shows). */
export async function loadTracker(): Promise<TeamFundTracker | null> {
  for (const onlyActive of [true, false]) {
    let query = db().from("team_fund_trackers").select(TRACKER_COLUMNS);
    if (onlyActive) query = query.eq("status", "active");
    const { data, error } = await query.order("created_at", { ascending: false }).limit(1);
    if (error) throw new Error(`Couldn't read the team fund: ${error.message}`);
    if (data?.[0]) return toTracker(data[0] as Row);
  }
  return null;
}

const formatLine = (line: unknown) => {
  const n = Number(line);
  return Number.isFinite(n) ? String(n) : "";
};

export function toPick(r: Row): TeamFundPick {
  const line = r.line == null ? "" : ` ${formatLine(r.line)}`;
  return {
    id: String(r.id),
    pick_date: String(r.pick_date),
    home_team: String(r.home_team),
    away_team: String(r.away_team),
    selection: `${String(r.selection)}${line}`.trim(),
    model_odds: num(r.odds),
    commence_time: String(r.commence_time),
    sport: r.sport_title == null ? null : String(r.sport_title),
    result: resultOf(r.status as string | null),
  };
}

export const PICK_COLUMNS =
  "id, pick_date, home_team, away_team, selection, line, odds, commence_time, status, sport_title";

/** Daily Picks inside the test's dates, up to today, newest first. */
export async function picksInRange(tracker: TeamFundTracker): Promise<TeamFundPick[]> {
  const today = todayWAT();
  const last = tracker.end_date < today ? tracker.end_date : today;
  if (last < tracker.start_date) return [];
  const { data, error } = await db()
    .from("daily_picks")
    .select(PICK_COLUMNS)
    .gte("pick_date", tracker.start_date)
    .lte("pick_date", last)
    .order("pick_date", { ascending: false });
  if (error) throw new Error(`Couldn't read the Daily Picks: ${error.message}`);
  return (data ?? []).map((r) => toPick(r as Row));
}

/** One line in the change log. Never throws: a missing log line mustn't undo the action. */
export async function logChange(row: {
  tracker_id: string;
  bet_id?: string | null;
  action: string;
  old_value?: string | null;
  new_value?: string | null;
  reason?: string | null;
  by_user?: string | null;
  by_email?: string | null;
}) {
  const { error } = await db().from("team_fund_changes").insert(row);
  if (error) console.error("[TEAM_FUND] Change log not written:", error.message);
}

/** The same staff audit log HQ shows. Never throws. */
export async function audit(
  staff: { userId: string; email: string },
  action: string,
  trackerId: string,
  details: Row,
) {
  const { error } = await db().from("audit_log").insert({
    actor_id: staff.userId,
    actor_email: staff.email,
    action,
    target_type: "team_fund_tracker",
    target_id: trackerId,
    details,
  });
  if (error) console.error("[TEAM_FUND] Audit log not written:", error.message);
}

/**
 * Settle placed bets whose Daily Pick now has a result, oldest first, at the SportyBet odds.
 * Only one bet is ever open at a time (the next one waits for this result), but this walks them
 * in order anyway. Each bet is claimed with "where state = placed", so two people opening the page
 * at once can't settle it twice. Then closes the test once its last day has passed.
 * Returns the tracker as it now stands.
 */
/** The end date set when the fund was made, before any day without a Daily Pick moved it. */
export async function plannedEnd(tracker: TeamFundTracker): Promise<string> {
  const { data } = await db()
    .from("team_fund_changes")
    .select("old_value")
    .eq("tracker_id", tracker.id)
    .eq("action", "end_moved")
    .order("created_at", { ascending: true })
    .limit(1);
  return (data?.[0] as Row | undefined)?.old_value
    ? String((data![0] as Row).old_value)
    : tracker.end_date;
}

/**
 * Days with no Daily Pick don't count: each one moves the end date back a day, and each move is
 * written to the change log for the team. Worked out again from the planned end every time, so it
 * never counts a day twice. Only finished days count (today may still get its pick), and a day the
 * owner chose not to place doesn't move it.
 */
export async function shiftEndDate(tracker: TeamFundTracker): Promise<TeamFundTracker> {
  if (tracker.status !== "active") return tracker;
  const yesterday = addDays(todayWAT(), -1);
  if (yesterday < tracker.start_date) return tracker;

  const { count: moved } = await db()
    .from("team_fund_changes")
    .select("id", { count: "exact", head: true })
    .eq("tracker_id", tracker.id)
    .eq("action", "end_moved");
  const planned = await plannedEnd(tracker);
  const { data: picks, error } = await db()
    .from("daily_picks")
    .select("pick_date")
    .gte("pick_date", tracker.start_date)
    .lte("pick_date", yesterday);
  if (error) throw new Error(`Couldn't read the Daily Picks: ${error.message}`);
  const pickDays = new Set((picks ?? []).map((p) => String((p as Row).pick_date)));

  const { end, missed } = shiftedEnd(tracker.start_date, planned, yesterday, pickDays);
  if (end <= tracker.end_date) return tracker; // nothing new, and it never moves earlier

  // Only one of two people opening the page at once gets to move it
  const { data: updated } = await db()
    .from("team_fund_trackers")
    .update({ end_date: end })
    .eq("id", tracker.id)
    .eq("end_date", tracker.end_date)
    .select(TRACKER_COLUMNS);
  if (!updated?.length) return (await loadTracker()) ?? tracker;

  let from = tracker.end_date;
  for (const day of missed.slice(moved ?? 0)) {
    const to = addDays(from, 1);
    await logChange({
      tracker_id: tracker.id,
      action: "end_moved",
      old_value: from,
      new_value: to,
      reason: `No Daily Pick on ${dayOfDate(day)}`,
    });
    from = to;
  }
  return toTracker(updated[0] as Row);
}

export async function settleOpenBets(tracker: TeamFundTracker): Promise<TeamFundTracker> {
  let current = tracker;
  if (current.status !== "active") return current;

  const { data: open, error } = await db()
    .from("team_fund_bets")
    .select("id, pick_id, pick_date, level, stake, odds, bankroll_before")
    .eq("tracker_id", current.id)
    .eq("state", "placed")
    .order("pick_date", { ascending: true });
  if (error) throw new Error(`Couldn't read the open bets: ${error.message}`);

  for (const bet of (open ?? []) as Row[]) {
    if (!bet.pick_id) break; // its Daily Pick was deleted: it waits for a person
    const { data: pick, error: pickError } = await db()
      .from("daily_picks")
      .select("status")
      .eq("id", String(bet.pick_id))
      .maybeSingle();
    if (pickError) throw new Error(`Couldn't read the Daily Pick: ${pickError.message}`);
    const result = resultOf((pick as Row | null)?.status as string | null);
    if (!result) break; // still waiting, and every later bet depends on it

    const s = settle({
      stake: Number(bet.stake),
      odds: Number(bet.odds),
      level: Number(bet.level),
      bankrollBefore: Number(bet.bankroll_before),
      result,
    });
    const { data: claimed, error: claimError } = await db()
      .from("team_fund_bets")
      .update({
        state: "settled",
        result,
        profit: s.profit,
        bankroll_after: s.bankrollAfter,
        settled_at: new Date().toISOString(),
      })
      .eq("id", String(bet.id))
      .eq("state", "placed")
      .select("id");
    if (claimError) throw new Error(`Couldn't settle the bet: ${claimError.message}`);
    if (!claimed?.length) return (await loadTracker()) ?? current; // someone else just did it

    const status: TrackerStatus = s.failed ? "stopped" : "active";
    const { data: updated, error: trackerError } = await db()
      .from("team_fund_trackers")
      .update({
        current_bankroll: s.bankrollAfter,
        current_level: s.nextLevel,
        base_stake: s.nextBase,
        status,
      })
      .eq("id", current.id)
      .select(TRACKER_COLUMNS)
      .single();
    if (trackerError) throw new Error(`Couldn't update the tracker: ${trackerError.message}`);
    current = toTracker(updated as Row);
    if (s.failed) {
      await logChange({
        tracker_id: current.id,
        bet_id: String(bet.id),
        action: "failed",
        new_value: `Balance ₦${s.bankrollAfter.toLocaleString("en-NG")}`,
        reason: "Money ran out",
      });
      return current;
    }
  }

  current = await shiftEndDate(current);
  if (todayWAT() > current.end_date) {
    const { count } = await db()
      .from("team_fund_bets")
      .select("id", { count: "exact", head: true })
      .eq("tracker_id", current.id)
      .eq("state", "placed");
    if (!count) {
      const { data: done } = await db()
        .from("team_fund_trackers")
        .update({ status: "finished" })
        .eq("id", current.id)
        .eq("status", "active")
        .select(TRACKER_COLUMNS);
      if (done?.length) {
        current = toTracker(done[0] as Row);
        await logChange({
          tracker_id: current.id,
          action: "finished",
          new_value: current.end_date,
        });
      }
    }
  }
  return current;
}

/** Signed links (one hour) for screenshot paths. Missing or failed ones come back as null. */
export async function signShots(paths: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(paths.filter((p): p is string => !!p))];
  const out = new Map<string, string>();
  if (!wanted.length) return out;
  const { data, error } = await db().storage.from(TEAM_FUND_BUCKET).createSignedUrls(wanted, 3600);
  if (error) {
    console.error("[TEAM_FUND] Screenshot links not made:", error.message);
    return out;
  }
  for (const item of data ?? [])
    if (item.path && item.signedUrl) out.set(item.path, item.signedUrl);
  return out;
}

const SHOT_PATH =
  /^[0-9a-f-]{36}\/\d{4}-\d{2}-\d{2}\/(placed|settled|check)-[0-9a-f-]{36}\.(png|jpg|webp)$/;

/** A screenshot path made by getProofUploadUrl for this tracker and kind, and actually uploaded. */
export async function checkShot(
  path: string,
  trackerId: string,
  kind: "placed" | "settled" | "check",
) {
  const m = SHOT_PATH.exec(path);
  if (!m || !path.startsWith(`${trackerId}/`) || m[1] !== kind)
    throw new Error("That screenshot isn't one of this tracker's uploads.");
  const { error } = await db().storage.from(TEAM_FUND_BUCKET).createSignedUrl(path, 60);
  if (error) throw new Error("The screenshot didn't finish uploading. Add it again.");
}
