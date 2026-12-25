/**
 * PageLoader: the same loader as the user dashboard.
 * The logo mark breathes while the dashes fill up to the goal line, then the line lights up.
 */

const DASHES = Array.from({ length: 8 }, (_, i) => ({
  left: i * 20 + 1,
  animationDelay: `${i * 90}ms`,
}));

interface PageLoaderProps {
  /** Covers the whole screen, or sits inside the page area. */
  fullScreen?: boolean;
}

export function PageLoader({ fullScreen = true }: PageLoaderProps) {
  return (
    <div
      className={fullScreen ? "pl-loader pl-full" : "pl-loader"}
      role="status"
      aria-label="Loading"
    >
      <div className="pl-mark" />
      <div className="pl-line">
        {DASHES.map((style) => (
          <i key={style.left} style={style} />
        ))}
      </div>
    </div>
  );
}
