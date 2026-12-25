/**
 * API Route: Settle Support Pick Slate
 * Updates Support Pick slate and individual pick statuses
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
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

    console.log("[SETTLE_SUPPORT_PICK_API] Received:", { slateId, slateStatus, pickResults });

    if (!slateId || !slateStatus || !pickResults) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    // 1. Get the slate details
    const { data: slate, error: slateError } = await supabase
      .from("support_pick_slates")
      .select("*")
      .eq("id", slateId)
      .single();

    if (slateError || !slate) {
      console.error("[SETTLE_SUPPORT_PICK_API] Slate not found:", slateError);
      return res.status(404).json({ error: "Slate not found" });
    }

    // 2. Get all picks for this slate
    const { data: picks } = await supabase
      .from("support_picks")
      .select("*")
      .eq("slate_id", slateId);

    if (!picks || picks.length === 0) {
      console.error("[SETTLE_SUPPORT_PICK_API] No picks found");
      return res.status(404).json({ error: "No picks found for this slate" });
    }

    // 3. Calculate profit with fixed ₦100 stake
    const FIXED_STAKE = 100;
    let profit = 0;
    const totalOdds = Number(slate.total_odds);

    if (slateStatus === "won") {
      profit = FIXED_STAKE * (totalOdds - 1); // Net profit
    } else if (slateStatus === "lost") {
      profit = -FIXED_STAKE; // Lost the stake
    }

    // 4. Update individual pick statuses
    for (const pickResult of pickResults) {
      await supabase
        .from("support_picks")
        .update({ status: pickResult.status })
        .eq("id", pickResult.pickId);
    }

    // 5. Update slate with final status and profit
    await supabase
      .from("support_pick_slates")
      .update({
        status: slateStatus,
        profit: Math.round(profit * 100) / 100,
      })
      .eq("id", slateId);

    console.log("[SETTLE_SUPPORT_PICK_API] ✅ Success:", { slateStatus, profit });

    return res.status(200).json({
      success: true,
      profit: Math.round(profit * 100) / 100,
      status: slateStatus,
    });
  } catch (error: any) {
    console.error("[SETTLE_SUPPORT_PICK_API] Error:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Settlement failed",
    });
  }
}
