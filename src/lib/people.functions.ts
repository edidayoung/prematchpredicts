import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

export type People = {
  total: number;
  /** A plan whose end date is still ahead (the status flag can lag behind it) */
  pro: number;
  monthly: number;
  twoWeek: number;
  free: number;
  neverPaid: number;
  ranOut: number;
  /** Plans that end in the next 7 days */
  ending: number;
  /** Customers' trackers that will follow the next Daily Pick */
  trackersReady: number;
  /** Sign-ups per day for the last 14 days, oldest first, by Lagos date */
  signups: { date: string; count: number }[];
};

const DAY = 86_400_000;
/** A moment as a Lagos (WAT, UTC+1 all year) calendar date. */
const watDate = (ms: number) => new Date(ms + 3_600_000).toISOString().slice(0, 10);

/**
 * Counts for the People page: plans, sign-ups and trackers. Only numbers leave the server, never
 * names or emails; accounts themselves are managed in HQ.
 */
export const getPeople = createServerFn({ method: "GET" }).handler(async (): Promise<People> => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient;

  const [users, trackers] = await Promise.all([
    db.from("user_profiles").select("created_at, subscription_plan, subscription_end_date"),
    db.from("edidangle_trackers").select("user_id, is_active, paused_at"),
  ]);
  if (users.error) throw new Error(`Couldn't read the accounts: ${users.error.message}`);
  if (trackers.error) throw new Error(`Couldn't read the trackers: ${trackers.error.message}`);

  const now = Date.now();
  const rows = (users.data ?? []) as {
    created_at: string;
    subscription_plan: string | null;
    subscription_end_date: string | null;
  }[];
  const ends = (u: (typeof rows)[number]) =>
    u.subscription_end_date ? Date.parse(u.subscription_end_date) : 0;
  const pro = rows.filter((u) => ends(u) > now);
  const free = rows.filter((u) => ends(u) <= now);

  const today = watDate(now);
  const signups = Array.from({ length: 14 }, (_, i) => {
    const date = watDate(Date.parse(`${today}T12:00:00Z`) - (13 - i) * DAY);
    return { date, count: rows.filter((u) => watDate(Date.parse(u.created_at)) === date).length };
  });

  return {
    total: rows.length,
    pro: pro.length,
    monthly: pro.filter((u) => u.subscription_plan === "one_month").length,
    twoWeek: pro.filter((u) => u.subscription_plan === "two_week").length,
    free: free.length,
    neverPaid: free.filter((u) => !u.subscription_plan).length,
    ranOut: free.filter((u) => !!u.subscription_plan).length,
    ending: pro.filter((u) => ends(u) < now + 7 * DAY).length,
    trackersReady: (
      (trackers.data ?? []) as {
        user_id: string | null;
        is_active: boolean;
        paused_at: string | null;
      }[]
    ).filter((t) => t.user_id && t.is_active && !t.paused_at).length,
    signups,
  };
});
