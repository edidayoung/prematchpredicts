import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { name, startingBankroll } = req.body;

    // Validation
    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return res.status(400).json({ error: "Tracker name is required" });
    }

    const bankrollNum = Number(startingBankroll);
    if (!bankrollNum || bankrollNum <= 0) {
      return res.status(400).json({ error: "Starting bankroll must be greater than 0" });
    }

    // Initialize Supabase Admin Client
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("Missing Supabase credentials");
      return res.status(500).json({ error: "Server configuration error" });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // Create Kelly tracker
    const { data: tracker, error } = await supabase
      .from("kelly_trackers")
      .insert({
        name: name.trim(),
        starting_bankroll: bankrollNum,
        current_bankroll: bankrollNum,
        kelly_fraction: 0.5, // Always Half Kelly
        is_active: true,
      })
      .select()
      .single();

    if (error) {
      console.error("Error creating Kelly tracker:", error);
      return res.status(500).json({ error: "Failed to create tracker" });
    }

    return res.status(200).json({ success: true, tracker });
  } catch (err: any) {
    console.error("Unexpected error in create-kelly:", err);
    return res.status(500).json({ error: err.message || "Internal server error" });
  }
}
