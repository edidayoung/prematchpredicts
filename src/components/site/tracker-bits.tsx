import { isTurtle, stepCount } from "@/lib/tracker-math";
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

/** The step ladder: one pip per step, lit up to the current one. Turtle stakes a flat 5%. */
export function Steps({ t }: { t: TrackerRow }) {
  if (isTurtle(t)) return <span className="tk-flat">Flat 5%</span>;
  const total = stepCount(t);
  return (
    <span className="tk-steps" aria-label={`Step ${t.current_level} of ${total}`}>
      <span className="tk-pips" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <i
            key={i}
            className={i < t.current_level ? (t.current_level > 1 ? "warn" : "on") : undefined}
          />
        ))}
      </span>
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
