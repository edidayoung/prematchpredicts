import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PageLoader } from "@/components/ui/page-loader";
import { getActiveSessions } from "@/lib/session-tracker";
import {
  getComboPickHistory,
  getPendingComboPickSlates,
  getTodayComboPick,
} from "@/lib/combo-pick.functions";
import { getLatestRun, type GenerationRun } from "@/lib/generation-runs.functions";
import { returnsOn, type RestDay } from "@/lib/rest-days";
import { getConnections, type Connection } from "@/lib/connections.functions";
import { getRestDays } from "@/lib/rest-days.functions";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { matchName, money, type Slate, type SlateDay } from "@/lib/pick-format";
import { DailyCard, SlipCard, type Credits } from "@/components/site/today-cards";
import { DailySettle, KIND_NAME, SlateSettle } from "@/components/site/settle-controls";
import { staffFetch } from "@/lib/staff-fetch";
import { runProfitRules } from "@/lib/take-profit.functions";
import {
  getPendingSupportPickSlates,
  getSupportPickHistory,
  getTodaySupportPick,
} from "@/lib/support-pick.functions";
import { dailyLane, slateLane, type Lane } from "@/lib/today-lanes";
import { clockWAT, dayOfDate, dayWAT, todayWAT, yesterdayWAT } from "@/lib/wat-time";

const settle = <T,>(work: Promise<T>, fallback: T) => work.catch(() => fallback);

export const Route = createFileRoute("/dashboard/")({
  loader: async () => {
    // Automatic take-profit rules run when Today opens (and after a settle refreshes it): tracker
    // balances only change when a Daily Pick is settled here. It never throws or holds the page up long.
    await runProfitRules().catch(() => undefined);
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
      rest,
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
      settle(getRestDays(), null),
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
      restDays: rest?.days ?? [],
    };
  },
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: TodayPage,
});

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
  const dailyYesterday = data.history.find((p) => p.pick_date === yesterday) ?? null;
  const queue = needsYou(data, now);
  const todayRun = data.latestRun?.run_date === todayWAT(now) ? data.latestRun : null;
  // A planned day off, unless a pick was made anyway
  const rest = data.today ? null : (data.restDays.find((d) => d.day === todayWAT(now)) ?? null);
  const returns = rest
    ? dayOfDate(returnsOn(rest.day, new Set(data.restDays.map((d) => d.day))))
    : null;

  return (
    <div className="td">
      <header className="td-head">
        <div className="td-title">
          <span className="td-eyebrow">
            {dayWAT(now).toUpperCase()} · {clockWAT(now)} WAT
          </span>
          <h1>Today</h1>
          <p>{summary(data.today, data.support, data.combo, rest)}</p>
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

      {isSuperAdmin && <ConnectionAlert />}

      <Lanes
        lanes={[
          slateLane(data.support, now),
          rest ? { tone: "rest", state: "Rest day" } : dailyLane(data.today, now),
          slateLane(data.combo, now),
        ]}
      >
        <SlipCard
          model="support"
          day={data.support}
          yesterday={supportYesterday}
          now={now}
          canSearch={isSuperAdmin}
        />
        <DailyCard
          pick={data.today}
          now={now}
          canGenerate={isSuperAdmin}
          run={todayRun}
          rest={rest}
          returns={returns}
          yesterday={dailyYesterday}
          onRan={(outcome) => {
            if (outcome.credits.remaining !== null) setCredits(outcome.credits);
          }}
        />
        <SlipCard
          model="combo"
          day={data.combo}
          yesterday={comboYesterday}
          now={now}
          canSearch={isSuperAdmin}
        />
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
          <small className="td-note">Support and Combo search only when you print the slip.</small>
        </div>
      </section>

      {data.latestRun && <LastSearch run={data.latestRun} />}

      <FormCard history={data.history} stats={data.stats} />
    </div>
  );
}

const SEEN_KEY = "pp-admin:connections-seen";

/**
 * A line for each connection that's down or running low, so it's seen before Generate is
 * pressed. Checked once the page has opened, so it never slows Today down. Nothing shows when all
 * is well. A connection that's down always shows. When the only trouble is something running low,
 * "Seen" hides it until that changes: another goes wrong, one gets worse, or all is fixed and then
 * breaks again.
 */
function ConnectionAlert() {
  const [problems, setProblems] = useState<Connection[]>([]);
  const [local, setLocal] = useState(false);
  const [hidden, setHidden] = useState(true);
  // Which connections are wrong and how, not the exact wording (credits left changes every search)
  const state = problems.map((c) => `${c.id}:${c.health}`).join("|");

  useEffect(() => {
    let live = true;
    getConnections({ data: {} })
      .then((found) => {
        if (!live) return;
        const wrong = found.items.filter((c) => c.health !== "ok");
        const now = wrong.map((c) => `${c.id}:${c.health}`).join("|");
        let seen: string | null = null;
        try {
          seen = localStorage.getItem(SEEN_KEY);
          // All fixed: forget it, so the next problem shows even if it's the same as before
          if (!wrong.length) localStorage.removeItem(SEEN_KEY);
        } catch {
          // Private browsing: it shows every time
        }
        setLocal(found.local);
        setProblems(wrong);
        // Down is critical, so it always shows; only "running low" can be put away with Seen
        setHidden(!wrong.some((c) => c.health === "down") && seen === now);
      })
      .catch(() => null);
    return () => {
      live = false;
    };
  }, []);

  function seen() {
    setHidden(true);
    try {
      localStorage.setItem(SEEN_KEY, state);
    } catch {
      // Private browsing: it just won't be remembered
    }
  }

  if (!problems.length || hidden) return null;
  return (
    <div className="td-alert" role="status">
      {problems.map((c) => (
        <p key={c.id} className={c.health}>
          <i aria-hidden="true" />
          <b>{c.name}</b> {c.status}
        </p>
      ))}
      <span className="td-alert-tools">
        <Link to="/dashboard/system" className="td-alert-link">
          {local ? "This computer's keys · see System" : "See System"}
        </Link>
        {!problems.some((c) => c.health === "down") && (
          <button type="button" className="td-choice small" onClick={seen}>
            Seen
          </button>
        )}
      </span>
    </div>
  );
}

// Daily sits in the middle, and a phone opens on it
const LANE_NAMES = ["Support", "Daily", "Combo"] as const;
const FIRST_LANE = 1;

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
        <span
          className={`td-seg-thumb mc-${LANE_NAMES[active].toLowerCase()}`}
          style={{ transform: `translateX(${progress * 100}%)` }}
        />
        {LANE_NAMES.map((name, i) => (
          <button
            key={name}
            type="button"
            aria-pressed={active === i}
            className={`mc-${name.toLowerCase()}${active === i ? " on" : ""}`}
            onClick={() => go(i)}
          >
            <span className="td-seg-name">{name}</span>
            <small
              className={
                // On its way: the model's own colour. A result keeps green, red or gold
                lanes[i].tone === "good" && lanes[i].state !== "Won"
                  ? "td-seg-live"
                  : `td-tone ${lanes[i].tone}`
              }
            >
              {lanes[i].state}
            </small>
          </button>
        ))}
      </div>
      <section ref={strip} className="td-models" aria-label="Today's picks" onScroll={onScroll}>
        {children}
      </section>
    </div>
  );
}

function summary(
  today: Pick | null,
  support: SlateDay | null,
  combo: SlateDay | null,
  off: RestDay | null,
) {
  const daily = today
    ? `Daily Pick is ${today.selection} ${today.line} in ${today.sport_title}.`
    : off
      ? `No Daily Pick: ${off.title}.`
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
      title: `Daily · ${dayOfDate(p.pick_date)} · ${matchName(p.home_team, p.away_team)}`,
      detail: `${p.selection} ${p.line} @ ${p.odds.toFixed(2)} · ${Math.round(p.confidence)}% · finished, waiting for a result`,
    }));
  const slates = (kind: "support" | "combo", list: SlateDay[]) =>
    list
      // An empty slip (no games found that day) has nothing to settle
      .filter(
        ({ slate, picks }) =>
          picks.length > 0 && (slate.slate_date < today || picks.every((p) => finished(p.kickoff))),
      )
      .map(({ slate, picks }): QueueItem => ({
        key: `${kind}-${slate.id}`,
        kind,
        day: { slate, picks },
        title: `${KIND_NAME[kind]} · ${dayOfDate(slate.slate_date)} · ${picks.length} ${picks.length === 1 ? "game" : "legs"} @ ${Number(slate.total_odds).toFixed(2)}`,
        detail:
          picks.length === 1
            ? `${matchName(picks[0].home_team, picks[0].away_team)} · ${picks[0].selection}`
            : "Settle each leg, and the slip settles itself",
      }));
  return [
    ...daily,
    ...slates("support", data.pendingSupport),
    ...slates("combo", data.pendingCombo),
  ];
}

const NOTICE_MS = 10000;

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
