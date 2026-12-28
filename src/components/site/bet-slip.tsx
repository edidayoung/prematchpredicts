import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/*
 * Today's cards as little betting-slip printers: a dark box with a slot, and a paper slip that
 * prints out of it. A light travels round the box, the same one as on the user dashboard.
 */

export type BoxLight = "green" | "pink" | "purple" | "ice" | null;

/** The printer. `light` is the model's colour, travelling round it; null for a box at rest. */
export function SlipBox({
  name,
  note,
  noteTone,
  light,
  busy = false,
  foot,
  children,
}: {
  name: string;
  note?: string;
  noteTone?: string;
  light: BoxLight;
  /** A search is running: the slot lights up */
  busy?: boolean;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className={`bs${light ? ` lit ${light}` : ""}${busy ? " busy" : ""}`}>
      {light && (
        <span className="bs-light" aria-hidden="true">
          <i className="soft" />
          <i />
        </span>
      )}
      <header className="bs-head">
        <h2>{name}</h2>
        {note && <span className={noteTone ? `td-tone ${noteTone}` : undefined}>{note}</span>}
      </header>
      <SlipSlot />
      {children}
      {foot && <footer className="bs-foot">{foot}</footer>}
    </article>
  );
}

/** The dark mouth the paper comes out of. */
export function SlipSlot() {
  return <div className="bs-slot" aria-hidden="true" />;
}

export type StampWord = "Won" | "Lost" | "Push";

/** The paper, in two pieces that only come apart when the pick lost. A result is stamped on. */
export function Paper({
  stamp,
  code,
  printed,
  more,
  moreLabel = "Details",
  top,
  children,
}: {
  stamp?: StampWord | null;
  /** Anything unique to this slip, turned into the bars at the bottom */
  code: string;
  /** The line beside the bars when there are no details to open */
  printed: string;
  /** Printed only when someone asks for the details */
  more?: ReactNode;
  moreLabel?: string;
  /** What stays on the top piece when a lost slip is torn */
  top: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="bs-feed">
      <div className={`bs-paper${stamp ? ` ${stamp.toLowerCase()}` : ""}`}>
        <div className="bs-piece">
          {top}
          {stamp && <strong className="bs-stamp">{stamp}</strong>}
        </div>
        <div className="bs-piece">
          <hr />
          {children}
          <div className="bs-end">
            {more ? (
              <button
                type="button"
                className="bs-more"
                aria-expanded={open}
                aria-controls={id}
                onClick={() => setOpen((v) => !v)}
              >
                {moreLabel} <ChevronDown size={14} aria-hidden="true" />
              </button>
            ) : (
              <span>{printed}</span>
            )}
            <Bars code={code} />
          </div>
          {more && (
            <div id={id} className={open ? "bs-extra open" : "bs-extra"}>
              <div>{more}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The two teams, or what a slip of several games asks for. */
export function SlipTop({ first, second }: { first: string; second: string }) {
  return (
    <p className="bs-top">
      {first}
      <br />
      {second}
    </p>
  );
}

/** The bet and its odds between two tear lines. Long bets print smaller and wrap. */
export function SlipBet({ bet, odds }: { bet: string; odds: number }) {
  return (
    <div className={bet.length > 10 ? "bs-bet long" : "bs-bet"}>
      <strong>{bet}</strong>
      <span>{odds.toFixed(2)}</span>
    </div>
  );
}

/** "Label ........ value", as a till prints it. */
export function SlipRow({
  label,
  lost = false,
  children,
}: {
  label: string;
  /** Prints the value in red: it's what lost the bet */
  lost?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={lost ? "bs-row lost" : "bs-row"}>
      <span>{label}</span>
      <i aria-hidden="true" />
      <b>{children}</b>
    </div>
  );
}

/** How sure the model is, as an ink bar. */
export function SlipSure({ value }: { value: number }) {
  const width = Math.max(0, Math.min(100, value));
  return (
    <div className="bs-sure">
      <SlipRow label="Sure">{Math.round(value)}%</SlipRow>
      <div aria-hidden="true">
        <i style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

type SlipLeg = {
  id: string;
  match: string;
  detail: string;
  /** The odds, or how it ended */
  end: string;
  status: string;
};

export function SlipLegs({ legs }: { legs: SlipLeg[] }) {
  return (
    <ol className="bs-legs">
      {legs.map((leg) => (
        <li key={leg.id} className={leg.status}>
          <span>
            <b>{leg.match}</b>
            <small>{leg.detail}</small>
          </span>
          <em>{leg.end}</em>
        </li>
      ))}
    </ol>
  );
}

/** Before there's a slip: a lip of paper in the slot, and what can be done about it. */
export function NoSlip({
  title,
  lip = true,
  icon,
  children,
  action,
}: {
  title: string;
  /** Whether a lip of paper shows, ready to print */
  lip?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <>
      {lip && <div className="bs-lip" aria-hidden="true" />}
      <div className="bs-none">
        {icon}
        <strong>{title}</strong>
        {children && <p>{children}</p>}
        {action}
      </div>
    </>
  );
}

/** While a search runs: the paper creeps out with what's being looked at. */
export function Printing({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="bs-feed" role="status">
      <div className="bs-paper printing">
        <div className="bs-piece">
          <p className="bs-top">{title}</p>
          <hr />
          <p className="bs-print">
            {children}
            <i aria-hidden="true" />
          </p>
        </div>
      </div>
    </div>
  );
}

/** Bars drawn from the slip's own id, so every slip has its own. */
function Bars({ code }: { code: string }) {
  const bars: { x: number; w: number }[] = [];
  let x = 0;
  const letters = code.replace(/[^a-z0-9]/gi, "").padEnd(14, "7");
  for (const letter of letters.slice(0, 14)) {
    const n = letter.charCodeAt(0);
    for (const [w, gap] of [
      [1 + (n % 3), 1 + ((n >> 2) % 2)],
      [1 + ((n >> 1) % 2), 1 + ((n >> 3) % 3)],
    ]) {
      bars.push({ x, w });
      x += w + gap;
    }
  }
  return (
    <svg viewBox={`0 0 ${x} 20`} preserveAspectRatio="none" aria-hidden="true">
      {bars.map((bar) => (
        <rect key={bar.x} x={bar.x} width={bar.w} height="20" />
      ))}
    </svg>
  );
}
