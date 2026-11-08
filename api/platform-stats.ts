import type { VercelRequest, VercelResponse } from "@vercel/node";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { createClient } = await import("@supabase/supabase-js");
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: "Missing environment variables" });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    // Fetch all picks
    const { data: picks, error } = await supabase
      .from("daily_picks")
      .select("status")
      .in("status", ["won", "lost"]);

    if (error) {
      console.error("[PLATFORM_STATS] Error:", error);
      return res.status(500).json({ error: "Failed to fetch stats" });
    }

    const wins = picks?.filter(p => p.status === "won").length || 0;
    const losses = picks?.filter(p => p.status === "lost").length || 0;
    const totalPicks = wins + losses;
    const winRate = totalPicks > 0 ? (wins / totalPicks) * 100 : 0;

    return res.status(200).json({
      winRate,
      totalPicks,
      wins,
      losses,
    });
  } catch (error: any) {
    console.error("[PLATFORM_STATS] Fatal error:", error);
    return res.status(500).json({ error: error.message || "Failed to fetch stats" });
  }
}
