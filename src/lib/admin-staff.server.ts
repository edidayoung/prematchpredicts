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
 * Checks the bearer token from the request: a real, unexpired Supabase session,
 * a staff row (the same accounts as HQ) with an admin-site role,
 * and (unless allowed) a finished 2-step login.
 */
export async function verifyAdminStaff(
  authorization: string | null,
  { requireTwoStep }: { requireTwoStep: boolean },
): Promise<AdminStaff> {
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
  if (requireTwoStep && aal !== "aal2") throw new Error(AUTH_ERRORS.needsTwoStep);

  return {
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : "",
    role: row.admin_role,
    aal,
  };
}
