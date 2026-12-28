import { ChevronLeft, ChevronRight, FlaskConical, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { money } from "@/lib/pick-format";
import { naira, pct } from "@/lib/tracker-math";
import { minimumBankroll, simulateTracker, type SimBet, type SimResult } from "@/lib/tracker-run";
import { getDailyResults, type DailyResult } from "@/lib/trackers.functions";
import { noteBeside, useChartTouch } from "@/lib/use-chart-touch";
import { dayOfDate, todayWAT } from "@/lib/wat-time";

/*
 * The Edidangle simulator: a new tracker with chosen settings, put through the real Daily Picks of
 * chosen dates, in order, by the same rules real trackers follow (src/lib/tracker-run.ts). It runs
 * in the browser and changes nothing; the results update as the settings change.
 */

type Mode = "normal" | "turtle";
type Span = "all" | "30" | "month" | "last" | "custom";
const SPANS: readonly (readonly [Span, string])[] = [
  ["all", "All"],
  ["30", "Last 30 days"],
  ["month", "This month"],
  ["last", "Last month"],
  ["custom", "Choose dates"],
];
const RESULT_TEXT: Record<string, { label: string; tone: string }> = {
  won: { label: "Won", tone: "good" },
  lost: { label: "Lost", tone: "bad" },
  push: { label: "Push", tone: "mute" },
  void: { label: "Push", tone: "mute" },
};

const addDays = (date: string, by: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
const monthShift = (key: string, by: number) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/** The dates a quick choice covers, within the picks there are. */
function spanDates(span: Span, first: string, last: string, today: string) {
  if (span === "30") return { from: addDays(today, -29), to: today };
  if (span === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (span === "last") {
    const month = monthShift(today.slice(0, 7), -1);
    return { from: `${month}-01`, to: addDays(`${today.slice(0, 7)}-01`, -1) };
  }
  return { from: first, to: last };
}

export function Simulator({ onClose }: { onClose: () => void }) {
  const [picks, setPicks] = useState<DailyResult[] | null>(null);
  const [problem, setProblem] = useState(false);
  const [mode, setMode] = useState<Mode>("normal");
  const [levels, setLevels] = useState(6);
  const [amount, setAmount] = useState("20000");
  const [compounding, setCompounding] = useState(false);
  const [span, setSpan] = useState<Span>("all");
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);

  useEffect(() => {
    getDailyResults()
      .then(setPicks)
      .catch(() => setProblem(true));
  }, []);

  const today = todayWAT();
  const first = picks?.[0]?.date ?? today;
  const last = picks?.[picks.length - 1]?.date ?? today;
  const range = span === "custom" && custom ? custom : spanDates(span, first, last, today);
  const chosen = useMemo(
    () => (picks ?? []).filter((p) => p.date >= range.from && p.date <= range.to),
    [picks, range.from, range.to],
  );
  const start = Number(amount) || 0;
  const minimum = minimumBankroll(mode, mode === "turtle" ? 8 : levels);
  const ready = picks !== null && start >= minimum && chosen.length > 0;
  const result = useMemo(
    () =>
      ready
        ? simulateTracker({ mode, levels, startingBankroll: start, compounding }, chosen)
        : null,
    [ready, mode, levels, start, compounding, chosen],
  );

  return (
    <section className="tk-new sim">
      {/* The frame says where practice starts and ends, so it isn't read as real trackers' money */}
      <span className="sim-mark top">
        <FlaskConical size={13} aria-hidden="true" /> Simulation
      </span>
      <div className="sim-head">
        <div className="tk-new-head">
          <h2>Simulate a tracker</h2>
          <small className="td-note">
            A new tracker put through the real Daily Picks of the dates you choose, by the same
            rules real trackers follow. Nothing is saved.
          </small>
        </div>
        <button type="button" className="sim-close" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>

      <div className="tk-new-grid">
        <label className="tk-field">
          <span>Starting balance</span>
          <span className="tk-money">
            <b>₦</b>
            <input
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 10))}
              placeholder={minimum.toLocaleString("en-NG")}
            />
          </span>
        </label>
        <Choice
          label="Mode"
          value={mode}
          options={[
            ["normal", "Normal"],
            ["turtle", "Turtle"],
          ]}
          onChange={setMode}
        />
        {mode === "normal" && (
          <Choice
            label="Steps"
            value={String(levels)}
            options={[
              ["6", "6"],
              ["7", "7"],
              ["8", "8"],
            ]}
            onChange={(v) => setLevels(Number(v))}
          />
        )}
        <Choice
          label="Compounding"
          value={compounding ? "on" : "off"}
          options={[
            ["off", "Off"],
            ["on", "On"],
          ]}
          onChange={(v) => setCompounding(v === "on")}
        />
      </div>

      <div className="tk-field">
        <span>Dates</span>
        <div className="pk-pills sim-spans" role="group" aria-label="Dates">
          {SPANS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={span === id}
              className={span === id ? "on" : undefined}
              onClick={() => setSpan(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {span === "custom" && picks && (
        <RangeMonth picks={picks} first={first} last={last} range={custom} onChange={setCustom} />
      )}

      <p className={`tk-new-sum${start > 0 && start < minimum ? " short" : ""}`}>
        {problem
          ? "The Daily Picks couldn't be read. Close this and try again."
          : !picks
            ? "Loading the Daily Picks…"
            : start < minimum
              ? `The minimum for ${mode === "turtle" ? "Turtle" : `${levels} steps`} is ${naira(minimum)}.`
              : chosen.length === 0
                ? "No settled Daily Picks in those dates."
                : `${chosen.length} Daily ${chosen.length === 1 ? "Pick" : "Picks"}, ${dayOfDate(chosen[0].date)} to ${dayOfDate(chosen[chosen.length - 1].date)}.`}
      </p>

      {result && (
        <Results
          result={result}
          redraw={`${mode}${levels}${compounding}${range.from}${range.to}`}
        />
      )}
      <span className="sim-mark end">End of simulation</span>
    </section>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (next: T) => void;
}) {
  return (
    <div className="tk-field">
      <span>{label}</span>
      <div className="pk-tabs" role="group" aria-label={label}>
        {options.map(([id, text]) => (
          <button
            key={id}
            type="button"
            aria-pressed={value === id}
            className={value === id ? "on" : undefined}
            onClick={() => onChange(id)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** What happened: the final balance, profit, record and biggest drop, a chart, and every pick. */
function Results({ result, redraw }: { result: SimResult; redraw: string }) {
  const profit = result.final - result.start;
  const decided = result.won + result.lost;
  return (
    <div className="sim-results">
      {result.stopped && (
        <p className="sim-stopped" role="status">
          It would have <b>stopped on {dayOfDate(result.stopped.date)}</b>: the{" "}
          {naira(result.stopped.stake)} stake was more than the {naira(result.stopped.balance)}{" "}
          left. Later picks aren't counted.
        </p>
      )}
      <div className="pf-future-tiles sim-tiles">
        <div>
          <span className="td-label">FINAL BALANCE</span>
          <b className={`td-num td-tone ${profit >= 0 ? "good" : "bad"}`}>{naira(result.final)}</b>
          <small>from {naira(result.start)}</small>
        </div>
        <div>
          <span className="td-label">PROFIT</span>
          <b className={`td-num td-tone ${profit >= 0 ? "good" : "bad"}`}>{money(profit)}</b>
          <small>{pct(result.start > 0 ? (profit / result.start) * 100 : 0)} on the start</small>
        </div>
        <div>
          <span className="td-label">RECORD</span>
          <b className="td-num">
            <span className="td-tone good">{result.won}W</span>
            <span className="td-dash">–</span>
            <span className="td-tone bad">{result.lost}L</span>
            <span className="td-dash">–</span>
            <span className="td-tone mute">{result.pushes}P</span>
          </b>
          <small>
            {decided ? `${((result.won / decided) * 100).toFixed(1)}% won` : "no results"} · longest
            losing run {result.longestLosing}
          </small>
        </div>
        <div>
          <span className="td-label">BIGGEST DROP</span>
          <b className={`td-num td-tone ${result.drop > 0 ? "bad" : "mute"}`}>
            {result.drop > 0 ? `−${naira(result.drop)}` : "₦0"}
          </b>
          <small>from a high of {naira(result.peak)}</small>
        </div>
      </div>
      <SimLine key={redraw} start={result.start} bets={result.bets} />
      <div className="pk-scroll sim-scroll">
        <table className="pk-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Pick</th>
              <th scope="col">Result</th>
              <th scope="col" className="pk-num">
                Step
              </th>
              <th scope="col" className="pk-num">
                Stake
              </th>
              <th scope="col" className="pk-num">
                Balance
              </th>
            </tr>
          </thead>
          <tbody>
            {[...result.bets].reverse().map((b, i) => {
              const res = RESULT_TEXT[b.status] ?? RESULT_TEXT.push;
              return (
                <tr key={`${b.date}-${i}`}>
                  <td className="pk-time">{dayOfDate(b.date)}</td>
                  <td className="sim-pick" data-tip={`${b.label} @ ${b.odds.toFixed(2)}`}>
                    {b.label} <span className="td-num">@ {b.odds.toFixed(2)}</span>
                  </td>
                  <td>
                    <span className={`pk-result td-tone ${res.tone}`}>
                      <i className={`pk-dot ${res.tone}`} />
                      {res.label}
                    </span>
                  </td>
                  <td className="pk-num">{b.step}</td>
                  <td className="pk-num">{naira(b.stake)}</td>
                  <td
                    className={`pk-num td-tone ${b.change > 0 ? "good" : b.change < 0 ? "bad" : "mute"}`}
                  >
                    {naira(b.balance)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * The balance after each pick, drawn in once: green above the start, red below it. Touching it (or
 * the mouse) reads one pick: its day, match, step, stake and what it did to the balance.
 */
function SimLine({ start, bets }: { start: number; bets: SimBet[] }) {
  const values = [start, ...bets.map((b) => b.balance)];
  const height = 190;
  const pad = { top: 12, bottom: 24, side: 6 };
  const { box, width, hover, touch } = useChartTouch(values.length, pad.side);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const x = (i: number) => pad.side + (i / Math.max(1, values.length - 1)) * (width - pad.side * 2);
  const y = (v: number) => pad.top + (1 - (v - low) / span) * (height - pad.top - pad.bottom);
  const path = values
    .map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
    .join("");
  const zero = Math.min(1, Math.max(0, (y(start) - pad.top) / (height - pad.top - pad.bottom)));
  // Point 0 is the starting balance; every other point is a pick
  const bet = hover ? bets[hover - 1] : null;
  const res = bet ? (RESULT_TEXT[bet.status] ?? RESULT_TEXT.push) : null;
  const [match, pick] = bet ? bet.label.split(" · ") : [];

  return (
    <div ref={box} className="tkp-chart" {...touch}>
      {width > 0 && values.length > 1 && (
        <svg width={width} height={height} role="img" aria-label="Balance after each pick">
          <defs>
            <linearGradient
              id="sim-stroke"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1={pad.top}
              x2="0"
              y2={height - pad.bottom}
            >
              <stop offset={zero} stopColor="#00c734" />
              <stop offset={zero} stopColor="#ff6a55" />
            </linearGradient>
          </defs>
          <line
            x1={pad.side}
            x2={width - pad.side}
            y1={y(start)}
            y2={y(start)}
            className="tkp-start-line"
          />
          <path
            d={path}
            className="tkp-line"
            style={{ stroke: "url(#sim-stroke)" }}
            pathLength={1}
          />
          {hover !== null && (
            <>
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={pad.top}
                y2={height - pad.bottom}
                className="tkp-cross"
              />
              <circle
                cx={x(hover)}
                cy={y(values[hover])}
                r={5}
                className={`tkp-dot ${res ? res.label.toLowerCase() : "start"}`}
              />
            </>
          )}
          <text x={pad.side} y={height - 6} className="tkp-axis">
            {dayOfDate(bets[0].date)}
          </text>
          <text x={width - pad.side} y={height - 6} textAnchor="end" className="tkp-axis">
            {dayOfDate(bets[bets.length - 1].date)}
          </text>
        </svg>
      )}
      {hover !== null && (
        <div className="tkp-tip" style={noteBeside(x(hover), width)} role="status">
          {bet && res ? (
            <>
              <span className="tkp-tip-day">{dayOfDate(bet.date)}</span>
              <span>{match}</span>
              <span>
                {pick} <span className="td-num">@ {bet.odds.toFixed(2)}</span>
              </span>
              <span className="tkp-tip-stake">
                Step {bet.step} · {naira(bet.stake)}
              </span>
              <span className={`td-tone ${res.tone}`}>
                {res.label} {bet.change ? money(bet.change) : "₦0"}
              </span>
            </>
          ) : (
            <span className="tkp-tip-day">Start</span>
          )}
          <b className="td-num">{naira(values[hover])}</b>
        </div>
      )}
    </div>
  );
}

/** One month to pick the dates on: tap a start day, then an end day. Days with a pick are marked. */
function RangeMonth({
  picks,
  first,
  last,
  range,
  onChange,
}: {
  picks: DailyResult[];
  first: string;
  last: string;
  range: { from: string; to: string } | null;
  onChange: (next: { from: string; to: string } | null) => void;
}) {
  const [month, setMonth] = useState(last.slice(0, 7));
  const [y, m] = month.split("-").map(Number);
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const withPick = useMemo(() => new Set(picks.map((p) => p.date)), [picks]);
  const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  function choose(day: string) {
    if (range && range.from === range.to && day > range.from)
      onChange({ from: range.from, to: day });
    else onChange({ from: day, to: day });
  }

  return (
    <div className="sim-month">
      <div className="pk-cal-nav">
        <button
          type="button"
          aria-label="Previous month"
          disabled={month <= first.slice(0, 7)}
          onClick={() => setMonth(monthShift(month, -1))}
        >
          <ChevronLeft size={16} />
        </button>
        <h3>{title}</h3>
        <button
          type="button"
          aria-label="Next month"
          disabled={month >= last.slice(0, 7)}
          onClick={() => setMonth(monthShift(month, 1))}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div key={month} className="sy-grid">
        {["S", "M", "T", "W", "T", "F", "S"].map((letter, i) => (
          <span key={i} className="pk-cal-week" aria-hidden="true">
            {letter}
          </span>
        ))}
        {Array.from({ length: daysIn }, (_, i) => {
          const day = `${month}-${String(i + 1).padStart(2, "0")}`;
          const outside = day < first || day > last;
          const on = range !== null && day >= range.from && day <= range.to;
          return (
            <button
              key={day}
              type="button"
              className={[
                "sy-day",
                outside ? "past" : "",
                on ? "on" : "",
                withPick.has(day) ? "sim-has" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              aria-disabled={outside}
              aria-pressed={on}
              aria-label={dayOfDate(day)}
              onClick={() => {
                if (!outside) choose(day);
              }}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <small className="td-note">
        {range
          ? range.from === range.to
            ? `From ${dayOfDate(range.from)}: tap an end day.`
            : `${dayOfDate(range.from)} to ${dayOfDate(range.to)}.`
          : "Tap a start day, then an end day."}
      </small>
    </div>
  );
}
