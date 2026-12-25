import { useEffect, useRef, useState } from "react";
import { Loader2, Play, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { generateTodayPick } from "@/lib/picks.functions";
import { staffFetch } from "@/lib/staff-fetch";

interface TodayPick {
  sport_title: string;
  home_team: string;
  away_team: string;
  selection: string;
  line: number;
  odds: number;
}

interface Credits {
  remaining: number | null;
  used: number | null;
}

interface Outcome {
  ok: boolean;
  pick: TodayPick | null;
  message: string;
  lines: string[];
  credits: Credits;
}

/** Each league asked costs about this many credits, and a day with no pick asks every one. */
const WORST_CASE_CREDITS = 117;

function creditsText({ remaining, used }: Credits): string {
  if (remaining === null) return "Couldn't read the credits left";
  return used === null
    ? `${remaining} credits left`
    : `${remaining} of ${remaining + used} credits left`;
}

/**
 * Makes today's Daily Pick on request, the only way it gets made, then shows what the search
 * logged. Pages never make it themselves, so a day without a good game costs one search, not one
 * a visit.
 */
export function GeneratePick({ today }: { today: TodayPick | null }) {
  const isLocal = typeof window !== "undefined" && window.location.hostname === "localhost";
  const [credits, setCredits] = useState<Credits | null>(null);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const logBox = useRef<HTMLPreElement>(null);

  // The admin page's credits count: a free call that spends nothing
  useEffect(() => {
    if (isLocal) return;
    staffFetch("/api/picks/generate?credits=1")
      .then((answer) => (answer.ok ? answer.json() : null))
      .then((found: Credits | null) => found && setCredits(found))
      .catch(() => null);
  }, [isLocal]);

  const generate = async () => {
    setRunning(true);
    setOutcome(null);
    setProblem(null);
    try {
      const result = (await generateTodayPick()) as Outcome;
      setOutcome(result);
      if (result.credits.remaining !== null) setCredits(result.credits);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setRunning(false);
    }
  };

  // Shows the end of the log, where the result is
  useEffect(() => {
    logBox.current?.scrollTo({ top: logBox.current.scrollHeight });
  }, [outcome]);

  // A new pick shows across the page once it reloads
  useEffect(() => {
    if (!outcome?.pick || today) return;
    const timer = setTimeout(() => window.location.reload(), 2500);
    return () => clearTimeout(timer);
  }, [outcome, today]);

  const made = outcome?.pick ?? today;

  return (
    <section className="mb-6 rounded-xl border border-border bg-secondary/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Sparkles className="h-4 w-4 text-[#10B981]" />
            Today's Daily Pick
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {made
              ? `${made.home_team} v ${made.away_team} · ${made.selection} ${made.line} @ ${Number(made.odds).toFixed(2)}`
              : "Not made yet. It's only made when you press the button."}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {isLocal
              ? "The button works on the live site only."
              : credits
                ? creditsText(credits)
                : "Reading credits left…"}
          </p>
        </div>
        <Button
          onClick={generate}
          disabled={running || Boolean(made) || isLocal}
          className="gap-2 bg-[#10B981] text-white hover:bg-[#0e9f6e]"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {running ? "Searching…" : made ? "Already made today" : "Generate today's pick"}
        </Button>
      </div>

      {!made && !running && !outcome && !isLocal && (
        <p className="mt-3 text-xs text-muted-foreground">
          A day with no good game searches every sport, which can use up to about{" "}
          {WORST_CASE_CREDITS} credits. A normal day uses far fewer.
        </p>
      )}

      {running && (
        <p className="mt-3 text-xs text-muted-foreground">
          Searching every sport in turn. This can take up to a minute, and the full log shows when
          it's done.
        </p>
      )}

      {outcome && outcome.lines.length > 0 && (
        <pre
          ref={logBox}
          className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-black/60 p-3 font-mono text-[11px] leading-relaxed text-muted-foreground"
        >
          {outcome.lines.join("\n")}
        </pre>
      )}

      {outcome && (
        <p
          className={`mt-3 text-sm ${outcome.pick ? "text-[#10B981]" : outcome.ok ? "text-foreground" : "text-red-400"}`}
        >
          {outcome.pick && !today ? `${outcome.message} Reloading to show it…` : outcome.message}
        </p>
      )}
      {problem && <p className="mt-3 text-sm text-red-400">{problem}</p>}
    </section>
  );
}
