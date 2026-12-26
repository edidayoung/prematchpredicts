import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Tip = { text: string; x: number; top: number; bottom: number; id: number };

/**
 * Our own hover tooltip, in place of the browser's grey one. Give any element data-tip="…" and,
 * after a short pause under the mouse (or on keyboard focus), a small dark label glides in above
 * it, or below it near the top of the screen. A line break in the text makes a second line, and
 * the first line is then bold, like a heading. Touch screens don't hover, so there a tap on it
 * (when it isn't a button or a link, which keep their own job) opens the same text in a slim panel
 * just above the bottom tabs; a tap anywhere, a scroll or a tap on the same thing closes it.
 * Mounted once, in the dashboard frame.
 */
export function TipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number; below: boolean } | null>(null);
  const [note, setNote] = useState<{ text: string; id: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current: HTMLElement | null = null;
    let timer = 0;
    let showing = false;

    const show = (el: HTMLElement) => {
      const text = el.dataset.tip;
      if (!text || !el.isConnected) return;
      const r = el.getBoundingClientRect();
      showing = true;
      setTip({ text, x: r.left + r.width / 2, top: r.top, bottom: r.bottom, id: Date.now() });
    };
    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      showing = false;
      setTip(null);
    };
    const target = (e: Event) =>
      e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null;

    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = target(e);
      if (el === current) return;
      window.clearTimeout(timer);
      current = el;
      if (!el) {
        showing = false;
        setTip(null);
        return;
      }
      // Moving from one tip to the next shows it straight away, as the browser does
      timer = window.setTimeout(() => show(el), showing ? 0 : 320);
    };
    const onFocus = (e: FocusEvent) => {
      const el = target(e);
      if (el && el.matches(":focus-visible")) {
        current = el;
        show(el);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      hide();
      closeNote();
    };

    // Phones: a tap on a data-tip that isn't a control opens the slim panel
    let touched = false;
    let noteFrom: HTMLElement | null = null;
    let toggledOff = false;
    const closeNote = () => {
      noteFrom = null;
      setNote(null);
    };
    const onDown = (e: PointerEvent) => {
      hide();
      touched = e.pointerType === "touch" || e.pointerType === "pen";
      toggledOff = !!noteFrom && e.target instanceof Node && noteFrom.contains(e.target);
      if (noteFrom) closeNote();
    };
    const onClick = (e: MouseEvent) => {
      if (!touched || toggledOff) {
        toggledOff = false;
        return;
      }
      const el = target(e);
      const control = (e.target as Element).closest(
        "button, a, input, select, textarea, label, [role='button'], [role='menuitem'], [role='option']",
      );
      if (!el?.dataset.tip || (control && el.contains(control)) || el.closest("button, a")) return;
      noteFrom = el;
      setNote({ text: el.dataset.tip, id: Date.now() });
    };
    const onScroll = () => {
      hide();
      if (noteFrom) closeNote();
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("click", onClick);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", onKey);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("click", onClick);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // Once it's drawn, keep it inside the screen: above the element, or below if there's no room
  useLayoutEffect(() => {
    if (!tip || !box.current) {
      setPlace(null);
      return;
    }
    const { width, height } = box.current.getBoundingClientRect();
    const edge = 10;
    const below = tip.top - height - 8 < edge;
    const left = Math.min(Math.max(tip.x - width / 2, edge), window.innerWidth - width - edge);
    setPlace({ left, top: below ? tip.bottom + 8 : tip.top - height - 8, below });
  }, [tip]);

  if (!tip && !note) return null;
  return createPortal(
    <>
      {tip && (
        <div
          key={tip.id}
          ref={box}
          role="tooltip"
          className={`tip${place ? " in" : ""}${place?.below ? " below" : ""}`}
          style={place ? { left: place.left, top: place.top } : { left: 0, top: 0 }}
        >
          <Lines text={tip.text} />
        </div>
      )}
      {note && (
        <div key={note.id} className="tip-note" role="status">
          <Lines text={note.text} />
        </div>
      )}
    </>,
    document.body,
  );
}

/** The tip's text: one line as it is, or a bold first line over the rest. */
function Lines({ text }: { text: string }) {
  const [head, ...rest] = text.split("\n");
  if (!rest.length) return <>{head}</>;
  return (
    <>
      <b>{head}</b>
      {rest.map((line, i) => (
        <span key={i}>{line}</span>
      ))}
    </>
  );
}
