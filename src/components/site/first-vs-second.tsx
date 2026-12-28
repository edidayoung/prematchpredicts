import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import type { DailyRow } from "@/lib/performance.functions";
import { matchName, money } from "@/lib/pick-format";
import {
  duel,
  LEAD_NEEDED,
  resultFor,
  SECOND_GAMES,
  tally,
  type RankedGame,
  type SecondPick,
  type SecondStatus,
  type Tally,
} from "@/lib/second-picks";
import { getSecondPicks, settleSecondPick } from "@/lib/second-picks.functions";
import { clockWAT, dayOfDate, dayWAT, todayWAT } from "@/lib/wat-time";

const RESULT: Record<SecondStatus, { label: string; tone: string }> = {
  pending: { label: "Waiting", tone: "mute" },
  won: { label: "Won", tone: "good" },
  lost: { label: "Lost", tone: "bad" },
  push: { label: "Push", tone: "mute" },
};
const statusOf = (status: string): SecondStatus =>
  status === "won" || status === "lost" || status === "pending" ? status : "push";
const BANK = 25;

/**
 * 1st against 2nd: whether the game ranked 2nd each day wins more than the Daily Pick, ranked 1st.
 * The two face each other with a score, a rope that moves toward the leader, and a column per day
 * for 100 days. Tapping a day shows both of its games. New days arrive with every Generate.
 */
export function FirstVsSecond({ daily, canSettle }: { daily: DailyRow[]; canSettle: boolean }) {
  const [picks, setPicks] = useState<SecondPick[] | null>(null);
  const [problem, setProblem] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);

  async function load() {
    try {
      setPicks(await getSecondPicks());
      setProblem(false);
    } catch {
      setProblem(true);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  const days = useMemo(() => {
    const byDate = new Map(daily.map((p) => [p.pick_date, p]));
    // Only days with both games: a day without a 2nd game (or without a pick) is skipped for both
    return (picks ?? [])
      .flatMap((second) => {
        const pick = byDate.get(second.pick_date);
        if (!pick) return [];
        const first = {
          ...pick,
          selection: pick.selection as RankedGame["selection"],
          status: statusOf(pick.status),
        };
        return [{ date: second.pick_date, first, second }];
      })
      .slice(0, SECOND_GAMES);
  }, [picks, daily]);

  const today = todayWAT();
  // Unless one is chosen: the oldest 2nd game still needing a result, or else the newest day
  const shown =
    days.find((d) => d.date === chosen) ??
    days.find((d) => d.second.status === "pending" && d.date < today) ??
    days[days.length - 1];
  const score = duel(days);

  return (
    <section className="pk-detail pf-card duel">
      <div className="pf-card-head">
        <h2>1st or 2nd?</h2>
        <span className="td-note">Does the game ranked 2nd win more than the Daily Pick?</span>
      </div>
      {problem && (
        <p className="td-problem">The 2nd games couldn't be read. Reload to try again.</p>
      )}
      {!picks && !problem && <p className="td-note">Loading…</p>}
      {picks && !shown && <p className="td-empty">It starts with the next Generate.</p>}
      {shown && (
        <>
          <div className="du-arena">
            <Side n={1} tally={score.first} ahead={score.lead < 0}>
              <Game key={shown.date} game={shown.first} status={shown.first.status} />
            </Side>
            <Side n={2} tally={score.second} ahead={score.lead > 0}>
              <Game key={shown.date} game={shown.second} status={shown.second.status}>
                {canSettle && (
                  <Settle
                    key={`${shown.date}-${shown.second.final_total}`}
                    pick={shown.second}
                    onSaved={load}
                  />
                )}
              </Game>
            </Side>
            <div className="du-day">
              <b>{dayOfDate(shown.date)}</b>
              <span>
                day {days.indexOf(shown) + 1} of {SECOND_GAMES}
              </span>
            </div>
          </div>
          <Rope lead={score.lead} played={score.days} />
          <Track days={days} shown={shown.date} today={today} onChoose={setChosen} />
        </>
      )}
    </section>
  );
}

/** One half: who it is, its wins as the score, and its game on the chosen day. */
function Side({
  n,
  tally: t,
  ahead,
  children,
}: {
  n: 1 | 2;
  tally: Tally;
  ahead: boolean;
  children: ReactNode;
}) {
  const played = t.won + t.lost + t.pushes;
  return (
    <div className={`du-side ${n === 1 ? "one" : "two"}${ahead ? " ahead" : ""}`}>
      <span className="du-name">{n === 1 ? "1st game" : "2nd game"}</span>
      <b key={t.won} className="du-score">
        {t.won}
      </b>
      <span className="du-sum">
        {played ? `won of ${played}` : "no results yet"}
        {played > 0 && (
          <>
            {" · "}
            <span className={`td-num td-tone ${t.profit >= 0 ? "good" : "bad"}`}>
              {money(t.profit)}
            </span>
          </>
        )}
      </span>
      {children}
    </div>
  );
}

function Game({
  game,
  status,
  children,
}: {
  game: RankedGame & { commence_time: string | null };
  status: SecondStatus;
  children?: ReactNode;
}) {
  return (
    <div className="du-game">
      <span className="du-league">{game.sport_title}</span>
      <strong>{matchName(game.home_team, game.away_team)}</strong>
      {game.commence_time && (
        <span className="du-when td-num">
          {clockWAT(game.commence_time)} WAT · {dayWAT(game.commence_time)}
        </span>
      )}
      <span className="du-pick">
        <span>
          {game.selection} {game.line}
        </span>
        <b>{game.odds.toFixed(2)}</b>
        <span className="td-note">{Math.round(game.confidence)}% sure</span>
        <span className={`td-badge ${RESULT[status].tone}`}>{RESULT[status].label}</span>
      </span>
      {children}
    </div>
  );
}

/** The 2nd game's result, from its final total. The 1st game settles as the Daily Pick always has. */
function Settle({ pick, onSaved }: { pick: SecondPick; onSaved: () => Promise<void> }) {
  const waiting = pick.status === "pending";
  const [editing, setEditing] = useState(waiting);
  const [total, setTotal] = useState(pick.final_total === null ? "" : String(pick.final_total));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const next = total === "" ? null : resultFor(pick.selection, pick.line, Number(total));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || (total === "" && waiting)) return;
    setBusy(true);
    setProblem(null);
    try {
      await settleSecondPick({
        data: { date: pick.pick_date, total: total === "" ? null : Number(total) },
      });
      await onSaved();
    } catch (err) {
      const text = err instanceof Error ? err.message : "";
      setProblem(
        !text || text.startsWith("auth:") ? "It wasn't saved. Sign in again and retry." : text,
      );
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <button type="button" className="td-link du-change" onClick={() => setEditing(true)}>
        Total {pick.final_total} · Change
      </button>
    );
  }
  return (
    <form className="du-settle" onSubmit={save}>
      <input
        className="td-total"
        inputMode="numeric"
        placeholder="Final total"
        aria-label="Final total of both teams"
        value={total}
        onChange={(e) => setTotal(e.target.value.replace(/\D/g, "").slice(0, 3))}
        disabled={busy}
      />
      <button
        type="submit"
        className={`td-choice ${next ? `${RESULT[next].tone} armed` : ""}`}
        disabled={busy || (total === "" && waiting)}
      >
        {busy && <Loader2 size={13} className="animate-spin" />}
        {busy
          ? "Saving…"
          : next
            ? `Save ${RESULT[next].label} · ${money(tally([{ status: next, odds: pick.odds }]).profit)}`
            : waiting
              ? "Enter the total"
              : "Back to waiting"}
      </button>
      {!waiting && (
        <button
          type="button"
          className="td-choice"
          onClick={() => setEditing(false)}
          disabled={busy}
        >
          Cancel
        </button>
      )}
      {problem && <p className="td-problem">{problem}</p>}
    </form>
  );
}

/** Pulled toward the leader. Reaching an end is a lead that luck rarely gives over 100 days. */
function Rope({ lead, played }: { lead: number; played: number }) {
  const pull = Math.max(-1, Math.min(1, lead / LEAD_NEEDED)) * 50;
  const leader = lead > 0 ? "2nd" : "1st";
  const by = Math.abs(lead);
  const enough = by >= LEAD_NEEDED;
  return (
    <div className="du-rope">
      <div className="du-rope-bar" aria-hidden="true">
        <i style={{ left: `${50 + Math.min(0, pull)}%`, width: `${Math.abs(pull)}%` }} />
        <b style={{ left: `${50 + pull}%` }} />
      </div>
      <div className="du-ends" aria-hidden="true">
        <span>1st ahead by {LEAD_NEEDED}</span>
        <span>2nd ahead by {LEAD_NEEDED}</span>
      </div>
      <p>
        {played === 0 ? (
          "The score starts once a day has both results."
        ) : (
          <>
            <b>{by === 0 ? "Level so far." : `The ${leader} game leads by ${by}.`}</b>{" "}
            {played < SECOND_GAMES
              ? `A lead of ${LEAD_NEEDED} after ${SECOND_GAMES} days would be more than luck.`
              : enough
                ? "That's more than luck."
                : "That's close enough to be luck."}
          </>
        )}
      </p>
    </div>
  );
}

type Day = { date: string; first: { status: SecondStatus }; second: SecondPick };

/** 100 days as columns, the 1st game's result over the 2nd's. Gold means it needs a result. */
function Track({
  days,
  shown,
  today,
  onChoose,
}: {
  days: Day[];
  shown: string;
  today: string;
  onChoose: (date: string) => void;
}) {
  const tone = (status: SecondStatus, date: string) =>
    status !== "pending" ? RESULT[status].tone : date < today ? "need" : "wait";
  return (
    <div className="du-track" role="group" aria-label="Every day so far">
      {Array.from({ length: SECOND_GAMES / BANK }, (_, bank) => (
        <div key={bank} className="du-bank">
          <span className="du-lanes" aria-hidden="true">
            <span>1st</span>
            <span>2nd</span>
          </span>
          {Array.from({ length: BANK }, (_, i) => {
            const d = days[bank * BANK + i];
            if (!d) {
              return (
                <span key={i} className="du-col" aria-hidden="true">
                  <i />
                  <i />
                </span>
              );
            }
            const first = RESULT[d.first.status].label;
            const second = RESULT[d.second.status].label;
            return (
              <button
                key={i}
                type="button"
                className="du-col"
                aria-pressed={d.date === shown}
                aria-label={`${dayOfDate(d.date)}: 1st game ${first}, 2nd game ${second}`}
                data-tip={`${dayOfDate(d.date)}\n1st game: ${first}\n2nd game: ${second}`}
                onClick={() => onChoose(d.date)}
              >
                <i className={tone(d.first.status, d.date)} />
                <i className={tone(d.second.status, d.date)} />
              </button>
            );
          })}
          <small>
            {bank * BANK + 1} to {(bank + 1) * BANK}
          </small>
        </div>
      ))}
    </div>
  );
}
