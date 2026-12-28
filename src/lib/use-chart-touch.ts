import { useEffect, useRef, useState, type PointerEvent } from "react";

/**
 * Reading a line chart by mouse or finger: the chart's width, and the point under the pointer. With a
 * mouse it clears on leaving; a finger's reading stays after lifting, until a tap elsewhere.
 */
export function useChartTouch(points: number, side: number) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const reading = at !== null;
  useEffect(() => {
    if (!reading) return;
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setAt(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [reading]);

  function read(e: PointerEvent) {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio = (e.clientX - rect.left - side) / Math.max(1, rect.width - side * 2);
    setAt(Math.max(0, Math.min(points - 1, Math.round(ratio * (points - 1)))));
  }

  return {
    box,
    width,
    /** The point being read, or null */
    hover: at !== null && at < points ? at : null,
    touch: {
      onPointerMove: read,
      onPointerDown: read,
      onPointerLeave: (e: PointerEvent) => {
        if (e.pointerType === "mouse") setAt(null);
      },
      // The finger started scrolling the page instead
      onPointerCancel: () => setAt(null),
    },
  };
}

/** Puts the note beside the line being read, on the side with room, so it never covers the point. */
export const noteBeside = (x: number, width: number) =>
  x > width / 2 ? { right: width - x + 12 } : { left: x + 12 };
