import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

/*
 * Whether the three things the picks depend on are working: the database, the Odds API (the Daily
 * Pick) and API-Football (Support and Combo). Every check is free: the Odds API's sports list
 * spends no credits and API-Football's status page doesn't count toward the daily limit. Keys stay
 * on the server; nothing here shows or logs them.
 */

export type Health = "ok" | "warn" | "down";
export type Connection = {
  id: "database" | "odds" | "football";
  name: string;
  /** What it's for, in a few words */
  role: string;
  health: Health;
  /** One plain sentence */
  status: string;
  /** Credits or requests used, and the most allowed, when the service says */
  used: number | null;
  limit: number | null;
};
export type Connections = {
  checkedAt: string;
  /** Checked with this computer's keys, not the live site's */
  local: boolean;
  items: Connection[];
};

const PATIENCE = 6000;
/** A Daily search that finds nothing can use up to this many credits. */
const WORST_SEARCH = 117;
/** Requests left that still leave room for Support and Combo to download. */
const FOOTBALL_ROOM = 10;
/** Pages ask often; the services are asked at most once a minute unless "Check again" is pressed. */
const FRESH_FOR = 60_000;

let last: { at: number; value: Connections } | null = null;

async function database(): Promise<Connection> {
  const base = { id: "database", name: "Database", role: "Picks, trackers and accounts" } as const;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    const started = Date.now();
    const { error } = await db
      .from("daily_picks")
      .select("id", { count: "exact", head: true })
      .abortSignal(AbortSignal.timeout(PATIENCE));
    if (error) throw new Error(error.message);
    return {
      ...base,
      health: "ok",
      status: `Answering in ${Date.now() - started} ms.`,
      used: null,
      limit: null,
    };
  } catch {
    return { ...base, health: "down", status: "Not answering.", used: null, limit: null };
  }
}

async function oddsApi(): Promise<Connection> {
  const base = { id: "odds", name: "Odds API", role: "The Daily Pick search" } as const;
  const key = process.env["ODDS_API_KEY"];
  if (!key) {
    return { ...base, health: "down", status: "No key is set.", used: null, limit: null };
  }
  try {
    const answer = await fetch(
      `https://api.the-odds-api.com/v4/sports/?apiKey=${encodeURIComponent(key)}`,
      { signal: AbortSignal.timeout(PATIENCE) },
    );
    const header = (name: string) => {
      const value = answer.headers.get(name);
      return value === null || value === "" ? null : Number(value);
    };
    const left = header("x-requests-remaining");
    const used = header("x-requests-used");
    const limit = left !== null && used !== null ? Math.max(0, left) + used : null;
    const counts = { used, limit };
    if (answer.status === 401) {
      return { ...base, ...counts, health: "down", status: "The key was refused." };
    }
    if (answer.status === 429 || (left !== null && left <= 0)) {
      return {
        ...base,
        ...counts,
        health: "down",
        status: "Out of credits. Generate can't search until they refill.",
      };
    }
    if (!answer.ok) {
      return {
        ...base,
        ...counts,
        health: "down",
        status: `It answered with an error (${answer.status}).`,
      };
    }
    if (left !== null && left < WORST_SEARCH) {
      return {
        ...base,
        ...counts,
        health: "warn",
        status: `Only ${left} credits left: a day with no pick can use up to ${WORST_SEARCH}.`,
      };
    }
    return {
      ...base,
      ...counts,
      health: "ok",
      status: left !== null ? `${left} credits left.` : "Answering.",
    };
  } catch {
    return { ...base, health: "down", status: "Not answering.", used: null, limit: null };
  }
}

async function apiFootball(): Promise<Connection> {
  const base = { id: "football", name: "API-Football", role: "Support and Combo" } as const;
  const key = process.env["API_FOOTBALL_KEY"];
  if (!key) {
    return { ...base, health: "down", status: "No key is set.", used: null, limit: null };
  }
  try {
    const answer = await fetch("https://v3.football.api-sports.io/status", {
      headers: { "x-apisports-key": key },
      signal: AbortSignal.timeout(PATIENCE),
    });
    const body = (await answer.json().catch(() => null)) as {
      errors?: unknown;
      response?: {
        requests?: { current?: number; limit_day?: number };
        subscription?: { active?: boolean };
      };
    } | null;
    const errors = body?.errors;
    const problems =
      errors && typeof errors === "object" && !Array.isArray(errors)
        ? Object.values(errors as Record<string, unknown>).map(String)
        : Array.isArray(errors)
          ? errors.map(String)
          : [];
    if (problems.some((text) => /suspend/i.test(text))) {
      return {
        ...base,
        health: "down",
        status: "The account is suspended, so Support and Combo can't download.",
        used: null,
        limit: null,
      };
    }
    if (problems.length || !answer.ok || !body?.response) {
      return {
        ...base,
        health: "down",
        status: /token|key/i.test(problems.join(" "))
          ? "The key was refused."
          : "It answered with an error.",
        used: null,
        limit: null,
      };
    }
    const used = body.response.requests?.current ?? null;
    const limit = body.response.requests?.limit_day ?? null;
    if (body.response.subscription?.active === false) {
      return { ...base, used, limit, health: "down", status: "The plan isn't active." };
    }
    if (used !== null && limit !== null && limit - used < FOOTBALL_ROOM) {
      return {
        ...base,
        used,
        limit,
        health: limit - used <= 0 ? "down" : "warn",
        status:
          limit - used <= 0
            ? "Today's requests are used up. They reset at midnight UTC."
            : `Only ${limit - used} requests left today.`,
      };
    }
    return {
      ...base,
      used,
      limit,
      health: "ok",
      status:
        used !== null && limit !== null ? `${used} of ${limit} requests used today.` : "Answering.",
    };
  } catch {
    return { ...base, health: "down", status: "Not answering.", used: null, limit: null };
  }
}

/** Check all three. Any staff member can see this; nothing here changes anything. */
export const getConnections = createServerFn({ method: "GET" })
  .validator((data: { fresh?: boolean } | undefined) => data ?? {})
  .handler(async ({ data }): Promise<Connections> => {
    const { verifyAdminStaff } = await import("./admin-staff.server");
    await verifyAdminStaff(getRequest().headers.get("authorization"));
    if (!data.fresh && last && Date.now() - last.at < FRESH_FOR) return last.value;

    const items = await Promise.all([database(), oddsApi(), apiFootball()]);
    const value: Connections = {
      checkedAt: new Date().toISOString(),
      local: !process.env["VERCEL"],
      items,
    };
    last = { at: Date.now(), value };
    return value;
  });
