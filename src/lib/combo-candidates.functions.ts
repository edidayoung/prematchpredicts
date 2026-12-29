import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { everyRow } from "./every-row";
import { summariseComboCandidates, type ComboCandidateRow } from "./combo-candidates-stats";
import type { CandidateStats } from "./support-candidates-stats";

/** Every saved Combo Pick candidate, summed up for the Performance page. Admins only, read only. */
export const getComboCandidateStats = createServerFn({ method: "GET" }).handler(
  async (): Promise<CandidateStats> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    const rows = await everyRow((from, to) =>
      supabaseAdmin
        .from("combo_pick_candidates")
        .select(
          "slate_date, fixture_id, home_team, away_team, market, selection, odds, confidence, bookmaker_count, status",
        )
        .order("slate_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );
    return summariseComboCandidates(
      rows.map((r) => ({ ...r, odds: Number(r.odds) })) as ComboCandidateRow[],
    );
  },
);
