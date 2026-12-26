import { createFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { TipLayer } from "@/components/site/tip-layer";
import { PageLoader } from "@/components/ui/page-loader";
import { updateHeartbeat, cleanupSession } from "@/lib/session-tracker";
import { requireAdmin, signOutStaff } from "@/lib/staff-auth";
import { useSwipeDown } from "@/lib/use-swipe-down";

export const Route = createFileRoute("/dashboard")({
  // The staff session lives in this browser, so the check runs here, before any page loads its data.
  ssr: false,
  beforeLoad: async ({ context, location }) => ({
    me: await requireAdmin(context.queryClient, location.href),
  }),
  pendingComponent: () => <PageLoader />,
  component: DashboardLayout,
});

const ROLE_LABEL = { super_admin: "Super admin", admin: "Admin" } as const;

const ICON = {
  today: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2",
  picks: "M4 6h16M4 12h16M4 18h10",
  performance: "M3 20h5v-6h5v-5h5V4h3",
  trackers: "M5 19V9M12 19V5M19 19v-7",
  system: "M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6",
  menu: "M4 7h16M4 12h16M4 17h10",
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
    to: "/dashboard/picks",
    icon: ICON.picks,
    match: ["/dashboard/picks", "/dashboard/predictions", "/dashboard/support-pick"],
  },
  {
    label: "Edidangle",
    to: "/dashboard/trackers",
    icon: ICON.performance,
    match: ["/dashboard/trackers", "/dashboard/edidangle"],
  },
  {
    label: "Performance",
    to: "/dashboard/performance",
    icon: ICON.trackers,
    match: [
      "/dashboard/performance",
      "/dashboard/analytics",
      "/dashboard/hits",
      "/dashboard/future",
    ],
    sub: [
      { label: "Overview", to: "/dashboard/performance" },
      { label: "Analytics", to: "/dashboard/analytics" },
      { label: "Hits", to: "/dashboard/hits" },
      { label: "Future", to: "/dashboard/future" },
    ],
  },
  { label: "System", to: "/dashboard/admin", icon: ICON.system, match: ["/dashboard/admin"] },
];

const PHONE_TABS = SECTIONS.slice(0, 3);
const MORE = SECTIONS.slice(3);

function isOn(section: Section, path: string) {
  if (section.match.length === 0) return path === "/dashboard" || path === "/dashboard/";
  return section.match.some((m) => path.startsWith(m));
}

function DashboardLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname;
  const { me, queryClient } = Route.useRouteContext();
  const [moreOpen, setMoreOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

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

  // The More sheet glides down before it goes (straight away if motion is reduced)
  const [moreLeaving, setMoreLeaving] = useState(false);
  const closeMore = () => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setMoreOpen(false);
      return;
    }
    setMoreLeaving(true);
    setTimeout(() => {
      setMoreOpen(false);
      setMoreLeaving(false);
    }, 220);
  };
  const moreSwipe = useSwipeDown(closeMore);

  // The More sheet closes on a new page, and when the screen grows to desktop width
  useEffect(() => {
    if (moreOpen) closeMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1024px)");
    const onChange = () => wide.matches && setMoreOpen(false);
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);

  // The loader shows straight away, so a second press isn't needed (and can't happen)
  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setMoreOpen(false);
    try {
      await signOutStaff(queryClient);
    } finally {
      navigate({ to: "/login", search: {}, replace: true });
    }
  };

  const moreActive = moreOpen || MORE.some((s) => isOn(s, path));
  const tabIndex = moreActive ? PHONE_TABS.length : PHONE_TABS.findIndex((s) => isOn(s, path));
  const performance = SECTIONS.find((section) => section.label === "Performance") ?? SECTIONS[0];
  const onPerformance = isOn(performance, path);
  const roleBadge = <span className={`cr-role ${me.role}`}>{ROLE_LABEL[me.role]}</span>;

  const accountCard = (
    <div className="cr-session">
      <div className="cr-account">
        <span className="cr-email" data-tip={me.email}>
          {me.email}
        </span>
        {roleBadge}
      </div>
      <span className="cr-note">Signed in with 2-step</span>
      <button type="button" className="cr-ghost" onClick={handleSignOut} disabled={signingOut}>
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
    </div>
  );

  return (
    <div className="cr">
      {signingOut && <PageLoader />}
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
        {accountCard}
      </aside>

      <main className="cr-main">
        <header className="cr-top">
          <Link to="/dashboard" className="cr-logo" aria-label="PrematchPredicts, Today">
            <img src="/Logo.png" alt="PrematchPredicts" />
          </Link>
          {roleBadge}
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
          {/* One light that glides to the active tab instead of jumping */}
          <span
            className="cr-tab-glow"
            aria-hidden="true"
            style={{
              transform: `translateX(${Math.max(0, tabIndex) * 100}%)`,
              opacity: tabIndex < 0 ? 0 : 1,
            }}
          />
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
            className={moreActive ? "cr-tab on" : "cr-tab"}
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen(true)}
          >
            <Icon d={ICON.menu} size={19} />
            <span>More</span>
          </button>
        </nav>
      </main>

      <TipLayer />

      {moreOpen && (
        <div className={moreLeaving ? "cr-sheet out" : "cr-sheet"}>
          <button
            type="button"
            className="cr-sheet-shade"
            aria-label="Close menu"
            onClick={closeMore}
          />
          <div className="cr-sheet-body" role="dialog" aria-label="More" {...moreSwipe}>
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
            {accountCard}
          </div>
        </div>
      )}
    </div>
  );
}
