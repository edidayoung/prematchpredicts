/**
 * API Endpoint: fix the latest settled Daily Pick when it was settled with the wrong result.
 *   GET  ?pickId=…   whether it can be fixed, and how many trackers it touches (reads only)
 *   POST { pickId, status, finalTotal }   runs admin_fix_daily_pick, which does the whole fix
 *        in one go (the pick, every tracker that bet on it, and an audit log entry), or nothing
 * Super admins only, signed in with 2-step.
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type Staff = { id: string; email: string };

/*
 * The Super admin who sent the request (signed in with 2-step on a staff account shared with HQ),
 * or null. The page sends the staff session as a bearer token. Kept here rather than imported, as a
 * shared import at the top of these routes crashes them on Vercel.
 */
async function superAdmin(admin: SupabaseClient, authorization: string | undefined): Promise<Staff | null> {
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  try {
    const { data } = await admin.auth.getClaims(token);
    const claims = data?.claims;
    if (!claims?.sub || claims.aal !== "aal2") return null;
    const { data: row } = await admin
      .from("staff")
      .select("status, admin_role")
      .eq("user_id", claims.sub)
      .maybeSingle();
    if (row?.admin_role !== "super_admin" || (row.status !== "active" && row.status !== "invited")) return null;
    return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : "" };
  } catch {
    return null;
  }
}

/** Same rules the database function enforces, read ahead of time so the page can explain. */
async function preview(admin: SupabaseClient, pickId: string) {
  const { data: pick } = await admin
    .from("daily_picks")
    .select("id, pick_date, status, settled_at")
    .eq("id", pickId)
    .maybeSingle();
  if (!pick) return { canFix: false, reason: "This pick wasn't found.", trackers: 0, customers: 0 };
  if (pick.status === "pending") return { canFix: false, reason: "This pick hasn't been settled yet.", trackers: 0, customers: 0 };

  const { data: newer } = await admin
    .from("daily_picks")
    .select("id")
    .neq("status", "pending")
    .neq("id", pickId)
    .gt("pick_date", pick.pick_date)
    .limit(1);
  if (newer && newer.length > 0) {
    return {
      canFix: false,
      reason: "Only the latest settled Daily Pick can be fixed here, because later stakes depend on this result.",
      trackers: 0,
    };
  }

  const { data: bets } = await admin.from("edidangle_bets").select("tracker_id, settled_at").eq("pick_id", pickId);
  const list = bets ?? [];
  const last = list.reduce<string | null>((max, b) => (b.settled_at && (!max || b.settled_at > max) ? b.settled_at : max), null);
  if (list.length > 0 && last) {
    const { data: later } = await admin
      .from("edidangle_bets")
      .select("id")
      .in("tracker_id", list.map((b) => b.tracker_id))
      .neq("pick_id", pickId)
      .gt("settled_at", last)
      .limit(1);
    if (later && later.length > 0) {
      return { canFix: false, reason: "A tracker already has bets after this pick, so it can't be fixed here.", trackers: 0, customers: 0 };
    }
  }
  // Customers' trackers have an owner; the admin's test trackers don't
  const { data: owners } = list.length
    ? await admin.from("edidangle_trackers").select("id, user_id").in("id", list.map((b) => b.tracker_id))
    : { data: [] as { id: string; user_id: string | null }[] };
  const customers = (owners ?? []).filter((t) => t.user_id).length;
  return { canFix: true, reason: null, trackers: list.length, customers };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(500).json({ success: false, error: "Server configuration error" });
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const staff = await superAdmin(admin, req.headers.authorization);
  if (!staff) return res.status(401).json({ success: false, error: "This isn't available on your account." });

  if (req.method === "GET") {
    const pickId = typeof req.query.pickId === "string" ? req.query.pickId : "";
    if (!pickId) return res.status(400).json({ success: false, error: "Missing pick" });
    return res.status(200).json({ success: true, ...(await preview(admin, pickId)) });
  }

  const { pickId, status, finalTotal } = (req.body ?? {}) as {
    pickId?: string;
    status?: string;
    finalTotal?: number | null;
  };
  if (!pickId || !status || !["won", "lost", "void"].includes(status)) {
    return res.status(400).json({ success: false, error: "Missing pick or result" });
  }
  const { data, error } = await admin.rpc("admin_fix_daily_pick", {
    p_pick_id: pickId,
    p_new_status: status,
    p_final_total: typeof finalTotal === "number" ? finalTotal : null,
    p_actor_id: staff.id,
    p_actor_email: staff.email,
  });
  if (error) return res.status(400).json({ success: false, error: error.message });
  return res.status(200).json({ success: true, ...(data as Record<string, unknown>) });
}
