import { createFileRoute } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { SwipeRow } from "@/components/site/swipe-row";
import { PageLoader } from "@/components/ui/page-loader";
import { getPeople } from "@/lib/people.functions";
import { dayOfDate } from "@/lib/wat-time";

export const Route = createFileRoute("/dashboard/people")({
  loader: () => getPeople(),
  pendingComponent: () => <PageLoader fullScreen={false} />,
  component: PeoplePage,
});

const HQ = "https://hq.prematchpredicts.com";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * How many people use the site and how: plans, sign-ups and trackers, as numbers only. Accounts,
 * plans and money are managed in HQ, so this page links there instead of repeating it.
 */
function PeoplePage() {
  const p = Route.useLoaderData();
  const most = Math.max(1, ...p.signups.map((d) => d.count));
  const joined = p.signups.reduce((sum, d) => sum + d.count, 0);

  return (
    <div className="pk pe">
      <header className="pk-head">
        <div className="pk-title">
          <h1>People</h1>
          <p>
            {plural(p.total, "account")}, and how they use the site. Accounts, plans and money live
            in HQ.
          </p>
        </div>
        <a className="pe-hq" href={HQ} target="_blank" rel="noopener noreferrer">
          Open HQ
          <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </header>

      <SwipeRow className="pk-totals pe-tiles" label="People totals">
        <div className="pk-total">
          <span className="td-label">PRO NOW</span>
          <b className="tk-big td-tone good">{p.pro}</b>
          <small className="td-note">
            {p.monthly} monthly · {p.twoWeek} two-week
          </small>
        </div>
        <div className="pk-total">
          <span className="td-label">FREE</span>
          <b className="tk-big">{p.free}</b>
          <small className="td-note">
            {p.neverPaid} never paid · {p.ranOut} ran out
          </small>
        </div>
        <div className="pk-total">
          <span className="td-label">PLANS ENDING</span>
          <b className="tk-big">{p.ending}</b>
          <small className="td-note">in the next 7 days</small>
        </div>
        <div className="pk-total">
          <span className="td-label">TRACKERS READY</span>
          <b className="tk-big">{p.trackersReady}</b>
          <small className="td-note">customers following the next pick</small>
        </div>
      </SwipeRow>

      <section className="pk-detail pe-signups">
        <div className="pf-card-head">
          <h2>Sign-ups, last 14 days</h2>
          <span className="td-num pe-signups-total">{joined}</span>
        </div>
        <div className="pe-bars">
          {p.signups.map((d, i) => (
            <span
              key={d.date}
              className={d.count ? "pe-bar on" : "pe-bar"}
              data-tip={`${dayOfDate(d.date)}\n${d.count ? plural(d.count, "sign-up") : "No sign-ups"}`}
            >
              <i
                style={{
                  height: d.count ? `${Math.max(14, (d.count / most) * 100)}%` : "3px",
                  animationDelay: `${i * 35}ms`,
                }}
              />
            </span>
          ))}
        </div>
        <div className="pe-bars-dates">
          <span>{dayOfDate(p.signups[0].date).replace(/^\w+ /, "")}</span>
          <span>Today</span>
        </div>
      </section>
    </div>
  );
}
