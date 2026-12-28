import { Clock, ImagePlus, Loader2, Lock, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { TEAM_FUND_BUCKET, type TeamFundBet, type TeamFundPick } from "@/lib/team-fund-rules";
import {
  addTeamFundBalanceCheck,
  addTeamFundSettledShot,
  fixTeamFundOdds,
  getProofUploadUrl,
  markTeamFundNotPlaced,
  markTeamFundPlaced,
} from "@/lib/team-fund.functions";
import { naira } from "@/lib/tracker-math";
import { clockWAT, dayOfDate, todayWAT } from "@/lib/wat-time";

/*
 * The owner's sheets on the team fund page: "I placed it", "Not placed", the settled ticket,
 * fixing odds and the Sunday balance check. A bottom sheet on phones, a centred box on wider
 * screens. Screenshots go straight from the browser into the private bucket.
 */

export type TeamFundAction =
  | { kind: "placed"; pick: TeamFundPick; stake: number; level: number }
  | { kind: "not_placed"; pick: TeamFundPick; level: number }
  | { kind: "settled_shot"; bet: TeamFundBet }
  | { kind: "fix_odds"; bet: TeamFundBet }
  | { kind: "balance_check"; trackerBalance: number };

const SHOT_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_SHOT = 10 * 1024 * 1024;

async function uploadShot(kind: "placed" | "settled" | "check", date: string, file: File) {
  const { path, token } = await getProofUploadUrl({ data: { kind, date, contentType: file.type } });
  const { error } = await supabase.storage
    .from(TEAM_FUND_BUCKET)
    .uploadToSignedUrl(path, token, file, { contentType: file.type });
  if (error) throw new Error(`The screenshot didn't upload: ${error.message}`);
  return path;
}

const message = (err: unknown) =>
  err instanceof Error ? err.message : "It wasn't saved. Try again.";

/** The sheet's frame: shade, glide in and out, Escape and the shade close it. */
function Frame({
  title,
  sub,
  onClose,
  busy,
  children,
}: {
  title: string;
  sub?: ReactNode;
  onClose: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    if (busy) return;
    setLeaving(true);
    window.setTimeout(onClose, 220);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <div className={`pk-sheet tf-sheet${leaving ? " out" : ""}`}>
      <button type="button" className="pk-shade" aria-label="Close" onClick={close} />
      <div
        className="pk-sheet-body tf-sheet-body"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <span className="pk-grip" />
        <div className="tf-sheet-head">
          <div>
            <h2>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <button type="button" className="tf-x" aria-label="Close" onClick={close} disabled={busy}>
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Pick a screenshot: shows it small once chosen. */
function ShotPicker({
  label,
  file,
  onFile,
  disabled,
}: {
  label: string;
  file: File | null;
  onFile: (f: File | null, problem?: string) => void;
  disabled: boolean;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="tf-field">
      <span className="td-label">{label}</span>
      <div className="tf-pick">
        {url ? (
          <img className="tf-pick-img" src={url} alt="" />
        ) : (
          <span className="tf-paper tf-pick-img" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        )}
        <span className="tf-pick-text">
          <b>{file ? "Screenshot added" : "No screenshot yet"}</b>
          <small className="td-num">
            {file
              ? `${(file.size / 1024 / 1024).toFixed(1)} MB · only staff can open it`
              : "PNG, JPEG or WebP, up to 10 MB"}
          </small>
        </span>
        <button
          type="button"
          className="tf-btn"
          onClick={() => input.current?.click()}
          disabled={disabled}
        >
          <ImagePlus size={14} aria-hidden="true" />
          {file ? "Replace" : "Add"}
        </button>
        <input
          ref={input}
          type="file"
          accept={SHOT_TYPES.join(",")}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            e.target.value = "";
            if (!f) return;
            if (!SHOT_TYPES.includes(f.type))
              return onFile(null, "Use a PNG, JPEG or WebP screenshot.");
            if (f.size > MAX_SHOT) return onFile(null, "That picture is over 10 MB.");
            onFile(f);
          }}
        />
      </div>
    </div>
  );
}

function OddsField({
  value,
  onChange,
  label,
  disabled,
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  disabled: boolean;
  hint?: ReactNode;
}) {
  return (
    <label className="tf-field">
      <span className="td-label">{label}</span>
      <input
        className="tf-odds td-num"
        inputMode="decimal"
        value={value}
        placeholder="2.05"
        onChange={(e) =>
          onChange(
            e.target.value
              .replace(",", ".")
              .replace(/[^\d.]/g, "")
              .slice(0, 6),
          )
        }
        disabled={disabled}
        autoFocus
      />
      {hint && <small className="tf-hint">{hint}</small>}
    </label>
  );
}

function ReasonField({
  value,
  onChange,
  label,
  disabled,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  disabled: boolean;
  autoFocus?: boolean;
}) {
  return (
    <label className="tf-field">
      <span className="td-label">{label}</span>
      <textarea
        className="tf-reason"
        rows={3}
        maxLength={300}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        autoFocus={autoFocus}
        placeholder="A few words the team will read"
      />
    </label>
  );
}

function Notes({ children }: { children: ReactNode }) {
  return <div className="tf-notes">{children}</div>;
}

const oddsOk = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 1 && n < 100;
};

/** Opens the right sheet for the button pressed. */
export function TeamFundSheet({
  action,
  sample,
  onClose,
  onDone,
}: {
  action: TeamFundAction;
  /** Local sample: nothing is saved. */
  sample?: boolean;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [odds, setOdds] = useState(
    action.kind === "fix_odds" && action.bet.odds ? action.bet.odds.toFixed(2) : "",
  );
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [balance, setBalance] = useState("");

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setProblem(null);
    try {
      if (sample) throw new Error("Sample only: nothing is saved here.");
      onDone(await work());
    } catch (err) {
      setProblem(message(err));
      setBusy(false);
    }
  }
  const pickFile = (f: File | null, p?: string) => {
    setFile(f);
    setProblem(p ?? null);
  };
  const footer = (label: string, ready: boolean) => (
    <>
      {problem && <small className="td-problem">{problem}</small>}
      <button type="submit" className="tf-btn primary tf-save" disabled={!ready || busy}>
        {busy && <Loader2 size={15} className="animate-spin" />}
        {busy ? "Saving…" : label}
      </button>
    </>
  );

  if (action.kind === "placed") {
    const { pick } = action;
    const ready = oddsOk(odds) && !!file;
    return (
      <Frame
        title="I placed it"
        busy={busy}
        onClose={onClose}
        sub={
          <>
            {pick.home_team} vs {pick.away_team} · {pick.selection}
            <br />
            Stake <b className="td-num">{naira(action.stake)}</b> · level {action.level}
          </>
        }
      >
        <form
          className="tf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            run(async () => {
              const shotPath = await uploadShot("placed", pick.pick_date, file!);
              await markTeamFundPlaced({ data: { pickId: pick.id, odds: Number(odds), shotPath } });
              return `Placed at ${Number(odds).toFixed(2)}. The time is stamped.`;
            });
          }}
        >
          <OddsField
            label="SPORTYBET ODDS"
            value={odds}
            onChange={setOdds}
            disabled={busy}
            hint={
              <>
                Model said <span className="td-num">{pick.model_odds?.toFixed(2) ?? "–"}</span>. The
                bet settles at the odds you enter here.
              </>
            }
          />
          <ShotPicker label="TICKET SCREENSHOT" file={file} onFile={pickFile} disabled={busy} />
          <Notes>
            <span>
              <Clock size={14} aria-hidden="true" />
              The server stamps the time when you save
              {new Date(pick.commence_time).getTime() < Date.now()
                ? ". Tip-off has passed, so it shows as logged after tip-off."
                : `, before tip-off at ${clockWAT(pick.commence_time)} WAT.`}
            </span>
            <span>
              <Lock size={14} aria-hidden="true" />
              After this, any change needs a reason and goes in the change log.
            </span>
          </Notes>
          {footer("Save · I placed it", ready)}
        </form>
      </Frame>
    );
  }

  if (action.kind === "not_placed") {
    const { pick } = action;
    const ready = reason.trim().length >= 3;
    return (
      <Frame
        title="Not placed"
        busy={busy}
        onClose={onClose}
        sub={
          <>
            {dayOfDate(pick.pick_date)} · {pick.home_team} vs {pick.away_team} · {pick.selection}
          </>
        }
      >
        <form
          className="tf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            run(async () => {
              await markTeamFundNotPlaced({ data: { pickId: pick.id, reason: reason.trim() } });
              return `${dayOfDate(pick.pick_date)} is marked not placed.`;
            });
          }}
        >
          <ReasonField
            label="WHY IT WASN'T PLACED"
            value={reason}
            onChange={setReason}
            disabled={busy}
            autoFocus
          />
          <Notes>
            <span>
              <Lock size={14} aria-hidden="true" />
              It stays on level {action.level}. The reason goes in the change log for the team.
            </span>
          </Notes>
          {footer("Save · not placed", ready)}
        </form>
      </Frame>
    );
  }

  if (action.kind === "settled_shot") {
    const { bet } = action;
    const replacing = !!(bet.settledShotUrl || bet.settled_shot_at);
    const ready = !!file && (!replacing || reason.trim().length >= 3);
    return (
      <Frame
        title={replacing ? "Replace the settled ticket" : "Settled ticket"}
        busy={busy}
        onClose={onClose}
        sub={
          <>
            {dayOfDate(bet.pick_date)} · {bet.home_team} vs {bet.away_team} · {bet.selection}
          </>
        }
      >
        <form
          className="tf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            run(async () => {
              const shotPath = await uploadShot("settled", bet.pick_date, file!);
              await addTeamFundSettledShot({
                data: { betId: bet.id, shotPath, reason: replacing ? reason.trim() : undefined },
              });
              return replacing
                ? "The settled ticket was replaced."
                : "Settled ticket added. Proof complete.";
            });
          }}
        >
          <ShotPicker
            label="SETTLED TICKET SCREENSHOT"
            file={file}
            onFile={pickFile}
            disabled={busy}
          />
          {replacing && (
            <ReasonField
              label="WHY IT'S BEING REPLACED"
              value={reason}
              onChange={setReason}
              disabled={busy}
            />
          )}
          <Notes>
            <span>
              <Lock size={14} aria-hidden="true" />
              {replacing
                ? "The first one stays in the record; this change goes in the change log."
                : "The team sees it next to the ticket you placed."}
            </span>
          </Notes>
          {footer(replacing ? "Save · replace" : "Save · settled ticket", ready)}
        </form>
      </Frame>
    );
  }

  if (action.kind === "fix_odds") {
    const { bet } = action;
    const changed = oddsOk(odds) && Number(odds) !== bet.odds;
    const ready = changed && reason.trim().length >= 3;
    return (
      <Frame
        title="Fix the odds"
        busy={busy}
        onClose={onClose}
        sub={
          <>
            {dayOfDate(bet.pick_date)} · {bet.home_team} vs {bet.away_team} · saved at{" "}
            <span className="td-num">{bet.odds?.toFixed(2)}</span>
          </>
        }
      >
        <form
          className="tf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            run(async () => {
              await fixTeamFundOdds({
                data: { betId: bet.id, odds: Number(odds), reason: reason.trim() },
              });
              return `Odds fixed to ${Number(odds).toFixed(2)}.`;
            });
          }}
        >
          <OddsField
            label="THE ODDS ON THE TICKET"
            value={odds}
            onChange={setOdds}
            disabled={busy}
          />
          <ReasonField
            label="WHAT WENT WRONG"
            value={reason}
            onChange={setReason}
            disabled={busy}
          />
          <Notes>
            <span>
              <Lock size={14} aria-hidden="true" />
              {bet.state === "settled"
                ? "Its profit, the balance and the next stake are worked out again. Only the latest bet can be fixed."
                : "The bet will settle at the fixed odds."}{" "}
              The change and the reason go in the change log.
            </span>
          </Notes>
          {footer("Save · fix odds", ready)}
        </form>
      </Frame>
    );
  }

  // Sunday balance check
  const amount = Number(balance.replace(/[^\d.]/g, ""));
  const ready = balance.trim() !== "" && Number.isFinite(amount) && !!file;
  return (
    <Frame
      title="Balance check"
      busy={busy}
      onClose={onClose}
      sub={
        <>
          {dayOfDate(todayWAT())} · the tracker shows{" "}
          <b className="td-num">{naira(action.trackerBalance)}</b>
        </>
      }
    >
      <form
        className="tf-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          run(async () => {
            const shotPath = await uploadShot("check", todayWAT(), file!);
            await addTeamFundBalanceCheck({ data: { sportybetBalance: amount, shotPath } });
            return "Today's balance check is in.";
          });
        }}
      >
        <label className="tf-field">
          <span className="td-label">SPORTYBET BALANCE</span>
          <span className="tk-money tf-money">
            <b>₦</b>
            <input
              className="td-num"
              inputMode="decimal"
              value={balance}
              placeholder={Math.round(action.trackerBalance).toLocaleString("en-NG")}
              onChange={(e) => setBalance(e.target.value.replace(/[^\d.,]/g, "").slice(0, 14))}
              disabled={busy}
              autoFocus
            />
          </span>
        </label>
        <ShotPicker label="BALANCE SCREENSHOT" file={file} onFile={pickFile} disabled={busy} />
        {footer("Save · balance check", ready)}
      </form>
    </Frame>
  );
}

/** Both screenshots of one bet, side by side (stacked on phones). */
export function ProofViewer({ bet, onClose }: { bet: TeamFundBet; onClose: () => void }) {
  const result =
    bet.state !== "settled"
      ? "Waiting for the result"
      : bet.result === "won"
        ? `Won +${naira(bet.profit ?? 0)}`
        : bet.result === "lost"
          ? `Lost −${naira(Math.abs(bet.profit ?? 0))}`
          : "Void · money back";
  const side = (title: string, url: string | null, caption: ReactNode, missing: string) => (
    <figure className="tf-viewer-side">
      <figcaption>
        <span className="td-label">{title}</span>
        <span className="tf-viewer-cap">{caption}</span>
      </figcaption>
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open the ${title.toLowerCase()} full size`}
        >
          <img src={url} alt={`${title} for ${bet.home_team} vs ${bet.away_team}`} />
        </a>
      ) : (
        <span className="tf-viewer-none">{missing}</span>
      )}
    </figure>
  );
  return (
    <Frame
      title={`${bet.home_team} vs ${bet.away_team}`}
      sub={`${dayOfDate(bet.pick_date)} · ${bet.selection} · stake ${bet.stake ? naira(bet.stake) : "–"}`}
      busy={false}
      onClose={onClose}
    >
      <div className="tf-viewer">
        {side(
          "TICKET",
          bet.placedShotUrl,
          <>
            <span className="td-num">{bet.odds?.toFixed(2)}</span>
            {bet.placed_at && ` · ${clockWAT(bet.placed_at)} WAT`}
          </>,
          "No ticket screenshot",
        )}
        {side("SETTLED TICKET", bet.settledShotUrl, result, "Not in yet")}
      </div>
    </Frame>
  );
}
