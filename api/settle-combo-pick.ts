/**
 * API Route: Settle Combo Pick Slate
 * Updates Combo Pick slate and individual pick statuses
 * Calculates profit based on fixed ₦100 stake
 */

import type { VercelRequest, VercelResponse} from "@vercel/node";
import { createClient as createStaffClient } from "@supabase/supabase-js";

/*
 * Whether a request comes from a Super admin who finished 2-step (the staff accounts shared with
 * HQ). The page sends the staff session as a bearer token. Kept here rather than imported, as a
 * shared import at the top of these routes crashes them on Vercel.
 */
async function isSuperAdmin(authorization: string | undefined): Promise<boolean> {
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !url || !key) return false;
  try {
    const admin = createStaffClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await admin.auth.getClaims(token);
    const claims = data?.claims;
    if (!claims?.sub || claims.aal !== "aal2") return false;
    const { data: row } = await admin
      .from("staff")
      .select("status, admin_role")
      .eq("user_id", claims.sub)
      .maybeSingle();
    return row?.admin_role === "super_admin" && (row.status === "active" || row.status === "invited");
  } catch {
    return false;
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Only allow POST
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!(await isSuperAdmin(req.headers.authorization))) {
    return res.status(401).json({ error: "This isn't available on your account." });
  }

  try {
    const { createClient } = await import("@supabase/supabase-js");
    
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({ error: "Missing environment variables" });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    // Get data from request body
    const { slateId, slateStatus, pickResults } = req.body;

    console.log("[SETTLE_COMBO_PICK_API] Received:", { slateId, slateStatus, pickResults });

    if (!slateId || !slateStatus || !pickResults) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    // 1. Get the slate details
    const { data: slate, error: slateError } = await supabase
      .from("combo_pick_slates")
      .select("*")
      .eq("id", slateId)
      .single();

    if (slateError || !slate) {
      console.error("[SETTLE_COMBO_PICK_API] Slate not found:", slateError);
      return res.status(404).json({ error: "Slate not found" });
    }

    // An empty slip marks a day the search found nothing; settling it would count a win from nothing
    const { count: games, error: gamesError } = await supabase
      .from("combo_picks")
      .select("id", { count: "exact", head: true })
      .eq("slate_id", slateId);
    if (gamesError) {
      return res.status(500).json({ success: false, error: "Couldn't check the slip's games" });
    }
    if (!games) {
      return res
        .status(400)
        .json({ success: false, error: "This day had no Combo, so there's nothing to settle." });
    }

    // 2. Calculate profit (fixed ₦100 stake for Combo Pick)
    const STAKE = 100;
    let profit = 0;
    const totalOdds = Number(slate.total_odds);

    if (slateStatus === "won") {
      profit = STAKE * (totalOdds - 1); // Net profit
    } else if (slateStatus === "lost") {
      profit = -STAKE; // Lost the stake
    }

    // 3. Update individual pick statuses
    for (const pickResult of pickResults) {
      await supabase
        .from("combo_picks")
        .update({ status: pickResult.status })
        .eq("id", pickResult.pickId);
    }

    // 4. Update slate with final status and profit
    const { error: updateError } = await supabase
      .from("combo_pick_slates")
      .update({
        status: slateStatus,
        profit: Math.round(profit * 100) / 100,
        settled_at: new Date().toISOString(),
      })
      .eq("id", slateId);

    if (updateError) {
      console.error("[SETTLE_COMBO_PICK_API] Update error:", updateError);
      return res.status(500).json({ error: "Failed to update slate" });
    }

    console.log("[SETTLE_COMBO_PICK_API] ✅ Success:", { slateStatus, profit });

    return res.status(200).json({
      success: true,
      profit: Math.round(profit * 100) / 100,
      status: slateStatus,
    });
  } catch (error: any) {
    console.error("[SETTLE_COMBO_PICK_API] Error:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Settlement failed",
    });
  }
}
