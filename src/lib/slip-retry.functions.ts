import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { todayWAT } from "./wat-time";

/**
 * When today's Support or Combo search found nothing, it saves an empty slip so pages don't search
 * again all day. This takes that empty slip away, and the page then reloads, which searches once
 * more. Only an empty, waiting slip from today can go: never one with games or a result. Super
 * admins only, signed in with 2-step, and every use goes to the audit log.
 */
export const searchSlipAgain = createServerFn({ method: "POST" })
  .validator((data: { model: "support" | "combo" }) => data)
  .handler(async ({ data }) => {
    const { requireSuperAdmin } = await import("./admin-staff.server");
    const staff = await requireSuperAdmin(getRequest().headers.get("authorization"));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    const kind = data.model === "combo" ? "combo" : "support";
    const date = todayWAT();

    const { data: slate, error } = await db
      .from(`${kind}_pick_slates`)
      .select("id, status")
      .eq("slate_date", date)
      .maybeSingle();
    if (error) throw new Error(`Couldn't read today's slip: ${error.message}`);
    // Nothing saved yet: the reload searches by itself
    if (!slate) return { removed: false };
    if (slate.status !== "pending") throw new Error("Today's slip already has a result.");

    const { count, error: countError } = await db
      .from(`${kind}_picks`)
      .select("id", { count: "exact", head: true })
      .eq("slate_id", slate.id);
    if (countError) throw new Error(`Couldn't check today's slip: ${countError.message}`);
    if (count) throw new Error("Today's slip already has games.");

    const { error: deleteError } = await db
      .from(`${kind}_pick_slates`)
      .delete()
      .eq("id", slate.id)
      .eq("status", "pending");
    if (deleteError) throw new Error(`It didn't clear: ${deleteError.message}`);

    const { error: auditError } = await db.from("audit_log").insert({
      actor_id: staff.userId,
      actor_email: staff.email,
      action: "admin.slip.search_again",
      target_type: `${kind}_pick`,
      target_id: slate.id,
      details: { slate_date: date },
    });
    if (auditError) console.error("[SEARCH_AGAIN] Audit log not written:", auditError.message);
    return { removed: true };
  });
