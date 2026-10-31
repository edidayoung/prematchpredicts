import { useRef, useCallback } from "react";

export function useSwipe(
  onSwipeLeft: () => void,
  onSwipeRight: () => void,
  threshold = 50
) {
  const touchStartX = useRef(0);
  const touchEndX = useRef(0);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.changedTouches[0].screenX;
  }, []);

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    touchEndX.current = e.changedTouches[0].screenX;
    handleSwipe();
  }, []);

  const handleSwipe = useCallback(() => {
    const distance = touchStartX.current - touchEndX.current;

    if (Math.abs(distance) > threshold) {
      if (distance > 0) {
        // Swiped left - go to next
        onSwipeLeft();
      } else {
        // Swiped right - go to previous
        onSwipeRight();
      }
    }
  }, [onSwipeLeft, onSwipeRight, threshold]);

  return { handleTouchStart, handleTouchEnd };
}
