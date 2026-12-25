import { createFileRoute, useRouter } from "@tanstack/react-router";
import { Loader2, Play } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PageLoader } from "@/components/ui/page-loader";
import { getActiveSessions } from "@/lib/session-tracker";
import {
  getComboPickHistory,
  getPendingComboPickSlates,
  getTodayComboPick,
} from "@/lib/combo-pick.functions";
import { getLatestRun, type GenerationRun } from "@/lib/generation-runs.functions";
import { generateTodayPick, getBoard, type Pick } from "@/lib/picks.functions";
import { staffFetch } from "@/lib/staff-fetch";
import {
  getPendingSupportPickSlates,
  getSupportPickHistory,
  getTodaySupportPick,
} from "@/lib/support-pick.functions";
import { clockWAT, countdown, dayOfDate, dayWAT, todayWAT, yesterdayWAT } from "@/lib/wat-time";

type SlatePick = {
  id: string;
  slate_id: string;
  home_team: string;
  away_team: string;
  league: string;
  kickoff: string;
  market: string;
  selection: string;
  odds: number;
  status: string;
  reason?: string | null;
  confidence?: number | null;
  bookmaker_count?: number | null;
};
type Slate = {
  id: string;
  slate_date: string;
  total_odds: number;
  status: string;
  api_called?: boolean | null;
};
type SlateDay = { slate: Slate; picks: SlatePick[] };
type Credits = { remaining: number | null; used: number | null };
type Outcome = { ok: boolean; message: string; lines: string[]; credits: Credits };

const settle = <T,>(work: Promise<T>, fallback: T) => work.catch(() => fallback);

export const Route = createFileRoute("/dashboard/")({
  loader: async () => {
    // Support and Combo download once a day, the first time a staff page asks for them (as on Picks)
    await Promise.all([
      staffFetch("/api/support-pick/generate", { method: "GET" }).catch(() => null),
      staffFetch("/api/combo-pick/generate", { method: "GET" }).catch(() => null),
    ]);
    const [
      board,
      support,
      combo,
      pendingSupport,
      pendingCombo,
      supportHistory,
      comboHistory,
      online,
      latestRun,
    ] = await Promise.all([
      getBoard(),
      settle(getTodaySupportPick(), null),
      settle(getTodayComboPick(), null),
      settle(getPendingSupportPickSlates(), []),
      settle(getPendingComboPickSlates(), []),
      settle(getSupportPickHistory(), { slates: [], picks: [] }),
      settle(getComboPickHistory(), { slates: [], picks: [] }),
      settle(getActiveSessions(), []),
      settle(getLatestRun(), null),
    ]);
    const history: Pick[] = "history" in board ? board.history : [];
    const today: Pick | null = "today" in board ? board.today : null;
    return {
      today,
      history,
      stats: "stats" in board ? board.stats : null,
      support: (support?.slate
        ? { slate: support.slate, picks: support.picks }
        : null) as SlateDay | null,
      combo: (combo?.slate ? { slate: combo.slate, picks: combo.picks } : null) as SlateDay | null,
      pendingSupport: pendingSupport as SlateDay[],
      pendingCombo: pendingCombo as SlateDay[],
      supportSlates: supportHistory.slates as Slate[],
      comboSlates: comboHistory.slates as Slate[],
      online: online.length,
      latestRun: latestRun as GenerationRun | null,
    };
  },
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: TodayPage,
});

const money = (n: number) =>
  `${n < 0 ? "−" : "+"}₦${Math.abs(Math.round(n)).toLocaleString("en-NG")}`;
const RESULT: Record<string, { label: string; tone: string }> = {
  won: { label: "Won", tone: "good" },
  lost: { label: "Lost", tone: "bad" },
  push: { label: "Push", tone: "mute" },
  void: { label: "Void", tone: "mute" },
  pending: { label: "Waiting to settle", tone: "warn" },
};

/** Ticks every 30 seconds, for the header clock and the countdowns. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function TodayPage() {
  const data = Route.useLoaderData();
  const { me } = Route.useRouteContext();
  const isSuperAdmin = me.role === "super_admin";
  const now = useNow();
  const [credits, setCredits] = useState<Credits | null>(null);
  const isLocal = typeof window !== "undefined" && window.location.hostname === "localhost";

  // Odds credits: a free call, and only Super admins can make it
  useEffect(() => {
    if (!isSuperAdmin || isLocal) return;
    staffFetch("/api/picks/generate?credits=1")
      .then((answer) => (answer.ok ? answer.json() : null))
      .then((found: Credits | null) => found && setCredits(found))
      .catch(() => null);
  }, [isSuperAdmin, isLocal]);

  const yesterday = yesterdayWAT(now);
  const supportYesterday = data.supportSlates.find((s) => s.slate_date === yesterday) ?? null;
  const comboYesterday = data.comboSlates.find((s) => s.slate_date === yesterday) ?? null;
  const queue = needsYou(data, now);
  const todayRun = data.latestRun?.run_date === todayWAT(now) ? data.latestRun : null;

  return (
    <div className="td">
      <header className="td-head">
        <div className="td-title">
          <span className="td-eyebrow">
            {dayWAT(now).toUpperCase()} · {clockWAT(now)} WAT
          </span>
          <h1>Today</h1>
          <p>{summary(data.today, data.support, data.combo)}</p>
        </div>
        <div className="td-chips">
          <span className="td-chip">
            <i className="td-live" /> {data.online}
            <span className="td-wide">in the admin now</span>
            <span className="td-narrow">online</span>
          </span>
          {credits?.remaining != null && (
            <span className="td-chip">
              <span className="td-wide">Odds API</span>
              <span className="td-narrow">Odds</span> <b>{credits.remaining}</b>
              <span className="td-wide">left</span>
            </span>
          )}
          <span className="td-chip">
            API-Football <b>{[data.support, data.combo].filter(Boolean).length}</b>
            <span className="td-wide">of 2 downloads today</span>
            <span className="td-narrow">/ 2</span>
          </span>
        </div>
      </header>

      <Lanes
        lanes={[
          slateLane(data.support, now),
          dailyLane(data.today, now),
          slateLane(data.combo, now),
        ]}
      >
        <SupportCard day={data.support} yesterday={supportYesterday} now={now} />
        <DailyCard
          pick={data.today}
          now={now}
          canGenerate={isSuperAdmin}
          run={todayRun}
          onRan={(outcome) => {
            if (outcome.credits.remaining !== null) setCredits(outcome.credits);
          }}
        />
        <ComboCard day={data.combo} yesterday={comboYesterday} now={now} />
      </Lanes>

      <section className="td-row">
        <NeedsYou items={queue} canSettle={isSuperAdmin} />

        <div className="td-card td-side">
          <h2>Credits</h2>
          {isSuperAdmin ? <CreditsBlock credits={credits} isLocal={isLocal} /> : null}
          <div className="td-line" />
          <div className="td-pair">
            <span>API-Football</span>
            <span>{[data.support, data.combo].filter(Boolean).length} of 2 downloads today</span>
          </div>
          <small className="td-note">Support and Combo each download once a day.</small>
        </div>
      </section>

      {data.latestRun && <LastSearch run={data.latestRun} />}

      <FormCard history={data.history} stats={data.stats} />
    </div>
  );
}

type Tone = "good" | "warn" | "bad" | "mute";
// Daily sits in the middle, and a phone opens on it
const LANE_NAMES = ["Support", "Daily", "Combo"] as const;
const FIRST_LANE = 1;

type Lane = { tone: Tone; state: string };
const finishedBy = (start: string, now: Date) =>
  new Date(start).getTime() + 3 * 60 * 60 * 1000 < now.getTime();

/** Green: on track. Gold: needs you. Red: lost. Grey: nothing to show. */
function pendingLane(first: string, last: string, now: Date): Lane {
  if (countdown(first, now)) return { tone: "good", state: `Starts ${clockWAT(first)}` };
  return finishedBy(last, now)
    ? { tone: "warn", state: "Needs result" }
    : { tone: "good", state: "Playing" };
}

function resultLane(status: string): Lane {
  const result = RESULT[status] ?? RESULT.pending;
  return { tone: result.tone as Tone, state: result.label };
}

function dailyLane(pick: Pick | null, now: Date): Lane {
  if (!pick) return { tone: "warn", state: "Not made" };
  if (pick.status !== "pending") return resultLane(pick.status);
  return pendingLane(pick.commence_time, pick.commence_time, now);
}

function slateLane(day: SlateDay | null, now: Date): Lane {
  const picks = [...(day?.picks ?? [])].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  if (!day || picks.length === 0) return { tone: "mute", state: day ? "None today" : "Not ready" };
  if (day.slate.status !== "pending") return resultLane(day.slate.status);
  return pendingLane(picks[0].kickoff, picks[picks.length - 1].kickoff, now);
}

/**
 * The three model cards. On a computer they sit in a row; on a phone they become a strip you
 * swipe through, with the next card peeking in. A switcher above shows each pick's state in
 * words; its highlight follows the swipe, and tapping a part slides to that card.
 */
function Lanes({ lanes, children }: { lanes: Lane[]; children: ReactNode }) {
  const strip = useRef<HTMLElement>(null);
  const [progress, setProgress] = useState(FIRST_LANE);
  const active = Math.round(progress);

  function onScroll() {
    const box = strip.current;
    if (!box) return;
    const room = box.scrollWidth - box.clientWidth;
    setProgress(room > 0 ? (box.scrollLeft / room) * (LANE_NAMES.length - 1) : 0);
  }

  // Open on Daily: jump straight to the middle card, without a slide
  useLayoutEffect(() => {
    const box = strip.current;
    const card = box?.children[FIRST_LANE] as HTMLElement | undefined;
    if (!box || !card) return;
    box.scrollLeft = card.offsetLeft - (box.clientWidth - card.clientWidth) / 2;
    onScroll();
  }, []);

  function go(index: number) {
    const box = strip.current;
    const card = box?.children[index] as HTMLElement | undefined;
    if (!box || !card) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({
      left: card.offsetLeft - (box.clientWidth - card.clientWidth) / 2,
      behavior: still ? "auto" : "smooth",
    });
  }

  return (
    <div className="td-lanes">
      <div className="td-seg" aria-label="Jump to a pick">
        <span className="td-seg-thumb" style={{ transform: `translateX(${progress * 100}%)` }} />
        {LANE_NAMES.map((name, i) => (
          <button
            key={name}
            type="button"
            aria-pressed={active === i}
            className={active === i ? "on" : undefined}
            onClick={() => go(i)}
          >
            <span className="td-seg-name">{name}</span>
            <small className={`td-tone ${lanes[i].tone}`}>{lanes[i].state}</small>
          </button>
        ))}
      </div>
      <section ref={strip} className="td-models" aria-label="Today's picks" onScroll={onScroll}>
        {children}
      </section>
    </div>
  );
}

function summary(today: Pick | null, support: SlateDay | null, combo: SlateDay | null) {
  const daily = today
    ? `Daily Pick is ${today.selection} ${today.line} in ${today.sport_title}.`
    : "No Daily Pick yet.";
  const others = [
    support?.picks.length ? "Support" : null,
    combo?.picks.length ? "Combo" : null,
  ].filter(Boolean);
  const rest =
    others.length === 2
      ? "Support and Combo are ready."
      : others.length === 1
        ? `${others[0]} is ready.`
        : "Support and Combo aren't made yet.";
  return `${daily} ${rest}`;
}

function DailyCard({
  pick,
  now,
  canGenerate,
  run,
  onRan,
}: {
  pick: Pick | null;
  now: Date;
  canGenerate: boolean;
  run: GenerationRun | null;
  onRan: (outcome: Outcome) => void;
}) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // A search already ran today and found nothing: ask before spending the credits again
  const searchedToday = run?.outcome === "no_pick";

  async function generate() {
    if (running) return;
    if (searchedToday && !asking) {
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

  if (!pick) {
    return (
      <article className="td-model warn">
        <div className="td-model-head">
          <span className="td-label">DAILY PICK</span>
          <span className="td-badge warn">{running ? "Searching" : "Not made"}</span>
        </div>
        <div className="td-model-main">
          <strong>{running ? "Searching every sport…" : "No pick yet today"}</strong>
          <span className="td-sub">
            {running
              ? "Hockey first, then soccer, basketball, tennis, volleyball and American football."
              : searchedToday && run
                ? `Searched at ${clockWAT(run.started_at)}: nothing reached 85%.${closest(run)}`
                : canGenerate
                  ? "Press Generate between 7 and 9am WAT, once a day."
                  : "It shows here as soon as it's made."}
          </span>
        </div>
        {run && !running && run.best_by_sport.length > 0 && (
          <SportBars sports={run.best_by_sport} />
        )}
        {problem && <p className="td-problem">{problem}</p>}
        {canGenerate && asking && run && (
          <div className="td-ask" role="alertdialog" aria-label="Search again?">
            <p>
              Already searched at {clockWAT(run.started_at)} and nothing reached 85%. Search again
              anyway? It costs about {run.credits_used || 120} credits.
            </p>
            <div className="td-ask-row">
              <button type="button" className="td-choice good armed" onClick={generate}>
                Search again
              </button>
              <button type="button" className="td-choice" onClick={() => setAsking(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {canGenerate && !asking && (
          <div className="td-model-foot">
            <button type="button" className="td-go" onClick={generate} disabled={running}>
              {running ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Play size={14} fill="currentColor" />
              )}
              {running ? "Searching…" : searchedToday ? "Search again" : "Generate today's pick"}
            </button>
            <small className="td-note">
              About 18 credits on a normal day · up to 117 if nothing qualifies
            </small>
          </div>
        )}
      </article>
    );
  }

  const result = RESULT[pick.status] ?? RESULT.pending;
  const startsIn = countdown(pick.commence_time, now);
  const lane = dailyLane(pick, now);
  const badge = pick.status === "pending" && startsIn ? `Starts ${startsIn}` : lane.state;
  const tone = lane.tone;

  return (
    <article className={`td-model ${tone}`}>
      <div className="td-model-head">
        <span className="td-label">DAILY PICK</span>
        <span className={`td-badge ${tone}`}>{badge}</span>
      </div>
      <div className="td-model-main">
        <span className="td-league">{pick.sport_title.toUpperCase()}</span>
        <strong>
          {pick.away_team} @ {pick.home_team}
        </strong>
        <span className="td-time">
          {clockWAT(pick.commence_time)} WAT · {dayWAT(pick.commence_time)}
        </span>
      </div>
      <div className="td-pick">
        <div>
          <small>The pick</small>
          <span>
            {pick.selection} {pick.line}
          </span>
        </div>
        <b>{pick.odds.toFixed(2)}</b>
      </div>
      <Meter
        label="Confidence"
        value={pick.confidence}
        note={`Needs 85% · best price at ${pick.bookmaker}`}
      />
    </article>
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

const OUTCOME: Record<GenerationRun["outcome"], string> = {
  pick_saved: "Pick saved",
  no_pick: "No pick",
  already_made: "Already made",
  failed: "Didn't finish",
};

/** The last Generate run, kept in the database: when, who, credits, and the full log. */
function LastSearch({ run }: { run: GenerationRun }) {
  const [everything, setEverything] = useState(false);
  const lines = run.log
    .flatMap((entry) => entry.split("\n"))
    .filter((line) => everything || !line.includes("[API_FETCH]"));
  const meta = [
    `${dayWAT(run.started_at)} · ${clockWAT(run.started_at)}`,
    run.actor_email,
    run.credits_used !== null ? `${run.credits_used} credits` : null,
    OUTCOME[run.outcome],
  ].filter(Boolean);
  return (
    <section className="td-card">
      <div className="td-card-head">
        <h2>Last search</h2>
        <span className="td-meta">{meta.join(" · ")}</span>
      </div>
      <pre className="td-log">{lines.join("\n").replace(/\n{3,}/g, "\n\n")}</pre>
      <button type="button" className="td-link" onClick={() => setEverything((v) => !v)}>
        {everything ? "Hide the odds calls" : "Show the odds calls too"}
      </button>
    </section>
  );
}

/** "70% fair probability | 6 bookmakers | …" → 70 and 6 */
function readReason(reason?: string | null) {
  const confidence = Number(reason?.match(/(\d+(?:\.\d+)?)% fair probability/)?.[1]);
  const books = Number(reason?.match(/(\d+) bookmakers/)?.[1]);
  return {
    confidence: Number.isFinite(confidence) ? confidence : null,
    books: Number.isFinite(books) ? books : null,
  };
}

function SupportCard({
  day,
  yesterday,
  now,
}: {
  day: SlateDay | null;
  yesterday: Slate | null;
  now: Date;
}) {
  const picks = [...(day?.picks ?? [])].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const first = picks[0];
  if (!first) {
    return (
      <EmptyModel
        label="SUPPORT PICK"
        title={day ? "No games today" : "Not made yet"}
        yesterday={yesterday}
      >
        {day
          ? "No game met the Support rules today."
          : "It downloads once a day, the first time a staff page asks."}
      </EmptyModel>
    );
  }
  const startsIn = countdown(first.kickoff, now);
  const { confidence, books } = readReason(first.reason);
  const settled = day?.slate.status !== "pending";
  const lane = slateLane(day, now);

  return (
    <article className={`td-model ${lane.tone}`}>
      <div className="td-model-head">
        <span className="td-label">SUPPORT PICK</span>
        <span className={`td-badge ${lane.tone}`}>
          {!settled && startsIn ? `Starts ${startsIn}` : lane.state}
        </span>
      </div>
      {picks.length === 1 ? (
        <>
          <div className="td-model-main">
            <span className="td-league">{first.league.toUpperCase()}</span>
            <strong>
              {first.home_team} v {first.away_team}
            </strong>
            <span className="td-time">
              {clockWAT(first.kickoff)} WAT · {dayWAT(first.kickoff)}
            </span>
          </div>
          <div className="td-pick">
            <div>
              <small>The pick</small>
              <span>{first.selection}</span>
            </div>
            <b>{first.odds.toFixed(2)}</b>
          </div>
          {confidence !== null && (
            <Meter
              label="Market confidence"
              value={confidence}
              note={books ? `${books} bookmakers agree` : undefined}
            />
          )}
        </>
      ) : (
        <Legs picks={picks} total={day?.slate.total_odds ?? 0} />
      )}
      <Yesterday slate={yesterday} />
    </article>
  );
}

function ComboCard({
  day,
  yesterday,
  now,
}: {
  day: SlateDay | null;
  yesterday: Slate | null;
  now: Date;
}) {
  const picks = [...(day?.picks ?? [])].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  if (picks.length === 0) {
    return (
      <EmptyModel
        label="COMBO PICK"
        title={day ? "No games today" : "Not made yet"}
        yesterday={yesterday}
      >
        {day
          ? "Not enough safe legs today."
          : "It downloads once a day, the first time a staff page asks."}
      </EmptyModel>
    );
  }
  const settled = day?.slate.status !== "pending";
  const startsIn = countdown(picks[0].kickoff, now);
  const lane = slateLane(day, now);

  return (
    <article className={`td-model ${lane.tone}`}>
      <div className="td-model-head">
        <span className="td-label">COMBO PICK</span>
        <span className={`td-badge ${lane.tone}`}>
          {settled || !startsIn
            ? lane.state
            : `${picks.length} legs · ${(day?.slate.total_odds ?? 0).toFixed(2)} · first at ${clockWAT(picks[0].kickoff)}`}
        </span>
      </div>
      <Legs picks={picks} />
      <Yesterday slate={yesterday} />
    </article>
  );
}

function Legs({ picks, total }: { picks: SlatePick[]; total?: number }) {
  return (
    <div className="td-legs">
      {total ? (
        <div className="td-pair">
          <span>{picks.length} games</span>
          <span>Total {total.toFixed(2)}</span>
        </div>
      ) : null}
      {picks.map((leg) => (
        <div key={leg.id} className="td-leg">
          <span className="td-leg-time">{clockWAT(leg.kickoff)}</span>
          <span className="td-leg-text">
            <span>
              {leg.home_team} v {leg.away_team}
            </span>
            <small>{leg.selection}</small>
          </span>
          <span className="td-leg-odds">{leg.odds.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

function EmptyModel({
  label,
  title,
  yesterday,
  children,
}: {
  label: string;
  title: string;
  yesterday: Slate | null;
  children: React.ReactNode;
}) {
  return (
    <article className="td-model mute">
      <div className="td-model-head">
        <span className="td-label">{label}</span>
      </div>
      <div className="td-model-main">
        <strong>{title}</strong>
        <span className="td-sub">{children}</span>
      </div>
      <Yesterday slate={yesterday} />
    </article>
  );
}

function Yesterday({ slate }: { slate: Slate | null }) {
  if (!slate) return null;
  const result = RESULT[slate.status] ?? RESULT.pending;
  return (
    <div className="td-yesterday">
      <span>Yesterday</span>
      <span className={`td-tone ${result.tone}`}>
        {result.label} · {Number(slate.total_odds).toFixed(2)}
      </span>
    </div>
  );
}

function Meter({ label, value, note }: { label: string; value: number; note?: string }) {
  const width = Math.max(0, Math.min(100, value));
  return (
    <div className="td-meter">
      <div className="td-pair">
        <span>{label}</span>
        <span className="td-num">{Math.round(value)}%</span>
      </div>
      <div className="td-bar">
        <i style={{ width: `${width}%` }} />
      </div>
      {note && <small className="td-note">{note}</small>}
    </div>
  );
}

function CreditsBlock({ credits, isLocal }: { credits: Credits | null; isLocal: boolean }) {
  if (isLocal) return <small className="td-note">Odds API credits show on the live site.</small>;
  if (!credits || credits.remaining === null)
    return <small className="td-note">Reading credits left…</small>;
  const total = credits.remaining + (credits.used ?? 0);
  const share = total > 0 ? (credits.remaining / total) * 100 : 0;
  return (
    <>
      <div className="td-big">
        <b>{credits.remaining}</b>
        <span>/ {total} · Odds API</span>
      </div>
      <div className="td-bar">
        <i style={{ width: `${share}%` }} />
      </div>
      <small className="td-note">
        Enough for about {Math.floor(credits.remaining / 18)} normal days, or{" "}
        {Math.floor(credits.remaining / 117)} days with no pick.
      </small>
    </>
  );
}

type QueueItem =
  | { key: string; kind: "daily"; title: string; detail: string; pick: Pick }
  | { key: string; kind: "support" | "combo"; title: string; detail: string; day: SlateDay };

/** Finished picks that still need a result. */
function needsYou(
  data: {
    history: Pick[];
    today: Pick | null;
    pendingSupport: SlateDay[];
    pendingCombo: SlateDay[];
  },
  now: Date,
): QueueItem[] {
  const today = todayWAT(now);
  const finished = (start: string) =>
    new Date(start).getTime() + 3 * 60 * 60 * 1000 < now.getTime();
  const daily = [...data.history, ...(data.today ? [data.today] : [])]
    .filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i)
    .filter((p) => p.status === "pending" && (p.pick_date < today || finished(p.commence_time)))
    .map((p): QueueItem => ({
      key: `daily-${p.id}`,
      kind: "daily",
      pick: p,
      title: `Daily · ${dayOfDate(p.pick_date)} · ${p.away_team} @ ${p.home_team}`,
      detail: `${p.selection} ${p.line} @ ${p.odds.toFixed(2)} · ${Math.round(p.confidence)}% · finished, waiting for a result`,
    }));
  const slates = (kind: "support" | "combo", list: SlateDay[]) =>
    list
      .filter(
        ({ slate, picks }) =>
          slate.slate_date < today || (picks.length > 0 && picks.every((p) => finished(p.kickoff))),
      )
      .map(({ slate, picks }): QueueItem => ({
        key: `${kind}-${slate.id}`,
        kind,
        day: { slate, picks },
        title: `${KIND_NAME[kind]} · ${dayOfDate(slate.slate_date)} · ${picks.length} ${picks.length === 1 ? "game" : "legs"} @ ${Number(slate.total_odds).toFixed(2)}`,
        detail:
          picks.length === 1
            ? `${picks[0].home_team} v ${picks[0].away_team} · ${picks[0].selection}`
            : "Settle each leg, and the slip settles itself",
      }));
  return [
    ...daily,
    ...slates("support", data.pendingSupport),
    ...slates("combo", data.pendingCombo),
  ];
}

const KIND_NAME = { support: "Support", combo: "Combo" } as const;
const NOTICE_MS = 10000;
const failed = "It didn't save. Try again.";

/** Finished picks waiting for a result. Super admins settle them right here. */
function NeedsYou({ items, canSettle }: { items: QueueItem[]; canSettle: boolean }) {
  const router = useRouter();
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);

  // The note fades out on its own after 10 seconds
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const [open, setOpen] = useState<string | null>(null);

  // A settled pick drops out of the list, so a short note says what was saved
  async function saved(text: string) {
    setNotice({ text, id: Date.now() });
    setOpen(null);
    await router.invalidate();
  }

  return (
    <div className="td-card td-grow">
      <div className="td-card-head">
        <h2>Needs you</h2>
        {items.length > 0 && <span className="td-count">{items.length}</span>}
      </div>
      {notice && (
        <p key={notice.id} className="td-saved" role="status">
          {notice.text}
        </p>
      )}
      {items.length === 0 ? (
        <p className="td-empty">Nothing is waiting for a result.</p>
      ) : (
        items.map((item) => (
          <div key={item.key} className="td-queue">
            <div className="td-queue-row">
              <i className="td-dot warn" />
              <div className="td-queue-text">
                <span>{item.title}</span>
                <small>{item.detail}</small>
              </div>
              {canSettle && item.kind === "daily" && (
                <DailySettle pick={item.pick} onSaved={saved} />
              )}
              {canSettle && item.kind !== "daily" && (
                <button
                  type="button"
                  className="td-choice"
                  aria-expanded={open === item.key}
                  onClick={() => setOpen(open === item.key ? null : item.key)}
                >
                  {open === item.key
                    ? "Close"
                    : item.day.picks.length === 1
                      ? "Settle"
                      : "Settle legs"}
                </button>
              )}
            </div>
            {canSettle && item.kind !== "daily" && open === item.key && (
              <SlateSettle kind={item.kind} day={item.day} onSaved={saved} />
            )}
          </div>
        ))
      )}
    </div>
  );
}

const DAILY_CHOICES = [
  { status: "won", label: "Won", tone: "good" },
  { status: "lost", label: "Lost", tone: "bad" },
  { status: "void", label: "Back", tone: "mute" },
] as const;

/** Won, Lost or Back (money back). The first tap asks to confirm; a second tap within 4s saves. */
function DailySettle({ pick, onSaved }: { pick: Pick; onSaved: (text: string) => Promise<void> }) {
  const [armed, setArmed] = useState<string | null>(null);
  const [total, setTotal] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!armed || busy) return;
    const timer = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(timer);
  }, [armed, busy]);

  const stake = pick.stake || 100;
  const preview = (status: string) =>
    status === "won"
      ? money(stake * (pick.odds - 1))
      : status === "lost"
        ? money(-stake)
        : "money back";

  async function choose(status: string, label: string) {
    if (busy) return;
    if (armed !== status) {
      setArmed(status);
      setProblem(null);
      return;
    }
    setBusy(true);
    try {
      const response = await staffFetch("/api/settle-pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pickId: pick.id,
          status,
          finalTotal: total ? parseFloat(total) : null,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || failed);
      await onSaved(
        `Daily ${dayOfDate(pick.pick_date)} saved as ${label} · ${typeof result.profit === "number" ? money(result.profit) : preview(status)}`,
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : failed);
      setBusy(false);
      setArmed(null);
    }
  }

  return (
    <div className="td-settle">
      <input
        className="td-total"
        inputMode="decimal"
        placeholder="Total"
        aria-label="Final score total (optional)"
        value={total}
        onChange={(e) => setTotal(e.target.value.replace(/[^\d.]/g, ""))}
        disabled={busy}
      />
      {DAILY_CHOICES.map((c) => (
        <button
          key={c.status}
          type="button"
          className={`td-choice ${c.tone}${armed === c.status ? " armed" : ""}`}
          onClick={() => choose(c.status, c.label)}
          disabled={busy}
        >
          {busy && armed === c.status ? <Loader2 size={13} className="animate-spin" /> : null}
          {armed === c.status ? `Confirm ${c.label} · ${preview(c.status)}` : c.label}
        </button>
      ))}
      {problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}

const LEG_CHOICES = [
  { status: "won", label: "W", name: "Won", tone: "good" },
  { status: "lost", label: "L", name: "Lost", tone: "bad" },
  { status: "void", label: "Void", name: "Void", tone: "mute" },
] as const;

/** A result for each leg, then one save. The slip result follows the System page's rule. */
function SlateSettle({
  kind,
  day,
  onSaved,
}: {
  kind: "support" | "combo";
  day: SlateDay;
  onSaved: (text: string) => Promise<void>;
}) {
  const legs = [...day.picks].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const [results, setResults] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const done = legs.every((leg) => results[leg.id]);
  // Same rule as the System page: any lost leg loses the slip; otherwise it is won
  const slip = legs.some((leg) => results[leg.id] === "lost") ? "lost" : "won";
  const profit = slip === "won" ? 100 * (Number(day.slate.total_odds) - 1) : -100;

  async function save() {
    if (!done || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const response = await staffFetch(`/api/settle-${kind}-pick`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slateId: day.slate.id,
          slateStatus: slip,
          pickResults: legs.map((leg) => ({ pickId: leg.id, status: results[leg.id] })),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || failed);
      await onSaved(
        `${KIND_NAME[kind]} ${dayOfDate(day.slate.slate_date)} saved as ${slip === "won" ? "Won" : "Lost"} · ${money(typeof result.profit === "number" ? result.profit : profit)}`,
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : failed);
      setBusy(false);
    }
  }

  return (
    <div className="td-legs-settle">
      {legs.map((leg) => (
        <div key={leg.id} className="td-leg-settle">
          <span className="td-leg-text">
            <span>
              {leg.home_team} v {leg.away_team}
            </span>
            <small>
              {clockWAT(leg.kickoff)} · {leg.selection} @ {leg.odds.toFixed(2)}
            </small>
          </span>
          <div
            className="td-leg-choices"
            role="group"
            aria-label={`Result for ${leg.home_team} v ${leg.away_team}`}
          >
            {LEG_CHOICES.map((c) => (
              <button
                key={c.status}
                type="button"
                title={c.name}
                aria-pressed={results[leg.id] === c.status}
                className={`td-choice small ${c.tone}${results[leg.id] === c.status ? " picked" : ""}`}
                onClick={() => setResults({ ...results, [leg.id]: c.status })}
                disabled={busy}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="td-slip">
        <span>
          {done ? (
            <>
              Slip:{" "}
              <b className={`td-tone ${slip === "won" ? "good" : "bad"}`}>
                {slip === "won" ? "Won" : "Lost"} · {money(profit)}
              </b>
            </>
          ) : (
            `Choose a result for each ${legs.length === 1 ? "game" : "leg"}`
          )}
        </span>
        <button type="button" className="td-save" onClick={save} disabled={!done || busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : null}
          {busy ? "Saving…" : "Save result"}
        </button>
      </div>
      {problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}

function FormCard({
  history,
  stats,
}: {
  history: Pick[];
  stats: { wins: number; losses: number; pushes: number; profit: number; roi: number } | null;
}) {
  // The last 14 picks on a computer; a phone shows the newest 7 (the rest are hidden by CSS)
  const recent = [...history]
    .sort((a, b) => b.pick_date.localeCompare(a.pick_date))
    .slice(0, 14)
    .reverse();
  const columns = {
    "--n": recent.length,
    "--n-phone": Math.min(7, recent.length),
  } as React.CSSProperties;
  const mark = (status: string) =>
    status === "won"
      ? ["W", "good"]
      : status === "lost"
        ? ["L", "bad"]
        : status === "pending"
          ? ["?", "warn"]
          : ["P", "mute"];
  return (
    <section className="td-card">
      <h2>Daily Pick form</h2>
      <div className="td-form" style={columns}>
        {recent.map((p) => {
          const [letter, tone] = mark(p.status);
          return (
            <div key={p.id} className="td-form-day">
              <span className={`td-mark ${tone}`}>{letter}</span>
              <small>{dayOfDate(p.pick_date).replace(/^\w+ /, "")}</small>
            </div>
          );
        })}
      </div>
      {stats && (
        <div className="td-stats">
          <div className="td-pair">
            <span>Record</span>
            <span className="td-num td-record">
              <span className="td-tone good">{stats.wins}W</span>
              <span className="td-dash">–</span>
              <span className="td-tone bad">{stats.losses}L</span>
              <span className="td-dash">–</span>
              <span className="td-tone mute">{stats.pushes}P</span>
            </span>
          </div>
          <div className="td-pair">
            <span>₦100 on every pick</span>
            <span className={`td-num td-tone ${stats.profit >= 0 ? "good" : "bad"}`}>
              {money(stats.profit)}
            </span>
          </div>
          <div className="td-pair">
            <span>Return on stakes</span>
            <span className="td-num">
              {stats.roi >= 0 ? "+" : ""}
              {stats.roi.toFixed(1)}%
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
