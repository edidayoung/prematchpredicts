/**
 * API Endpoint: Get ALL Pending Support Pick Slates (for admin settlement)
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("[SUPPORT_PICK_PENDING] Missing Supabase credentials");
      return res.status(500).json({ error: "Server configuration error" });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    console.log(`[SUPPORT_PICK_PENDING] Fetching all pending slates...`);

    // Get all pending Support Pick slates
    const { data: slates, error: slatesError } = await supabase
      .from("support_pick_slates")
      .select("*")
      .eq("status", "pending")
      .order("slate_date", { ascending: true });

    if (slatesError) {
      console.error("[SUPPORT_PICK_PENDING] Error fetching slates:", slatesError);
      return res.status(500).json({ error: "Failed to fetch pending slates" });
    }

    if (!slates || slates.length === 0) {
      console.log(`[SUPPORT_PICK_PENDING] No pending slates found`);
      return res.status(200).json({ success: true, slates: [] });
    }

    // Get all picks for these slates
    const slateIds = slates.map((s) => s.id);
    const { data: picks, error: picksError } = await supabase
      .from("support_picks")
      .select("*")
      .in("slate_id", slateIds)
      .order("kickoff", { ascending: true });

    if (picksError) {
      console.error("[SUPPORT_PICK_PENDING] Error fetching picks:", picksError);
      return res.status(500).json({ error: "Failed to fetch picks" });
    }

    console.log(`[SUPPORT_PICK_PENDING] ✅ Found ${slates.length} pending slates`);

    // Group picks by slate
    const result = slates.map((slate) => ({
      slate,
      picks: (picks || []).filter((p) => p.slate_id === slate.id),
    }));

    return res.status(200).json({
      success: true,
      slates: result,
    });
  } catch (error: any) {
    console.error("[SUPPORT_PICK_PENDING] ❌ CRITICAL ERROR:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Internal server error",
    });
  }
}
