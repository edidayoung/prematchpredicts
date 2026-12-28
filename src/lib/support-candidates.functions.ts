import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { everyRow } from "./every-row";
import { summariseCandidates, type CandidateRow, type CandidateStats } from "./support-candidates-stats";

/** Every saved Support Pick candidate, summed up for the Performance page. Admins only, read only. */
export const getSupportCandidateStats = createServerFn({ method: "GET" }).handler(async (): Promise<CandidateStats> => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  await verifyAdminStaff(getRequest().headers.get("authorization"));
  const rows = await everyRow((from, to) =>
    supabaseAdmin
      .from("support_pick_candidates")
      .select("slate_date, fixture_id, market, selection, odds, confidence, bookmaker_count, edge, blocked, chosen, status")
      .order("slate_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
  return summariseCandidates(rows.map((r) => ({ ...r, odds: Number(r.odds), edge: r.edge == null ? null : Number(r.edge) })) as CandidateRow[]);
});
