import { useRouter } from "@tanstack/react-router";
import { Play, RotateCw, Snowflake } from "lucide-react";
import { useState } from "react";
import { NoSlip, Printing, SlipBox, type BoxLight } from "./bet-slip";
import { DailySlip, SlateSlip } from "./pick-slips";
import { generateComboPick } from "@/lib/combo-pick.functions";
import type { GenerationRun } from "@/lib/generation-runs.functions";
import { RESULT, type Slate, type SlateDay } from "@/lib/pick-format";
import { generateTodayPick, type Pick } from "@/lib/picks.functions";
import type { RestDay } from "@/lib/rest-days";
import { searchSlipAgain } from "@/lib/slip-retry.functions";
import { generateSupportPick } from "@/lib/support-pick.functions";
import { dailyLane, slateLane, type Lane } from "@/lib/today-lanes";
import { clockWAT, countdown, todayWAT } from "@/lib/wat-time";

export type Credits = { remaining: number | null; used: number | null };
export type Outcome = { ok: boolean; message: string; lines: string[]; credits: Credits };

/** The model's own colour, and no light once it's lost. */
const lightOf = (lane: Lane, colour: BoxLight): BoxLight => (lane.tone === "bad" ? null : colour);

/** The league, unless how it stands matters more right now. */
const noteOf = (lane: Lane, otherwise: string) =>
  lane.state === "Needs result" || lane.state === "Playing"
    ? { note: lane.state, noteTone: lane.tone }
    : { note: otherwise };

function PrintButton({ again, onPress }: { again: boolean; onPress: () => void }) {
  return (
    <button type="button" className="bs-go" onClick={onPress}>
      {again ? (
        <RotateCw size={15} aria-hidden="true" />
      ) : (
        <Play size={14} fill="currentColor" aria-hidden="true" />
      )}
      {again ? "Search again" : "Print today's slip"}
    </button>
  );
}

export function DailyCard({
  pick,
  now,
  canGenerate,
  run,
  rest,
  returns,
  yesterday,
  onRan,
}: {
  pick: Pick | null;
  now: Date;
  canGenerate: boolean;
  run: GenerationRun | null;
  /** Today's rest day, when it is one, and the day picks return */
  rest: RestDay | null;
  returns: string | null;
  yesterday: Pick | null;
  onRan: (outcome: Outcome) => void;
}) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // On a rest day, or when a search already found nothing today: ask before spending credits
  const searchedToday = run?.outcome === "no_pick";

  async function generate() {
    if (running) return;
    if ((searchedToday || rest) && !asking) {
      setAsking(true);
      return;
    }
    setAsking(false);
    setRunning(true);
    setProblem(null);
    try {
      const outcome = (await generateTodayPick()) as Outcome;
      onRan(outcome);
      // Reload either way: the new run (and any new pick) shows straight away
      await router.invalidate();
      if (!outcome.ok) setProblem(outcome.message);
    } catch {
      setProblem("The search didn't finish. Try again in a minute.");
    } finally {
      setRunning(false);
    }
  }

  const foot = yesterday ? <Yesterday status={yesterday.status} odds={yesterday.odds} /> : null;

  if (running) {
    return (
      <SlipBox name="Daily Pick" note="Searching" noteTone="good" light="green" busy foot={foot}>
        <Printing title="Searching every sport">
          Hockey first, then soccer, basketball, tennis, volleyball and American football.
        </Printing>
      </SlipBox>
    );
  }

  if (!pick) {
    const empty = searchedToday && !!run;
    const bars = run && run.best_by_sport.length > 0 ? run.best_by_sport : null;
    return (
      <SlipBox
        name="Daily Pick"
        note={rest ? "Rest day" : "Not made"}
        noteTone={rest ? "rest" : "warn"}
        light={rest ? "ice" : "green"}
        foot={foot}
      >
        <NoSlip
          lip={!rest}
          icon={rest ? <Snowflake size={30} strokeWidth={1.6} aria-hidden="true" /> : null}
          title={rest ? rest.title : "No pick yet today"}
          action={
            <>
              {bars && <SportBars sports={bars} />}
              {problem && (
                <p className="td-problem" role="alert">
                  {problem}
                </p>
              )}
              {canGenerate && asking && (
                <div className="td-ask" role="alertdialog" aria-label="Search anyway?">
                  <p>
                    {empty
                      ? `Already searched at ${clockWAT(run.started_at)} and nothing reached 85%. Search again anyway? It costs about ${run.credits_used || 120} credits.`
                      : "Today is a rest day. Search anyway? It costs about 18 credits, or up to 117 if nothing qualifies."}
                  </p>
                  <div className="td-ask-row">
                    <button type="button" className="td-choice good armed" onClick={generate}>
                      {searchedToday ? "Search again" : "Search anyway"}
                    </button>
                    <button type="button" className="td-choice" onClick={() => setAsking(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {canGenerate && !asking && rest && (
                <button type="button" className="td-link" onClick={generate}>
                  Search anyway
                </button>
              )}
              {canGenerate && !asking && !rest && (
                <>
                  <PrintButton again={searchedToday} onPress={generate} />
                  <small>About 18 credits on a normal day, up to 117 if nothing qualifies</small>
                </>
              )}
            </>
          }
        >
          {rest
            ? `${rest.reason} Picks return on ${returns}.`
            : empty
              ? `Searched at ${clockWAT(run.started_at)}: nothing reached 85%.${closest(run)}`
              : canGenerate
                ? "Once a day, between 7 and 9am WAT."
                : "It prints here as soon as it's made."}
        </NoSlip>
      </SlipBox>
    );
  }

  const lane = dailyLane(pick, now);
  return (
    <SlipBox
      name="Daily Pick"
      light={lightOf(lane, "green")}
      {...noteOf(lane, pick.sport_title)}
      foot={foot}
    >
      <DailySlip key={pick.id} pick={pick} now={now} />
    </SlipBox>
  );
}

/** " Closest was American Football at 63%." */
function closest(run: GenerationRun) {
  const best = [...run.best_by_sport]
    .filter((s) => s.best !== null)
    .sort((a, b) => (b.best ?? 0) - (a.best ?? 0))[0];
  return best ? ` Closest was ${best.sport} at ${best.best}%.` : "";
}

/** Best confidence the last search saw in each sport, against the 85% line. */
function SportBars({ sports }: { sports: GenerationRun["best_by_sport"] }) {
  return (
    <div className="td-sports">
      <div className="td-pair">
        <span>Best confidence by sport</span>
        <span>needs 85%</span>
      </div>
      {sports.map((s) => {
        const value = s.best ?? 0;
        const tone = value >= 85 ? "good" : value >= 75 ? "warn" : "mute";
        const text =
          s.best !== null
            ? `${s.best}%`
            : s.leagues === 0
              ? "off"
              : !s.searched
                ? "not searched"
                : s.games === 0
                  ? "no games"
                  : "–";
        return (
          <div key={s.sport} className="td-sport">
            <span className="td-sport-name">{s.sport}</span>
            <span className="td-sport-bar">
              <i className={tone} style={{ width: `${Math.min(100, value)}%` }} />
              <b aria-hidden="true" />
            </span>
            <span className={`td-sport-val td-tone ${value >= 75 ? tone : "mute"}`}>{text}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Today's slip was saved empty (the search found nothing) and is still waiting. */
function isEmptyToday(day: SlateDay | null, now: Date) {
  return (
    !!day &&
    day.picks.length === 0 &&
    day.slate.status === "pending" &&
    day.slate.slate_date === todayWAT(now)
  );
}

/**
 * Starts a Support or Combo search, the only way one ever runs. After an empty search it first
 * clears the empty slip, then searches once more. Super admins only.
 */
function useSlipSearch(model: "support" | "combo", again: boolean) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function search() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      if (again) await searchSlipAgain({ data: { model } });
      const { status } = await (model === "support" ? generateSupportPick() : generateComboPick());
      if (status === "api_error") setProblem("The search didn't finish. Try again in a minute.");
      if (status === "needs_api_key") setProblem("The API-Football key is missing on the server.");
    } catch (err) {
      const text = err instanceof Error ? err.message : "";
      setProblem(
        !text || text.startsWith("auth:") ? "That didn't work. Sign in again and retry." : text,
      );
    } finally {
      // Reload either way: a slip may have been cleared or made
      await router.invalidate();
      setBusy(false);
    }
  }

  return { busy, problem, search };
}

/** A Support or Combo slip: one game prints like the Daily, several print as a list. */
export function SlipCard({
  model,
  day,
  yesterday,
  now,
  canSearch,
}: {
  model: "support" | "combo";
  day: SlateDay | null;
  yesterday: Slate | null;
  now: Date;
  canSearch: boolean;
}) {
  const { busy, problem, search } = useSlipSearch(model, !!day);
  const name = model === "support" ? "Support Pick" : "Combo Pick";
  const colour = model === "support" ? "pink" : "purple";
  const picks = [...(day?.picks ?? [])].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const first = picks[0];
  const foot = yesterday ? (
    <Yesterday status={yesterday.status} odds={yesterday.total_odds} />
  ) : null;

  if (busy) {
    return (
      <SlipBox name={name} note="Searching" noteTone="good" light={colour} busy foot={foot}>
        <Printing title="Searching football">Reading today's games and their odds.</Printing>
      </SlipBox>
    );
  }

  if (!day || !first) {
    const canPress = canSearch && (!day || isEmptyToday(day, now));
    const at = day?.slate.created_at ? clockWAT(day.slate.created_at) : null;
    return (
      <SlipBox
        name={name}
        note={day ? "None today" : "Not made"}
        noteTone={day ? "mute" : "warn"}
        light={day ? null : colour}
        foot={foot}
      >
        <NoSlip
          lip={!day}
          title={day ? "No games today" : "No slip yet today"}
          action={
            <>
              {problem && (
                <p className="td-problem" role="alert">
                  {problem}
                </p>
              )}
              {canPress && <PrintButton again={!!day} onPress={search} />}
            </>
          }
        >
          {day
            ? `${model === "support" ? "No game met the Support rules today." : "Not enough safe legs today."}${at ? ` Searched at ${at} WAT.` : ""}`
            : canSearch
              ? "Once a day, only when you press it. Uses a few of the 100 API-Football requests."
              : "It prints here as soon as it's made."}
        </NoSlip>
      </SlipBox>
    );
  }

  const lane = slateLane(day, now);
  const startsIn = day.slate.status === "pending" ? countdown(first.kickoff, now) : null;
  // One game shows its league; several show when the first one starts
  const about =
    picks.length === 1 ? first.league : startsIn ? `Starts ${startsIn}` : `${picks.length} games`;
  return (
    <SlipBox name={name} light={lightOf(lane, colour)} {...noteOf(lane, about)} foot={foot}>
      <SlateSlip key={day.slate.id} day={day} now={now} />
    </SlipBox>
  );
}

function Yesterday({ status, odds }: { status: string; odds: number }) {
  const result = RESULT[status] ?? RESULT.pending;
  return (
    <>
      <span>Yesterday</span>
      <span className={`td-tone ${result.tone}`}>
        {result.label} · {Number(odds).toFixed(2)}
      </span>
    </>
  );
}
