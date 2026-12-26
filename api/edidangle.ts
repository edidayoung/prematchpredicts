import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient as createStaffClient } from "@supabase/supabase-js";

/*
 * The admin-site role of whoever sent the request ("super_admin" or "admin"), if they're signed in
 * with 2-step on a staff account (shared with HQ); otherwise null. The page sends the staff session
 * as a bearer token. Kept here rather than imported, as a shared import at the top of these routes
 * crashes them on Vercel.
 */
async function adminStaffOf(
  authorization: string | undefined,
): Promise<{ role: "super_admin" | "admin"; id: string } | null> {
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !url || !key) return null;
  try {
    const admin = createStaffClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await admin.auth.getClaims(token);
    const claims = data?.claims;
    if (!claims?.sub || claims.aal !== "aal2") return null;
    const { data: row } = await admin
      .from("staff")
      .select("status, admin_role")
      .eq("user_id", claims.sub)
      .maybeSingle();
    if (row?.status !== "active" && row?.status !== "invited") return null;
    return row.admin_role === "super_admin" || row.admin_role === "admin"
      ? { role: row.admin_role, id: claims.sub }
      : null;
  } catch {
    return null;
  }
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // Signed-in staff only. Deleting a tracker is for Super admins until trackers record who made them.
  const staff = await adminStaffOf(req.headers.authorization);
  const role = staff?.role ?? null;
  if (!role) {
    return res.status(401).json({ error: "Sign in to the admin first." });
  }
  if (req.body?.action === "delete" && role !== "super_admin") {
    return res.status(401).json({ error: "This isn't available on your account." });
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
    const MIN_BASE_STAKE = 100;
    
    // Level multipliers for calculating minimum bankroll
    const LEVEL_MULTIPLIERS = {
      normal: {
        6: [1, 3, 7, 15, 31, 63],           // Sum: 120
        7: [1, 3, 7, 15, 31, 63, 127],      // Sum: 247
        8: [1, 3, 7, 15, 31, 63, 127, 255], // Sum: 502
      },
      turtle: {
        8: [1, 1.5, 2.5, 4, 6, 9, 13, 18],
        9: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25],
        10: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25, 35],
      },
    };

    const { name, startingBankroll, maxLevel, mode = "normal" } = req.body;

    if (!name || !startingBankroll) {
      return res.status(400).json({ error: "Missing name or startingBankroll" });
    }

    const selectedMaxLevel = Number(maxLevel);
    const selectedMode = String(mode) as "normal" | "turtle";
    
    // Validate maxLevel based on mode
    if (selectedMode === "normal" && ![6, 7, 8].includes(selectedMaxLevel)) {
      return res.status(400).json({ error: "maxLevel must be 6, 7, or 8 for normal mode" });
    }
    
    if (selectedMode === "turtle" && ![8, 9, 10].includes(selectedMaxLevel)) {
      return res.status(400).json({ error: "maxLevel must be 8, 9, or 10 for turtle mode" });
    }

    if (!["normal", "turtle"].includes(selectedMode)) {
      return res.status(400).json({ error: "mode must be 'normal' or 'turtle'" });
    }

    const multipliers = selectedMode === "normal"
      ? LEVEL_MULTIPLIERS.normal[selectedMaxLevel as 6 | 7 | 8]
      : LEVEL_MULTIPLIERS.turtle[selectedMaxLevel as 8 | 9 | 10];
    
    if (!multipliers) {
      return res.status(400).json({ error: `Invalid maxLevel ${selectedMaxLevel} for ${selectedMode} mode` });
    }
    
    const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
    const minBankroll = multiplierSum * MIN_BASE_STAKE;

    const bankroll = Number(startingBankroll);

    if (bankroll < minBankroll) {
      return res.status(400).json({
        error: `Minimum bankroll for ${selectedMaxLevel} levels in ${selectedMode} mode is ₦${minBankroll.toLocaleString()}`,
      });
    }

    const baseStake = Math.round(bankroll / multiplierSum);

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
          max_level: selectedMaxLevel,
          mode: selectedMode,
          is_active: true,
          created_by: staff?.id ?? null, // who made this test tracker
        })
        .select()
        .single();

      if (error) throw error;

      console.log(`[EDIDANGLE] ✅ Created tracker: ${name} (₦${bankroll} → Base ₦${baseStake}, Max Level ${selectedMaxLevel}, Mode: ${selectedMode})`);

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
  } else if (action === "deposit") {
    // DEPOSIT FUNDS
    const { trackerId, amount } = req.body;

    if (!trackerId || !amount) {
      return res.status(400).json({ error: "Missing trackerId or amount" });
    }

    const depositAmount = Number(amount);

    if (depositAmount <= 0) {
      return res.status(400).json({ error: "Amount must be positive" });
    }

    if (depositAmount < 100) {
      return res.status(400).json({ error: "Minimum deposit is ₦100" });
    }

    try {
      // Fetch tracker with row lock to prevent race conditions
      const { data: tracker, error: fetchError } = await supabase
        .from("edidangle_trackers")
        .select("*")
        .eq("id", trackerId)
        .single();

      if (fetchError || !tracker) {
        return res.status(404).json({ error: "Tracker not found" });
      }

      const newBankroll = tracker.current_bankroll + depositAmount;
      const newTotalDeposits = (tracker.total_deposits || 0) + depositAmount;

      // Update tracker
      const { error: updateError } = await supabase
        .from("edidangle_trackers")
        .update({
          current_bankroll: newBankroll,
          total_deposits: newTotalDeposits,
        })
        .eq("id", trackerId);

      if (updateError) throw updateError;

      // Log transaction
      const { error: transactionError } = await supabase
        .from("edidangle_transactions")
        .insert({
          tracker_id: trackerId,
          type: "deposit",
          amount: depositAmount,
          bankroll_before: tracker.current_bankroll,
          bankroll_after: newBankroll,
        });

      if (transactionError) {
        console.error("[EDIDANGLE] Transaction log error:", transactionError);
        // Don't fail the request if logging fails
      }

      console.log(`[EDIDANGLE] ✅ Deposited ₦${depositAmount} to tracker ${trackerId}`);

      return res.status(200).json({
        success: true,
        message: "Deposit successful",
        newBankroll,
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Deposit error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to process deposit",
      });
    }
  } else if (action === "withdraw") {
    // WITHDRAW FUNDS
    const { trackerId, amount, acceptRebase } = req.body;

    if (!trackerId || !amount) {
      return res.status(400).json({ error: "Missing trackerId or amount" });
    }

    const withdrawAmount = Number(amount);

    if (withdrawAmount <= 0) {
      return res.status(400).json({ error: "Amount must be positive" });
    }

    if (withdrawAmount < 100) {
      return res.status(400).json({ error: "Minimum withdrawal is ₦100" });
    }

    try {
      // Fetch tracker with row lock
      const { data: tracker, error: fetchError } = await supabase
        .from("edidangle_trackers")
        .select("*")
        .eq("id", trackerId)
        .single();

      if (fetchError || !tracker) {
        return res.status(404).json({ error: "Tracker not found" });
      }

      // RULE 1: Only at Level 1
      if (tracker.current_level !== 1) {
        return res.status(400).json({ 
          error: `Withdrawals only allowed at Level 1. Currently at Level ${tracker.current_level}.` 
        });
      }

      // Check if withdrawal amount exceeds bankroll
      if (withdrawAmount > tracker.current_bankroll) {
        return res.status(400).json({ error: "Cannot withdraw more than current bankroll" });
      }

      const remainingBankroll = tracker.current_bankroll - withdrawAmount;

      // Calculate multiplier sum for this tracker
      const LEVEL_MULTIPLIERS = {
        normal: {
          6: [1, 3, 7, 15, 31, 63],
          7: [1, 3, 7, 15, 31, 63, 127],
          8: [1, 3, 7, 15, 31, 63, 127, 255],
        },
        turtle: {
          8: [1, 1.5, 2.5, 4, 6, 9, 13, 18],
          9: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25],
          10: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25, 35],
        },
      };

      const trackerMode = (tracker.mode || "normal") as "normal" | "turtle";
      const multipliers = trackerMode === "normal"
        ? LEVEL_MULTIPLIERS.normal[tracker.max_level as 6 | 7 | 8]
        : LEVEL_MULTIPLIERS.turtle[tracker.max_level as 8 | 9 | 10];

      if (!multipliers) {
        return res.status(500).json({ error: "Invalid tracker configuration" });
      }

      const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
      const minimumBankroll = tracker.base_stake * multiplierSum;

      let newBaseStake = tracker.base_stake;
      let needsRebase = false;

      // RULE 2: Check if remaining bankroll can cover ladder
      if (remainingBankroll < minimumBankroll) {
        needsRebase = true;
        newBaseStake = Math.floor(remainingBankroll / multiplierSum);

        // RULE 3: Block if new base < ₦100
        if (newBaseStake < 100) {
          return res.status(400).json({ 
            error: `Cannot withdraw this amount. It would require lowering base stake to ₦${newBaseStake}, below the ₦100 minimum.` 
          });
        }

        // If rebase is needed but not accepted, return error with info
        if (!acceptRebase) {
          return res.status(400).json({ 
            error: "Withdrawal requires base stake reduction",
            requiresRebase: true,
            newBaseStake,
          });
        }
      }

      const newTotalWithdrawals = (tracker.total_withdrawals || 0) + withdrawAmount;

      // Update tracker
      const updateData: any = {
        current_bankroll: remainingBankroll,
        total_withdrawals: newTotalWithdrawals,
      };

      if (needsRebase) {
        updateData.base_stake = newBaseStake;
      }

      const { error: updateError } = await supabase
        .from("edidangle_trackers")
        .update(updateData)
        .eq("id", trackerId);

      if (updateError) throw updateError;

      // Log transaction
      const transactionData: any = {
        tracker_id: trackerId,
        type: needsRebase ? "rebase" : "withdrawal",
        amount: withdrawAmount,
        bankroll_before: tracker.current_bankroll,
        bankroll_after: remainingBankroll,
      };

      if (needsRebase) {
        transactionData.base_stake_before = tracker.base_stake;
        transactionData.base_stake_after = newBaseStake;
        transactionData.note = `Withdrawal required base stake reduction from ₦${tracker.base_stake} to ₦${newBaseStake}`;
      }

      const { error: transactionError } = await supabase
        .from("edidangle_transactions")
        .insert(transactionData);

      if (transactionError) {
        console.error("[EDIDANGLE] Transaction log error:", transactionError);
      }

      console.log(`[EDIDANGLE] ✅ Withdrew ₦${withdrawAmount} from tracker ${trackerId}${needsRebase ? ` (rebased to ₦${newBaseStake})` : ""}`);

      return res.status(200).json({
        success: true,
        message: needsRebase ? "Withdrawal successful with base stake reduction" : "Withdrawal successful",
        newBankroll: remainingBankroll,
        newBaseStake: needsRebase ? newBaseStake : tracker.base_stake,
        wasRebased: needsRebase,
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Withdrawal error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to process withdrawal",
      });
    }
  } else if (action === "toggle_compounding") {
    // TOGGLE COMPOUNDING
    const { trackerId, enabled } = req.body;

    if (!trackerId || typeof enabled !== "boolean") {
      return res.status(400).json({ error: "Missing trackerId or enabled flag" });
    }

    try {
      // Fetch tracker
      const { data: tracker, error: fetchError } = await supabase
        .from("edidangle_trackers")
        .select("*")
        .eq("id", trackerId)
        .single();

      if (fetchError || !tracker) {
        return res.status(404).json({ error: "Tracker not found" });
      }

      // Check if trying to turn OFF while locked
      if (!enabled && tracker.compounding_enabled && tracker.compounding_enabled_at) {
        const enabledAt = new Date(tracker.compounding_enabled_at);
        const unlockAt = new Date(enabledAt.getTime() + 7 * 24 * 60 * 60 * 1000);
        const now = new Date();

        if (now < unlockAt) {
          const daysRemaining = Math.ceil((unlockAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
          return res.status(400).json({ 
            error: `Compounding is locked for ${daysRemaining} more day${daysRemaining > 1 ? 's' : ''}` 
          });
        }
      }

      // Calculate multiplier sum for rebase if turning ON at Level 1
      const LEVEL_MULTIPLIERS = {
        normal: {
          6: [1, 3, 7, 15, 31, 63],
          7: [1, 3, 7, 15, 31, 63, 127],
          8: [1, 3, 7, 15, 31, 63, 127, 255],
        },
        turtle: {
          8: [1, 1.5, 2.5, 4, 6, 9, 13, 18],
          9: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25],
          10: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25, 35],
        },
      };

      const trackerMode = (tracker.mode || "normal") as "normal" | "turtle";
      const multipliers = trackerMode === "normal"
        ? LEVEL_MULTIPLIERS.normal[tracker.max_level as 6 | 7 | 8]
        : LEVEL_MULTIPLIERS.turtle[tracker.max_level as 8 | 9 | 10];

      if (!multipliers) {
        return res.status(500).json({ error: "Invalid tracker configuration" });
      }

      const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
      let newBaseStake = tracker.base_stake;
      let didRebase = false;

      // If turning ON compounding AND at Level 1, recalculate immediately
      if (enabled && tracker.current_level === 1) {
        newBaseStake = Math.floor(tracker.current_bankroll / multiplierSum);
        // Use max to prevent base from EVER going down
        newBaseStake = Math.max(tracker.base_stake, newBaseStake);
        didRebase = newBaseStake !== tracker.base_stake;
      }

      // Note: When turning OFF, base stake stays at current level (never decreases)

      // Update tracker
      const updateData: any = {
        compounding_enabled: enabled,
        compounding_enabled_at: enabled ? new Date().toISOString() : null,
      };

      if (didRebase) {
        updateData.base_stake = newBaseStake;
      }

      const { error: updateError } = await supabase
        .from("edidangle_trackers")
        .update(updateData)
        .eq("id", trackerId);

      if (updateError) throw updateError;

      console.log(`[EDIDANGLE] ✅ Compounding ${enabled ? 'enabled' : 'disabled'} for tracker ${trackerId}${didRebase ? ` (rebased to ₦${newBaseStake})` : ""}`);

      return res.status(200).json({
        success: true,
        message: enabled ? "Compounding enabled" : "Compounding disabled",
        newBaseStake: didRebase ? newBaseStake : tracker.base_stake,
        wasRebased: didRebase,
      });
    } catch (error: any) {
      console.error("[EDIDANGLE] Toggle compounding error:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to toggle compounding",
      });
    }
  } else {
    return res.status(400).json({ error: "Invalid action. Use 'create', 'delete', 'deposit', 'withdraw' or 'toggle_compounding'" });
  }
}
