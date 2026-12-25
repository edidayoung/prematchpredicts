import { Children, useRef, useState, type ReactNode } from "react";

/**
 * A row of cards. On a computer they sit side by side; on a phone each one fills the width and you
 * swipe to the next, with dots underneath showing where you are (the active dot stretches).
 */
export function SwipeRow({
  className,
  label,
  children,
}: {
  className: string;
  label: string;
  children: ReactNode;
}) {
  const row = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const count = Children.count(children);

  function onScroll() {
    const box = row.current;
    if (!box) return;
    const room = box.scrollWidth - box.clientWidth;
    setActive(room > 0 ? Math.round((box.scrollLeft / room) * (count - 1)) : 0);
  }

  function go(index: number) {
    const box = row.current;
    const card = box?.children[index] as HTMLElement | undefined;
    if (!box || !card) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const inset = parseFloat(getComputedStyle(box).paddingLeft) || 0;
    box.scrollTo({ left: card.offsetLeft - inset, behavior: still ? "auto" : "smooth" });
  }

  return (
    <div className="sw">
      <section ref={row} className={className} aria-label={label} onScroll={onScroll}>
        {children}
      </section>
      {count > 1 && (
        <div className="sw-dots" aria-hidden="true">
          {Array.from({ length: count }, (_, i) => (
            <button
              key={i}
              type="button"
              tabIndex={-1}
              className={i === active ? "on" : undefined}
              onClick={() => go(i)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
