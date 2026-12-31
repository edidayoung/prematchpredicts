import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import {
  baseFor,
  ladder,
  MIN_BANKROLL,
  TEAM_FUND_BUCKET,
  settle,
  stakeAt,
  type TeamFundBet,
  type TeamFundChange,
  type TeamFundCheck,
  type TeamFundNext,
  type TeamFundPick,
  type TeamFundStats,
  type TeamFundTracker,
  type TeamFundView,
  type TrackerStatus,
} from "./team-fund-rules";
import { dayWAT, todayWAT } from "./wat-time";

/*
 * The team fund (the team's SportyBet test). Every admin can open it; only the owner
 * (a Super admin with 2-step) can create it, log bets, add screenshots or fix a mistake, and every
 * fix needs a reason that the team sees in the change log. Nothing is ever deleted.
 */

type Row = Record<string, unknown>;
const num = (v: unknown) => (v == null ? null : Number(v));
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const auth = () => getRequest().headers.get("authorization");

async function owner() {
  const { requireSuperAdmin } = await import("./admin-staff.server");
  return requireSuperAdmin(auth());
}

function cleanOdds(value: unknown): number {
  const n = Math.round(Number(value) * 100) / 100;
  if (!Number.isFinite(n) || n <= 1 || n >= 100)
    throw new Error("Enter the SportyBet odds, like 2.05.");
  return n;
}

function cleanReason(value: unknown, what = "a reason"): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (s.length < 3) throw new Error(`Write ${what} (a few words).`);
  if (s.length > 300) throw new Error("Keep the reason under 300 characters.");
  return s;
}

const pickLabel = (p: { home_team: string; away_team: string; selection: string }) =>
  `${p.home_team} vs ${p.away_team} · ${p.selection}`;

function toBet(r: Row, urls: Map<string, string>): TeamFundBet {
  const placedAt = r.placed_at == null ? null : String(r.placed_at);
  const tip = new Date(String(r.commence_time)).getTime();
  const minutes = placedAt ? Math.round((tip - new Date(placedAt).getTime()) / 60000) : null;
  return {
    id: String(r.id),
    pick_id: r.pick_id == null ? null : String(r.pick_id),
    pick_date: String(r.pick_date),
    home_team: String(r.home_team),
    away_team: String(r.away_team),
    selection: String(r.selection),
    model_odds: num(r.model_odds),
    commence_time: String(r.commence_time),
    state: r.state as TeamFundBet["state"],
    level: num(r.level),
    stake: num(r.stake),
    odds: num(r.odds),
    placed_at: placedAt,
    not_placed_reason: r.not_placed_reason == null ? null : String(r.not_placed_reason),
    result: (r.result ?? null) as TeamFundBet["result"],
    profit: num(r.profit),
    bankroll_before: num(r.bankroll_before),
    bankroll_after: num(r.bankroll_after),
    settled_at: r.settled_at == null ? null : String(r.settled_at),
    settled_shot_at: r.settled_shot_at == null ? null : String(r.settled_shot_at),
    created_at: String(r.created_at),
    placedShotUrl: r.placed_shot ? (urls.get(String(r.placed_shot)) ?? null) : null,
    settledShotUrl: r.settled_shot ? (urls.get(String(r.settled_shot)) ?? null) : null,
    late: minutes != null && minutes < 0,
    minutesBeforeTip: minutes,
  };
}

function statsOf(bets: TeamFundBet[], profit: number): TeamFundStats {
  const settled = bets.filter((b) => b.state === "settled");
  const priced = bets.filter((b) => b.odds != null && b.model_odds != null);
  const gap = priced.length
    ? Math.round(
        (priced.reduce((a, b) => a + (b.odds! - b.model_odds!), 0) / priced.length) * 100,
      ) / 100
    : null;
  const extra = settled
    .filter((b) => b.result === "won" && b.model_odds != null)
    .reduce((a, b) => a + b.stake! * (b.odds! - b.model_odds!), 0);
  return {
    wins: settled.filter((b) => b.result === "won").length,
    losses: settled.filter((b) => b.result === "lost").length,
    voids: settled.filter((b) => b.result === "void").length,
    skipped: bets.filter((b) => b.state === "not_placed").length,
    profit,
    oddsGap: gap,
    extraFromOdds: Math.round(extra),
    settled: settled.length,
    proofComplete: settled.filter((b) => b.settledShotUrl || b.settled_shot_at).length,
  };
}

const EMPTY_STATS: TeamFundStats = {
  wins: 0,
  losses: 0,
  voids: 0,
  skipped: 0,
  profit: 0,
  oddsGap: null,
  extraFromOdds: 0,
  settled: 0,
  proofComplete: 0,
};

/** Everything the tracker page and the Trackers card show. Settles a finished bet first. */
export const getTeamFund = createServerFn({ method: "GET" })
  .validator((data: { fundId?: string } | undefined) => data ?? {})
  .handler(async ({ data }): Promise<TeamFundView> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    const staff = await verifyAdminStaff(auth());
    const isOwner = staff.role === "super_admin" && staff.aal === "aal2";
    const s = await import("./team-fund.server");

    // The newest fund is the one that can change; any older one opens read only
    const newest = await s.loadTracker();
    let found = newest;
    if (data.fundId && data.fundId !== newest?.id) {
      found = await s.loadTrackerById(data.fundId);
      if (!found) throw new Error("That team fund wasn't found.");
    }
    if (!found) {
      return {
        tracker: null,
        canEdit: isOwner,
        ladder: [],
        bets: [],
        changes: [],
        checks: [],
        next: null,
        missing: [],
        stats: EMPTY_STATS,
        funds: [],
        past: false,
      };
    }
    const past = found.id !== newest?.id;
    const canEdit = isOwner && !past;
    const tracker = past ? found : await s.settleOpenBets(found);
    const db = s.db();
    const [betsRes, changesRes, checksRes, picks, allFunds] = await Promise.all([
      db
        .from("team_fund_bets")
        .select("*")
        .eq("tracker_id", tracker.id)
        .order("pick_date", { ascending: false }),
      db
        .from("team_fund_changes")
        .select("id, bet_id, action, old_value, new_value, reason, by_email, created_at")
        .eq("tracker_id", tracker.id)
        .order("created_at", { ascending: false })
        .limit(200),
      db
        .from("team_fund_balance_checks")
        .select("*")
        .eq("tracker_id", tracker.id)
        .order("check_date", { ascending: false }),
      s.picksInRange(tracker),
      s.listFunds(),
    ]);
    for (const r of [betsRes, changesRes, checksRes]) {
      if (r.error) throw new Error(`Couldn't read the team fund: ${r.error.message}`);
    }
    const betRows = (betsRes.data ?? []) as Row[];
    const checkRows = (checksRes.data ?? []) as Row[];
    const urls = await s.signShots([
      ...betRows.flatMap((r) => [r.placed_shot as string | null, r.settled_shot as string | null]),
      ...checkRows.map((r) => r.shot as string | null),
    ]);
    const bets = betRows.map((r) => toBet(r, urls));

    const checks: TeamFundCheck[] = checkRows.map((r) => ({
      id: String(r.id),
      check_date: String(r.check_date),
      sportybet_balance: Number(r.sportybet_balance),
      tracker_balance: Number(r.tracker_balance),
      created_at: String(r.created_at),
      shotUrl: urls.get(String(r.shot)) ?? null,
    }));

    // Days with a Daily Pick but no record yet
    const recorded = new Set(bets.map((b) => b.pick_date));
    let unrecorded = picks.filter((p) => !recorded.has(p.pick_date));
    if (tracker.status === "stopped") {
      const lastBet = bets.find((b) => b.state !== "not_placed")?.pick_date ?? tracker.start_date;
      unrecorded = unrecorded.filter((p) => p.pick_date < lastBet);
    }

    let next: TeamFundNext | null = null;
    const latest = picks[0];
    if (
      tracker.status === "active" &&
      latest &&
      !recorded.has(latest.pick_date) &&
      (latest.pick_date === todayWAT() || !latest.result)
    ) {
      const open = bets.find((b) => b.state === "placed");
      const stake = stakeAt(tracker.base_stake, tracker.current_level);
      const blocked = latest.result
        ? "The result is already in, so it can't be logged as placed now."
        : open
          ? `Waiting for ${dayWAT(open.commence_time)}'s result first: this stake depends on it.`
          : stake > tracker.current_bankroll
            ? "The balance can't cover this stake."
            : null;
      next = { pick: latest, level: tracker.current_level, stake, blocked };
    }
    const missing: TeamFundPick[] = unrecorded.filter((p) => p.pick_date !== next?.pick.pick_date);

    return {
      tracker,
      canEdit,
      ladder: ladder(tracker.base_stake),
      bets,
      changes: (changesRes.data ?? []) as TeamFundChange[],
      checks,
      next,
      missing,
      stats: statsOf(
        bets,
        Math.round((tracker.current_bankroll - tracker.starting_bankroll) * 100) / 100,
      ),
      funds: allFunds.map((f) => ({
        id: f.id,
        name: f.name,
        status: f.status,
        start_date: f.start_date,
        end_date: f.end_date,
        starting_bankroll: f.starting_bankroll,
        current_bankroll: f.current_bankroll,
        created_at: f.created_at,
        current: f.id === newest?.id,
      })),
      past,
    };
  });

/** Start the test. Rules are locked: Normal, 6 levels, compounding on. One running at a time. */
export const createTeamFundTracker = createServerFn({ method: "POST" })
  .validator(
    (data: { name: string; startingBankroll: number; startDate: string; endDate: string }) => data,
  )
  .handler(async ({ data }) => {
    const staff = await owner();
    const s = await import("./team-fund.server");
    const name = typeof data.name === "string" ? data.name.trim() : "";
    if (name.length < 1 || name.length > 60)
      throw new Error("Give it a name (up to 60 characters).");
    const bankroll = Math.floor(Number(data.startingBankroll));
    if (!Number.isFinite(bankroll) || bankroll < MIN_BANKROLL || bankroll > 100_000_000) {
      throw new Error(
        `The starting money must be at least ₦${MIN_BANKROLL.toLocaleString("en-NG")}.`,
      );
    }
    if (!DATE.test(data.startDate) || !DATE.test(data.endDate) || data.endDate <= data.startDate) {
      throw new Error("Pick a start date and a later end date.");
    }
    const running = await s.loadTracker();
    if (running?.status === "active") throw new Error("A team fund is already running.");

    const { data: made, error } = await s
      .db()
      .from("team_fund_trackers")
      .insert({
        name,
        starting_bankroll: bankroll,
        current_bankroll: bankroll,
        base_stake: baseFor(bankroll),
        current_level: 1,
        start_date: data.startDate,
        end_date: data.endDate,
        created_by: staff.userId,
      })
      .select("id")
      .single();
    if (error) throw new Error(`It wasn't created: ${error.message}`);
    const id = String((made as Row).id);
    await s.audit(staff, "admin.team_fund.create", id, {
      name,
      bankroll,
      start: data.startDate,
      end: data.endDate,
    });
    return { id };
  });

const SHOT_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/**
 * A one-time upload link for a screenshot, straight from the browser into the private bucket.
 * kind: "placed" (the ticket), "settled" (the settled ticket) or "check" (Sunday balance).
 */
export const getProofUploadUrl = createServerFn({ method: "POST" })
  .validator(
    (data: { kind: "placed" | "settled" | "check"; date: string; contentType: string }) => data,
  )
  .handler(async ({ data }) => {
    await owner();
    const s = await import("./team-fund.server");
    const ext = SHOT_TYPES[data.contentType];
    if (!ext) throw new Error("Use a PNG, JPEG or WebP screenshot.");
    if (!["placed", "settled", "check"].includes(data.kind)) throw new Error("Unknown screenshot.");
    const date = data.kind === "check" ? todayWAT() : data.date;
    if (!DATE.test(date)) throw new Error("Unknown day.");
    const tracker = await s.loadTracker();
    if (!tracker) throw new Error("There's no team fund yet.");
    const path = `${tracker.id}/${date}/${data.kind}-${crypto.randomUUID()}.${ext}`;
    const { data: signed, error } = await s
      .db()
      .storage.from(TEAM_FUND_BUCKET)
      .createSignedUploadUrl(path);
    if (error || !signed)
      throw new Error(`Upload link not made: ${error?.message ?? "unknown error"}`);
    return { path: signed.path, token: signed.token };
  });

async function readPick(pickId: string) {
  const s = await import("./team-fund.server");
  const { data, error } = await s
    .db()
    .from("daily_picks")
    .select(s.PICK_COLUMNS)
    .eq("id", pickId)
    .maybeSingle();
  if (error) throw new Error(`Couldn't read the Daily Pick: ${error.message}`);
  if (!data) throw new Error("That Daily Pick wasn't found.");
  return s.toPick(data as Row);
}

async function hasRecord(trackerId: string, pickDate: string) {
  const s = await import("./team-fund.server");
  const { count, error } = await s
    .db()
    .from("team_fund_bets")
    .select("id", { count: "exact", head: true })
    .eq("tracker_id", trackerId)
    .eq("pick_date", pickDate);
  if (error) throw new Error(`Couldn't check the day: ${error.message}`);
  return (count ?? 0) > 0;
}

/** "I placed it": the SportyBet odds and the ticket screenshot. The server stamps the time. */
export const markTeamFundPlaced = createServerFn({ method: "POST" })
  .validator((data: { pickId: string; odds: number; shotPath: string }) => data)
  .handler(async ({ data }) => {
    const staff = await owner();
    const s = await import("./team-fund.server");
    const found = await s.loadTracker();
    if (!found || found.status !== "active") throw new Error("There's no running team fund.");
    const tracker = await s.settleOpenBets(found);
    if (tracker.status !== "active") throw new Error("The test has ended.");

    const pick = await readPick(data.pickId);
    if (
      pick.pick_date < tracker.start_date ||
      pick.pick_date > tracker.end_date ||
      pick.pick_date > todayWAT()
    ) {
      throw new Error("This Daily Pick is outside the test's dates.");
    }
    if (pick.result)
      throw new Error("The result is already in, so it can't be logged as placed now.");
    if (await hasRecord(tracker.id, pick.pick_date))
      throw new Error("This day already has a record.");
    const { count: open } = await s
      .db()
      .from("team_fund_bets")
      .select("id", { count: "exact", head: true })
      .eq("tracker_id", tracker.id)
      .eq("state", "placed");
    if (open) throw new Error("The last bet hasn't got its result yet: this stake depends on it.");

    const odds = cleanOdds(data.odds);
    if (!data.shotPath?.includes(`/${pick.pick_date}/`))
      throw new Error("That screenshot is for another day.");
    await s.checkShot(data.shotPath, tracker.id, "placed");
    const stake = stakeAt(tracker.base_stake, tracker.current_level);
    if (stake > tracker.current_bankroll) throw new Error("The balance can't cover this stake.");

    const { error } = await s.db().from("team_fund_bets").insert({
      tracker_id: tracker.id,
      pick_id: pick.id,
      pick_date: pick.pick_date,
      home_team: pick.home_team,
      away_team: pick.away_team,
      selection: pick.selection,
      model_odds: pick.model_odds,
      commence_time: pick.commence_time,
      state: "placed",
      level: tracker.current_level,
      stake,
      odds,
      placed_at: new Date().toISOString(),
      placed_shot: data.shotPath,
      bankroll_before: tracker.current_bankroll,
    });
    if (error) throw new Error(`It wasn't saved: ${error.message}`);
    await s.audit(staff, "admin.team_fund.placed", tracker.id, {
      day: pick.pick_date,
      odds,
      stake,
    });
    return { ok: true };
  });

/** A Daily Pick that wasn't placed. Needs a reason; the level stays the same. */
export const markTeamFundNotPlaced = createServerFn({ method: "POST" })
  .validator((data: { pickId: string; reason: string }) => data)
  .handler(async ({ data }) => {
    const staff = await owner();
    const s = await import("./team-fund.server");
    const tracker = await s.loadTracker();
    if (!tracker) throw new Error("There's no team fund yet.");
    const reason = cleanReason(data.reason, "why it wasn't placed");
    const pick = await readPick(data.pickId);
    if (
      pick.pick_date < tracker.start_date ||
      pick.pick_date > tracker.end_date ||
      pick.pick_date > todayWAT()
    ) {
      throw new Error("This Daily Pick is outside the test's dates.");
    }
    if (await hasRecord(tracker.id, pick.pick_date))
      throw new Error("This day already has a record.");

    const { data: made, error } = await s
      .db()
      .from("team_fund_bets")
      .insert({
        tracker_id: tracker.id,
        pick_id: pick.id,
        pick_date: pick.pick_date,
        home_team: pick.home_team,
        away_team: pick.away_team,
        selection: pick.selection,
        model_odds: pick.model_odds,
        commence_time: pick.commence_time,
        state: "not_placed",
        not_placed_reason: reason,
      })
      .select("id")
      .single();
    if (error) throw new Error(`It wasn't saved: ${error.message}`);
    await s.logChange({
      tracker_id: tracker.id,
      bet_id: String((made as Row).id),
      action: "not_placed",
      new_value: pickLabel(pick),
      reason,
      by_user: staff.userId,
      by_email: staff.email,
    });
    await s.audit(staff, "admin.team_fund.not_placed", tracker.id, {
      day: pick.pick_date,
      reason,
    });
    return { ok: true };
  });

async function readBet(betId: string, trackerId: string) {
  const s = await import("./team-fund.server");
  const { data, error } = await s
    .db()
    .from("team_fund_bets")
    .select("*")
    .eq("id", betId)
    .eq("tracker_id", trackerId)
    .maybeSingle();
  if (error) throw new Error(`Couldn't read the bet: ${error.message}`);
  if (!data) throw new Error("That bet wasn't found.");
  return data as Row;
}

/** The settled-ticket screenshot. Replacing one needs a reason. */
export const addTeamFundSettledShot = createServerFn({ method: "POST" })
  .validator((data: { betId: string; shotPath: string; reason?: string }) => data)
  .handler(async ({ data }) => {
    const staff = await owner();
    const s = await import("./team-fund.server");
    const tracker = await s.loadTracker();
    if (!tracker) throw new Error("There's no team fund yet.");
    const bet = await readBet(data.betId, tracker.id);
    if (bet.state === "not_placed") throw new Error("This day wasn't placed.");
    if (new Date(String(bet.commence_time)).getTime() > Date.now())
      throw new Error("The game hasn't started yet.");
    if (!data.shotPath?.includes(`/${String(bet.pick_date)}/`))
      throw new Error("That screenshot is for another day.");
    await s.checkShot(data.shotPath, tracker.id, "settled");

    const replacing = !!bet.settled_shot;
    const reason = replacing ? cleanReason(data.reason, "why it's being replaced") : null;
    const { error } = await s
      .db()
      .from("team_fund_bets")
      .update({ settled_shot: data.shotPath, settled_shot_at: new Date().toISOString() })
      .eq("id", String(bet.id));
    if (error) throw new Error(`It wasn't saved: ${error.message}`);
    if (replacing) {
      await s.logChange({
        tracker_id: tracker.id,
        bet_id: String(bet.id),
        action: "settled_shot_replaced",
        old_value: bet.settled_shot_at ? String(bet.settled_shot_at) : null,
        reason,
        by_user: staff.userId,
        by_email: staff.email,
      });
    }
    await s.audit(staff, "admin.team_fund.settled_shot", tracker.id, {
      day: bet.pick_date,
      replacing,
    });
    return { ok: true };
  });

/**
 * Fix mistyped odds, with a reason. Before the result: just the odds. After it: only the latest
 * bet, and its profit, the balance and the next stake are worked out again.
 */
export const fixTeamFundOdds = createServerFn({ method: "POST" })
  .validator((data: { betId: string; odds: number; reason: string }) => data)
  .handler(async ({ data }) => {
    const staff = await owner();
    const s = await import("./team-fund.server");
    const tracker = await s.loadTracker();
    if (!tracker) throw new Error("There's no team fund yet.");
    const reason = cleanReason(data.reason);
    const odds = cleanOdds(data.odds);
    const bet = await readBet(data.betId, tracker.id);
    const oldOdds = Number(bet.odds);
    if (bet.state === "not_placed") throw new Error("This day wasn't placed.");
    if (odds === oldOdds) throw new Error("Those are the same odds.");

    if (bet.state === "placed") {
      const { data: done, error } = await s
        .db()
        .from("team_fund_bets")
        .update({ odds })
        .eq("id", String(bet.id))
        .eq("state", "placed")
        .select("id");
      if (error) throw new Error(`It wasn't fixed: ${error.message}`);
      if (!done?.length) throw new Error("It just got its result. Open the page again and retry.");
    } else {
      const { count } = await s
        .db()
        .from("team_fund_bets")
        .select("id", { count: "exact", head: true })
        .eq("tracker_id", tracker.id)
        .gt("pick_date", String(bet.pick_date));
      if (count) throw new Error("Only the latest bet can be fixed after its result.");
      if (Number(bet.bankroll_after) !== tracker.current_bankroll) {
        throw new Error("The balance has moved since this bet, so it can't be fixed here.");
      }
      const r = settle({
        stake: Number(bet.stake),
        odds,
        level: Number(bet.level),
        bankrollBefore: Number(bet.bankroll_before),
        result: bet.result as "won" | "lost" | "void",
      });
      const { error } = await s
        .db()
        .from("team_fund_bets")
        .update({ odds, profit: r.profit, bankroll_after: r.bankrollAfter })
        .eq("id", String(bet.id));
      if (error) throw new Error(`It wasn't fixed: ${error.message}`);
      const status: TrackerStatus =
        tracker.status === "finished" ? "finished" : r.failed ? "stopped" : "active";
      const { error: trackerError } = await s
        .db()
        .from("team_fund_trackers")
        .update({
          current_bankroll: r.bankrollAfter,
          current_level: r.nextLevel,
          base_stake: r.nextBase,
          status,
        })
        .eq("id", tracker.id);
      if (trackerError) throw new Error(`The tracker wasn't updated: ${trackerError.message}`);
    }
    await s.logChange({
      tracker_id: tracker.id,
      bet_id: String(bet.id),
      action: "odds_fixed",
      old_value: oldOdds.toFixed(2),
      new_value: odds.toFixed(2),
      reason,
      by_user: staff.userId,
      by_email: staff.email,
    });
    await s.audit(staff, "admin.team_fund.odds_fixed", tracker.id, {
      day: bet.pick_date,
      from: oldOdds,
      to: odds,
      reason,
    });
    return { ok: true };
  });

/** Sunday balance check: the SportyBet balance with a screenshot, next to the tracker's. */
export const addTeamFundBalanceCheck = createServerFn({ method: "POST" })
  .validator((data: { sportybetBalance: number; shotPath: string }) => data)
  .handler(async ({ data }) => {
    const staff = await owner();
    const s = await import("./team-fund.server");
    const found = await s.loadTracker();
    if (!found) throw new Error("There's no team fund yet.");
    const tracker = await s.settleOpenBets(found);
    const balance = Math.round(Number(data.sportybetBalance) * 100) / 100;
    if (!Number.isFinite(balance) || balance < 0) throw new Error("Enter the SportyBet balance.");
    const today = todayWAT();
    if (!data.shotPath?.includes(`/${today}/`))
      throw new Error("That screenshot is for another day.");
    await s.checkShot(data.shotPath, tracker.id, "check");

    const { error } = await s.db().from("team_fund_balance_checks").insert({
      tracker_id: tracker.id,
      check_date: today,
      sportybet_balance: balance,
      tracker_balance: tracker.current_bankroll,
      shot: data.shotPath,
    });
    if (error) {
      if (error.code === "23505") throw new Error("Today's balance check is already in.");
      throw new Error(`It wasn't saved: ${error.message}`);
    }
    await s.audit(staff, "admin.team_fund.balance_check", tracker.id, {
      day: today,
      balance,
      tracker: tracker.current_bankroll,
    });
    return { ok: true };
  });

/** What the Edidangle list's pinned card says about today. */
export type TeamFundToday =
  | { kind: "starts"; date: string }
  | { kind: "todo" | "missing" | "none" | "failed" | "finished" }
  | { kind: "placed"; odds: number }
  | { kind: "skipped"; level: number }
  | { kind: "won" | "lost" | "void"; profit: number };

export type TeamFundCard = {
  tracker: Pick<
    TeamFundTracker,
    | "id"
    | "name"
    | "bookmaker"
    | "starting_bankroll"
    | "current_bankroll"
    | "current_level"
    | "start_date"
    | "end_date"
    | "status"
  > | null;
  /** The owner can start one (Super admin with 2-step, and none running). */
  canCreate: boolean;
  today: TeamFundToday;
  proof: { complete: number; settled: number };
  /** Days that had a Daily Pick so far, out of the days planned at the start. */
  days: { done: number; planned: number };
};

/** The small version for the Edidangle list. Settles a finished bet first, like the page does. */
export const getTeamFundCard = createServerFn({ method: "GET" }).handler(
  async (): Promise<TeamFundCard> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    const staff = await verifyAdminStaff(auth());
    const isOwner = staff.role === "super_admin" && staff.aal === "aal2";
    const s = await import("./team-fund.server");
    const found = await s.loadTracker();
    if (!found)
      return {
        tracker: null,
        canCreate: isOwner,
        today: { kind: "none" },
        proof: { complete: 0, settled: 0 },
        days: { done: 0, planned: 0 },
      };

    const t = await s.settleOpenBets(found);
    const [betsRes, picks, planned] = await Promise.all([
      s
        .db()
        .from("team_fund_bets")
        .select("pick_date, state, odds, result, profit, settled_shot")
        .eq("tracker_id", t.id)
        .order("pick_date", { ascending: false }),
      s.picksInRange(t),
      s.plannedEnd(t),
    ]);
    if (betsRes.error)
      throw new Error(`Couldn't read the team fund's bets: ${betsRes.error.message}`);
    const rows = (betsRes.data ?? []) as Row[];
    const settled = rows.filter((r) => r.state === "settled");
    const latest = rows[0];
    const pick = picks[0];

    let today: TeamFundToday;
    if (t.status === "stopped") today = { kind: "failed" };
    else if (t.status === "finished") today = { kind: "finished" };
    else if (todayWAT() < t.start_date) today = { kind: "starts", date: t.start_date };
    else if (
      pick &&
      pick.pick_date !== latest?.pick_date &&
      !rows.some((r) => r.pick_date === pick.pick_date)
    ) {
      today = { kind: pick.result ? "missing" : "todo" };
    } else if (!latest) today = { kind: "none" };
    else if (latest.state === "placed") today = { kind: "placed", odds: Number(latest.odds) };
    else if (latest.state === "not_placed") today = { kind: "skipped", level: t.current_level };
    else today = { kind: latest.result as "won" | "lost" | "void", profit: Number(latest.profit) };

    return {
      tracker: {
        id: t.id,
        name: t.name,
        bookmaker: t.bookmaker,
        starting_bankroll: t.starting_bankroll,
        current_bankroll: t.current_bankroll,
        current_level: t.current_level,
        start_date: t.start_date,
        end_date: t.end_date,
        status: t.status,
      },
      canCreate: isOwner && t.status !== "active",
      today,
      proof: { complete: settled.filter((r) => r.settled_shot).length, settled: settled.length },
      days: {
        done: picks.length,
        planned:
          Math.round(
            (Date.parse(`${planned}T12:00:00Z`) - Date.parse(`${t.start_date}T12:00:00Z`)) /
              86_400_000,
          ) + 1,
      },
    };
  },
);
