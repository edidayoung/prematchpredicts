/**
 * API Route: Create Edidangle Tracker
 * Progressive doubling stake system for 2-odds daily picks
 */

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

const MIN_BANKROLL = 12000; // ₦12,000 minimum
const MIN_BASE_STAKE = 100;  // ₦100 minimum base
const MULTIPLIER_SUM = 120;  // 1+3+7+15+31+63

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
    if (!bankrollNum || bankrollNum < MIN_BANKROLL) {
      return res.status(400).json({ 
        error: `Minimum bankroll for Edidangle is ₦${MIN_BANKROLL.toLocaleString()}` 
      });
    }

    // Calculate base stake
    const baseStake = Math.round(bankrollNum / MULTIPLIER_SUM);
    
    if (baseStake < MIN_BASE_STAKE) {
      return res.status(400).json({ 
        error: `Calculated base stake (₦${baseStake}) is below minimum (₦${MIN_BASE_STAKE})` 
      });
    }

    // Initialize Supabase Admin Client
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("[CREATE_EDIDANGLE] Missing Supabase credentials");
      return res.status(500).json({ error: "Server configuration error" });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // Create Edidangle tracker
    const { data: tracker, error } = await supabase
      .from("edidangle_trackers")
      .insert({
        name: name.trim(),
        starting_bankroll: bankrollNum,
        current_bankroll: bankrollNum,
        base_stake: baseStake,
        current_level: 1,
        is_active: true,
      })
      .select()
      .single();

    if (error) {
      console.error("[CREATE_EDIDANGLE] Error creating tracker:", error);
      return res.status(500).json({ error: "Failed to create tracker" });
    }

    // Calculate all 6 levels for display
    const levels = [
      baseStake * 1,
      baseStake * 3,
      baseStake * 7,
      baseStake * 15,
      baseStake * 31,
      baseStake * 63,
    ];

    console.log(`[CREATE_EDIDANGLE] ✅ Created tracker "${name}" with base stake ₦${baseStake}`);

    return res.status(200).json({ 
      success: true, 
      tracker: {
        ...tracker,
        levels, // Include calculated levels
      }
    });
  } catch (err: any) {
    console.error("[CREATE_EDIDANGLE] Unexpected error:", err);
    return res.status(500).json({ error: err.message || "Internal server error" });
  }
}
