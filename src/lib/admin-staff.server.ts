import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { AUTH_ERRORS } from "./auth-errors";

export type AdminRole = "super_admin" | "admin";

export type AdminStaff = {
  userId: string;
  email: string;
  role: AdminRole;
  aal: "aal1" | "aal2";
};

function isAdminRole(value: unknown): value is AdminRole {
  return value === "super_admin" || value === "admin";
}

/**
 * Checks the bearer token from the request: a real, unexpired Supabase session, and a staff row
 * (the same accounts as HQ) with an admin-site role. 2-step may still be pending: callers that
 * change data also call requireTwoStep().
 *
 * There is deliberately no on/off option here: the production build once folded such a flag to
 * "always on", which stopped the sign-in pages from sending people to the 2-step page.
 */
export async function verifyAdminStaff(authorization: string | null): Promise<AdminStaff> {
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) throw new Error(AUTH_ERRORS.notSignedIn);

  // `staff` is shared with HQ and isn't in this app's generated types.
  const admin = supabaseAdmin as unknown as SupabaseClient;
  const { data, error } = await admin.auth.getClaims(token);
  if (error || !data?.claims?.sub) throw new Error(AUTH_ERRORS.notSignedIn);
  const claims = data.claims;

  const { data: row, error: rowError } = await admin
    .from("staff")
    .select("status, admin_role")
    .eq("user_id", claims.sub)
    .maybeSingle();
  if (rowError) throw new Error(`Staff check failed: ${rowError.message}`);
  // "invited" may sign in to finish setting up 2-step, as on HQ.
  const status = row?.status as string | undefined;
  if (!row || (status !== "active" && status !== "invited") || !isAdminRole(row.admin_role)) {
    throw new Error(AUTH_ERRORS.noAccess);
  }

  const aal = claims.aal === "aal2" ? "aal2" : "aal1";

  return {
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : "",
    role: row.admin_role,
    aal,
  };
}

/** Stop here unless this staff member finished 2-step in this session. */
export function requireTwoStep(staff: AdminStaff): AdminStaff {
  if (staff.aal !== "aal2") throw new Error(AUTH_ERRORS.needsTwoStep);
  return staff;
}

/** Stop here unless this is a Super admin who finished 2-step. For actions that change picks. */
export async function requireSuperAdmin(authorization: string | null): Promise<AdminStaff> {
  const staff = requireTwoStep(await verifyAdminStaff(authorization));
  if (staff.role !== "super_admin") throw new Error(AUTH_ERRORS.forbidden);
  return staff;
}
