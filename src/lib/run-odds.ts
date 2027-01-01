/*
 * The odds a Daily Pick search downloaded, kept for the "See all the odds" viewer on System. A
 * copy taken as the search reads them: the search itself (odds.server.ts) is never changed. The
 * middle line and fair chance here are worked out the same way the search does, for display only.
 */

export type OddsOutcome = { name: string; price: number; point: number | null };
export type OddsBook = {
  key: string;
  title: string;
  lastUpdate: string | null;
  totals: OddsOutcome[];
};
export type OddsGame = {
  id: string;
  sportKey: string;
  sportTitle: string;
  commenceTime: string;
  homeTeam: string;
  awayTeam: string;
  bookmakers: OddsBook[];
};
/** One search's downloads, league by league. */
export type RunOdds = { savedAt: string; leagues: { sportKey: string; games: OddsGame[] }[] };

type Row = Record<string, unknown>;

/** Keeps only what the viewer needs from one league's Odds API reply. */
export function compactLeague(sportKey: string, reply: unknown): OddsGame[] {
  if (!Array.isArray(reply)) return [];
  return reply.map((e: Row) => ({
    id: String(e.id ?? ""),
    sportKey: String(e.sport_key ?? sportKey),
    sportTitle: String(e.sport_title ?? sportKey),
    commenceTime: String(e.commence_time ?? ""),
    homeTeam: String(e.home_team ?? ""),
    awayTeam: String(e.away_team ?? ""),
    bookmakers: (Array.isArray(e.bookmakers) ? (e.bookmakers as Row[]) : []).map((b) => {
      const totals = (Array.isArray(b.markets) ? (b.markets as Row[]) : []).find(
        (m) => m.key === "totals",
      );
      return {
        key: String(b.key ?? ""),
        title: String(b.title ?? b.key ?? ""),
        lastUpdate: b.last_update == null ? null : String(b.last_update),
        totals: (Array.isArray(totals?.outcomes) ? (totals!.outcomes as Row[]) : []).map((o) => ({
          name: String(o.name ?? ""),
          price: Number(o.price),
          point: o.point == null ? null : Number(o.point),
        })),
      };
    }),
  }));
}

export type BookLine = { title: string; line: number; over: number; under: number };

/** Each bookmaker's Over and Under at its line, as the search pairs them (both sides needed). */
export function linesOf(game: OddsGame): BookLine[] {
  const out: BookLine[] = [];
  for (const b of game.bookmakers) {
    const over = b.totals.find((o) => o.name === "Over");
    const under = b.totals.find((o) => o.name === "Under");
    if (!over || !under || over.point == null || under.point == null) continue;
    out.push({ title: b.title, line: over.point, over: over.price, under: under.price });
  }
  return out;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The middle line (median of the lines), the fair chance of Over (the average of each
 * bookmaker's chance with its margin taken out) and how far apart the lines are. Null when fewer
 * than 2 bookmakers quote both sides: the search skips those games.
 */
export function consensusOf(game: OddsGame) {
  const lines = linesOf(game);
  if (lines.length < 2) return { lines, middle: null, fairOver: null, spread: null };
  const fair = lines.map((l) => {
    const io = 1 / l.over;
    const iu = 1 / l.under;
    return io / (io + iu);
  });
  const points = lines.map((l) => l.line);
  return {
    lines,
    middle: median(points),
    fairOver: fair.reduce((a, b) => a + b, 0) / fair.length,
    spread: Math.max(...points) - Math.min(...points),
  };
}

const ODDS_URL = /api\.the-odds-api\.com\/v4\/sports\/([^/]+)\/odds\//;

/**
 * Runs `work` while keeping a copy of every odds list the Odds API sends back, for the "See all
 * the odds" viewer. Each reply is passed on untouched (the copy is read from a clone), so what the
 * search reads and does is exactly the same; only replies from the odds address are copied, and
 * the API key is never kept. fetch is put back as it was the moment the work ends.
 */
export async function withOddsCopy<T>(
  work: () => Promise<T>,
): Promise<{ result: T; odds: RunOdds }> {
  const leagues: RunOdds["leagues"] = [];
  const reading: Promise<unknown>[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ) => {
    const response = await realFetch(input, init);
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const match = ODDS_URL.exec(url);
      if (match && response.ok) {
        const sportKey = decodeURIComponent(match[1]!);
        reading.push(
          response
            .clone()
            .json()
            .then((reply) => leagues.push({ sportKey, games: compactLeague(sportKey, reply) }))
            .catch(() => undefined),
        );
      }
    } catch {
      // Copying must never get in the search's way
    }
    return response;
  }) as typeof fetch;
  try {
    const result = await work();
    await Promise.allSettled(reading);
    return { result, odds: { savedAt: new Date().toISOString(), leagues } };
  } finally {
    globalThis.fetch = realFetch;
  }
}

/** A CSV cell: quoted when the text holds a comma, a quote or a line break. */
function cell(value: string | number | null | undefined): string {
  if (value == null) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const WAT = "Africa/Lagos";
const when = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.toLocaleDateString("en-CA", { timeZone: WAT });
  const time = d.toLocaleTimeString("en-GB", { timeZone: WAT, hour: "2-digit", minute: "2-digit" });
  return `${day} ${time}`;
};

/**
 * One search's odds as a CSV (opens in Excel): a row per bookmaker per game, with the game's
 * middle line, fair Over chance and how far apart the lines are, and the pick marked.
 */
export function oddsCsv(
  odds: RunOdds,
  pick: { eventId: string; bookmaker: string; selection: string; line: number } | null,
): string {
  const rows = [
    [
      "Kick-off (WAT)",
      "League",
      "Game",
      "Bookmaker",
      "Line",
      "Over",
      "Under",
      "This bookmaker's fair Over %",
      "Middle line",
      "Fair Over % (all bookmakers)",
      "Lines apart",
      "The pick's game",
      "Chosen bet",
    ].join(","),
  ];
  const games = odds.leagues
    .flatMap((l) => l.games)
    .sort((a, b) => a.commenceTime.localeCompare(b.commenceTime));
  for (const g of games) {
    const c = consensusOf(g);
    const isPick = pick?.eventId === g.id;
    for (const l of [...c.lines].sort(
      (a, b) => a.line - b.line || a.title.localeCompare(b.title),
    )) {
      const io = 1 / l.over;
      const iu = 1 / l.under;
      const chosen = isPick && pick && l.title === pick.bookmaker && l.line === pick.line;
      rows.push(
        [
          when(g.commenceTime),
          g.sportTitle,
          `${g.homeTeam} vs ${g.awayTeam}`,
          l.title,
          l.line,
          l.over.toFixed(2),
          l.under.toFixed(2),
          ((io / (io + iu)) * 100).toFixed(1),
          c.middle,
          c.fairOver == null ? "" : (c.fairOver * 100).toFixed(1),
          c.spread,
          isPick ? "yes" : "",
          chosen ? `${pick!.selection} ${pick!.line}` : "",
        ]
          .map(cell)
          .join(","),
      );
    }
  }
  return rows.join("\n");
}
