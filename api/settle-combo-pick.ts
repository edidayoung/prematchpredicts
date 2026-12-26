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

/*
 * A slip's result from its games, as bookmakers settle one: any lost game loses it; a void game
 * counts as odds 1.00 and drops out of the slip's odds; if every game is void the stake comes back
 * (saved as "void", shown as Push). Kept here rather than imported, as a shared import at the top
 * of these routes crashes them on Vercel.
 */
function slipResult(
  games: { id: string; odds: number | string }[],
  results: { pickId: string; status: string }[],
) {
  const given = new Map(results.map((r) => [r.pickId, r.status === "push" ? "void" : r.status]));
  const statuses = games.map((g) => given.get(g.id));
  if (statuses.some((s) => s !== "won" && s !== "lost" && s !== "void")) return null;
  const hasVoid = statuses.includes("void");
  if (statuses.includes("lost")) return { status: "lost", profit: -100, odds: null, hasVoid, given };
  const live = games.filter((_, i) => statuses[i] === "won");
  if (!live.length) return { status: "void", profit: 0, odds: null, hasVoid, given };
  const odds = Math.round(live.reduce((product, g) => product * Number(g.odds), 1) * 100) / 100;
  return { status: "won", profit: Math.round((odds - 1) * 100 * 100) / 100, odds, hasVoid, given };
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
    const { data: games, error: gamesError } = await supabase
      .from("combo_picks")
      .select("id, odds")
      .eq("slate_id", slateId);
    if (gamesError) {
      return res.status(500).json({ success: false, error: "Couldn't check the slip's games" });
    }
    if (!games?.length) {
      return res
        .status(400)
        .json({ success: false, error: "This day had no Combo, so there's nothing to settle." });
    }

    // 2. The result and profit come from the games themselves (fixed ₦100 stake)
    const result = slipResult(games, Array.isArray(pickResults) ? pickResults : []);
    if (!result) {
      return res.status(400).json({ success: false, error: "Give every leg a result first." });
    }

    // 3. Update individual pick statuses
    for (const game of games) {
      await supabase
        .from("combo_picks")
        .update({ status: result.given.get(game.id) })
        .eq("id", game.id);
    }

    // 4. Update slate with final status and profit; void legs leave the odds of the rest
    const { error: updateError } = await supabase
      .from("combo_pick_slates")
      .update({
        status: result.status,
        profit: result.profit,
        ...(result.hasVoid && result.odds !== null ? { total_odds: result.odds } : {}),
        settled_at: new Date().toISOString(),
      })
      .eq("id", slateId);

    if (updateError) {
      console.error("[SETTLE_COMBO_PICK_API] Update error:", updateError);
      return res.status(500).json({ error: "Failed to update slate" });
    }

    console.log("[SETTLE_COMBO_PICK_API] ✅ Success:", {
      asked: slateStatus,
      status: result.status,
      profit: result.profit,
    });

    return res.status(200).json({
      success: true,
      profit: result.profit,
      status: result.status,
    });
  } catch (error: any) {
    console.error("[SETTLE_COMBO_PICK_API] Error:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Settlement failed",
    });
  }
}
