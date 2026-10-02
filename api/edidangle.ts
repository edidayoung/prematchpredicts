import type { VercelRequest, VercelResponse } from "@vercel/node";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { createClient } = await import("@supabase/supabase-js");
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: "Missing environment variables" });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  // Determine action from body
  const { action, name, startingBankroll, trackerId } = req.body;

  if (action === "create") {
    // CREATE TRACKER
    const MIN_BANKROLL = 12000;
    const MIN_BASE_STAKE = 100;
    const MULTIPLIER_SUM = 120;

    if (!name || !startingBankroll) {
      return res.status(400).json({ error: "Missing name or startingBankroll" });
    }

    const bankroll = Number(startingBankroll);

    if (bankroll < MIN_BANKROLL) {
      return res.status(400).json({
        error: `Minimum bankroll is ₦${MIN_BANKROLL.toLocaleString()}`,
      });
    }

    const baseStake = Math.round(bankroll / MULTIPLIER_SUM);

    if (baseStake < MIN_BASE_STAKE) {
      return res.status(400).json({
        error: `Base stake (₦${baseStake}) is below minimum (₦${MIN_BASE_STAKE}). Increase your bankroll.`,
      });
    }

    try {
      const { data: tracker, error } = await supabase
        .from("edidangle_trackers")
        .insert({
          name,
          starting_bankroll: bankroll,
          current_bankroll: bankroll,
          base_stake: baseStake,
          current_level: 1,
          is_active: true,
        })
        .select()
        .single();

      if (error) throw error;

      console.log(`[EDIDANGLE] ✅ Created tracker: ${name} (₦${bankroll} → Base ₦${baseStake})`);

      return res.status(200).json({
        success: true,
        tracker,
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Create error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to create tracker",
      });
    }
  } else if (action === "delete") {
    // DELETE TRACKER
    if (!trackerId) {
      return res.status(400).json({ error: "Missing trackerId" });
    }

    try {
      const { error } = await supabase
        .from("edidangle_trackers")
        .delete()
        .eq("id", trackerId);

      if (error) throw error;

      console.log(`[EDIDANGLE] ✅ Deleted tracker: ${trackerId}`);

      return res.status(200).json({
        success: true,
        message: "Tracker deleted successfully",
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Delete error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to delete tracker",
      });
    }
  } else {
    return res.status(400).json({ error: "Invalid action. Use 'create' or 'delete'" });
  }
}
