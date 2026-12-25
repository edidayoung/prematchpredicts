import { createFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { getSessionTimeRemaining, isAuthenticated, logout, SESSION_DURATION } from "@/lib/auth";
import { updateHeartbeat, cleanupSession } from "@/lib/session-tracker";

export const Route = createFileRoute("/dashboard")({
  component: DashboardLayout,
});

const ICON = {
  today: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2",
  picks: "M4 6h16M4 12h16M4 18h10",
  performance: "M3 20h5v-6h5v-5h5V4h3",
  trackers: "M5 19V9M12 19V5M19 19v-7",
  system: "M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  menu: "M4 7h16M4 12h16M4 17h10",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
};

function Icon({ d, size = 17 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

type Section = {
  label: string;
  to: string;
  icon: string;
  match: string[];
  sub?: { label: string; to: string }[];
};

// The six redesign sections. Until each new page is built, it opens the page that does that job today.
// People joins the list when its page is built.
const SECTIONS: Section[] = [
  { label: "Today", to: "/dashboard", icon: ICON.today, match: [] },
  {
    label: "Picks",
    to: "/dashboard/predictions",
    icon: ICON.picks,
    match: ["/dashboard/predictions", "/dashboard/support-pick"],
  },
  {
    label: "Performance",
    to: "/dashboard/analytics",
    icon: ICON.performance,
    match: ["/dashboard/analytics", "/dashboard/hits", "/dashboard/future"],
    sub: [
      { label: "Analytics", to: "/dashboard/analytics" },
      { label: "Hits", to: "/dashboard/hits" },
      { label: "Future", to: "/dashboard/future" },
    ],
  },
  {
    label: "Trackers",
    to: "/dashboard/edidangle",
    icon: ICON.trackers,
    match: ["/dashboard/edidangle"],
  },
  { label: "System", to: "/dashboard/admin", icon: ICON.system, match: ["/dashboard/admin"] },
];

const PHONE_TABS = SECTIONS.slice(0, 3);
const MORE = SECTIONS.slice(3);

function isOn(section: Section, path: string) {
  if (section.match.length === 0) return path === "/dashboard" || path === "/dashboard/";
  return section.match.some((m) => path.startsWith(m));
}

function timeLeft(ms: number | null) {
  const mins = Math.max(0, Math.ceil((ms ?? 0) / 60000));
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}`;
}

function DashboardLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname;
  const [moreOpen, setMoreOpen] = useState(false);
  const [left, setLeft] = useState<number | null>(null);

  // Heartbeat: Update session every 30 seconds
  useEffect(() => {
    // Initial heartbeat
    updateHeartbeat();

    // Set interval for heartbeat
    const interval = setInterval(() => {
      updateHeartbeat();
    }, 30000); // 30 seconds

    // Cleanup on unmount
    return () => {
      clearInterval(interval);
      cleanupSession(); // Remove session when user closes/leaves
    };
  }, []);

  // Session time left, for the sidebar card and the phone top bar
  useEffect(() => {
    const tick = () => setLeft(getSessionTimeRemaining());
    tick();
    const interval = setInterval(tick, 30000);
    return () => clearInterval(interval);
  }, []);

  // Check auth IMMEDIATELY before any rendering
  const authenticated = isAuthenticated();

  useEffect(() => {
    if (!authenticated) {
      navigate({ to: "/login" });
    }
  }, [authenticated, navigate]);

  // The More sheet closes on a new page, and when the screen grows to desktop width
  useEffect(() => {
    setMoreOpen(false);
  }, [path]);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1024px)");
    const onChange = () => wide.matches && setMoreOpen(false);
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);

  const handleLogout = () => {
    logout();
    navigate({ to: "/login" });
  };

  // Show nothing while redirecting to login
  if (!authenticated) {
    return null;
  }

  const performance = SECTIONS[2];
  const onPerformance = isOn(performance, path);
  const share = left === null ? 1 : left / SESSION_DURATION;

  const sessionCard = (
    <div className="cr-session">
      <div className="cr-session-row">
        <span>Admin session</span>
        <b>{timeLeft(left)} left</b>
      </div>
      <div className="cr-meter">
        <i style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
      <button type="button" className="cr-ghost" onClick={handleLogout}>
        Lock now
      </button>
    </div>
  );

  return (
    <div className="cr">
      <aside className="cr-side">
        <Link to="/dashboard" className="cr-brand" aria-label="PrematchPredicts, Today">
          <img src="/Logo.png" alt="PrematchPredicts" />
        </Link>
        <nav aria-label="Admin" className="cr-nav">
          {SECTIONS.map((s) => {
            const on = isOn(s, path);
            return (
              <div key={s.to}>
                <Link
                  to={s.to}
                  className={on ? "cr-link on" : "cr-link"}
                  aria-current={on ? "page" : undefined}
                >
                  <Icon d={s.icon} />
                  <span>{s.label}</span>
                </Link>
                {on && s.sub && (
                  <div className="cr-sub">
                    {s.sub.map((x) => (
                      <Link
                        key={x.to}
                        to={x.to}
                        className={path.startsWith(x.to) ? "on" : undefined}
                      >
                        {x.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        {sessionCard}
      </aside>

      <main className="cr-main">
        <header className="cr-top">
          <button
            type="button"
            className="cr-icon-btn"
            aria-label="Open menu"
            onClick={() => setMoreOpen(true)}
          >
            <Icon d={ICON.menu} size={20} />
          </button>
          <Link to="/dashboard" className="cr-logo" aria-label="PrematchPredicts, Today">
            <img src="/Logo.png" alt="PrematchPredicts" />
          </Link>
          <span className="cr-chip" aria-label={`Session: ${timeLeft(left)} left`}>
            <Icon d={ICON.lock} size={12} />
            {timeLeft(left)}
          </span>
        </header>

        {onPerformance && performance.sub && (
          <nav aria-label="Performance" className="cr-pills">
            {performance.sub.map((x) => (
              <Link key={x.to} to={x.to} className={path.startsWith(x.to) ? "on" : undefined}>
                {x.label}
              </Link>
            ))}
          </nav>
        )}

        {/* Page content - Scrollable with smooth transitions */}
        <div className="cr-scroll">
          <div className="animate-in fade-in duration-300">
            <Outlet />
          </div>
        </div>

        <nav aria-label="Admin" className="cr-tabs">
          {PHONE_TABS.map((s) => {
            const on = isOn(s, path);
            return (
              <Link
                key={s.to}
                to={s.to}
                className={on ? "cr-tab on" : "cr-tab"}
                aria-current={on ? "page" : undefined}
              >
                <Icon d={s.icon} size={19} />
                <span>{s.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            className={moreOpen || MORE.some((s) => isOn(s, path)) ? "cr-tab on" : "cr-tab"}
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen(true)}
          >
            <Icon d={ICON.more} size={19} />
            <span>More</span>
          </button>
        </nav>
      </main>

      {moreOpen && (
        <div className="cr-sheet">
          <button
            type="button"
            className="cr-sheet-shade"
            aria-label="Close menu"
            onClick={() => setMoreOpen(false)}
          />
          <div className="cr-sheet-body" role="dialog" aria-label="More">
            <span className="cr-sheet-grip" />
            {MORE.map((s) => {
              const on = isOn(s, path);
              return (
                <Link
                  key={s.to}
                  to={s.to}
                  className={on ? "cr-link on" : "cr-link"}
                  aria-current={on ? "page" : undefined}
                >
                  <Icon d={s.icon} size={19} />
                  <span>{s.label}</span>
                </Link>
              );
            })}
            {sessionCard}
          </div>
        </div>
      )}
    </div>
  );
}
