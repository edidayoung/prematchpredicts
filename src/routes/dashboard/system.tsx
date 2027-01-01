import { createFileRoute, useRouter } from "@tanstack/react-router";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Moon,
  RotateCw,
  Snowflake,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { SelectMenu } from "@/components/site/select-menu";
import { PageLoader } from "@/components/ui/page-loader";
import {
  getAdminAccess,
  setAdminAccess,
  type Access,
  type TeamMember,
} from "@/lib/admin-access.functions";
import { getConnections, type Connections } from "@/lib/connections.functions";
import {
  getRecentRuns,
  getRunLog,
  getRunOdds,
  type RunPick,
  getSlipRuns,
  type PastRun,
} from "@/lib/generation-runs.functions";
import {
  addDays,
  breaksOf,
  daysBetween,
  LONGEST_BREAK,
  returnsOn,
  type Break,
  type RestDay,
} from "@/lib/rest-days";
import { addRestDays, getRestDays, removeRestDays } from "@/lib/rest-days.functions";
import { clockWAT, dayOfDate, dayWAT, todayWAT } from "@/lib/wat-time";
import { consensusOf, oddsCsv, type RunOdds } from "@/lib/run-odds";
import { matchName } from "@/lib/pick-format";

export const Route = createFileRoute("/dashboard/system")({
  loader: async () => ({ rest: await getRestDays().catch(() => null) }),
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: SystemPage,
});

const ICONS = { snow: Snowflake, moon: Moon } as const;
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
/** "Sun 27 Dec" or "Sun 27 – Thu 31 Dec" */
function spanOf(from: string, to: string) {
  if (from === to) return dayOfDate(from);
  const start = dayOfDate(from);
  return `${from.slice(0, 7) === to.slice(0, 7) ? start.replace(/ \w+$/, "") : start} – ${dayOfDate(to)}`;
}
const problemText = (err: unknown) => {
  const text = err instanceof Error ? err.message : "";
  return !text || text.startsWith("auth:") ? "That didn't work. Sign in again and retry." : text;
};

function SystemPage() {
  const { rest } = Route.useLoaderData();
  const { me } = Route.useRouteContext();
  return (
    <div className="pk sy">
      <header className="pk-head">
        <div className="pk-title">
          <h1>System</h1>
          <p>The settings behind the picks.</p>
        </div>
      </header>
      <div className="sy-row">
        <ConnectionsCard />
        {me.role === "super_admin" && <AccessCard />}
      </div>
      {rest ? (
        <RestDays days={rest.days} picked={rest.picked} canEdit={me.role === "super_admin"} />
      ) : (
        <p className="pk-empty">The rest days couldn't be read. Reload the page to try again.</p>
      )}
      <PastSearches />
    </div>
  );
}

/**
 * Whether the database, the Odds API and API-Football are working, checked when the page opens
 * (free calls, nothing spent) and again on "Check again".
 */
function ConnectionsCard() {
  const [result, setResult] = useState<Connections | null>(null);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState(false);

  async function check(fresh: boolean) {
    setBusy(true);
    setProblem(false);
    try {
      setResult(await getConnections({ data: { fresh } }));
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void check(false);
  }, []);

  return (
    <section className="pk-detail sy-conn">
      <div className="pf-card-head">
        <h2>Connections</h2>
        <div className="sy-conn-tools">
          {result && !busy && (
            <span className="td-note">Checked at {clockWAT(result.checkedAt)} WAT</span>
          )}
          <button
            type="button"
            className="td-choice small"
            onClick={() => void check(true)}
            disabled={busy}
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <RotateCw size={13} />}
            {busy ? "Checking…" : "Check again"}
          </button>
        </div>
      </div>
      {problem && <p className="td-problem">The check didn't finish. Try again.</p>}
      <div className={busy && result ? "sy-conn-list busy" : "sy-conn-list"}>
        {(result?.items ?? PLACEHOLDERS).map((c) => (
          <div key={c.id} className={`sy-conn-row ${result ? c.health : "wait"}`}>
            <span className="sy-conn-dot" aria-hidden="true" />
            <div className="sy-conn-words">
              <b>
                {c.name} <small>{c.role}</small>
              </b>
              <span>{result ? c.status : "Checking…"}</span>
              {result && c.used !== null && c.limit ? (
                <span className="sy-conn-meter" aria-hidden="true">
                  <i style={{ width: `${Math.min(100, (c.used / c.limit) * 100)}%` }} />
                </span>
              ) : null}
            </div>
            {result && c.used !== null && c.limit ? (
              <span className="td-num sy-conn-count">
                {c.used} / {c.limit}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <small className="td-note">
        {result?.local
          ? "Checked with this computer's keys. The live site uses the keys saved on Vercel."
          : "The keys are saved on Vercel. These checks are free: they spend no credits or requests."}
      </small>
    </section>
  );
}

const RESULT_NAME: Record<PastRun["outcome"], { label: string; tone: string }> = {
  pick_saved: { label: "Pick made", tone: "good" },
  no_pick: { label: "No pick", tone: "mute" },
  already_made: { label: "Already made", tone: "mute" },
  failed: { label: "Didn't finish", tone: "bad" },
};
const SHOWN = 10;

/** "Closest was Ice Hockey at 80%" */
function closestOf(run: PastRun) {
  const best = [...(run.best_by_sport ?? [])]
    .filter((s) => s.best !== null)
    .sort((a, b) => (b.best ?? 0) - (a.best ?? 0))[0];
  return best ? `Closest was ${best.sport} at ${best.best}%` : null;
}

type SearchKind = "support" | "daily" | "combo";
const SEARCH_KINDS: readonly (readonly [SearchKind, string])[] = [
  ["support", "Support"],
  ["daily", "Daily"],
  ["combo", "Combo"],
];
/** A search as its row shows it, whichever model it was for. */
type SearchRow = {
  id: string;
  slip: boolean;
  startedAt: string;
  result: { label: string; tone: string };
  detail: string;
  meta: string;
};
const nameOf = (email: string | null) => (email ? email.split("@")[0] : "—");

async function readSearches(kind: SearchKind): Promise<SearchRow[]> {
  if (kind === "daily") {
    return (await getRecentRuns()).map((run) => ({
      id: run.id,
      slip: false,
      startedAt: run.started_at,
      result: RESULT_NAME[run.outcome] ?? RESULT_NAME.failed,
      detail: run.pick ?? (run.outcome === "no_pick" ? closestOf(run) : null) ?? run.message ?? "",
      meta: `${nameOf(run.actor_email)}${run.credits_used !== null ? ` · ${run.credits_used} credits` : ""}`,
    }));
  }
  return (await getSlipRuns({ data: { model: kind } })).map((run) => ({
    id: run.id,
    slip: true,
    startedAt: run.started_at,
    result: RESULT_NAME[run.outcome] ?? RESULT_NAME.failed,
    detail: run.summary ?? "No game was good enough",
    meta: `${nameOf(run.actor_email)}${run.candidates !== null ? ` · ${run.candidates} to choose from` : ""}`,
  }));
}

/**
 * Every search for each model, newest first: when, who, what it found and what it cost. Opening
 * one shows its full log.
 */
function PastSearches() {
  const [kind, setKind] = useState<SearchKind>("daily");
  const [found, setFound] = useState<Partial<Record<SearchKind, SearchRow[]>>>({});
  const [failed, setFailed] = useState<SearchKind | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(null);
    readSearches(kind)
      .then((rows) => live && setFound((now) => ({ ...now, [kind]: rows })))
      .catch(() => live && setFailed(kind));
    return () => {
      live = false;
    };
  }, [kind]);

  const runs = found[kind];
  const name = kind === "support" ? "Support" : "Combo";
  return (
    <section className="pk-detail sy-runs">
      <div className="pf-card-head">
        <div className="sy-runs-title">
          <h2>Past searches</h2>
          <span className="td-note">
            {kind === "daily"
              ? "Every press of Generate, newest first"
              : `Every ${name} search, newest first`}
          </span>
        </div>
        <div className="pk-tabs" role="group" aria-label="Whose searches">
          {SEARCH_KINDS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={kind === id}
              className={kind === id ? "on" : undefined}
              onClick={() => {
                setKind(id);
                setAll(false);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {failed === kind && !runs && (
        <p className="td-problem">The searches couldn't be read. Reload to try again.</p>
      )}
      {!runs && failed !== kind && <p className="td-note">Loading…</p>}
      {runs?.length === 0 && (
        <p className="td-empty">
          {kind === "daily"
            ? "No searches saved yet."
            : `Nothing saved yet. The next ${name} search will show here with its log.`}
        </p>
      )}
      {runs && runs.length > 0 && (
        <div key={kind} className="sy-run-list">
          {(all ? runs : runs.slice(0, SHOWN)).map((run) => (
            <RunRow key={run.id} run={run} />
          ))}
        </div>
      )}
      {runs && runs.length > SHOWN && (
        <button type="button" className="td-link" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${runs.length}`}
        </button>
      )}
    </section>
  );
}

function RunRow({ run }: { run: SearchRow }) {
  const [open, setOpen] = useState(false);
  const [log, setLog] = useState<string[] | null>(null);
  const [everything, setEverything] = useState(false);
  const [problem, setProblem] = useState(false);
  // Daily searches keep every odds list they downloaded (from 1 Jan 2027); opened on request
  const [odds, setOdds] = useState<{ odds: RunOdds; pick: RunPick } | null | "none" | "loading">(
    null,
  );

  const [saving, setSaving] = useState(false);

  /** The search's odds as a CSV file, fetched first if they aren't open yet. */
  async function downloadOdds() {
    if (saving) return;
    setSaving(true);
    try {
      const data =
        odds && odds !== "loading" && odds !== "none"
          ? odds
          : await getRunOdds({ data: { id: run.id } });
      if (!data) {
        setOdds("none");
        return;
      }
      const blob = new Blob([`\uFEFF${oddsCsv(data.odds, data.pick)}`], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `prematchpredicts-odds-${run.startedAt.slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setOdds("none");
    } finally {
      setSaving(false);
    }
  }

  async function showOdds() {
    if (odds && odds !== "loading") {
      setOdds(null);
      return;
    }
    setOdds("loading");
    try {
      setOdds((await getRunOdds({ data: { id: run.id } })) ?? "none");
    } catch {
      setOdds("none");
    }
  }

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !log) {
      setProblem(false);
      try {
        setLog(await getRunLog({ data: { id: run.id, slip: run.slip } }));
      } catch {
        setProblem(true);
      }
    }
  }

  const hasCalls = (log ?? []).some((line) => line.includes("[API_FETCH]"));
  const lines = (log ?? []).filter((line) => everything || !line.includes("[API_FETCH]"));
  return (
    <div className={open ? "sy-run open" : "sy-run"}>
      <button type="button" className="sy-run-head" onClick={toggle} aria-expanded={open}>
        <span className="sy-run-when td-num">
          {dayWAT(run.startedAt)} · {clockWAT(run.startedAt)}
        </span>
        <span className={`sy-run-result ${run.result.tone}`}>{run.result.label}</span>
        <span className="sy-run-detail" data-tip={run.detail || undefined}>
          {run.detail}
        </span>
        <span className="sy-run-meta td-num">{run.meta}</span>
        <ChevronRight size={15} className="sy-run-arrow" aria-hidden="true" />
      </button>
      {open && (
        <div className="sy-run-body">
          {problem && <p className="td-problem">The log couldn't be read.</p>}
          {!log && !problem && <p className="td-note">Loading the log…</p>}
          {log && (
            <>
              <pre className="td-log">
                {lines.join("\n").replace(/\n{3,}/g, "\n\n") || "This search saved no log."}
              </pre>
              <div className="sy-run-links">
                {hasCalls && (
                  <button
                    type="button"
                    className="td-link"
                    onClick={() => setEverything((v) => !v)}
                  >
                    {everything ? "Hide the odds calls" : "Show the odds calls too"}
                  </button>
                )}
                {!run.slip && (
                  <button
                    type="button"
                    className="td-link"
                    onClick={showOdds}
                    aria-expanded={!!odds && odds !== "loading"}
                  >
                    {odds && odds !== "loading" ? "Hide the odds" : "See all the odds"}
                  </button>
                )}
                {!run.slip && odds !== "none" && (
                  <button
                    type="button"
                    className="sy-run-dl"
                    onClick={downloadOdds}
                    disabled={saving}
                  >
                    {saving ? (
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Download size={13} aria-hidden="true" />
                    )}
                    Download CSV
                  </button>
                )}
              </div>
              {odds === "loading" && <p className="td-note">Loading the odds…</p>}
              {odds === "none" && (
                <p className="td-note">
                  This search kept no odds. Searches keep them from 1 Jan 2027, and only when they
                  downloaded any.
                </p>
              )}
              {odds && odds !== "loading" && odds !== "none" && <OddsViewer data={odds} />}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Every game a Daily search downloaded: each bookmaker's Over/Under line and prices, the middle
 * line and the fair chance of Over (worked out the same way the search does), with the pick
 * marked. One game open at a time; the picked one opens first.
 */
function OddsViewer({ data }: { data: { odds: RunOdds; pick: RunPick } }) {
  const games = data.odds.leagues
    .flatMap((l) => l.games)
    .sort((a, b) => a.commenceTime.localeCompare(b.commenceTime));
  const [openId, setOpenId] = useState<string | null>(data.pick?.eventId ?? null);
  const pick = data.pick;
  return (
    <div className="sy-odds">
      <p className="td-note">
        {games.length} games from {data.odds.leagues.length} leagues, downloaded at{" "}
        {clockWAT(data.odds.savedAt)}. Tap a game to see every bookmaker.
      </p>
      {games.map((g) => {
        const c = consensusOf(g);
        const isPick = pick?.eventId === g.id;
        const open = openId === g.id;
        return (
          <div key={g.id} className={`sy-odds-game${isPick ? " pick" : ""}`}>
            <button
              type="button"
              className="sy-odds-head"
              onClick={() => setOpenId(open ? null : g.id)}
              aria-expanded={open}
            >
              <span className="sy-odds-match">
                {matchName(g.homeTeam, g.awayTeam)}
                {isPick && <span className="sy-odds-tag">THE PICK</span>}
              </span>
              <span className="sy-odds-meta td-num">
                {g.sportTitle} · {dayWAT(g.commenceTime)} {clockWAT(g.commenceTime)} ·{" "}
                {c.lines.length} bookmakers
                {c.middle != null && ` · middle line ${c.middle}`}
                {c.fairOver != null && ` · fair Over ${(c.fairOver * 100).toFixed(1)}%`}
                {c.spread != null && ` · lines ${c.spread} apart`}
              </span>
              <ChevronRight size={15} className="sy-run-arrow" aria-hidden="true" />
            </button>
            {open &&
              (c.lines.length < 2 ? (
                <p className="td-note">
                  Fewer than 2 bookmakers quote both sides, so the search skipped this game.
                </p>
              ) : (
                <div className="sy-odds-box">
                  <table className="sy-odds-table">
                    <thead>
                      <tr>
                        <th scope="col">Bookmaker</th>
                        <th scope="col">Line</th>
                        <th scope="col">Over</th>
                        <th scope="col">Under</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...c.lines]
                        .sort((a, b) => a.line - b.line || a.title.localeCompare(b.title))
                        .map((l) => {
                          const chosen =
                            isPick && pick && l.title === pick.bookmaker && l.line === pick.line;
                          return (
                            <tr
                              key={`${l.title}-${l.line}`}
                              className={chosen ? "chosen" : undefined}
                            >
                              <th scope="row">
                                {l.title}
                                {chosen && <span className="sy-odds-tag">CHOSEN</span>}
                              </th>
                              <td className="td-num">{l.line}</td>
                              <td
                                className={`td-num${chosen && pick?.selection === "Over" ? " on" : ""}`}
                              >
                                {l.over.toFixed(2)}
                              </td>
                              <td
                                className={`td-num${chosen && pick?.selection === "Under" ? " on" : ""}`}
                              >
                                {l.under.toFixed(2)}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              ))}
          </div>
        );
      })}
    </div>
  );
}

const ACCESS: readonly (readonly [Access, string])[] = [
  ["none", "No access"],
  ["admin", "Admin"],
  ["super_admin", "Super admin"],
];
const ACCESS_NAME: Record<Access, string> = {
  none: "No access",
  admin: "Admin",
  super_admin: "Super admin",
};

/**
 * Who on the HQ team can open this admin, and as what. People are added and removed in HQ; this
 * only sets their access here. Shown to Super admins only.
 */
function AccessCard() {
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);

  async function load() {
    try {
      setTeam(await getAdminAccess());
    } catch (err) {
      setProblem(problemText(err));
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <section className="pk-detail sy-access">
      <div className="pf-card-head">
        <h2>Admin access</h2>
        <span className="td-note">Who on the HQ team can open this admin</span>
      </div>
      {notice && (
        <p key={notice.id} className="td-saved" role="status">
          {notice.text}
        </p>
      )}
      {problem && <p className="td-problem">{problem}</p>}
      {!team && !problem && <p className="td-note">Loading the team…</p>}
      {team && (
        <div className="sy-team">
          {team.map((m) => (
            <AccessRow
              key={m.userId}
              member={m}
              onSaved={async (text) => {
                setNotice({ text, id: Date.now() });
                await load();
              }}
            />
          ))}
        </div>
      )}
      <small className="td-note">
        People are added and removed in HQ. A change here works from their next click.
      </small>
    </section>
  );
}

function AccessRow({
  member,
  onSaved,
}: {
  member: TeamMember;
  onSaved: (text: string) => Promise<void>;
}) {
  const [choice, setChoice] = useState<Access>(member.access);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fixed = member.isYou || member.isOwner;
  const changed = choice !== member.access;
  const name = member.email.split("@")[0] || "This person";

  async function save() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await setAdminAccess({ data: { userId: member.userId, access: choice } });
      await onSaved(
        choice === "none"
          ? `${name} can no longer open the admin.`
          : `${name} can now open the admin as ${ACCESS_NAME[choice]}.`,
      );
    } catch (err) {
      setProblem(problemText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={changed ? "sy-member changed" : "sy-member"}>
      <span className={`sy-avatar ${member.access}`} aria-hidden="true">
        {(member.email[0] ?? "?").toUpperCase()}
      </span>
      <div className="sy-member-words">
        <b data-tip={member.email}>{member.isYou ? "You" : member.email}</b>
        <small>
          HQ {member.hqRole}
          {member.status === "invited" ? " · invited" : ""}
          {" · "}
          {member.twoStep ? "2-step on" : "no 2-step yet"}
        </small>
        {problem && <small className="td-problem">{problem}</small>}
      </div>
      {fixed ? (
        <span className={`sy-access-badge ${member.access}`}>{ACCESS_NAME[member.access]}</span>
      ) : (
        <div className="sy-member-tools">
          <SelectMenu
            value={choice}
            options={ACCESS}
            onChange={setChoice}
            label={`Access for ${member.email}`}
          />
          {changed && (
            <div className="sy-member-save">
              <button
                type="button"
                className="td-choice good armed small"
                onClick={save}
                disabled={busy}
              >
                {busy && <Loader2 size={13} className="animate-spin" />}
                {busy ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                className="td-choice small"
                onClick={() => setChoice(member.access)}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const PLACEHOLDERS = [
  { id: "database", name: "Database", role: "Picks, trackers and accounts" },
  { id: "odds", name: "Odds API", role: "The Daily Pick search" },
  { id: "football", name: "API-Football", role: "Support and Combo" },
].map((c) => ({ ...c, health: "ok" as const, status: "", used: null, limit: null }));

/** Planned days with no Daily Pick: a month to choose them on, the form, and the ones already set. */
function RestDays({
  days,
  picked,
  canEdit,
}: {
  days: RestDay[];
  picked: string[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const today = todayWAT();
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);

  // A short note says what was saved, then fades after 10 seconds
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function saved(text: string) {
    setRange(null);
    setNotice({ text, id: Date.now() });
    await router.invalidate();
  }

  // First tap picks a day, a later one makes it a range, and the same day again clears it
  function choose(day: string) {
    if (range && range.from === range.to && day === range.from) return setRange(null);
    if (
      range &&
      range.from === range.to &&
      day > range.from &&
      day < addDays(range.from, LONGEST_BREAK) &&
      !picked.some((p) => p >= range.from && p <= day)
    )
      return setRange({ from: range.from, to: day });
    setRange({ from: day, to: day });
  }

  const ahead = breaksOf(days.filter((d) => d.day >= today));
  const past = breaksOf(days.filter((d) => d.day < today)).reverse();

  return (
    <section className="pk-detail sy-rest">
      <div className="pf-card-head">
        <h2>Rest days</h2>
        <span className="td-note">
          Planned days with no Daily Pick. They never count in a record.
        </span>
      </div>
      {notice && (
        <p key={notice.id} className="td-saved" role="status">
          {notice.text}
        </p>
      )}
      <div className="sy-rest-body">
        <RestMonth
          days={days}
          picked={picked}
          today={today}
          range={range}
          onChoose={canEdit ? choose : null}
        />
        <div className="sy-rest-side">
          {canEdit && range && (
            <RestForm
              key={range.from}
              from={range.from}
              to={range.to}
              days={days}
              onCancel={() => setRange(null)}
              onSaved={saved}
            />
          )}
          {canEdit && !range && (
            <p className="sy-hint">
              Tap a day to rest it. Tap a second day for a longer break, up to {LONGEST_BREAK} days.
            </p>
          )}
          <BreakList title="COMING UP" breaks={ahead} canEdit={canEdit} onSaved={saved} />
          {past.length > 0 && <BreakList title="PAST" breaks={past} canEdit={false} />}
        </div>
      </div>
    </section>
  );
}

const WEEK = ["S", "M", "T", "W", "T", "F", "S"];
const monthName = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

/** One month, Sunday first: rest days carry their icon, and days from today on can be chosen. */
function RestMonth({
  days,
  picked,
  today,
  range,
  onChoose,
}: {
  days: RestDay[];
  picked: string[];
  today: string;
  range: { from: string; to: string } | null;
  onChoose: ((day: string) => void) | null;
}) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [y, m] = month.split("-").map(Number);
  const shift = (by: number) =>
    setMonth(new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7));
  const first = [today, ...days.map((d) => d.day)].sort()[0].slice(0, 7);
  const last = `${Number(today.slice(0, 4)) + 1}${today.slice(4, 7)}`;
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();

  return (
    <div className="sy-month">
      <div className="pk-cal-nav">
        <button
          type="button"
          aria-label="Previous month"
          disabled={month <= first}
          onClick={() => shift(-1)}
        >
          <ChevronLeft size={16} />
        </button>
        <h3>{monthName.format(new Date(Date.UTC(y, m - 1, 1)))}</h3>
        <button
          type="button"
          aria-label="Next month"
          disabled={month >= last}
          onClick={() => shift(1)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div key={month} className="sy-grid">
        {WEEK.map((letter, i) => (
          <span key={i} className="pk-cal-week" aria-hidden="true">
            {letter}
          </span>
        ))}
        {Array.from({ length: daysIn }, (_, i) => {
          const day = `${month}-${String(i + 1).padStart(2, "0")}`;
          const rest = days.find((d) => d.day === day);
          const Icon = rest ? ICONS[rest.icon] : null;
          const hasPick = picked.includes(day);
          const chosen = range !== null && day >= range.from && day <= range.to;
          const words = rest
            ? `Rest day: ${rest.title}`
            : hasPick
              ? "Already has a Daily Pick"
              : null;
          return (
            <button
              key={day}
              type="button"
              className={[
                "sy-day",
                rest ? "rest" : "",
                day < today ? "past" : "",
                day === today ? "now" : "",
                chosen ? "on" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              // Kept focusable so its tip can still say why it can't be chosen
              aria-disabled={!onChoose || day < today || !!rest || hasPick}
              aria-pressed={chosen}
              aria-label={`${dayOfDate(day)}${words ? `, ${words}` : ""}`}
              data-tip={words ? `${dayOfDate(day)}\n${words}` : undefined}
              onClick={() => {
                if (onChoose && day >= today && !rest && !hasPick) onChoose(day);
              }}
            >
              {i + 1}
              {Icon && <Icon size={11} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Title, reason and icon for the chosen days, with the "picks return" line customers will read. */
function RestForm({
  from,
  to,
  days,
  onCancel,
  onSaved,
}: {
  from: string;
  to: string;
  days: RestDay[];
  onCancel: () => void;
  onSaved: (text: string) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  const [icon, setIcon] = useState<RestDay["icon"]>("moon");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const resting = new Set(days.map((d) => d.day));
  const fresh = daysBetween(from, to).filter((day) => !resting.has(day));
  const back = returnsOn(to, new Set([...resting, ...fresh]));
  const ready = title.trim() !== "" && reason.trim() !== "";

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setProblem(null);
    try {
      const { added } = await addRestDays({ data: { from, to, title, reason, icon } });
      await onSaved(`${plural(added, "rest day")} added: ${spanOf(from, to)}.`);
    } catch (err) {
      setProblem(problemText(err));
      setBusy(false);
    }
  }

  return (
    <form className="sy-form" onSubmit={save}>
      <div className="sy-form-head">
        <b>{spanOf(from, to)}</b>
        <span className="td-note">{plural(fresh.length, "day")}</span>
      </div>
      <label className="tk-field">
        <span>Title</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="For example, New Year break"
          maxLength={40}
          disabled={busy}
        />
      </label>
      <label className="tk-field">
        <span>Reason, as customers will read it</span>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why there's no pick, in a sentence or two"
          maxLength={300}
          rows={3}
          disabled={busy}
        />
      </label>
      <div className="tk-field">
        <span>Icon</span>
        <div className="pk-tabs" role="group" aria-label="Icon">
          {(
            [
              ["moon", "Moon"],
              ["snow", "Snowflake"],
            ] as const
          ).map(([id, label]) => {
            const Icon = ICONS[id];
            return (
              <button
                key={id}
                type="button"
                aria-pressed={icon === id}
                className={icon === id ? "on" : undefined}
                onClick={() => setIcon(id)}
                disabled={busy}
              >
                <Icon size={13} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <p className="sy-back">Picks return on {dayOfDate(back)}.</p>
      {problem && <p className="td-problem">{problem}</p>}
      <div className="sy-form-foot">
        <button type="submit" className="td-choice good armed" disabled={busy || !ready}>
          {busy && <Loader2 size={14} className="animate-spin" />}
          {busy ? "Saving…" : `Add ${plural(fresh.length, "rest day")}`}
        </button>
        <button type="button" className="td-choice" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Breaks as rows: icon, title, days and reason, with a two-tap Remove for the ones still ahead. */
function BreakList({
  title,
  breaks,
  canEdit,
  onSaved,
}: {
  title: string;
  breaks: Break[];
  canEdit: boolean;
  onSaved?: (text: string) => Promise<void>;
}) {
  return (
    <div className="sy-list">
      <span className="td-label">{title}</span>
      {breaks.length === 0 && <p className="td-empty">No rest days planned.</p>}
      {breaks.map((b) => {
        const Icon = ICONS[b.icon];
        return (
          <div key={b.days[0]} className="sy-break">
            <span className="sy-mark">
              <Icon size={15} aria-hidden="true" />
            </span>
            <div className="sy-break-words">
              <b>{b.title}</b>
              <span className="td-num">{spanOf(b.days[0], b.days[b.days.length - 1])}</span>
              <small>{b.reason}</small>
            </div>
            {canEdit && onSaved && <RemoveBreak rest={b} onSaved={onSaved} />}
          </div>
        );
      })}
    </div>
  );
}

function RemoveBreak({ rest, onSaved }: { rest: Break; onSaved: (text: string) => Promise<void> }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The second tap has 4 seconds
  useEffect(() => {
    if (!armed || busy) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed, busy]);

  async function remove() {
    if (busy) return;
    if (!armed) return setArmed(true);
    setBusy(true);
    setProblem(null);
    try {
      await removeRestDays({ data: { days: rest.days } });
      await onSaved(`${rest.title} removed.`);
    } catch (err) {
      setProblem(problemText(err));
      setBusy(false);
      setArmed(false);
    }
  }

  return (
    <div className="sy-remove">
      <button
        type="button"
        className={armed ? "td-choice bad armed" : "td-choice"}
        onClick={remove}
        disabled={busy}
      >
        {busy ? "Removing…" : armed ? "Tap again" : "Remove"}
      </button>
      {problem && <small className="td-problem">{problem}</small>}
    </div>
  );
}
