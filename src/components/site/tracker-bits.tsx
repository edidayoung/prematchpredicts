import type { CSSProperties } from "react";
import { heatColor, heatOf, isTurtle, stepCount } from "@/lib/tracker-math";
import type { TrackerRow } from "@/lib/trackers.functions";

/** "Yours" for the admin's test trackers, the customer's name for theirs. */
export function Owner({ t, name }: { t: TrackerRow; name: string | null }) {
  return t.user_id ? (
    <span className="tk-owner user" data-tip={name ?? undefined}>
      {name ?? "User"}
    </span>
  ) : (
    <span className="tk-owner yours">Yours</span>
  );
}

/**
 * The heat line: one slanted cut per step, lit up to the current one, from green to deep red the
 * closer it is to stopping. Steps its balance can't pay for are left dark red. A tracker that isn't
 * running is grey.
 */
export function HeatLine({ t }: { t: TrackerRow }) {
  const { steps, at, reach } = heatOf(t);
  return (
    <span
      className={`heat${isTurtle(t) ? " fine" : ""}${t.is_active ? "" : " off"}`}
      aria-hidden="true"
    >
      {steps.map((heat, i) => (
        <i
          key={i}
          className={i < at ? "lit" : i === at ? "lit now" : i >= reach ? "gone" : undefined}
          style={
            i <= at
              ? ({
                  "--from": heatColor(steps[i - 1] ?? 0),
                  "--to": heatColor(heat),
                  "--i": i,
                } as CSSProperties)
              : undefined
          }
        />
      ))}
    </span>
  );
}

/** Where it is on its ladder: the heat line and "3 of 6". Turtle stakes a flat 5%. */
export function Steps({ t }: { t: TrackerRow }) {
  if (isTurtle(t)) return <span className="tk-flat">Flat 5%</span>;
  const total = stepCount(t);
  return (
    <span className="tk-steps" aria-label={`Step ${t.current_level} of ${total}`}>
      <HeatLine t={t} />
      <small>
        {t.current_level} of {total}
      </small>
    </span>
  );
}

/** "12W – 7L – 1P" */
export function Record({ t }: { t: TrackerRow }) {
  return (
    <span className="td-record">
      <span className="td-tone good">{t.wins}W</span>
      <span className="td-dash">–</span>
      <span className="td-tone bad">{t.losses}L</span>
      <span className="td-dash">–</span>
      <span className="td-tone mute">{t.voids}P</span>
    </span>
  );
}
