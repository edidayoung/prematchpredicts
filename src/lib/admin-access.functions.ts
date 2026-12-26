import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

/*
 * Who can open this admin, and as what. The team itself lives in HQ (invites, removals, HQ roles);
 * this only sets staff.admin_role for people already there. Super admins only, signed in with
 * 2-step. Nobody changes their own access, the HQ owner always stays a Super admin, and every
 * change goes to the audit log. A change works from the person's next click.
 */

export type Access = "none" | "admin" | "super_admin";
export type TeamMember = {
  userId: string;
  email: string;
  hqRole: string;
  status: "active" | "invited";
  twoStep: boolean;
  access: Access;
  isYou: boolean;
  isOwner: boolean;
};

const accessOf = (value: unknown): Access =>
  value === "super_admin" ? "super_admin" : value === "admin" ? "admin" : "none";

async function forSuperAdmin() {
  const { requireSuperAdmin } = await import("./admin-staff.server");
  const staff = await requireSuperAdmin(getRequest().headers.get("authorization"));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { staff, db: supabaseAdmin as unknown as SupabaseClient };
}

/** Everyone HQ lists as active or invited, with their 2-step status and access here. */
export const getAdminAccess = createServerFn({ method: "GET" }).handler(
  async (): Promise<TeamMember[]> => {
    const { staff, db } = await forSuperAdmin();
    const { data: rows, error } = await db
      .from("staff")
      .select("user_id, role, status, admin_role, created_at")
      .in("status", ["active", "invited"])
      .order("created_at");
    if (error) throw new Error(`Couldn't read the team: ${error.message}`);

    return Promise.all(
      (rows ?? []).map(async (row) => {
        const userId = String(row.user_id);
        const [user, factors] = await Promise.all([
          db.auth.admin.getUserById(userId),
          db.auth.admin.mfa.listFactors({ userId }),
        ]);
        return {
          userId,
          email: user.data?.user?.email ?? "",
          hqRole: String(row.role),
          status: row.status === "invited" ? "invited" : "active",
          twoStep: (factors.data?.factors ?? []).some((f) => f.status === "verified"),
          access: accessOf(row.admin_role),
          isYou: userId === staff.userId,
          isOwner: row.role === "owner",
        } satisfies TeamMember;
      }),
    );
  },
);

/** Give someone on the HQ team access here, change it, or take it away. */
export const setAdminAccess = createServerFn({ method: "POST" })
  .validator((data: { userId: string; access: Access }) => data)
  .handler(async ({ data }) => {
    const { staff, db } = await forSuperAdmin();
    const next = accessOf(data.access);
    if (data.userId === staff.userId) throw new Error("You can't change your own access.");

    const { data: row, error } = await db
      .from("staff")
      .select("user_id, role, status, admin_role")
      .eq("user_id", data.userId)
      .maybeSingle();
    if (error) throw new Error(`Couldn't read their account: ${error.message}`);
    if (!row) throw new Error("They're not on the HQ team.");
    if (row.role === "owner") throw new Error("The HQ owner always keeps full access.");
    if (row.status !== "active" && row.status !== "invited") {
      throw new Error("Their HQ account is turned off. Turn it back on in HQ first.");
    }
    const before = accessOf(row.admin_role);
    if (before === next) return { access: next };

    const { error: saveError } = await db
      .from("staff")
      .update({ admin_role: next === "none" ? null : next })
      .eq("user_id", data.userId);
    if (saveError) throw new Error(`Not saved: ${saveError.message}`);

    const { data: user } = await db.auth.admin.getUserById(data.userId);
    const { error: auditError } = await db.from("audit_log").insert({
      actor_id: staff.userId,
      actor_email: staff.email,
      action: "admin.access.set",
      target_type: "staff",
      target_id: data.userId,
      details: { email: user?.user?.email ?? null, from: before, to: next },
    });
    if (auditError) console.error("[ADMIN_ACCESS] Audit log not written:", auditError.message);
    return { access: next };
  });
