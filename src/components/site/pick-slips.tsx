import { Paper, SlipBet, SlipLegs, SlipRow, SlipSure, SlipTop, type StampWord } from "./bet-slip";
import { betWords, totalWords } from "@/lib/bet-words";
import { matchName, RESULT, type SlateDay, type SlatePick } from "@/lib/pick-format";
import type { Pick } from "@/lib/picks.functions";
import { dailyLane, slateLane } from "@/lib/today-lanes";
import { clockWAT, countdown, dayOfDate, dayWAT, todayWAT } from "@/lib/wat-time";

/*
 * A saved pick as a printed slip, the same on Today and on Picks. A result is stamped on, and a
 * slip that lost is torn: a Combo right above the game that lost it.
 */

/** "Won", "Lost" or "Push" once there's a result; nothing while it's waiting. */
const stampOf = (status: string): StampWord | null =>
  status === "pending" ? null : ((RESULT[status]?.label ?? null) as StampWord | null);

const DAY = 24 * 60 * 60 * 1000;

/** "Today 16:00", "Tue 01:10", or "24 Dec 01:10" once it's more than a few days off. */
function when(start: string, now: Date) {
  const day = dayWAT(start);
  const far = Math.abs(new Date(start).getTime() - now.getTime()) > 5 * DAY;
  const [weekday, ...date] = day.split(" ");
  const name =
    todayWAT(new Date(start)) === todayWAT(now) ? "Today" : far ? date.join(" ") : weekday;
  return `${name} ${clockWAT(start)}`;
}

/** How sure the search was of a game, how many bookmakers agreed, and the edge in the price. */
function sureOf(leg: SlatePick) {
  const confidence = Number(
    leg.reason?.match(/(\d+(?:\.\d+)?)% fair probability/)?.[1] ?? leg.confidence ?? NaN,
  );
  const books = Number(leg.reason?.match(/(\d+) bookmakers/)?.[1] ?? leg.bookmaker_count ?? NaN);
  return {
    confidence: Number.isFinite(confidence) ? confidence : null,
    books: Number.isFinite(books) && books > 0 ? books : null,
    edge: leg.reason?.match(/(-?\d+(?:\.\d+)?)% EV/)?.[1].replace("-", "−") ?? null,
  };
}

export function DailySlip({ pick, now }: { pick: Pick; now: Date }) {
  const settled = pick.status !== "pending";
  return (
    <Paper
      code={pick.id}
      printed={dayOfDate(pick.pick_date)}
      stamp={stampOf(pick.status)}
      moreLabel="Why this pick"
      more={pick.reasoning ? <p>{pick.reasoning}</p> : null}
      top={
        <>
          <SlipTop first={pick.home_team} second={`vs ${pick.away_team}`} />
          <hr />
          <SlipBet bet={`${pick.selection} ${pick.line}`} odds={Number(pick.odds)} />
        </>
      }
    >
      <SlipSure value={pick.confidence} />
      <SlipRow label={when(pick.commence_time, now)} lost={pick.status === "lost"}>
        {!settled
          ? (countdown(pick.commence_time, now) ?? dailyLane(pick, now).state)
          : pick.final_total !== null
            ? totalWords(Number(pick.final_total), pick.sport_title)
            : "Finished"}
      </SlipRow>
      <SlipRow label={settled ? "Price from" : "Best price"}>{pick.bookmaker}</SlipRow>
    </Paper>
  );
}

/** A Support or Combo slip. Needs at least one game on it. */
export function SlateSlip({ day, now }: { day: SlateDay; now: Date }) {
  const { slate } = day;
  const picks = [...day.picks].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const first = picks[0];
  const stamp = stampOf(slate.status);
  const paper = { code: slate.id, printed: dayOfDate(slate.slate_date), stamp };

  if (picks.length === 1) {
    const { confidence, books, edge } = sureOf(first);
    const odds = Number(first.odds).toFixed(2);
    return (
      <Paper
        {...paper}
        moreLabel="Why this pick"
        more={
          confidence !== null ? (
            <p>
              With the bookmakers' own margin taken out, this has a {Math.round(confidence)}% chance
              of winning.
              {books ? ` ${books} bookmakers price it.` : ""}
              {edge ? ` At ${odds} the price carries a ${edge}% edge.` : ""}
            </p>
          ) : null
        }
        top={
          <>
            <SlipTop first={first.home_team} second={`vs ${first.away_team}`} />
            <hr />
            <SlipBet bet={betWords(first.selection)} odds={Number(first.odds)} />
          </>
        }
      >
        {confidence !== null && <SlipSure value={confidence} />}
        <SlipRow label={when(first.kickoff, now)}>
          {stamp ? "Finished" : (countdown(first.kickoff, now) ?? slateLane(day, now).state)}
        </SlipRow>
        {books && <SlipRow label="Bookmakers agree">{books}</SlipRow>}
      </Paper>
    );
  }

  const lostAt = picks.findIndex((leg) => leg.status === "lost");
  const legs = picks.map((leg) => ({
    id: leg.id,
    match: matchName(leg.home_team, leg.away_team),
    detail: `${clockWAT(leg.kickoff)} · ${betWords(leg.selection)}`,
    end: legEnd(leg, lostAt !== -1),
    status: leg.status,
  }));
  // Everything above the game that lost stays on the top piece
  const tear = stamp === "Lost" && lostAt > 0 ? lostAt : 0;
  const sure = picks
    .map((leg) => ({ leg, ...sureOf(leg) }))
    .filter((found) => found.confidence !== null);
  return (
    <Paper
      {...paper}
      more={
        sure.length > 0 ? (
          <>
            <b>How sure each game is</b>
            {sure.map(({ leg, confidence }) => (
              <SlipRow key={leg.id} label={leg.home_team}>
                {Math.round(confidence ?? 0)}%
              </SlipRow>
            ))}
          </>
        ) : null
      }
      top={
        <>
          {/* Room for the stamp, only once there is one */}
          {stamp && (
            <>
              <SlipTop
                first={`${COUNT[picks.length] ?? picks.length} games,`}
                second="all to win"
              />
              <hr />
            </>
          )}
          <SlipBet bet={`${picks.length} to win`} odds={Number(slate.total_odds)} />
          {tear > 0 && (
            <>
              <hr />
              <SlipLegs legs={legs.slice(0, tear)} />
            </>
          )}
        </>
      }
    >
      <SlipLegs legs={legs.slice(tear)} />
    </Paper>
  );
}

const COUNT: Record<number, string> = { 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six" };

/** Its odds until it's settled. Once another game has lost, a waiting one no longer matters. */
function legEnd(leg: SlatePick, slipLost: boolean) {
  if (leg.status !== "pending") return RESULT[leg.status]?.label ?? leg.status;
  return slipLost ? "Not needed" : Number(leg.odds).toFixed(2);
}
