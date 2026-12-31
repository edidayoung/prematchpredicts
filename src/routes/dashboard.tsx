import {
  createFileRoute,
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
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
};

// The five sections of the admin.
const SECTIONS: Section[] = [
  { label: "Today", to: "/dashboard", icon: ICON.today, match: [] },
  {
    label: "Picks",
    to: "/dashboard/picks",
    icon: ICON.picks,
    match: ["/dashboard/picks"],
  },
  {
    label: "Edidangle",
    to: "/dashboard/edidangle",
    icon: ICON.performance,
    match: ["/dashboard/edidangle"],
  },
  {
    label: "Performance",
    to: "/dashboard/performance",
    icon: ICON.trackers,
    match: ["/dashboard/performance"],
  },
  {
    label: "System",
    to: "/dashboard/system",
    icon: ICON.system,
    match: ["/dashboard/system"],
  },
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
  const router = useRouter();

  // Where a click is taking us, set the moment a link is clicked. The router keeps the old page on
  // screen until the new page's data has loaded, so without this nothing seemed to happen at first.
  // A click is an urgent update, so the lit tab, the running light and the faded page show at once.
  const [going, setGoing] = useState<string | null>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname + url.search === window.location.pathname + window.location.search) return;
      setGoing(url.pathname);
    };
    document.addEventListener("click", onClick, true);
    const stop = router.subscribe("onResolved", () => setGoing(null));
    return () => {
      document.removeEventListener("click", onClick, true);
      stop();
    };
  }, [router]);
  // Never stuck: if a page change is cancelled, it clears by itself
  useEffect(() => {
    if (!going) return;
    const timer = setTimeout(() => setGoing(null), 15000);
    return () => clearTimeout(timer);
  }, [going]);
  // The page we're on, or the one we're on the way to
  const shown = going ?? path;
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
  }, [shown]);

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

  const moreActive = moreOpen || MORE.some((s) => isOn(s, shown));
  const tabIndex = moreActive ? PHONE_TABS.length : PHONE_TABS.findIndex((s) => isOn(s, shown));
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
            const on = isOn(s, shown);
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
              </div>
            );
          })}
        </nav>
        {accountCard}
      </aside>

      <main className="cr-main">
        {going && <span className="cr-going" aria-hidden="true" />}
        <span className="sr-only" role="status">
          {going ? "Loading the page" : ""}
        </span>
        <header className="cr-top">
          <Link to="/dashboard" className="cr-logo" aria-label="PrematchPredicts, Today">
            <img src="/Logo.png" alt="PrematchPredicts" />
          </Link>
          {roleBadge}
        </header>

        {/* Page content - Scrollable with smooth transitions */}
        <div className={going ? "cr-scroll leaving" : "cr-scroll"}>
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
            const on = isOn(s, shown);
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
              const on = isOn(s, shown);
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
