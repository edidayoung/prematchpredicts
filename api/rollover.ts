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

  const { action, name, startingBalance, targetAmount, trackerId } = req.body;

  if (action === "create") {
    // CREATE ROLLOVER TRACKER
    const MIN_BALANCE = 1000;

    if (!name || !startingBalance || !targetAmount) {
      return res.status(400).json({ error: "Missing required fields: name, startingBalance, or targetAmount" });
    }

    const balance = Number(startingBalance);
    const target = Number(targetAmount);

    if (balance < MIN_BALANCE) {
      return res.status(400).json({
        error: `Minimum starting balance is ₦${MIN_BALANCE.toLocaleString()}`,
      });
    }

    if (target <= balance) {
      return res.status(400).json({
        error: "Target amount must be greater than starting balance",
      });
    }

    try {
      // Import the function that handles calculation
      const { createRolloverTracker } = await import("../src/lib/rollover.functions.js");
      const tracker = await createRolloverTracker(name, balance, target);

      console.log(`[ROLLOVER] ✅ Created tracker: ${name} (₦${balance}${target ? ` → ₦${target}` : ""})`);

      return res.status(200).json({
        success: true,
        tracker,
      });
    } catch (error: any) {
      console.error("[ROLLOVER] Create error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to create tracker",
      });
    }
  } else if (action === "delete") {
    // DELETE ROLLOVER TRACKER
    if (!trackerId) {
      return res.status(400).json({ error: "Missing trackerId" });
    }

    try {
      const { error } = await supabase
        .from("rollover_trackers")
        .delete()
        .eq("id", trackerId);

      if (error) throw error;

      console.log(`[ROLLOVER] ✅ Deleted tracker: ${trackerId}`);

      return res.status(200).json({ success: true });
    } catch (error: any) {
      console.error("[ROLLOVER] Delete error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to delete tracker",
      });
    }
  }

  return res.status(400).json({ error: "Invalid action" });
}
