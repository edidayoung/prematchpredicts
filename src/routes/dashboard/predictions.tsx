import { createFileRoute } from "@tanstack/react-router";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { getHandicapBoard } from "@/lib/handicaps.functions";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Clock } from "lucide-react";
import { PageLoader } from "@/components/ui/page-loader";

export const Route = createFileRoute("/dashboard/predictions")({
  loader: async () => {
    const board = await getBoard();
    // const handicapBoard = await getHandicapBoard(); // DISABLED - Not needed
    return { board, handicapBoard: null };
  },
  component: PredictionsPage,
  pendingComponent: () => (
    <div className="min-h-screen p-8">
      {/* Show header immediately */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Daily Predictions</h1>
        <p className="mt-2 text-muted-foreground">
          One carefully selected prediction every day, priced around 2.0 odds
        </p>
      </div>
      {/* Loader for content */}
      <PageLoader fullScreen={false} />
    </div>
  ),
});

function StatusTag({ status }: { status: string }) {
  const tone =
    status === "won"
      ? "bg-success/15 text-success border-success/30"
      : status === "lost"
        ? "bg-destructive/15 text-destructive border-destructive/30"
        : status === "push"
          ? "bg-muted text-muted-foreground border-border"
          : "bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30";
  const label = status === "pending" ? "Awaiting result" : status.toUpperCase();
  return (
    <span className={`rounded-full border px-3 py-1 text-xs font-semibold tracking-wide ${tone}`}>
      {label}
    </span>
  );
}

function ConfidenceMeter({ value }: { value: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Confidence
        </span>
        <span className="font-mono text-2xl font-bold text-[#10B981]">{value}%</span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-secondary">
        <div 
          className="h-full rounded-full bg-[#10B981]" 
          style={{ width: `${value}%` }} 
        />
      </div>
    </div>
  );
}

function PickDetailModal({ pick, open, onClose }: { pick: Pick; open: boolean; onClose: () => void }) {
  const profit = pick.profit != null ? Number(pick.profit) : null;
  const finalTotal = pick.final_total != null ? Number(pick.final_total) : null;
  
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl">
            {pick.away_team} <span className="text-muted-foreground">at</span> {pick.home_team}
          </DialogTitle>
        </DialogHeader>
        
        <div className="space-y-6">
          {/* Status and Date */}
          <div className="flex flex-wrap items-center gap-3">
            <StatusTag status={pick.status} />
            <span className="text-xs uppercase tracking-wider text-muted-foreground">
              {pick.sport_title}
            </span>
            <span className="text-sm text-muted-foreground">
              {tipOff(pick.commence_time)}
            </span>
          </div>

          {/* Selection Details */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-secondary/40 p-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Selection</p>
              <p className="mt-1 font-mono text-xl font-bold text-foreground">
                {pick.selection} {Number(pick.line)}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-secondary/40 p-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Odds</p>
              <p className="mt-1 font-mono text-xl font-bold text-success">{Number(pick.odds).toFixed(2)}</p>
            </div>
            <div className="rounded-xl border border-border bg-secondary/40 p-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Stake</p>
              <p className="mt-1 font-mono text-xl font-bold text-foreground">₦{Number(pick.stake).toFixed(2)}</p>
            </div>
          </div>

          {/* Final Score & Result (if settled) */}
          {pick.status !== "pending" && finalTotal !== null && (
            <div className="rounded-xl border border-border bg-secondary/20 p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Final Total</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-foreground">{finalTotal}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Profit/Loss</p>
                  <p className={`mt-1 font-mono text-2xl font-bold ${
                    profit && profit > 0 
                      ? "text-success" 
                      : profit && profit < 0 
                        ? "text-destructive" 
                        : "text-muted-foreground"
                  }`}>
                    {profit !== null ? `${profit > 0 ? '+' : ''}₦${profit.toFixed(2)}` : '₦0.00'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Confidence */}
          <ConfidenceMeter value={pick.confidence} />

          {/* Analysis */}
          <div className="rounded-xl border border-border bg-secondary/20 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Analysis
            </p>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
              {pick.reasoning}
            </p>
          </div>

          {/* Bookmaker */}
          <div className="rounded-xl border border-border bg-secondary/20 p-4">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Bookmaker</p>
            <p className="mt-1 text-lg font-semibold text-foreground">{pick.bookmaker}</p>
          </div>

          {/* Model Status */}
          {pick.reasoning.includes('STATISTICAL MODEL') ? (
            <div className="rounded-xl border border-success/30 bg-success/10 px-4 py-2 text-xs">
              <span className="font-semibold text-success">✅ Using Real Team Stats</span>
              <span className="ml-2 text-success/80">- Prediction based on historical performance data</span>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function tipOff(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function TodayCard({ pick }: { pick: Pick }) {
  return (
    <article className="rounded-2xl border border-border bg-card p-6 shadow-lg sm:p-8">
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-full bg-[#10B981] px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
          Pick of the day
        </span>
        <span className="text-xs uppercase tracking-wider text-muted-foreground">
          {pick.sport_title}
        </span>
        <StatusTag status={pick.status} />
      </div>

      <h2 className="mt-5 text-2xl font-bold leading-tight text-foreground sm:text-3xl">
        {pick.away_team} <span className="text-muted-foreground">at</span> {pick.home_team}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Tip-off {tipOff(pick.commence_time)}</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-secondary/40 p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Selection</p>
          <p className="mt-1 font-mono text-xl font-bold text-foreground">
            {pick.selection} {Number(pick.line)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-secondary/40 p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Odds</p>
          <p className="mt-1 font-mono text-xl font-bold text-success">{Number(pick.odds).toFixed(2)}</p>
        </div>
        <div className="rounded-xl border border-border bg-secondary/40 p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Bookmaker</p>
          <p className="mt-1 truncate text-lg font-semibold text-foreground">{pick.bookmaker}</p>
        </div>
      </div>

      <div className="mt-6">
        <ConfidenceMeter value={pick.confidence} />
      </div>

      <div className="mt-6 rounded-xl border border-border bg-secondary/20 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Analysis
        </p>
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
          {pick.reasoning}
        </p>
      </div>

      {/* Model Status Indicator */}
      {pick.reasoning.includes('STATISTICAL MODEL') ? (
        <div className="mt-4 rounded-xl border border-success/30 bg-success/10 px-4 py-2 text-xs">
          <span className="font-semibold text-success">✅ Using Real Team Stats</span>
          <span className="ml-2 text-success/80">- Prediction based on historical performance data</span>
        </div>
      ) : null}
    </article>
  );
}

function CountdownToMidnight() {
  const [timeLeft, setTimeLeft] = useState("");

  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0); // Next midnight
      
      const diff = midnight.getTime() - now.getTime();
      
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      
      setTimeLeft(`${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`);
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="rounded-2xl border border-border bg-gradient-to-br from-secondary/40 to-secondary/20 p-10 text-center">
      <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-[#10B981]/10">
        <Clock className="h-10 w-10 text-[#10B981]" />
      </div>
      
      <p className="text-xl font-bold text-foreground">Next Pick Generating In</p>
      
      <div className="mt-6 font-mono text-5xl font-bold text-[#10B981]">
        {timeLeft}
      </div>
      
      <div className="mt-2 flex justify-center gap-6 text-xs uppercase tracking-wider text-muted-foreground">
        <span>Hours</span>
        <span>Minutes</span>
        <span>Seconds</span>
      </div>
      
      <p className="mt-6 text-sm text-muted-foreground">
        Our AI model will analyze all available games at midnight<br />
        and select the best value pick for tomorrow
      </p>
    </div>
  );
}

function PredictionsPage() {
  const { board, handicapBoard } = Route.useLoaderData();
  const { today, history, message } = board;
  const [selectedPick, setSelectedPick] = useState<Pick | null>(null);
  const [activeTab, setActiveTab] = useState<"2odds" | "double">("2odds");
  
  // Auto-refresh every 5 minutes
  useAutoRefresh(5);

  return (
    <div className="min-h-screen p-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Daily Predictions</h1>
        <p className="mt-2 text-muted-foreground">
          Daily picks with verified performance tracking
        </p>
      </div>

      {/* Tabs */}
      <div className="mb-6 flex gap-2">
        <button
          onClick={() => setActiveTab("2odds")}
          className={`rounded-lg px-6 py-2.5 font-semibold transition-all ${
            activeTab === "2odds"
              ? "bg-[#10B981] text-white shadow-md"
              : "bg-card border border-border text-muted-foreground hover:bg-secondary/40"
          }`}
        >
          2.0 Odds
        </button>
        <button
          onClick={() => setActiveTab("double")}
          className={`rounded-lg px-6 py-2.5 font-semibold transition-all ${
            activeTab === "double"
              ? "bg-[#10B981] text-white shadow-md"
              : "bg-card border border-border text-muted-foreground hover:bg-secondary/40"
          }`}
        >
          Double Chance
        </button>
      </div>

      {message && (
        <div className="mb-6 rounded-xl border border-border bg-secondary/40 p-4 text-sm text-muted-foreground">
          {message}
        </div>
      )}

      {/* 2-Odds Content */}
      {activeTab === "2odds" && (
        <>
          {/* Today's Pick */}
          {today ? (
            <TodayCard pick={today} />
          ) : (
            <CountdownToMidnight />
          )}

          {/* Past Picks */}
          <section className="mt-10">
            <h2 className="mb-4 text-xl font-bold text-foreground">Past Picks</h2>
        {history.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-10 text-center">
            <p className="text-muted-foreground">
              The record starts building from the first settled pick
            </p>
          </div>
        ) : (
          <div className="max-h-[600px] overflow-y-auto pr-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {history.map((pick) => {
                const profit = pick.profit != null ? Number(pick.profit) : null;
                
                return (
                  <button
                    key={pick.id}
                    onClick={() => setSelectedPick(pick)}
                    className="group rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-[#10B981]/50 hover:shadow-md cursor-pointer"
                  >
                    {/* Status Badge */}
                    <div className="mb-3">
                      <StatusTag status={pick.status} />
                    </div>

                    {/* Teams */}
                    <h3 className="font-semibold text-foreground text-sm line-clamp-2 group-hover:text-[#10B981] transition-colors">
                      {pick.away_team} <span className="text-muted-foreground">@</span> {pick.home_team}
                    </h3>

                    {/* Date */}
                    <p className="mt-2 text-xs text-muted-foreground">
                      {new Date(pick.pick_date).toLocaleDateString(undefined, { 
                        month: 'short', 
                        day: 'numeric'
                      })}
                    </p>

                    {/* Selection & Odds */}
                    <div className="mt-3 flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-foreground">
                        {pick.selection} {Number(pick.line)}
                      </span>
                      <span className="font-mono font-semibold text-success">
                        {Number(pick.odds).toFixed(2)}
                      </span>
                    </div>

                    {/* Profit */}
                    {profit !== null && (
                      <div className="mt-3 pt-3 border-t border-border">
                        <p className={`font-mono text-sm font-bold text-center ${
                          profit > 0 
                            ? "text-success" 
                            : profit < 0 
                              ? "text-destructive" 
                              : "text-muted-foreground"
                        }`}>
                          {profit > 0 ? '+' : ''}₦{profit.toFixed(2)}
                        </p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Detail Modal */}
      {selectedPick && (
        <PickDetailModal 
          pick={selectedPick} 
          open={!!selectedPick} 
          onClose={() => setSelectedPick(null)} 
        />
      )}
        </>
      )}

      {/* Double Chance Content */}
      {activeTab === "double" && (
        <>
          {handicapBoard ? (
            <div className="space-y-6">
              {/* Today's Accumulator */}
              <div className="rounded-3xl border-2 border-primary bg-card p-6 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <span className="text-sm font-semibold text-[#10B981] uppercase tracking-wide">
                      Accumulator of the Day
                    </span>
                    <h2 className="text-2xl font-bold text-foreground mt-1">
                      Double Chance Combo
                    </h2>
                  </div>
                  <span className={`rounded-full px-4 py-2 text-sm font-bold border ${
                    handicapBoard.accumulator.status === "won" ? "bg-success/15 text-success border-success/30" :
                    handicapBoard.accumulator.status === "lost" ? "bg-destructive/15 text-destructive border-destructive/30" :
                    "bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30"
                  }`}>
                    {handicapBoard.accumulator.status === "pending" ? "LIVE" : handicapBoard.accumulator.status.toUpperCase()}
                  </span>
                </div>

                {/* Accumulator Stats */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                  <div className="bg-secondary/40 rounded-xl p-4">
                    <p className="text-xs text-muted-foreground mb-1">Combined Odds</p>
                    <p className="text-2xl font-bold text-success">{handicapBoard.accumulator.combined_odds.toFixed(2)}</p>
                  </div>
                  <div className="bg-secondary/40 rounded-xl p-4">
                    <p className="text-xs text-muted-foreground mb-1">Stake</p>
                    <p className="text-2xl font-bold text-foreground">₦{handicapBoard.accumulator.stake.toLocaleString()}</p>
                  </div>
                  <div className="bg-secondary/40 rounded-xl p-4">
                    <p className="text-xs text-muted-foreground mb-1">Potential Win</p>
                    <p className="text-2xl font-bold text-green-600">
                      ₦{(handicapBoard.accumulator.stake * handicapBoard.accumulator.combined_odds).toFixed(0)}
                    </p>
                  </div>
                  <div className="bg-secondary/40 rounded-xl p-4">
                    <p className="text-xs text-muted-foreground mb-1">Profit</p>
                    <p className="text-2xl font-bold text-green-600">
                      ₦{((handicapBoard.accumulator.stake * handicapBoard.accumulator.combined_odds) - handicapBoard.accumulator.stake).toFixed(0)}
                    </p>
                  </div>
                </div>

                {/* Individual Picks */}
                <div className="space-y-4">
                  {handicapBoard.picks.map((pick: any, index: number) => (
                    <div key={pick.id} className="bg-secondary/20 rounded-2xl p-5 border border-border">
                      <div className="flex items-start justify-between mb-3">
                        <div>
                          <span className="text-xs font-semibold text-[#10B981] uppercase tracking-wide">
                            Pick {index + 1}
                          </span>
                          <h3 className="text-xl font-bold text-foreground mt-1">
                            {pick.home_team} vs {pick.away_team}
                          </h3>
                          <p className="text-sm text-muted-foreground mt-1">
                            {pick.sport_title}
                          </p>
                        </div>
                        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          pick.status === "won" ? "bg-success/15 text-success" :
                          pick.status === "lost" ? "bg-destructive/15 text-destructive" :
                          "bg-muted text-muted-foreground"
                        }`}>
                          {pick.status === "pending" ? "LIVE" : pick.status.toUpperCase()}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-4 mt-4">
                        <div className="bg-primary/5 rounded-lg p-3">
                          <p className="text-xs text-muted-foreground mb-1">Selection</p>
                          <p className="font-semibold text-foreground">{pick.selection}</p>
                        </div>
                        <div className="bg-primary/5 rounded-lg p-3">
                          <p className="text-xs text-muted-foreground mb-1">Odds</p>
                          <p className="font-semibold text-success">{pick.odds.toFixed(2)}</p>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                        <Clock className="h-3 w-3" />
                        <span>{new Date(pick.commence_time).toLocaleString()}</span>
                      </div>

                      {pick.final_score && (
                        <div className="mt-3 text-sm">
                          <span className="text-muted-foreground">Final Score: </span>
                          <span className="font-semibold text-foreground">{pick.final_score}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {handicapBoard.accumulator.status === "won" && (
                  <div className="mt-6 rounded-xl bg-success/10 border border-success/30 p-4 text-center">
                    <p className="text-success font-bold text-lg">
                      🎉 Accumulator Won! Profit: ₦{handicapBoard.accumulator.profit?.toFixed(0)}
                    </p>
                  </div>
                )}

                {handicapBoard.accumulator.status === "lost" && (
                  <div className="mt-6 rounded-xl bg-destructive/10 border border-destructive/30 p-4 text-center">
                    <p className="text-destructive font-semibold">
                      Accumulator Lost. Better luck next time!
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center">
              <p className="text-muted-foreground">
                No double chance accumulator available today
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
