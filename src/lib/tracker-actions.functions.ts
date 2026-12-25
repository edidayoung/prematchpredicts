import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

/*
 * Pausing and deleting test trackers. Super admins can do it to any test tracker, Admins only to
 * the ones they made, and nobody to a customer's tracker (customers manage their own). Signed in
 * with 2-step. Every change is written to the audit log.
 */

type Tracker = {
  id: string;
  name: string;
  user_id: string | null;
  created_by: string | null;
  paused_at: string | null;
};

async function allowed(trackerId: string) {
  const { requireTwoStep, verifyAdminStaff } = await import("./admin-staff.server");
  const { AUTH_ERRORS } = await import("./auth-errors");
  const staff = requireTwoStep(await verifyAdminStaff(getRequest().headers.get("authorization")));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient;

  const { data, error } = await db
    .from("edidangle_trackers")
    .select("id, name, user_id, created_by, paused_at")
    .eq("id", trackerId)
    .maybeSingle();
  if (error) throw new Error(`Couldn't read the tracker: ${error.message}`);
  const tracker = data as Tracker | null;
  if (!tracker) throw new Error("This tracker wasn't found.");
  if (tracker.user_id) throw new Error("This is a customer's tracker: they manage it themselves.");
  if (staff.role !== "super_admin" && tracker.created_by !== staff.userId) {
    throw new Error(AUTH_ERRORS.forbidden);
  }
  return { staff, tracker, db };
}

async function audit(
  db: SupabaseClient,
  staff: { userId: string; email: string },
  action: string,
  tracker: Tracker,
) {
  const { error } = await db.from("audit_log").insert({
    actor_id: staff.userId,
    actor_email: staff.email,
    action,
    target_type: "test_tracker",
    target_id: tracker.id,
    details: { name: tracker.name },
  });
  if (error) console.error("[TRACKER_ACTIONS] Audit log not written:", error.message);
}

/** Pause (skips Daily Picks until resumed) or resume a test tracker. */
export const setTrackerPaused = createServerFn({ method: "POST" })
  .validator((data: { trackerId: string; paused: boolean }) => data)
  .handler(async ({ data }) => {
    const { staff, tracker, db } = await allowed(data.trackerId);
    if (data.paused) {
      const { error } = await db
        .from("edidangle_trackers")
        .update({ is_active: false, paused_at: new Date().toISOString() })
        .eq("id", tracker.id);
      if (error) throw new Error(`It wasn't paused: ${error.message}`);
      await audit(db, staff, "admin.tracker.pause", tracker);
    } else {
      // Only a paused tracker resumes here; one that stopped (couldn't cover a stake) stays stopped
      if (!tracker.paused_at) throw new Error("This tracker isn't paused.");
      const { error } = await db
        .from("edidangle_trackers")
        .update({ is_active: true, paused_at: null })
        .eq("id", tracker.id);
      if (error) throw new Error(`It wasn't resumed: ${error.message}`);
      await audit(db, staff, "admin.tracker.resume", tracker);
    }
    return { ok: true };
  });

/** Delete a test tracker, with its bets and deposits. */
export const deleteTestTracker = createServerFn({ method: "POST" })
  .validator((data: { trackerId: string }) => data)
  .handler(async ({ data }) => {
    const { staff, tracker, db } = await allowed(data.trackerId);
    const { error } = await db.from("edidangle_trackers").delete().eq("id", tracker.id);
    if (error) throw new Error(`It wasn't deleted: ${error.message}`);
    await audit(db, staff, "admin.tracker.delete", tracker);
    return { ok: true };
  });
