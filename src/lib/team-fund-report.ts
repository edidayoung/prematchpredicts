import { MAX_LEVEL, STATUS_LABEL, type TeamFundView } from "./team-fund-rules";
import { clockWAT, dayOfDate, dayWAT } from "./wat-time";

/*
 * A team fund as one CSV file (opens in Excel), so the team can keep their own copy: the summary,
 * every bet, the change log and the Sunday balance checks. Screenshots are "yes" / "no" only: their
 * links expire after an hour and shouldn't travel around in a file.
 */

/** A CSV cell: quoted when the text holds a comma, a quote or a line break. */
function cell(value: string | number | null | undefined): string {
  if (value == null) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
const line = (...values: (string | number | null | undefined)[]) => values.map(cell).join(",");
const naira = (n: number | null | undefined) =>
  n == null ? "" : (Math.round(n * 100) / 100).toFixed(2);

function tipGap(minutes: number | null) {
  if (minutes == null) return "";
  const m = Math.abs(minutes);
  const text = m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  return minutes >= 0 ? `${text} before` : `${text} after (late)`;
}

const CHANGE_NAMES: Record<string, string> = {
  not_placed: "Not placed",
  odds_fixed: "Odds fixed",
  settled_shot_replaced: "Settled ticket screenshot replaced",
  failed: "FAILED · Money ran out",
  finished: "Finished",
  end_moved: "End date moved",
};

export function teamFundReport(view: TeamFundView, now: Date = new Date()): string {
  const t = view.tracker;
  if (!t) return "";
  const s = view.stats;
  const moved = view.changes.filter((c) => c.action === "end_moved").length;
  const out: string[] = [
    line("Team fund report", t.name),
    line("Bookmaker", t.bookmaker),
    line("Rules", `Normal · ${MAX_LEVEL} levels · Compounding on · Every Daily Pick`),
    line(
      "Dates",
      `${dayOfDate(t.start_date)} – ${dayOfDate(t.end_date)}${moved ? ` (moved ${moved} ${moved === 1 ? "day" : "days"} for days with no Daily Pick)` : ""}`,
    ),
    line("Status", STATUS_LABEL[t.status]),
    line("Started with (₦)", naira(t.starting_bankroll)),
    line("Balance (₦)", naira(t.current_bankroll)),
    line("Profit (₦)", naira(s.profit)),
    line("Profit (%)", ((s.profit / t.starting_bankroll) * 100).toFixed(2)),
    line("Record", `${s.wins} won · ${s.losses} lost · ${s.voids} void · ${s.skipped} not placed`),
    line("Proof", `${s.proofComplete} of ${s.settled} settled bets have the settled ticket`),
    line("Downloaded", `${dayWAT(now)} ${clockWAT(now)} WAT`),
    "",
    "EVERY BET",
    line(
      "Day",
      "Game",
      "Pick",
      "Level",
      "Stake (₦)",
      "Model odds",
      "SportyBet odds",
      "Logged at (WAT)",
      "Logged vs tip-off",
      "Result",
      "Profit (₦)",
      "Balance after (₦)",
      "Not placed because",
      "Ticket screenshot",
      "Settled ticket screenshot",
    ),
  ];
  for (const b of [...view.bets].sort((a, c) => a.pick_date.localeCompare(c.pick_date))) {
    const skipped = b.state === "not_placed";
    out.push(
      line(
        b.pick_date,
        `${b.home_team} vs ${b.away_team}`,
        b.selection,
        b.level,
        naira(b.stake),
        b.model_odds?.toFixed(2),
        b.odds?.toFixed(2),
        b.placed_at ? `${dayWAT(b.placed_at)} ${clockWAT(b.placed_at)}` : "",
        tipGap(b.minutesBeforeTip),
        skipped
          ? "Not placed"
          : b.state === "placed"
            ? "Waiting"
            : b.result === "void"
              ? "Void"
              : b.result === "won"
                ? "Won"
                : "Lost",
        naira(b.profit),
        naira(b.bankroll_after),
        b.not_placed_reason,
        skipped ? "" : b.placedShotUrl || b.placed_at ? "yes" : "no",
        skipped ? "" : b.settledShotUrl || b.settled_shot_at ? "yes" : "no",
      ),
    );
  }
  out.push("", "CHANGE LOG", line("When (WAT)", "Change", "From", "To", "Reason", "By"));
  for (const c of [...view.changes].reverse()) {
    out.push(
      line(
        `${dayWAT(c.created_at)} ${clockWAT(c.created_at)}`,
        CHANGE_NAMES[c.action] ?? c.action,
        c.old_value,
        c.new_value,
        c.reason,
        c.by_email ?? "automatic",
      ),
    );
  }
  out.push(
    "",
    "SUNDAY BALANCE CHECKS",
    line("Day", "SportyBet balance (₦)", "Tracker balance (₦)", "Difference (₦)"),
  );
  for (const k of [...view.checks].sort((a, c) => a.check_date.localeCompare(c.check_date))) {
    out.push(
      line(
        k.check_date,
        naira(k.sportybet_balance),
        naira(k.tracker_balance),
        naira(k.sportybet_balance - k.tracker_balance),
      ),
    );
  }
  return out.join("\n");
}

/** The file name: the fund's name and today's date. */
export function teamFundReportName(view: TeamFundView, now: Date = new Date()): string {
  const slug = (view.tracker?.name ?? "team-fund")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `team-fund-${slug || "report"}-${now.toISOString().slice(0, 10)}.csv`;
}
