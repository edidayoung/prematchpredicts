import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AUTH_ERRORS } from "./auth-errors";
import { meQuery, type Me } from "./staff.functions";

/** Only go back to a page inside this site (no //other-site tricks). */
export function safeNext(next?: string) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

/** Ask the server whether this account has an admin-site role; send it away if not. */
export async function loadMe(queryClient: QueryClient, userId: string, next?: string): Promise<Me> {
  try {
    return await queryClient.ensureQueryData(meQuery(userId));
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    if (code === AUTH_ERRORS.noAccess) throw redirect({ to: "/no-access" });
    if (code === AUTH_ERRORS.notSignedIn) throw redirect({ to: "/login", search: { next } });
    throw e;
  }
}

/** Signed in, has an admin-site role, and finished 2-step. Otherwise go to the page that fixes it. */
export async function requireAdmin(queryClient: QueryClient, next: string): Promise<Me> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw redirect({ to: "/login", search: { next } });
  const me = await loadMe(queryClient, data.session.user.id, next);
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== "aal2") throw redirect({ to: "/two-step", search: { next } });
  return me;
}

/** Sign out on this device only, and forget who was signed in. */
export async function signOutStaff(queryClient: QueryClient) {
  await supabase.auth.signOut({ scope: "local" });
  queryClient.removeQueries({ queryKey: ["me"] });
}
