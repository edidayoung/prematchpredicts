import { useRef, type TouchEvent } from "react";

/**
 * Drag a bottom sheet down to close it, on phones. Spread the result on the sheet's body. Once the
 * sheet is scrolled to its top it follows the finger down and the shade behind it fades; let go
 * past 90px, or flick it, and it closes, otherwise it springs back. A sideways drag is left alone.
 */
export function useSwipeDown(onClose: () => void) {
  const drag = useRef<{
    x: number;
    y: number;
    lastY: number;
    lastT: number;
    speed: number;
    on: boolean;
  } | null>(null);
  const offset = useRef(0);

  const shadeOf = (el: HTMLElement) => el.previousElementSibling as HTMLElement | null;

  function onTouchStart(e: TouchEvent<HTMLElement>) {
    const touch = e.touches[0];
    drag.current =
      e.currentTarget.scrollTop > 0 || e.touches.length > 1
        ? null
        : {
            x: touch.clientX,
            y: touch.clientY,
            lastY: touch.clientY,
            lastT: performance.now(),
            speed: 0,
            on: false,
          };
    offset.current = 0;
  }

  function onTouchMove(e: TouchEvent<HTMLElement>) {
    const d = drag.current;
    if (!d) return;
    const el = e.currentTarget;
    const touch = e.touches[0];
    const dy = touch.clientY - d.y;
    if (!d.on) {
      const dx = touch.clientX - d.x;
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      // Only a downward drag from the top moves the sheet; anything else scrolls as usual
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || el.scrollTop > 0) {
        drag.current = null;
        return;
      }
      d.on = true;
      // Stops the opening glide for good (CSS), so the closing glide can start from the finger
      el.dataset.dragged = "";
      el.style.transition = "none";
    }
    const now = performance.now();
    d.speed = (touch.clientY - d.lastY) / Math.max(1, now - d.lastT);
    d.lastY = touch.clientY;
    d.lastT = now;
    offset.current = Math.max(0, dy);
    el.style.transform = `translateY(${offset.current}px)`;
    const shade = shadeOf(el);
    if (shade) shade.style.opacity = String(Math.max(0.25, 1 - offset.current / 420));
  }

  function onTouchEnd(e: TouchEvent<HTMLElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d?.on) return;
    const el = e.currentTarget;
    const shade = shadeOf(el);
    if (offset.current > 90 || (offset.current > 24 && d.speed > 0.5)) {
      // The sheet's own closing glide carries on from where the finger left it
      el.style.transition = "";
      onClose();
    } else {
      el.style.transition = "transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "";
      if (shade) {
        shade.style.transition = "opacity 0.28s ease";
        shade.style.opacity = "";
      }
    }
  }

  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: onTouchEnd };
}
