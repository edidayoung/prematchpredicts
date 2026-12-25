/** Dates and times as the team reads them: West Africa Time (Lagos). */
const WAT = "Africa/Lagos";

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: WAT });
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: WAT,
  hour: "2-digit",
  minute: "2-digit",
});
const shortDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: WAT,
  weekday: "short",
  day: "numeric",
  month: "short",
});

/** Today's date in WAT, as YYYY-MM-DD (how pick dates are stored). */
export function todayWAT(now: Date = new Date()): string {
  return dayKey.format(now);
}

/** Yesterday's date in WAT, as YYYY-MM-DD. */
export function yesterdayWAT(now: Date = new Date()): string {
  return dayKey.format(new Date(now.getTime() - 24 * 60 * 60 * 1000));
}

/** "20:00" */
export function clockWAT(value: string | Date): string {
  return clock.format(new Date(value));
}

/** "Thu 24 Dec" */
export function dayWAT(value: string | Date): string {
  return shortDay.format(new Date(value)).replace(",", "");
}

/** "Thu 24 Dec" for a stored YYYY-MM-DD date. Noon UTC keeps it on the same day in WAT. */
export function dayOfDate(date: string): string {
  return dayWAT(`${date}T12:00:00Z`);
}

/** "in 10h 36m", "in 12m", or null once it has started. */
export function countdown(start: string, now: Date = new Date()): string | null {
  const mins = Math.round((new Date(start).getTime() - now.getTime()) / 60000);
  if (mins <= 0) return null;
  const h = Math.floor(mins / 60);
  return h > 0 ? `in ${h}h ${mins % 60}m` : `in ${mins}m`;
}
