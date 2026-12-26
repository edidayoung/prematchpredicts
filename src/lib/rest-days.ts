/** Days with no Daily Pick on purpose, and why. They never count in any record, chart or tracker. */
export type RestDay = {
  /** YYYY-MM-DD, a pick day in Lagos time, as in daily_picks */
  day: string;
  title: string;
  /** Why there's no pick, in a sentence or two, as customers read it */
  reason: string;
  icon: "snow" | "moon";
};

/** The most days one break can cover. */
export const LONGEST_BREAK = 31;

/** The date `by` days away from a YYYY-MM-DD date. */
export function addDays(date: string, by: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
}

/** Every date from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The first day after `day` that isn't a rest day: when picks return. */
export function returnsOn(day: string, resting: ReadonlySet<string>): string {
  let next = addDays(day, 1);
  while (resting.has(next)) next = addDays(next, 1);
  return next;
}

export type Break = { days: string[]; title: string; reason: string; icon: RestDay["icon"] };

/** Days in a row with the same title, reason and icon, joined into one break. Oldest first. */
export function breaksOf(days: RestDay[]): Break[] {
  const breaks: Break[] = [];
  for (const d of [...days].sort((a, b) => a.day.localeCompare(b.day))) {
    const last = breaks[breaks.length - 1];
    if (
      last &&
      addDays(last.days[last.days.length - 1], 1) === d.day &&
      last.title === d.title &&
      last.reason === d.reason &&
      last.icon === d.icon
    ) {
      last.days.push(d.day);
    } else {
      breaks.push({ days: [d.day], title: d.title, reason: d.reason, icon: d.icon });
    }
  }
  return breaks;
}
