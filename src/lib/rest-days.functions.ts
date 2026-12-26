import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { addDays, daysBetween, LONGEST_BREAK, type RestDay } from "./rest-days";
import { todayWAT } from "./wat-time";

/*
 * Rest days: every admin can see them, only Super admins (signed in with 2-step) can change them.
 * Past days stay as they were, since customers have already seen them. Changes go to the audit log.
 */

/** The database, for a Super admin only. */
async function forSuperAdmin() {
  const { requireSuperAdmin } = await import("./admin-staff.server");
  const staff = await requireSuperAdmin(getRequest().headers.get("authorization"));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { staff, db: supabaseAdmin as unknown as SupabaseClient };
}

async function audit(
  db: SupabaseClient,
  staff: { userId: string; email: string },
  action: string,
  days: string[],
  details: Record<string, unknown>,
) {
  const { error } = await db.from("audit_log").insert({
    actor_id: staff.userId,
    actor_email: staff.email,
    action,
    target_type: "rest_day",
    target_id: days[0],
    details: { ...details, days },
  });
  if (error) console.error("[REST_DAYS] Audit log not written:", error.message);
}

const isDate = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) &&
  addDays(value, 0) === value;

/** Every rest day, and the days from today on that already have a Daily Pick (so can't be one). */
export const getRestDays = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ days: RestDay[]; picked: string[] }> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;

    const [rest, picks] = await Promise.all([
      db.from("rest_days").select("day, title, reason, icon").order("day"),
      db.from("daily_picks").select("pick_date").gte("pick_date", todayWAT()),
    ]);
    if (rest.error) throw new Error(`Couldn't read the rest days: ${rest.error.message}`);
    if (picks.error) throw new Error(`Couldn't read the Daily Picks: ${picks.error.message}`);
    return {
      days: (rest.data ?? []) as RestDay[],
      picked: (picks.data ?? []).map((p) => String(p.pick_date)),
    };
  },
);

/** Mark a day, or every day from one to another, as a rest day. Days already marked are kept. */
export const addRestDays = createServerFn({ method: "POST" })
  .validator(
    (data: { from: string; to: string; title: string; reason: string; icon: RestDay["icon"] }) =>
      data,
  )
  .handler(async ({ data }) => {
    const { staff, db } = await forSuperAdmin();
    const title = String(data.title ?? "").trim();
    const reason = String(data.reason ?? "").trim();
    const icon = data.icon === "snow" ? "snow" : "moon";
    if (!isDate(data.from) || !isDate(data.to) || data.to < data.from)
      throw new Error("Choose the days first.");
    if (data.from < todayWAT()) throw new Error("A rest day can't be in the past.");
    if (data.to >= addDays(data.from, LONGEST_BREAK))
      throw new Error(`A break can be up to ${LONGEST_BREAK} days.`);
    if (!title || title.length > 40) throw new Error("Give it a title, up to 40 letters.");
    if (!reason || reason.length > 300) throw new Error("Give a reason, up to 300 letters.");

    const { data: picks, error: picksError } = await db
      .from("daily_picks")
      .select("pick_date")
      .gte("pick_date", data.from)
      .lte("pick_date", data.to);
    if (picksError) throw new Error(`Couldn't check the Daily Picks: ${picksError.message}`);
    if (picks?.length) throw new Error("One of those days already has a Daily Pick.");

    const { data: added, error } = await db
      .from("rest_days")
      .upsert(
        daysBetween(data.from, data.to).map((day) => ({
          day,
          title,
          reason,
          icon,
          created_by: staff.userId,
        })),
        { onConflict: "day", ignoreDuplicates: true },
      )
      .select("day");
    if (error) throw new Error(`Not saved: ${error.message}`);
    const days = (added ?? []).map((row) => String(row.day)).sort();
    if (days.length) await audit(db, staff, "admin.rest_day.add", days, { title, reason });
    return { added: days.length };
  });

/** Take rest days away again, from today on. */
export const removeRestDays = createServerFn({ method: "POST" })
  .validator((data: { days: string[] }) => data)
  .handler(async ({ data }) => {
    const { staff, db } = await forSuperAdmin();
    const days = (Array.isArray(data.days) ? data.days : []).filter(isDate);
    if (!days.length) throw new Error("Choose the days first.");
    if (days.some((day) => day < todayWAT())) throw new Error("Past rest days stay as they are.");

    const { data: gone, error } = await db
      .from("rest_days")
      .delete()
      .in("day", days)
      .select("day, title");
    if (error) throw new Error(`Not removed: ${error.message}`);
    const removed = (gone ?? []).map((row) => String(row.day)).sort();
    if (removed.length)
      await audit(db, staff, "admin.rest_day.remove", removed, { title: gone?.[0]?.title });
    return { removed: removed.length };
  });
