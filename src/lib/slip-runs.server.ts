import { AsyncLocalStorage } from "node:async_hooks";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { verifyAdminStaff } from "./admin-staff.server";
import { todayWAT } from "./wat-time";

export type SlipKind = "support" | "combo";
type Leg = { home_team: string; away_team: string; selection: string; odds: number | string };
type SlipSearch = {
  status: string;
  source?: string;
  slate: { id?: string; total_odds?: number | string } | null;
  picks: Leg[];
};

const lines = new AsyncLocalStorage<string[]>();
const LEVELS = ["log", "warn", "error"] as const;
const ours = new WeakSet<object>();

/**
 * Keeps what a search prints. Today asks for Support and Combo at the same moment, so each line
 * goes to the search that printed it, and everything still reaches the server's own log.
 */
function listen() {
  for (const level of LEVELS) {
    const print = console[level];
    if (ours.has(print)) continue;
    const keep = (...args: unknown[]) => {
      lines.getStore()?.push(args.map(textOf).join(" "));
      print(...args);
    };
    ours.add(keep);
    console[level] = keep;
  }
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.message;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** The API key never belongs in a saved log. */
function withoutKey(line: string): string {
  const key = process.env["API_FOOTBALL_KEY"];
  return key ? line.split(key).join("…") : line;
}

/** "Al Nasr v Khorfakkan · Al Nasr to win @ 1.50", or "3 games @ 1.61: A v B, C v D, E v F" */
function summaryOf(result: SlipSearch): string | null {
  const { picks, slate } = result;
  if (!picks.length) return null;
  const match = (leg: Leg) => `${leg.home_team} v ${leg.away_team}`;
  if (picks.length === 1) {
    return `${match(picks[0])} · ${picks[0].selection} @ ${Number(picks[0].odds).toFixed(2)}`;
  }
  return `${picks.length} games @ ${Number(slate?.total_odds ?? 0).toFixed(2)}: ${picks.map(match).join(", ")}`;
}

/**
 * Runs a Support or Combo search exactly as it is and keeps its log. Only real searches are saved,
 * not the many times a page just reads the slip already made. Saving can never affect the slip.
 */
export async function recordSlipSearch<T extends SlipSearch>(
  model: SlipKind,
  search: () => Promise<T>,
): Promise<T> {
  listen();
  const log: string[] = [];
  const startedAt = new Date().toISOString();
  const result = await lines.run(log, search);
  if (result.source !== "api" && result.status !== "api_error") return result;

  try {
    const db = supabaseAdmin as unknown as SupabaseClient;
    const failed = result.status === "api_error";
    const day = todayWAT();
    if (failed && (await failedJustNow(db, model, day))) return result;

    const staff = await verifyAdminStaff(getRequest()?.headers.get("authorization") ?? null).catch(
      () => null,
    );
    const text = log.join("\n");
    const found = text.match(/(?:Found|Total candidates:) (\d+) (?:candidates|picks) across/);
    const { error } = await db.from("slip_runs").insert({
      model,
      run_date: day,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      actor_id: staff?.userId ?? null,
      actor_email: staff?.email ?? null,
      outcome: failed ? "failed" : result.picks.length ? "pick_saved" : "no_pick",
      summary: failed ? withoutKey(log[log.length - 1] ?? "") : summaryOf(result),
      candidates: found ? Number(found[1]) : null,
      log: log.map(withoutKey),
    });
    if (error) console.error("[SLIP_RUNS] Search not recorded:", error.message);
  } catch (error) {
    console.error("[SLIP_RUNS] Search not recorded:", error);
  }
  return result;
}

/** A failed download is tried again on every page opened, so one line per half hour is enough. */
async function failedJustNow(db: SupabaseClient, model: SlipKind, day: string): Promise<boolean> {
  const { data } = await db
    .from("slip_runs")
    .select("outcome, started_at")
    .eq("model", model)
    .eq("run_date", day)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.outcome === "failed" && Date.now() - Date.parse(data.started_at) < 30 * 60_000;
}
