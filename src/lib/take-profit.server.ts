import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { todayWAT } from "./wat-time";
import {
  amountToTake,
  isDue,
  isTurtle,
  MIN_WITHDRAWAL,
  ruleInWords,
  stakeAfterWithdrawal,
  takenOut,
  type MoneyTracker,
  type ProfitRule,
} from "./take-profit-rules";

/*
 * The one place money leaves an Edidangle test tracker: a withdrawal typed in, the Take profit
 * button, or an automatic rule. Level 1 only, never below ₦100 a stake, and the balance changes
 * only if it's still what was read (so a bet being settled at the same moment can't be overwritten
 * by this, and this is refused instead). Customers' trackers are never touched.
 */

export const db = () => supabaseAdmin as unknown as SupabaseClient;
type Row = Record<string, unknown>;

const COLUMNS =
  "id, name, user_id, created_by, mode, max_level, current_level, starting_bankroll, current_bankroll, total_deposits, total_withdrawals, base_stake, turtle_base_stake, compounding_enabled, is_active, paused_at";

export type FullTracker = MoneyTracker & {
  id: string;
  name: string;
  user_id: string | null;
  created_by: string | null;
  is_active: boolean;
  paused_at: string | null;
};

const num = (v: unknown) => Number(v ?? 0);

function toTracker(r: Row): FullTracker {
  return {
    id: String(r.id),
    name: String(r.name),
    user_id: r.user_id == null ? null : String(r.user_id),
    created_by: r.created_by == null ? null : String(r.created_by),
    mode: r.mode == null ? null : String(r.mode),
    max_level: num(r.max_level) || 6,
    current_level: num(r.current_level) || 1,
    starting_bankroll: num(r.starting_bankroll),
    current_bankroll: num(r.current_bankroll),
    total_deposits: num(r.total_deposits),
    total_withdrawals: num(r.total_withdrawals),
    base_stake: num(r.base_stake),
    turtle_base_stake: r.turtle_base_stake == null ? null : num(r.turtle_base_stake),
    compounding_enabled: Boolean(r.compounding_enabled),
    is_active: Boolean(r.is_active),
    paused_at: r.paused_at == null ? null : String(r.paused_at),
  };
}

export async function readTracker(id: string): Promise<FullTracker | null> {
  const { data, error } = await db()
    .from("edidangle_trackers")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Couldn't read the tracker: ${error.message}`);
  return data ? toTracker(data as Row) : null;
}

export type Staff = { userId: string; email: string };
export type Source = "manual" | "take_profit" | "auto";

export type Withdrawn = {
  amount: number;
  bankrollAfter: number;
  stakeBefore: number;
  stakeAfter: number;
  lowered: boolean;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Takes `amount` out of the tracker. Throws a plain-English reason when it can't. */
export async function withdraw(
  t: FullTracker,
  amount: number,
  opts: {
    source: Source;
    ruleId?: string | null;
    note?: string | null;
    acceptLower: boolean;
    staff: Staff;
  },
): Promise<Withdrawn> {
  if (t.user_id) throw new Error("This is a customer's tracker: they manage it themselves.");
  if (t.current_level !== 1) {
    throw new Error(
      `Money can only come out at level 1. It's at level ${t.current_level} right now.`,
    );
  }
  const whole = Math.floor(amount);
  if (!Number.isFinite(whole) || whole < MIN_WITHDRAWAL)
    throw new Error(`The least that can come out is ₦${MIN_WITHDRAWAL}.`);
  if (whole > t.current_bankroll) throw new Error("That's more than the balance.");

  const remaining = round2(t.current_bankroll - whole);
  const after = stakeAfterWithdrawal(t, remaining);
  if (after.tooSmall) {
    throw new Error(
      `That would bring the stake down to ₦${after.nextStake}, under the ₦${MIN_WITHDRAWAL} minimum.`,
    );
  }
  if (after.lowered && !opts.acceptLower) {
    throw new Error(
      `This lowers the stake to ₦${after.nextStake.toLocaleString("en-NG")}. Confirm to go ahead.`,
    );
  }
  const stakeBefore = isTurtle(t)
    ? (t.turtle_base_stake ?? Math.round(t.current_bankroll * 0.05))
    : t.base_stake;

  const { data: done, error } = await db()
    .from("edidangle_trackers")
    .update({
      current_bankroll: remaining,
      total_withdrawals: round2(takenOut(t) + whole),
      ...(after.baseStake != null ? { base_stake: after.baseStake } : {}),
      ...(after.turtleBaseStake != null ? { turtle_base_stake: after.turtleBaseStake } : {}),
    })
    .eq("id", t.id)
    .eq("current_bankroll", t.current_bankroll)
    .eq("current_level", 1)
    .select("id");
  if (error) throw new Error(`It wasn't taken out: ${error.message}`);
  if (!done?.length)
    throw new Error(
      "The tracker just changed (a bet may have been settled). Open it again and retry.",
    );

  const { error: logError } = await db()
    .from("edidangle_transactions")
    .insert({
      tracker_id: t.id,
      type: after.lowered ? "rebase" : "withdrawal",
      amount: whole,
      bankroll_before: t.current_bankroll,
      bankroll_after: remaining,
      base_stake_before: stakeBefore,
      base_stake_after: after.nextStake,
      note: opts.note ?? null,
      source: opts.source,
      rule_id: opts.ruleId ?? null,
    });
  if (logError) console.error("[TAKE_PROFIT] Money log not written:", logError.message);

  const { error: auditError } = await db()
    .from("audit_log")
    .insert({
      actor_id: opts.staff.userId,
      actor_email: opts.staff.email,
      action:
        opts.source === "auto"
          ? "admin.tracker.auto_take_profit"
          : opts.source === "take_profit"
            ? "admin.tracker.take_profit"
            : "admin.tracker.withdraw",
      target_type: "test_tracker",
      target_id: t.id,
      details: { name: t.name, amount: whole, lowered: after.lowered, note: opts.note ?? null },
    });
  if (auditError) console.error("[TAKE_PROFIT] Audit log not written:", auditError.message);

  return {
    amount: whole,
    bankrollAfter: remaining,
    stakeBefore,
    stakeAfter: after.nextStake,
    lowered: after.lowered,
  };
}

export function toRule(r: Row): ProfitRule {
  return {
    id: String(r.id),
    tracker_id: String(r.tracker_id),
    enabled: Boolean(r.enabled),
    trigger: r.trigger as ProfitRule["trigger"],
    weekday: r.weekday == null ? null : Number(r.weekday),
    threshold: r.threshold == null ? null : Number(r.threshold),
    take: r.take as ProfitRule["take"],
    fixed_amount: r.fixed_amount == null ? null : Number(r.fixed_amount),
    last_run_on: r.last_run_on == null ? null : String(r.last_run_on),
    created_at: String(r.created_at),
  };
}

/**
 * Runs every automatic rule that's due, tracker by tracker, oldest rule first. Called when the
 * admin opens Today or Edidangle (and after a settle refreshes the page), since balances only
 * change when a Daily Pick is settled there. Each rule is claimed for the day before it runs, so
 * two people opening the admin at once can't both run it. Never throws.
 */
export async function runDueRules(staff: Staff): Promise<{ taken: number; total: number }> {
  let taken = 0;
  let total = 0;
  try {
    const today = todayWAT();
    const { data, error } = await db()
      .from("edidangle_profit_rules")
      .select("*")
      .eq("enabled", true)
      .order("created_at", { ascending: true });
    if (error) throw error;
    const byTracker = new Map<string, ProfitRule[]>();
    for (const r of (data ?? []) as Row[]) {
      const rule = toRule(r);
      byTracker.set(rule.tracker_id, [...(byTracker.get(rule.tracker_id) ?? []), rule]);
    }
    for (const [trackerId, rules] of byTracker) {
      let t = await readTracker(trackerId);
      if (!t || t.user_id || !t.is_active || t.paused_at) continue;
      for (const rule of rules) {
        if (t.current_level !== 1) break; // not now: time rules stay due and are tried again later
        if (!isDue(rule, t, today)) continue;
        const claim = db()
          .from("edidangle_profit_rules")
          .update({ last_run_on: today })
          .eq("id", rule.id);
        const { data: claimed } = await (
          rule.last_run_on == null
            ? claim.is("last_run_on", null)
            : claim.eq("last_run_on", rule.last_run_on)
        ).select("id");
        if (!claimed?.length) continue; // someone else just ran it
        const amount = amountToTake(t, rule.take, rule.fixed_amount);
        if (amount < MIN_WITHDRAWAL) continue; // nothing to take this time; done for the period
        try {
          const w = await withdraw(t, amount, {
            source: "auto",
            ruleId: rule.id,
            note: ruleInWords(rule),
            acceptLower: true,
            staff,
          });
          taken++;
          total += w.amount;
          t = (await readTracker(trackerId)) ?? t;
        } catch (err) {
          // Give the day back, so it's tried again next time
          await db()
            .from("edidangle_profit_rules")
            .update({ last_run_on: rule.last_run_on })
            .eq("id", rule.id);
          console.error(
            `[TAKE_PROFIT] Rule ${rule.id} didn't run:`,
            err instanceof Error ? err.message : err,
          );
        }
      }
    }
  } catch (err) {
    console.error(
      "[TAKE_PROFIT] Couldn't run the automatic rules:",
      err instanceof Error ? err.message : err,
    );
  }
  return { taken, total };
}
