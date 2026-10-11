/**
 * API endpoint for updating the selected pick for a rollover tracker
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { createClient } = await import("@supabase/supabase-js");
    
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({ error: "Missing environment variables" });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    const { trackerId, pickId } = req.body;

    console.log("[UPDATE_ROLLOVER_PICK_API] Tracker:", trackerId, "Pick:", pickId);

    if (!trackerId) {
      return res.status(400).json({ error: "Missing trackerId" });
    }

    // Verify tracker exists and is active
    const { data: tracker, error: trackerError } = await supabase
      .from("rollover_trackers")
      .select("*")
      .eq("id", trackerId)
      .single();

    if (trackerError || !tracker) {
      console.error("[UPDATE_ROLLOVER_PICK_API] Tracker not found:", trackerError);
      return res.status(404).json({ error: "Tracker not found" });
    }

    if (tracker.is_busted) {
      return res.status(400).json({ error: "Cannot update busted tracker" });
    }

    // If pickId is provided, verify it exists and is pending
    if (pickId) {
      const { data: pick, error: pickError } = await supabase
        .from("daily_picks")
        .select("*")
        .eq("id", pickId)
        .single();

      if (pickError || !pick) {
        console.error("[UPDATE_ROLLOVER_PICK_API] Pick not found:", pickError);
        return res.status(404).json({ error: "Pick not found" });
      }

      if (pick.status !== "pending") {
        return res.status(400).json({ 
          error: "Pick must be pending (not yet settled)",
          pickStatus: pick.status 
        });
      }
    }

    // Update the tracker
    const { error: updateError } = await supabase
      .from("rollover_trackers")
      .update({ selected_pick_id: pickId })
      .eq("id", trackerId);

    if (updateError) {
      console.error("[UPDATE_ROLLOVER_PICK_API] Update error:", updateError);
      return res.status(500).json({ error: "Failed to update tracker" });
    }

    console.log("[UPDATE_ROLLOVER_PICK_API] ✅ Success");

    return res.status(200).json({
      success: true,
      message: pickId ? "Pick selected successfully" : "Pick selection cleared",
    });
  } catch (error: any) {
    console.error("[UPDATE_ROLLOVER_PICK_API] Error:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Internal server error",
    });
  }
}
