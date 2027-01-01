import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type { ProfitRule, Take, Trigger } from "./take-profit-rules";

/*
 * Taking profit out of admin test trackers: a withdrawal typed in, the Take profit button, and the
 * automatic rules. Super admins can act on any test tracker, Admins only on the ones they made,
 * and nobody on a customer's tracker. Signed in with 2-step for anything that changes money.
 */

const auth = () => getRequest().headers.get("authorization");

async function allowed(trackerId: string) {
  const { requireTwoStep, verifyAdminStaff } = await import("./admin-staff.server");
  const { AUTH_ERRORS } = await import("./auth-errors");
  const staff = requireTwoStep(await verifyAdminStaff(auth()));
  const s = await import("./take-profit.server");
  const tracker = await s.readTracker(trackerId);
  if (!tracker) throw new Error("This tracker wasn't found.");
  if (tracker.user_id) throw new Error("This is a customer's tracker: they manage it themselves.");
  if (staff.role !== "super_admin" && tracker.created_by !== staff.userId)
    throw new Error(AUTH_ERRORS.forbidden);
  return { staff, tracker, s };
}

/** A tracker's automatic take-profit rules, oldest first. Any admin can see them. */
export const getProfitRules = createServerFn({ method: "GET" })
  .validator((data: { trackerId: string }) => data)
  .handler(async ({ data }): Promise<ProfitRule[]> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(auth());
    const s = await import("./take-profit.server");
    const { data: rows, error } = await s
      .db()
      .from("edidangle_profit_rules")
      .select("*")
      .eq("tracker_id", data.trackerId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(`Couldn't read the rules: ${error.message}`);
    return (rows ?? []).map((r) => s.toRule(r as Record<string, unknown>));
  });

const TRIGGERS: Trigger[] = ["every_day", "every_week", "profit_pct", "profit_amount"];
const TAKES: Take[] = ["all_profit", "half_profit", "fixed"];

type RuleInput = {
  id?: string;
  enabled: boolean;
  trigger: Trigger;
  weekday?: number | null;
  threshold?: number | null;
  take: Take;
  fixed_amount?: number | null;
};

/** Adds a rule, or changes one. */
export const saveProfitRule = createServerFn({ method: "POST" })
  .validator((data: { trackerId: string; rule: RuleInput }) => data)
  .handler(async ({ data }) => {
    const { staff, tracker, s } = await allowed(data.trackerId);
    const r = data.rule;
    if (!TRIGGERS.includes(r.trigger)) throw new Error("Pick when it should run.");
    if (!TAKES.includes(r.take)) throw new Error("Pick how much it should take.");
    const weekday = r.trigger === "every_week" ? Number(r.weekday) : null;
    if (
      r.trigger === "every_week" &&
      !(Number.isInteger(weekday) && weekday! >= 0 && weekday! <= 6)
    )
      throw new Error("Pick a day of the week.");
    const threshold =
      r.trigger === "profit_pct" || r.trigger === "profit_amount" ? Number(r.threshold) : null;
    if (threshold !== null && !(threshold > 0))
      throw new Error("Enter the profit it should wait for.");
    if (r.trigger === "profit_pct" && threshold! > 1000)
      throw new Error("Keep the percentage under 1,000%.");
    const fixed = r.take === "fixed" ? Math.floor(Number(r.fixed_amount)) : null;
    if (fixed !== null && !(fixed >= 100)) throw new Error("A fixed amount must be at least ₦100.");

    const values = {
      enabled: !!r.enabled,
      trigger: r.trigger,
      weekday,
      threshold,
      take: r.take,
      fixed_amount: fixed,
    };
    if (r.id) {
      const { data: done, error } = await s
        .db()
        .from("edidangle_profit_rules")
        .update(values)
        .eq("id", r.id)
        .eq("tracker_id", tracker.id)
        .select("id");
      if (error) throw new Error(`It wasn't saved: ${error.message}`);
      if (!done?.length) throw new Error("That rule wasn't found.");
    } else {
      const { count } = await s
        .db()
        .from("edidangle_profit_rules")
        .select("id", { count: "exact", head: true })
        .eq("tracker_id", tracker.id);
      if ((count ?? 0) >= 5) throw new Error("A tracker can have up to 5 rules.");
      const { error } = await s
        .db()
        .from("edidangle_profit_rules")
        .insert({ ...values, tracker_id: tracker.id, created_by: staff.userId });
      if (error) throw new Error(`It wasn't saved: ${error.message}`);
    }
    return { ok: true };
  });

/** Removes a rule. Money it already took stays in the history. */
export const deleteProfitRule = createServerFn({ method: "POST" })
  .validator((data: { trackerId: string; ruleId: string }) => data)
  .handler(async ({ data }) => {
    const { tracker, s } = await allowed(data.trackerId);
    const { error } = await s
      .db()
      .from("edidangle_profit_rules")
      .delete()
      .eq("id", data.ruleId)
      .eq("tracker_id", tracker.id);
    if (error) throw new Error(`It wasn't removed: ${error.message}`);
    return { ok: true };
  });

/** The Take profit button: all of the profit above the money put in, half of it, or a set amount. */
export const takeProfitNow = createServerFn({ method: "POST" })
  .validator((data: { trackerId: string; take: Take; amount?: number }) => data)
  .handler(async ({ data }) => {
    const { staff, tracker, s } = await allowed(data.trackerId);
    const { amountToTake, MIN_WITHDRAWAL } = await import("./take-profit-rules");
    if (!TAKES.includes(data.take)) throw new Error("Pick how much to take.");
    const amount = amountToTake(tracker, data.take, data.amount);
    if (amount < MIN_WITHDRAWAL)
      throw new Error("There's no profit above the money put in to take right now.");
    return s.withdraw(tracker, amount, { source: "take_profit", acceptLower: true, staff });
  });

/** A withdrawal typed in. If it would lower the stake, the page asks first and sends acceptLower. */
export const withdrawMoney = createServerFn({ method: "POST" })
  .validator((data: { trackerId: string; amount: number; acceptLower?: boolean }) => data)
  .handler(async ({ data }) => {
    const { staff, tracker, s } = await allowed(data.trackerId);
    return s.withdraw(tracker, Number(data.amount), {
      source: "manual",
      acceptLower: !!data.acceptLower,
      staff,
    });
  });

/**
 * Runs the automatic rules that are due. The admin calls this when Today or Edidangle opens.
 * Any signed-in admin can trigger it (it only does what the rules say). Never throws.
 */
export const runProfitRules = createServerFn({ method: "POST" }).handler(async () => {
  try {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    const staff = await verifyAdminStaff(auth());
    const s = await import("./take-profit.server");
    return await s.runDueRules({ userId: staff.userId, email: staff.email });
  } catch {
    return { taken: 0, total: 0 };
  }
});
