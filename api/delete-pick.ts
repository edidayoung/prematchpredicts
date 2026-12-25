/**
 * API Endpoint: delete a waiting pick from the Picks page.
 *   POST { model: "daily" | "support" | "combo", id }
 * Only waiting picks: trackers move only when a pick is settled, so a waiting pick can go cleanly.
 * A settled pick is refused (its result can be changed instead). Every delete is written to the
 * audit log. Super admins only, signed in with 2-step.
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type Staff = { id: string; email: string };
const SLATES = { support: ["support_pick_slates", "support_picks"], combo: ["combo_pick_slates", "combo_picks"] } as const;

/*
 * The Super admin who sent the request (signed in with 2-step on a staff account shared with HQ),
 * or null. Kept here rather than imported, as a shared import at the top of these routes crashes
 * them on Vercel.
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

const settledError = "This pick is already settled, so it can't be deleted. Change its result instead.";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).json({ success: false, error: "Method not allowed" });
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(500).json({ success: false, error: "Server configuration error" });
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const staff = await superAdmin(admin, req.headers.authorization);
  if (!staff) return res.status(401).json({ success: false, error: "This isn't available on your account." });

  const { model, id } = (req.body ?? {}) as { model?: string; id?: string };
  if (!id || (model !== "daily" && model !== "support" && model !== "combo")) {
    return res.status(400).json({ success: false, error: "Missing pick" });
  }

  let details: Record<string, unknown>;
  if (model === "daily") {
    const { data: pick } = await admin
      .from("daily_picks")
      .select("id, pick_date, status, home_team, away_team, selection, line, odds")
      .eq("id", id)
      .maybeSingle();
    if (!pick) return res.status(404).json({ success: false, error: "This pick wasn't found." });
    if (pick.status !== "pending") return res.status(400).json({ success: false, error: settledError });
    // A waiting pick has no tracker bets; check anyway, so nothing can be left behind
    const { data: bets } = await admin.from("edidangle_bets").select("id").eq("pick_id", id).limit(1);
    if (bets && bets.length > 0) return res.status(400).json({ success: false, error: settledError });
    const { error } = await admin.from("daily_picks").delete().eq("id", id);
    if (error) return res.status(500).json({ success: false, error: error.message });
    details = {
      pick_date: pick.pick_date,
      match: `${pick.away_team} @ ${pick.home_team}`,
      pick: `${pick.selection} ${pick.line} @ ${pick.odds}`,
    };
  } else {
    const [slateTable, legTable] = SLATES[model];
    const { data: slate } = await admin
      .from(slateTable)
      .select("id, slate_date, status, total_odds")
      .eq("id", id)
      .maybeSingle();
    if (!slate) return res.status(404).json({ success: false, error: "This pick wasn't found." });
    if (slate.status !== "pending") return res.status(400).json({ success: false, error: settledError });
    const { data: legs } = await admin.from(legTable).select("home_team, away_team, selection").eq("slate_id", id);
    // Legs first: they point at the slip
    const { error: legError } = await admin.from(legTable).delete().eq("slate_id", id);
    if (legError) return res.status(500).json({ success: false, error: legError.message });
    const { error } = await admin.from(slateTable).delete().eq("id", id);
    if (error) return res.status(500).json({ success: false, error: error.message });
    details = {
      slate_date: slate.slate_date,
      total_odds: slate.total_odds,
      legs: (legs ?? []).map((leg) => `${leg.home_team} v ${leg.away_team}: ${leg.selection}`),
    };
  }

  // The audit log never blocks the delete; a failure only shows in the server log
  const { error: auditError } = await admin.from("audit_log").insert({
    actor_id: staff.id,
    actor_email: staff.email,
    action: "admin.pick.delete",
    target_type: `${model}_pick`,
    target_id: id,
    details,
  });
  if (auditError) console.error("[DELETE_PICK] Audit log not written:", auditError.message);

  return res.status(200).json({ success: true });
}
