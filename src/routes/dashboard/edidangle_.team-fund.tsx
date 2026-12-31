import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  BadgeCheck,
  Download,
  Ban,
  Banknote,
  History,
  ImageIcon,
  Lock,
  Scale,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ProofViewer,
  TeamFundSheet,
  type TeamFundAction,
} from "@/components/site/team-fund-sheets";
import { PageLoader } from "@/components/ui/page-loader";
import {
  MAX_LEVEL,
  STATUS_LABEL,
  type TeamFundBet,
  type TeamFundChange,
  type TeamFundCheck,
  type TeamFundPick,
  type TeamFundSummary,
  type TeamFundView,
} from "@/lib/team-fund-rules";
import { getTeamFund } from "@/lib/team-fund.functions";
import { teamFundReport, teamFundReportName } from "@/lib/team-fund-report";
import { heatColor, naira } from "@/lib/tracker-math";
import { clockWAT, dayOfDate, dayWAT, todayWAT } from "@/lib/wat-time";

/*
 * The team fund: the team's SportyBet test. Everyone on the admin team sees all of it;
 * only the owner gets the buttons. It wears a cream double-line frame so it can never be
 * mistaken for a paper tracker.
 */

/** sample: made-up numbers on localhost. fund: an older fund to open read only. */
type Search = { sample?: "1"; fund?: string };

export const Route = createFileRoute("/dashboard/edidangle_/team-fund")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(search.sample === "1" || search.sample === 1 ? { sample: "1" as const } : {}),
    ...(typeof search.fund === "string" && /^[0-9a-f-]{36}$/.test(search.fund)
      ? { fund: search.fund }
      : {}),
  }),
  loaderDeps: ({ search }) => ({ sample: search.sample, fund: search.fund }),
  loader: async ({ deps }): Promise<TeamFundView & { sample?: boolean }> => {
    // Local check only: the preview's made-up numbers. Left out of the live build.
    if (import.meta.env.DEV && deps.sample) {
      const { SAMPLE_VIEW } = await import("@/lib/team-fund-sample");
      // A past fund opened in sample mode shows the same numbers, read only
      if (!deps.fund) return { ...SAMPLE_VIEW, sample: true };
      // A past fund in sample mode: the same numbers, read only, as finished (or failed for "First go")
      const failed = deps.fund.endsWith("1");
      return {
        ...SAMPLE_VIEW,
        sample: true,
        past: true,
        canEdit: false,
        tracker: { ...SAMPLE_VIEW.tracker!, status: failed ? "stopped" : "finished" },
        changes: [
          {
            id: "end",
            bet_id: null,
            action: failed ? "failed" : "finished",
            old_value: null,
            new_value: null,
            reason: failed ? "Money ran out" : null,
            by_email: null,
            created_at: "2027-03-31T23:00:00Z",
          },
          ...SAMPLE_VIEW.changes,
        ],
      };
    }
    return getTeamFund({ data: { fundId: deps.fund } });
  },
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: TeamFundPage,
});

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${naira(Math.abs(n))}`;
const odds2 = (n: number | null) => (n == null ? "–" : n.toFixed(2));

function tipGap(minutes: number) {
  const m = Math.abs(minutes);
  const text = m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  return minutes >= 0 ? `${text} before tip-off` : `${text} after tip-off`;
}

/** The next Sunday on or after a YYYY-MM-DD day. */
function sundayFrom(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}

function TeamFundPage() {
  const view = Route.useLoaderData();
  const { me } = Route.useRouteContext();
  const top = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState<TeamFundAction | null>(null);
  const [viewing, setViewing] = useState<TeamFundBet | null>(null);
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);
  const router = useRouter();

  // A short note says what was saved, then fades after 10 seconds
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(timer);
  }, [notice]);

  /** The whole fund as a CSV file (summary, every bet, change log, balance checks), made here in the browser. */
  function downloadReport() {
    const blob = new Blob([`\uFEFF${teamFundReport(view)}`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = teamFundReportName(view);
    a.click();
    URL.revokeObjectURL(url);
  }

  async function saved(text: string) {
    setAsked(null);
    setNotice({ text, id: Date.now() });
    await router.invalidate();
  }

  const t = view.tracker;
  // Opening another fund starts at the top of the page
  useEffect(() => {
    top.current?.closest(".cr-scroll")?.scrollTo(0, 0);
  }, [t?.id]);
  const owner = view.canEdit && !view.sample;
  // Past funds are read only; in sample mode the buttons open the sheets but save nothing
  const act = !view.past && (owner || view.sample) ? setAsked : undefined;

  if (!t) {
    return (
      <div className="pk tf" ref={top}>
        <BackLink />
        <section className="pk-detail tf-empty">
          <span className="td-label">TEAM FUND</span>
          <p className="td-sub">
            There's no team fund yet. It's started once from New test tracker on Edidangle.
          </p>
        </section>
      </div>
    );
  }

  const over = t.status !== "active";
  // Each day with no Daily Pick moved the end date back one day (logged in the change log)
  const moved = view.changes.filter((c) => c.action === "end_moved").length;
  const latest = view.bets[0];
  const s = view.stats;

  return (
    <div className="pk tf" ref={top}>
      <BackLink />
      {view.past && (
        <p className="tf-past-note" role="note">
          <History size={14} aria-hidden="true" />
          Past team fund · read only ·{" "}
          <Link to="/dashboard/edidangle/team-fund" search={(prev) => ({ sample: prev.sample })}>
            Back to the current one
          </Link>
        </p>
      )}
      {view.sample && (
        <p className="tf-sample td-label" role="note">
          SAMPLE NUMBERS · LOCAL CHECK ONLY · NOTHING IS SAVED HERE
        </p>
      )}
      {notice && (
        <p key={notice.id} className="td-saved" role="status">
          {notice.text}
        </p>
      )}
      {asked && (
        <TeamFundSheet
          key={asked.kind}
          action={asked}
          sample={view.sample}
          onClose={() => setAsked(null)}
          onDone={saved}
        />
      )}
      {viewing && <ProofViewer bet={viewing} onClose={() => setViewing(null)} />}

      <section className={`tf-vault${over ? " over" : ""}`} aria-label="Team fund">
        <span className="tf-seal">
          <Banknote size={14} aria-hidden="true" />
          TEAM FUND · {t.bookmaker.toUpperCase()}
        </span>
        <span className="tf-lock">
          <Lock size={13} aria-hidden="true" />
          RULES LOCKED
        </span>

        <header className="tf-head">
          <div className="pk-title">
            <h1>{t.name}</h1>
            <p>
              Normal · {MAX_LEVEL} levels · Compounding on · Every Daily Pick ·{" "}
              {dayOfDate(t.start_date)} – {dayOfDate(t.end_date)}
              {moved > 0 &&
                ` (moved ${moved} ${moved === 1 ? "day" : "days"} for days with no Daily Pick)`}
            </p>
            {over && (
              <span className={`tf-status ${t.status}`}>
                {t.status === "stopped" && <TriangleAlert size={14} aria-hidden="true" />}
                {STATUS_LABEL[t.status]}
              </span>
            )}
          </div>
          <div className="tf-balance">
            <span className="td-label">BALANCE ON {t.bookmaker.toUpperCase()}</span>
            <b className="td-num">{naira(t.current_bankroll)}</b>
            <span className={`td-tone ${s.profit >= 0 ? "good" : "bad"}`}>
              {signed(s.profit)} · {s.profit >= 0 ? "+" : "−"}
              {Math.abs((s.profit / t.starting_bankroll) * 100).toFixed(1)}% since{" "}
              {dayOfDate(t.start_date)}
            </span>
          </div>
        </header>

        <dl className="tf-strip">
          <div>
            <dt className="td-label">LEVEL</dt>
            <dd className="td-num">
              {t.current_level} <small>of {MAX_LEVEL}</small>
            </dd>
          </div>
          <div>
            <dt className="td-label">NEXT STAKE</dt>
            <dd className="td-num">
              {over ? "–" : naira(view.ladder[t.current_level - 1]?.stake ?? 0)}
            </dd>
          </div>
          <div>
            <dt className="td-label">RECORD</dt>
            <dd className="td-num">
              <span className="td-tone good">{s.wins}W</span> ·{" "}
              <span className="td-tone bad">{s.losses}L</span>
              <small>
                {s.voids ? ` · ${s.voids} void` : ""}
                {s.skipped ? ` · ${s.skipped} skipped` : ""}
              </small>
            </dd>
          </div>
          <div>
            <dt className="td-label">SPORTYBET ODDS VS MODEL</dt>
            <dd className="td-num">
              {s.oddsGap == null
                ? "–"
                : `${s.oddsGap >= 0 ? "+" : "−"}${Math.abs(s.oddsGap).toFixed(2)}`}
              {s.extraFromOdds !== 0 && (
                <small className={`td-tone ${s.extraFromOdds > 0 ? "good" : "bad"}`}>
                  {" "}
                  {signed(s.extraFromOdds)}
                </small>
              )}
            </dd>
          </div>
          <div>
            <dt className="td-label">PROOF</dt>
            <dd className="td-num tf-proof-sum">
              {s.settled > 0 && s.proofComplete === s.settled && (
                <BadgeCheck size={17} aria-hidden="true" />
              )}
              {s.proofComplete} of {s.settled} <small>settled</small>
            </dd>
          </div>
        </dl>

        <ol className="tf-ladder" aria-label="Stake for each level">
          {view.ladder.map((l) => {
            const now = !over && l.level === t.current_level;
            return (
              <li
                key={l.level}
                className={now ? "now" : undefined}
                style={{ "--heat": heatColor((l.level - 1) / (MAX_LEVEL - 1)) } as CSSProperties}
              >
                <span className="td-label">
                  L{l.level}
                  {now ? " · NOW" : l.level === MAX_LEVEL ? " · LAST" : ""}
                </span>
                <b className="td-num">{naira(l.stake)}</b>
              </li>
            );
          })}
        </ol>

        {over ? (
          <FinalResult view={view} />
        ) : (
          <Today view={view} latest={latest} act={act} open={setViewing} />
        )}

        {view.missing.length > 0 && (
          <Missing picks={view.missing} level={t.current_level} act={act} />
        )}

        <div className="tf-cols">
          <BetLog bets={view.bets} act={act} open={setViewing} onDownload={downloadReport} />
          <aside className="tf-side">
            <ChangeLog changes={view.changes} meEmail={me.email} />
            <Checks
              checks={view.checks}
              balance={t.current_bankroll}
              act={over ? undefined : act}
            />
          </aside>
        </div>
      </section>

      <PastFunds funds={view.funds} viewing={t.id} />
    </div>
  );
}

function BackLink() {
  return (
    <div className="tkp-nav">
      <Link to="/dashboard/edidangle" className="tkp-back" aria-label="Back to Edidangle">
        <span className="tkp-back-icon" aria-hidden="true">
          <ArrowLeft size={15} />
        </span>
        <span>
          Back<span className="tkp-back-to"> to Edidangle</span>
        </span>
      </Link>
    </div>
  );
}

/** A screenshot: a small picture that opens full size, or the drawn ticket while there's none. */
function Shot({ url, label, onOpen }: { url: string | null; label: string; onOpen?: () => void }) {
  const paper = (
    <span className="tf-paper" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
  if (onOpen) {
    return (
      <button
        type="button"
        className={`tf-shot${url ? "" : " empty"}`}
        onClick={onOpen}
        aria-label={`See the ${label} screenshot`}
      >
        {url ? <img src={url} alt="" loading="lazy" /> : paper}
      </button>
    );
  }
  if (!url) return <span className="tf-shot empty">{paper}</span>;
  return (
    <a
      className="tf-shot"
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={`Open the ${label} screenshot`}
    >
      <img src={url} alt="" loading="lazy" />
    </a>
  );
}

type Act = ((a: TeamFundAction) => void) | undefined;
type Open = (bet: TeamFundBet) => void;

/** Today's Daily Pick as four steps: pick out, placed, result, settled ticket. */
function Today({
  view,
  latest,
  act,
  open,
}: {
  view: TeamFundView;
  latest: TeamFundBet | undefined;
  act: Act;
  open: Open;
}) {
  const next = view.next;
  const t = view.tracker!;
  const today = todayWAT();

  // Nothing to show yet: before the first day, or between Daily Picks
  if (!next && !latest) {
    return (
      <div className="tf-today">
        <h2 className="tf-h2">Today</h2>
        <p className="td-sub">
          {today < t.start_date
            ? `The test starts ${dayOfDate(t.start_date)}. The first Daily Pick shows here.`
            : "No Daily Pick yet today."}
        </p>
      </div>
    );
  }

  const pick = next?.pick;
  const bet = next ? null : latest!;
  const game = pick ?? bet!;
  const day = pick?.pick_date ?? bet!.pick_date;
  const won = bet?.result === "won";

  return (
    <div className="tf-today">
      <div className="tf-today-head">
        <h2 className="tf-h2">
          {day === today ? "Today" : "Latest"} · {dayOfDate(day)}
        </h2>
        <span className="td-sub">
          {game.home_team} vs {game.away_team} · {game.selection} · tip-off{" "}
          {clockWAT(game.commence_time)} WAT
        </span>
      </div>

      {bet?.state === "not_placed" ? (
        <div className="tf-skip">
          <Ban size={16} aria-hidden="true" />
          <div>
            <b>Not placed</b>
            <span>
              “{bet.not_placed_reason}” · stays on level {t.current_level}
            </span>
          </div>
        </div>
      ) : (
        <ol className="tf-steps">
          <li className="done">
            <span className="tf-step-n">✓ 1 · PICK OUT</span>
            <span>Daily Pick</span>
            <span className="td-num tf-dim">
              Model odds {odds2(pick?.model_odds ?? bet!.model_odds)}
            </span>
          </li>

          {next ? (
            <li className="todo">
              <span className="tf-step-n">2 · PLACE IT</span>
              <span>
                Stake <b className="td-num">{naira(next.stake)}</b> · level {next.level}
              </span>
              {act && (
                <div className="tf-step-acts">
                  <button
                    type="button"
                    className="tf-btn primary"
                    disabled={!!next.blocked}
                    onClick={() =>
                      act({ kind: "placed", pick: next.pick, stake: next.stake, level: next.level })
                    }
                  >
                    I placed it
                  </button>
                  <button
                    type="button"
                    className="tf-link"
                    onClick={() => act({ kind: "not_placed", pick: next.pick, level: next.level })}
                  >
                    Not placed
                  </button>
                </div>
              )}
              {next.blocked && <span className="tf-dim">{next.blocked}</span>}
              {!act && !next.blocked && <span className="tf-dim">Not placed yet</span>}
            </li>
          ) : (
            <li className="done tf-step-shot">
              <Shot url={bet!.placedShotUrl} label="ticket" onOpen={() => open(bet!)} />
              <div>
                <span className="tf-step-n">✓ 2 · PLACED</span>
                <b className="td-num tf-big">{odds2(bet!.odds)}</b>
                <span className={`td-num tf-time${bet!.late ? " late" : ""}`}>
                  {bet!.placed_at && `${clockWAT(bet!.placed_at)} WAT`}
                  {bet!.minutesBeforeTip != null && ` · ${tipGap(bet!.minutesBeforeTip)}`}
                </span>
              </div>
            </li>
          )}

          <li className={bet?.state === "settled" ? "done" : "wait"}>
            <span className="tf-step-n">
              {bet?.state === "settled" ? "✓ " : <i className="tf-pulse" aria-hidden="true" />}3 ·
              RESULT
            </span>
            {bet?.state === "settled" ? (
              <>
                <span className={`td-tone ${won ? "good" : bet.result === "lost" ? "bad" : ""}`}>
                  {won ? "Won" : bet.result === "lost" ? "Lost" : "Void · money back"}
                </span>
                <b className={`td-num td-tone ${bet.profit! >= 0 ? "good" : "bad"}`}>
                  {signed(bet.profit!)}
                </b>
              </>
            ) : (
              <>
                <span>Waiting for the game</span>
                <span className="tf-dim">
                  Settles by itself{bet?.odds ? ` at ${odds2(bet.odds)}` : ""} when the Daily Pick
                  is settled
                </span>
              </>
            )}
          </li>

          <li
            className={
              bet?.settledShotUrl || bet?.settled_shot_at ? "done tf-step-shot" : "tf-step-shot"
            }
          >
            {bet?.settledShotUrl || bet?.settled_shot_at ? (
              <>
                <Shot url={bet.settledShotUrl} label="settled ticket" onOpen={() => open(bet)} />
                <div>
                  <span className="tf-step-n">✓ 4 · SETTLED TICKET</span>
                  <span className="tf-complete">
                    <BadgeCheck size={16} aria-hidden="true" />
                    Proof complete
                  </span>
                </div>
              </>
            ) : (
              <div>
                <span className="tf-step-n">4 · SETTLED TICKET</span>
                <span className="tf-dim">Screenshot after the game</span>
                {act && bet ? (
                  <button
                    type="button"
                    className="tf-btn"
                    disabled={new Date(bet.commence_time).getTime() > Date.now()}
                    onClick={() => act({ kind: "settled_shot", bet })}
                  >
                    <Upload size={14} aria-hidden="true" />
                    Upload
                  </button>
                ) : (
                  !act && <span className="td-num tf-dim">Not in yet</span>
                )}
              </div>
            )}
          </li>
        </ol>
      )}
    </div>
  );
}

/** Earlier Daily Picks with no record at all. Gold: they need the owner. */
function Missing({ picks, level, act }: { picks: TeamFundPick[]; level: number; act: Act }) {
  return (
    <div className="tf-missing" role="status">
      <span className="td-label">NO RECORD YET</span>
      {picks.map((p) => (
        <div key={p.id} className="tf-missing-row">
          <span className="td-num">{dayOfDate(p.pick_date)}</span>
          <span>
            {p.home_team} vs {p.away_team} · {p.selection}
          </span>
          {act && (
            <button
              type="button"
              className="tf-link"
              onClick={() => act({ kind: "not_placed", pick: p, level })}
            >
              Mark not placed
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function ResultChip({ b }: { b: TeamFundBet }) {
  if (b.state === "not_placed") return <span className="tf-chip skip">SKIPPED</span>;
  if (b.state === "placed") return <span className="tf-chip wait">WAITING</span>;
  if (b.result === "void") return <span className="tf-chip">VOID</span>;
  return (
    <span className={`tf-chip ${b.result === "won" ? "won" : "lost"}`}>
      {signed(b.profit ?? 0)}
    </span>
  );
}

/** Every day of the test, newest first. Nothing in it can be deleted. */
function BetLog({
  bets,
  act,
  open,
  onDownload,
}: {
  bets: TeamFundBet[];
  act: Act;
  open: Open;
  onDownload: () => void;
}) {
  return (
    <div className="tf-log">
      <div className="tf-log-head">
        <h2 className="tf-h2">Every bet</h2>
        <button type="button" className="tf-btn" onClick={onDownload}>
          <Download size={14} aria-hidden="true" />
          Download report
        </button>
      </div>
      {bets.length === 0 ? (
        <p className="td-sub">The first bet shows here once it's placed.</p>
      ) : (
        <div className="tf-table-box">
          <table className="tf-table">
            <thead>
              <tr>
                <th scope="col" style={{ width: "9%" }}>
                  DAY
                </th>
                <th scope="col" style={{ width: "25%" }}>
                  GAME
                </th>
                <th scope="col" style={{ width: "5%" }}>
                  LVL
                </th>
                <th scope="col" style={{ width: "10%" }}>
                  STAKE
                </th>
                <th scope="col" style={{ width: "12%" }}>
                  ODDS
                </th>
                <th scope="col" style={{ width: "13%" }}>
                  PLACED
                </th>
                <th scope="col" style={{ width: "10%" }}>
                  RESULT
                </th>
                <th scope="col" style={{ width: "10%" }}>
                  BALANCE
                </th>
                <th scope="col" style={{ width: "6%" }}>
                  PROOF
                </th>
              </tr>
            </thead>
            <tbody>
              {bets.map((b) => {
                const skipped = b.state === "not_placed";
                return (
                  <tr key={b.id} className={skipped ? "skip" : undefined}>
                    <th scope="row" className="td-num">
                      {dayOfDate(b.pick_date).replace(/^\w+ /, "")}
                    </th>
                    <td>
                      {skipped ? "Not placed" : `${b.home_team} vs ${b.away_team}`}
                      <small>{skipped ? `“${b.not_placed_reason}”` : b.selection}</small>
                    </td>
                    <td className="td-num">{b.level ?? "–"}</td>
                    <td className="td-num">{b.stake ? naira(b.stake) : "–"}</td>
                    <td className="td-num">
                      <span className="tf-dim">{odds2(b.model_odds)} →</span>{" "}
                      {skipped ? "–" : odds2(b.odds)}
                      {act && !skipped && (
                        <button
                          type="button"
                          className="tf-fix"
                          onClick={() => act({ kind: "fix_odds", bet: b })}
                        >
                          Fix
                        </button>
                      )}
                    </td>
                    <td className={`td-num tf-when${b.late ? " late" : ""}`}>
                      {b.minutesBeforeTip == null
                        ? "–"
                        : tipGap(b.minutesBeforeTip).replace(" tip-off", "")}
                    </td>
                    <td>
                      <ResultChip b={b} />
                    </td>
                    <td className="td-num">
                      {b.bankroll_after != null ? naira(b.bankroll_after) : "–"}
                    </td>
                    <td className="tf-proof">
                      {skipped ? (
                        <span className="tf-dim">Reason</span>
                      ) : (
                        <button
                          type="button"
                          className="tf-proof-btn"
                          onClick={() => open(b)}
                          aria-label={`See both screenshots for ${dayOfDate(b.pick_date)}`}
                        >
                          <ProofDot on label="Ticket" />
                          <ProofDot
                            on={!!(b.settledShotUrl || b.settled_shot_at)}
                            label="Settled ticket"
                          />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="tf-foot">Times are stamped by the server. Nothing here can be deleted.</p>
    </div>
  );
}

function ProofDot({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={`tf-dot${on ? " on" : ""}`} data-tip={`${label}: ${on ? "in" : "not in yet"}`}>
      <ImageIcon size={13} aria-hidden="true" />
    </span>
  );
}

const CHANGE_TEXT: Record<string, (c: TeamFundChange) => ReactNode> = {
  not_placed: (c) => <>Not placed: {c.new_value}</>,
  odds_fixed: (c) => (
    <>
      Odds fixed{" "}
      <span className="td-num">
        {c.old_value} → {c.new_value}
      </span>
    </>
  ),
  settled_shot_replaced: () => <>Settled ticket screenshot replaced</>,
  failed: (c) => <>FAILED · Money ran out{c.new_value ? ` (${c.new_value})` : ""}</>,
  finished: () => <>The test finished</>,
  end_moved: (c) => (
    <>
      End date moved to {c.new_value ? dayOfDate(c.new_value) : "a later day"}
      {c.reason ? ` · ${c.reason.charAt(0).toLowerCase()}${c.reason.slice(1)}` : ""}
    </>
  ),
};

/** Every edit after the fact, with its reason. Kept forever. */
function ChangeLog({ changes, meEmail }: { changes: TeamFundChange[]; meEmail: string }) {
  return (
    <div className="tf-box">
      <h2 className="tf-h3">
        <History size={15} aria-hidden="true" />
        Change log
      </h2>
      {changes.length === 0 ? (
        <p className="td-sub">
          No changes. Every fix, and every day not placed, shows here with its reason.
        </p>
      ) : (
        <ol className="tf-changes">
          {changes.map((c) => (
            <li key={c.id}>
              <span className="td-label">
                {dayWAT(c.created_at).toUpperCase()} · {clockWAT(c.created_at)}
                {c.by_email
                  ? ` · ${c.by_email === meEmail ? "YOU" : c.by_email.split("@")[0].toUpperCase()}`
                  : ""}
              </span>
              <span className={c.action === "failed" ? "td-tone bad" : undefined}>
                {(CHANGE_TEXT[c.action] ?? (() => c.action))(c)}
              </span>
              {c.reason && c.action !== "failed" && c.action !== "end_moved" && (
                <span className="tf-dim">“{c.reason}”</span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Sunday balance checks: SportyBet's balance next to the tracker's, with a screenshot. */
function Checks({ checks, balance, act }: { checks: TeamFundCheck[]; balance: number; act: Act }) {
  const today = todayWAT();
  const doneToday = checks.some((c) => c.check_date === today);
  const next = sundayFrom(doneToday ? dayAfter(today) : today);
  return (
    <div className="tf-box">
      <h2 className="tf-h3">
        <Scale size={15} aria-hidden="true" />
        Sunday balance check
      </h2>
      {checks.map((c) => {
        const off = Math.round(c.sportybet_balance - c.tracker_balance);
        return (
          <div key={c.id} className="tf-check">
            <Shot url={c.shotUrl} label="balance" />
            <div>
              <span>
                {dayOfDate(c.check_date)} · SportyBet {naira(c.sportybet_balance)}
              </span>
              <span className="td-num tf-dim">Tracker {naira(c.tracker_balance)}</span>
            </div>
            <span className={`td-num td-tone ${off === 0 ? "good" : "warn"}`}>
              {off === 0 ? "MATCH ✓" : `OFF ${signed(off)}`}
            </span>
          </div>
        );
      })}
      <div className="tf-check-next">
        <span className="tf-dim">Next check {next === today ? "today" : dayOfDate(next)}</span>
        {act && !doneToday && (
          <button
            type="button"
            className="tf-btn"
            onClick={() => act({ kind: "balance_check", trackerBalance: balance })}
          >
            Add today's check
          </button>
        )}
      </div>
    </div>
  );
}

function dayAfter(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Every finished or failed team fund; one click opens it here, read only. */
function PastFunds({ funds, viewing }: { funds: TeamFundSummary[]; viewing: string }) {
  const past = funds.filter((f) => !f.current);
  if (!past.length) return null;
  return (
    <section className="tf-past" aria-label="Past team funds">
      <h2 className="tf-h2">Past team funds</h2>
      <ul>
        {past.map((f) => {
          const change = f.current_bankroll - f.starting_bankroll;
          const pct = (change / f.starting_bankroll) * 100;
          const on = f.id === viewing;
          return (
            <li key={f.id}>
              <Link
                to="/dashboard/edidangle/team-fund"
                search={(prev) => ({ ...prev, fund: f.id })}
                className={`tf-past-row${on ? " on" : ""}`}
                aria-current={on ? "page" : undefined}
              >
                <span className="tf-past-name">
                  <b>{f.name}</b>
                  <small>
                    {dayOfDate(f.start_date)} – {dayOfDate(f.end_date)}
                  </small>
                </span>
                <span className={`tf-past-status ${f.status}`}>
                  {f.status === "stopped"
                    ? "FAILED"
                    : f.status === "finished"
                      ? "FINISHED"
                      : "RUNNING"}
                </span>
                <span className="td-num tf-past-money">
                  {naira(f.starting_bankroll)} → {naira(f.current_bankroll)}
                </span>
                <span className={`td-num td-tone ${change >= 0 ? "good" : "bad"}`}>
                  {change >= 0 ? "+" : "−"}
                  {Math.abs(pct).toFixed(1)}%
                </span>
                {on && <span className="tf-past-viewing">VIEWING</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * When a fund has ended: its final result in one place. Shown in place of "Today" on a finished or
 * failed fund, so the team sees how it ended without adding up the bet log.
 */
function FinalResult({ view }: { view: TeamFundView }) {
  const t = view.tracker!;
  const s = view.stats;
  const failed = t.status === "stopped";
  const change = t.current_bankroll - t.starting_bankroll;
  const ended = view.changes.find((c) => c.action === (failed ? "failed" : "finished"))?.created_at;
  // The end date set at the start, before days with no Daily Pick moved it
  const moves = view.changes.filter((c) => c.action === "end_moved");
  const plannedEnd = moves.length ? (moves[moves.length - 1]!.old_value ?? t.end_date) : t.end_date;
  const planned =
    Math.round(
      (Date.parse(`${plannedEnd}T12:00:00Z`) - Date.parse(`${t.start_date}T12:00:00Z`)) /
        86_400_000,
    ) + 1;
  const pickDays = view.bets.length + view.missing.length;
  const highest = Math.max(0, ...view.bets.map((b) => b.level ?? 0));
  // Losses in a row; a day not placed or a void doesn't break the run (the level stays the same)
  let run = 0;
  let longest = 0;
  for (const b of [...view.bets].sort((a, c) => a.pick_date.localeCompare(c.pick_date))) {
    if (b.state !== "settled" || b.result === "void") continue;
    run = b.result === "lost" ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return (
    <div className={`tf-final${failed ? " failed" : ""}`}>
      <span className="tf-final-head">
        {failed ? (
          <TriangleAlert size={14} aria-hidden="true" />
        ) : (
          <BadgeCheck size={14} aria-hidden="true" />
        )}
        {failed ? "FAILED · MONEY RAN OUT" : "FINAL RESULT · FINISHED"}
        {ended ? ` · ${dayWAT(ended).toUpperCase()}` : ""}
      </span>
      <div className="tf-final-money">
        <b className="td-num">{naira(t.current_bankroll)}</b>
        <span className={`td-num td-tone ${change >= 0 ? "good" : "bad"}`}>
          {signed(change)} · {change >= 0 ? "+" : "−"}
          {Math.abs((change / t.starting_bankroll) * 100).toFixed(1)}%
        </span>
        <span className="tf-dim">
          from {naira(t.starting_bankroll)} · {dayOfDate(t.start_date)} – {dayOfDate(t.end_date)}
        </span>
      </div>
      <dl className="tf-final-facts">
        <div>
          <dt className="td-label">RECORD</dt>
          <dd className="td-num">
            <span className="td-tone good">{s.wins}W</span> ·{" "}
            <span className="td-tone bad">{s.losses}L</span>
            <small>
              {s.voids ? ` · ${s.voids} void` : ""}
              {s.skipped ? ` · ${s.skipped} skipped` : ""}
            </small>
          </dd>
        </div>
        <div>
          <dt className="td-label">DAYS WITH A PICK</dt>
          <dd className="td-num">
            {pickDays} <small>of {planned} planned</small>
          </dd>
        </div>
        <div>
          <dt className="td-label">PROOF</dt>
          <dd className="td-num">
            {s.proofComplete} <small>of {s.settled} settled</small>
          </dd>
        </div>
        <div>
          <dt className="td-label">HIGHEST LEVEL</dt>
          <dd className="td-num">
            {highest || "–"} <small>of {MAX_LEVEL}</small>
          </dd>
        </div>
        <div>
          <dt className="td-label">LONGEST LOSING RUN</dt>
          <dd className="td-num">{longest}</dd>
        </div>
      </dl>
    </div>
  );
}
