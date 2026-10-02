/**
 * API Route: Delete Kelly Tracker
 * Deletes a Kelly tracker and all associated bets
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { trackerId } = req.body;

    // Validation
    if (!trackerId || typeof trackerId !== "string") {
      return res.status(400).json({ error: "Tracker ID is required" });
    }

    // Initialize Supabase Admin Client
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("[DELETE_KELLY] Missing Supabase credentials");
      return res.status(500).json({ error: "Server configuration error" });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    console.log(`[DELETE_KELLY] Deleting tracker: ${trackerId}`);

    // Delete Kelly tracker (CASCADE will delete associated kelly_bets)
    const { error } = await supabase
      .from("kelly_trackers")
      .delete()
      .eq("id", trackerId);

    if (error) {
      console.error("[DELETE_KELLY] Error deleting tracker:", error);
      return res.status(500).json({ error: "Failed to delete tracker" });
    }

    console.log(`[DELETE_KELLY] ✅ Successfully deleted tracker: ${trackerId}`);

    return res.status(200).json({ success: true });
  } catch (err: any) {
    console.error("[DELETE_KELLY] Unexpected error:", err);
    return res.status(500).json({ error: err.message || "Internal server error" });
  }
}
