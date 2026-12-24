import { createHmac, timingSafeEqual } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { findCandidates, MIN_CONFIDENCE } from "./odds.server";

const STAKE = 100; // NGN 100 per bet

type PickRow = Database["public"]["Tables"]["daily_picks"]["Row"];
// The table also has these two columns, which the generated types leave out
type PickInsert = Database["public"]["Tables"]["daily_picks"]["Insert"] & {
  line_edge?: number | null;
  bookmaker_spread?: number | null;
};

export interface Credits {
  remaining: number | null;
  used: number | null;
}

export interface GenerateResult {
  ok: boolean;
  /** Today's pick, once saved, or the one that was already there. */
  pick: PickRow | null;
  message: string;
  /** What the search logged, line by line, with the odds key hidden. */
  lines: string[];
  credits: Credits;
}

/*
 * Whether the request comes from a signed-in admin: the session api/admin-auth.ts hands out,
 * signed with the PIN's hash and not yet run out.
 */
function isAdmin(cookies: string | null): boolean {
  const key = process.env.ADMIN_PIN_HASH || "";
  const token = cookies
    ?.split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith("admin_session="))
    ?.slice("admin_session=".length);
  if (!token || !key) return false;
  const [until, mark] = token.split(".");
  if (!until || !mark || !(Number(until) > Date.now())) return false;
  const expected = Buffer.from(
    createHmac("sha256", key).update(`admin-session:${until}`).digest("hex"),
  );
  const given = Buffer.from(mark);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Odds credits left and used. Listing the sports is free, and its answer carries the counts. */
async function creditsLeft(): Promise<Credits> {
  const key = process.env["ODDS_API_KEY"];
  if (!key) return { remaining: null, used: null };
  try {
    const answer = await fetch(`https://api.the-odds-api.com/v4/sports/?apiKey=${key}`);
    const count = (name: string) => {
      const value = answer.headers.get(name);
      return value === null ? null : Number(value);
    };
    return { remaining: count("x-requests-remaining"), used: count("x-requests-used") };
  } catch {
    return { remaining: null, used: null };
  }
}

/**
 * Makes today's Daily Pick, the same search and save the board used to do on every visit, now
 * only when an admin asks. Everything it logs is kept and handed back with the result.
 */
export async function generateTodayPickNow(day: string): Promise<GenerateResult> {
  if (!isAdmin(getRequest()?.headers.get("cookie") ?? null)) {
    return {
      ok: false,
      pick: null,
      message: "Your admin session ran out. Enter the PIN again.",
      lines: [],
      credits: { remaining: null, used: null },
    };
  }

  const lines: string[] = [];
  const textOf = (part: unknown) =>
    typeof part === "string" ? part : part instanceof Error ? part.message : JSON.stringify(part);
  const original = { log: console.log, warn: console.warn, error: console.error };
  for (const kind of ["log", "warn", "error"] as const) {
    console[kind] = (...parts: unknown[]) => {
      original[kind](...parts);
      lines.push(
        parts
          .map(textOf)
          .join(" ")
          .replace(/apiKey=[^&\s]+/g, "apiKey=…"),
      );
    };
  }

  let ok = false;
  let pick: PickRow | null = null;
  let message = "";
  try {
    const { data: existing, error: lookError } = await supabaseAdmin
      .from("daily_picks")
      .select("*")
      .eq("pick_date", day)
      .maybeSingle();
    if (lookError) throw new Error(`Database error: ${lookError.message}`);

    if (existing) {
      console.log(`[GENERATE] Today's pick for ${day} is already saved. Nothing to do.`);
      ok = true;
      pick = existing;
      message = "Today's pick was already made.";
    } else {
      const oddsApiKey = process.env["ODDS_API_KEY"];
      if (!oddsApiKey) throw new Error("ODDS_API_KEY is missing, so the odds can't be read.");

      console.log(`[GENERATE] No pick saved for ${day}. Searching...`);
      const candidates = await findCandidates(oddsApiKey, day);
      console.log(`[GENERATE] findCandidates returned ${candidates.length} candidates`);

      if (candidates.length === 0) {
        ok = true;
        message = `No game reached ${MIN_CONFIDENCE}% confidence today, so there's no pick.`;
      } else {
        // The best candidate, as the board always chose it
        candidates.sort((a, b) => b.confidence - a.confidence);
        const best = candidates[0]!;
        console.log(
          `[GENERATE] Best pick: ${best.sportTitle} - ${best.awayTeam} @ ${best.homeTeam}, ${best.selection} ${best.line} @ ${best.odds} (${best.confidence}%)`,
        );

        const row: PickInsert = {
          pick_date: day,
          sport_key: best.sportKey,
          sport_title: best.sportTitle,
          event_id: best.eventId,
          home_team: best.homeTeam,
          away_team: best.awayTeam,
          commence_time: best.commenceTime,
          selection: best.selection,
          line: best.line,
          odds: best.odds,
          bookmaker: best.bookmaker,
          confidence: best.confidence,
          reasoning: best.reasoning,
          stake: STAKE,
          edge: best.edge,
          adjusted_win_prob: best.adjustedWinProb,
          line_edge: best.lineEdge,
          bookmaker_spread: best.bookmakerSpread,
        };
        const { data: saved, error: saveError } = await supabaseAdmin
          .from("daily_picks")
          .insert(row as Database["public"]["Tables"]["daily_picks"]["Insert"])
          .select("*")
          .single();
        if (saveError) throw new Error(`Failed to save pick: ${saveError.message}`);

        console.log(`[GENERATE] ✅ Pick saved for ${day}`);
        ok = true;
        pick = saved;
        message = "Today's pick is saved.";
      }
    }
  } catch (error) {
    console.error("[GENERATE] ❌", error);
    message = textOf(error);
  } finally {
    Object.assign(console, original);
  }

  return { ok, pick, message, lines, credits: await creditsLeft() };
}
