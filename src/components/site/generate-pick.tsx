import { useEffect, useRef, useState } from "react";
import { Loader2, Play, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";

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
  status: number;
  success?: boolean;
  message?: string;
  error?: string;
  pick?: TodayPick | null;
  credits?: Credits;
}

/** Each league asked costs about this many credits, and a day with no pick asks every one. */
const WORST_CASE_CREDITS = 117;
/** Lines kept in the log, so a long run doesn't slow the page. */
const KEEP_LINES = 400;

function creditsText({ remaining, used }: Credits): string {
  if (remaining === null) return "Couldn't read the credits left";
  return used === null
    ? `${remaining} credits left`
    : `${remaining} of ${remaining + used} credits left`;
}

/**
 * Makes today's Daily Pick on request, the only way it gets made, and shows the log as it runs.
 * Pages never make it themselves, so a day without a good game costs one search, not one a visit.
 */
export function GeneratePick({ today }: { today: TodayPick | null }) {
  const isLocal = typeof window !== "undefined" && window.location.hostname === "localhost";
  const [credits, setCredits] = useState<Credits | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const logBox = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (isLocal) return;
    fetch("/api/picks/generate?credits=1", { credentials: "same-origin" })
      .then((answer) => (answer.ok ? answer.json() : null))
      .then((found: Credits | null) => found && setCredits(found))
      .catch(() => null);
  }, [isLocal]);

  // Keeps the newest line in view
  useEffect(() => {
    logBox.current?.scrollTo({ top: logBox.current.scrollHeight });
  }, [lines]);

  const generate = async () => {
    setRunning(true);
    setLines([]);
    setOutcome(null);
    setProblem(null);
    try {
      const answer = await fetch("/api/picks/generate?stream=1", { credentials: "same-origin" });
      if (answer.status === 401) throw new Error("Your admin session ran out. Enter the PIN again.");
      if (!answer.ok || !answer.body) throw new Error(`The server answered ${answer.status}.`);

      const reader = answer.body.getReader();
      const decoder = new TextDecoder();
      let rest = "";
      for (;;) {
        const { done, value } = await reader.read();
        rest += decoder.decode(value, { stream: !done });
        const parts = rest.split("\n");
        rest = parts.pop() ?? "";
        const fresh: string[] = [];
        for (const line of parts) {
          if (line.startsWith("@@RESULT ")) setOutcome(JSON.parse(line.slice(9)) as Outcome);
          else if (line.trim()) fresh.push(line);
        }
        if (fresh.length) setLines((kept) => [...kept, ...fresh].slice(-KEEP_LINES));
        if (done) break;
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    if (outcome?.credits) setCredits(outcome.credits);
    // A new pick shows across the page once it reloads
    if (outcome?.pick && !today) {
      const timer = setTimeout(() => window.location.reload(), 2500);
      return () => clearTimeout(timer);
    }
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
              ? `${made.home_team} v ${made.away_team} · ${made.selection} ${made.line} @ ${made.odds.toFixed(2)}`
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

      {(running || lines.length > 0) && (
        <pre
          ref={logBox}
          className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-black/60 p-3 font-mono text-[11px] leading-relaxed text-muted-foreground"
        >
          {lines.length ? lines.join("\n") : "Starting…"}
        </pre>
      )}

      {outcome && (
        <p
          className={`mt-3 text-sm ${outcome.pick ? "text-[#10B981]" : outcome.success ? "text-foreground" : "text-red-400"}`}
        >
          {outcome.pick
            ? "Today's pick is saved. Reloading to show it…"
            : outcome.message || outcome.error || "Finished."}
        </p>
      )}
      {problem && <p className="mt-3 text-sm text-red-400">{problem}</p>}
    </section>
  );
}
