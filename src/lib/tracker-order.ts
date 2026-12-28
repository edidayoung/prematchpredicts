import type { TrackerRow } from "@/lib/trackers.functions";

/**
 * How the Edidangle list and the tracker pages remember each other, for this browser tab only:
 * the list's order (for the previous and next arrows) and the last tracker opened (so going back
 * lands on it).
 */
const ORDER_KEY = "pp-admin:edidangle-order";
const LAST_KEY = "pp-admin:edidangle-last";

export type Neighbour = { id: string; name: string };

export function saveOrder(shown: TrackerRow[]) {
  const list: Neighbour[] = shown.map((t) => ({ id: t.id, name: t.name }));
  window.sessionStorage.setItem(ORDER_KEY, JSON.stringify(list));
}

/** The trackers on either side of this one, or null when the page wasn't opened from the list. */
export function neighboursOf(id: string) {
  let list: Neighbour[] = [];
  try {
    list = JSON.parse(window.sessionStorage.getItem(ORDER_KEY) ?? "[]");
  } catch {
    return null;
  }
  const at = list.findIndex((t) => t.id === id);
  if (at < 0 || list.length < 2) return null;
  return {
    place: at + 1,
    total: list.length,
    previous: list[at - 1] ?? null,
    next: list[at + 1] ?? null,
  };
}

export const rememberLast = (id: string) => window.sessionStorage.setItem(LAST_KEY, id);
export const forgetLast = () => window.sessionStorage.removeItem(LAST_KEY);
export const lastOpened = () => window.sessionStorage.getItem(LAST_KEY);
