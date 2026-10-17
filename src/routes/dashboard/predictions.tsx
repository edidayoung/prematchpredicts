import { createFileRoute } from "@tanstack/react-router";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { getTodayAcc, getAccHistory } from "@/lib/acc.functions";
import { getTodayTenOdds, getTenOddsHistory } from "@/lib/ten-odds.functions";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Clock, Calendar } from "lucide-react";
import { PageLoader } from "@/components/ui/page-loader";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { format } from "date-fns";

export const Route = createFileRoute("/dashboard/predictions")({
  loader: async () => {
    // Call API endpoints to trigger generation if needed
    const [pickGenResponse, accGenResponse, tenOddsGenResponse] = await Promise.all([
      fetch("/api/picks/generate", { method: "GET" }).catch(() => null),
      fetch("/api/acc/generate", { method: "GET" }).catch(() => null),
      fetch("/api/ten-odds/generate", { method: "GET" }).catch(() => null),
    ]);

    // Now fetch the actual data
    const [board, accData, accHistory, tenOddsData, tenOddsHistory] = await Promise.all([
      getBoard(),
      getTodayAcc(),
      getAccHistory(),
      getTodayTenOdds(),
      getTenOddsHistory(),
    ]);
    
    return { board, accData, accHistory, tenOddsData, tenOddsHistory };
  },
  component: PredictionsPage,
  pendingComponent: () => (
    <div className="min-h-screen p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Daily Predictions</h1>
        <p className="mt-2 text-muted-foreground">
          Daily picks with verified performance tracking
        </p>
      </div>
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
        : status === "push" || status === "void"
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

function AccSlateModal({ slate, picks, open, onClose }: { slate: any; picks: any[]; open: boolean; onClose: () => void }) {
  const avgConfidence = picks.length > 0 
    ? Math.round(picks.reduce((sum, p) => sum + (p.confidence || 0), 0) / picks.length)
    : 0;
  
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl">
            Accumulator - {format(new Date(slate.slate_date), "MMM dd, yyyy")}
          </DialogTitle>
        </DialogHeader>
        
        <div className="space-y-6">
          {/* Status and Stats */}
          <div className="flex flex-wrap items-center gap-3">
            <Badge 
              variant={slate.status === "won" ? "default" : slate.status === "lost" ? "destructive" : "secondary"}
              className="text-sm px-3 py-1"
            >
              {slate.status === "won" ? "Won ✓" : slate.status === "lost" ? "Lost ✗" : "Pending"}
            </Badge>
          </div>

          {/* Accumulator Stats */}
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-border bg-secondary/40 p-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Total Picks</p>
              <p className="mt-1 font-mono text-xl font-bold text-foreground">{picks.length}</p>
            </div>
            <div className="rounded-xl border border-border bg-secondary/40 p-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Combined Odds</p>
              <p className="mt-1 font-mono text-xl font-bold text-success">{Number(slate.total_odds).toFixed(2)}</p>
            </div>
            <div className="rounded-xl border border-border bg-secondary/40 p-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Confidence</p>
              <p className="mt-1 font-mono text-xl font-bold text-foreground">{avgConfidence}%</p>
            </div>
            {slate.profit !== undefined && slate.status !== "pending" && (
              <div className="rounded-xl border border-border bg-secondary/40 p-4">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Profit/Loss</p>
                <p className={`mt-1 font-mono text-xl font-bold ${
                  slate.profit > 0 
                    ? "text-success" 
                    : slate.profit < 0 
                      ? "text-destructive" 
                      : "text-muted-foreground"
                }`}>
                  {slate.profit > 0 ? '+' : ''}₦{Number(slate.profit).toFixed(2)}
                </p>
              </div>
            )}
          </div>

          {/* Individual Picks */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Individual Picks</h3>
            {picks.map((pick, index) => {
              const confidence = pick.confidence || 0;
              const confidenceColor = confidence >= 85 ? "text-green-600" : confidence >= 75 ? "text-green-500" : "text-yellow-600";
              
              return (
                <Card key={pick.id}>
                  <CardHeader>
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2 flex-wrap">
                          <Badge variant="outline">Pick {index + 1}</Badge>
                          <Badge variant="secondary">{pick.market}</Badge>
                          <Badge className={`${confidenceColor} bg-opacity-10 border-current`}>
                            {confidence}%
                          </Badge>
                          {pick.status && (
                            <Badge 
                              variant={pick.status === "won" ? "default" : pick.status === "lost" ? "destructive" : "secondary"}
                            >
                              {pick.status === "won" ? "Won" : pick.status === "lost" ? "Lost" : "Pending"}
                            </Badge>
                          )}
                        </div>
                        <CardTitle className="text-lg">
                          {pick.home_team} vs {pick.away_team}
                        </CardTitle>
                        <CardDescription className="text-sm mt-1">
                          <Calendar className="inline h-3 w-3 mr-1" />
                          {format(new Date(pick.kickoff), "MMM dd • h:mm a")} • {pick.league}
                        </CardDescription>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-muted-foreground">Odds</p>
                        <p className="text-2xl font-bold text-green-600">{Number(pick.odds).toFixed(2)}</p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="bg-primary/5 rounded-lg p-4">
                      <p className="text-sm text-muted-foreground mb-1">Selection</p>
                      <p className="text-lg font-bold">{pick.selection}</p>
                    </div>
                    {pick.reason && (
                      <div className="bg-secondary/20 rounded-lg p-4 mt-4">
                        <p className="text-sm text-muted-foreground">
                          {pick.reason.replace(/✅/g, '').trim()}
                        </p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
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
  const { board, accData, accHistory, tenOddsData, tenOddsHistory } = Route.useLoaderData();
  const { today, history, message } = board;
  const [selectedPick, setSelectedPick] = useState<Pick | null>(null);
  const [selectedAccSlate, setSelectedAccSlate] = useState<any | null>(null);
  const [selectedTenOddsSlate, setSelectedTenOddsSlate] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<"2odds" | "acc" | "10odds">("2odds");
  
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
          className={`flex-1 rounded-lg px-3 sm:px-6 py-2.5 text-sm sm:text-base font-semibold transition-all whitespace-nowrap ${
            activeTab === "2odds"
              ? "bg-[#10B981] text-white shadow-md"
              : "bg-card border border-border text-muted-foreground hover:bg-secondary/40"
          }`}
        >
          <span className="hidden sm:inline">Today's Pick</span>
          <span className="sm:hidden">Today</span>
        </button>
        <button
          onClick={() => setActiveTab("acc")}
          className={`flex-1 rounded-lg px-3 sm:px-6 py-2.5 text-sm sm:text-base font-semibold transition-all whitespace-nowrap ${
            activeTab === "acc"
              ? "bg-green-600 text-white shadow-md"
              : "bg-green-600/10 border border-green-600/30 text-green-600 hover:bg-green-600/20"
          }`}
        >
          ACC
        </button>
        <button
          onClick={() => setActiveTab("10odds")}
          className={`flex-1 rounded-lg px-3 sm:px-6 py-2.5 text-sm sm:text-base font-semibold transition-all whitespace-nowrap ${
            activeTab === "10odds"
              ? "bg-purple-600 text-white shadow-md"
              : "bg-purple-600/10 border border-purple-600/30 text-purple-600 hover:bg-purple-600/20"
          }`}
        >
          Expert Pick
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

      {/* ACC Content */}
      {activeTab === "acc" && (
        <>
          {accData.status === "ok" && accData.slate && accData.slate.status === "pending" && accData.picks.length > 0 ? (
            <div className="space-y-6">
              {/* Today's Accumulator */}
              <Card className="border-2 border-primary shadow-xl">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-sm font-semibold text-[#10B981] uppercase tracking-wide">
                        Today's Accumulator
                      </span>
                      <CardTitle className="text-2xl mt-1">
                        {accData.picks.length}-Pick Combo
                      </CardTitle>
                    </div>
                    <Badge className="bg-green-600 text-white">Active</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-6">
                  {/* Accumulator Stats */}
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    <div className="bg-secondary/40 rounded-xl p-4">
                      <p className="text-xs text-muted-foreground mb-1">Total Picks</p>
                      <p className="text-2xl font-bold text-foreground">{accData.picks.length}</p>
                    </div>
                    <div className="bg-secondary/40 rounded-xl p-4">
                      <p className="text-xs text-muted-foreground mb-1">Combined Odds</p>
                      <p className="text-2xl font-bold text-green-600">{Number(accData.slate.total_odds).toFixed(2)}</p>
                    </div>
                    <div className="bg-secondary/40 rounded-xl p-4">
                      <p className="text-xs text-muted-foreground mb-1">Avg Confidence</p>
                      <p className="text-2xl font-bold text-foreground">
                        {Math.round(accData.picks.reduce((sum: number, p: any) => sum + (p.confidence || 0), 0) / accData.picks.length)}%
                      </p>
                    </div>
                  </div>

                  {/* Individual Picks */}
                  <div className="space-y-4">
                    {accData.picks.map((pick: any, index: number) => {
                      const confidence = pick.confidence || 0;
                      const confidenceColor = confidence >= 85 ? "text-green-600" : confidence >= 75 ? "text-green-500" : "text-yellow-600";
                      
                      return (
                        <Card key={pick.id}>
                          <CardHeader>
                            <div className="flex items-start justify-between">
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-2 flex-wrap">
                                  <Badge variant="outline">Pick {index + 1}</Badge>
                                  <Badge variant="secondary">{pick.market}</Badge>
                                  <Badge className={`${confidenceColor} bg-opacity-10 border-current`}>
                                    {confidence}%
                                  </Badge>
                                </div>
                                <CardTitle className="text-lg">
                                  {pick.home_team} vs {pick.away_team}
                                </CardTitle>
                                <CardDescription className="text-sm mt-1">
                                  <Calendar className="inline h-3 w-3 mr-1" />
                                  {format(new Date(pick.kickoff), "MMM dd • h:mm a")} • {pick.league}
                                </CardDescription>
                              </div>
                              <div className="text-right">
                                <p className="text-xs text-muted-foreground">Odds</p>
                                <p className="text-2xl font-bold text-green-600">{Number(pick.odds).toFixed(2)}</p>
                              </div>
                            </div>
                          </CardHeader>
                          <CardContent>
                            <div className="bg-primary/5 rounded-lg p-4">
                              <p className="text-sm text-muted-foreground mb-1">Selection</p>
                              <p className="text-lg font-bold">{pick.selection}</p>
                            </div>
                            {pick.reason && (
                              <div className="bg-secondary/20 rounded-lg p-4 mt-4">
                                <p className="text-sm text-muted-foreground">
                                  {pick.reason.replace(/✅/g, '').trim()}
                                </p>
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

            </div>
          ) : (
            <CountdownToMidnight />
          )}

          {/* Past Accumulators - ALWAYS SHOW */}
          {accHistory.slates.length > 0 && (
            <div className="mt-10">
              <h2 className="text-xl font-bold mb-4">Past Accumulators</h2>
              <div className="max-h-[600px] overflow-y-auto pr-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {accHistory.slates.slice(0, 20).map((slate: any) => {
                    const slatePicks = accHistory.picks.filter((p: any) => p.slate_id === slate.id);
                    const avgConfidence = slatePicks.length > 0 
                      ? Math.round(slatePicks.reduce((sum: number, p: any) => sum + (p.confidence || 0), 0) / slatePicks.length)
                      : 0;
                    
                    return (
                      <button
                        key={slate.id}
                        onClick={() => setSelectedAccSlate({ slate, picks: slatePicks })}
                        className="group rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-[#10B981]/50 hover:shadow-md cursor-pointer"
                      >
                        {/* Date */}
                        <p className="text-xs text-muted-foreground mb-3">
                          {format(new Date(slate.slate_date), "MMM dd, yyyy")}
                        </p>

                        {/* Picks Count & Odds */}
                        <div className="space-y-2 mb-3">
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Picks</span>
                            <span className="font-semibold text-foreground">{slatePicks.length}</span>
                          </div>
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Odds</span>
                            <span className="font-mono font-semibold text-success">
                              {Number(slate.total_odds).toFixed(2)}
                            </span>
                          </div>
                          {avgConfidence > 0 && (
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-muted-foreground">Confidence</span>
                              <span className="font-semibold text-foreground">{avgConfidence}%</span>
                            </div>
                          )}
                        </div>

                        {/* Status Badge */}
                        <div className="pt-3 border-t border-border">
                          <Badge 
                            variant={slate.status === "won" ? "default" : slate.status === "lost" ? "destructive" : "secondary"}
                            className="w-full justify-center"
                          >
                            {slate.status === "won" ? "Won ✓" : slate.status === "lost" ? "Lost ✗" : "Pending"}
                          </Badge>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Expert Pick Content */}
      {activeTab === "10odds" && (
        <>
          {tenOddsData.status === "ok" && tenOddsData.slate && tenOddsData.slate.status === "pending" && tenOddsData.picks.length > 0 ? (
            <div className="space-y-6">
              {/* Today's Expert Pick Accumulator */}
              <Card className="border-2 border-primary shadow-xl">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-sm font-semibold text-[#10B981] uppercase tracking-wide">
                        Today's Expert Pick Combo
                      </span>
                      <CardTitle className="text-2xl mt-1">
                        {tenOddsData.picks.length}-Pick Accumulator
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">
                        {Number(tenOddsData.slate.total_odds) >= 10 
                          ? "🎯 Target Reached!" 
                          : `${Number(tenOddsData.slate.total_odds).toFixed(2)} Total Odds (Best Available)`}
                      </p>
                    </div>
                    <Badge className="bg-purple-600 text-white">Active</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-6">
                  {/* Accumulator Stats */}
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    <div className="bg-secondary/40 rounded-xl p-4">
                      <p className="text-xs text-muted-foreground mb-1">Total Picks</p>
                      <p className="text-2xl font-bold text-foreground">{tenOddsData.picks.length}</p>
                    </div>
                    <div className="bg-secondary/40 rounded-xl p-4">
                      <p className="text-xs text-muted-foreground mb-1">Combined Odds</p>
                      <p className="text-2xl font-bold text-purple-600">{Number(tenOddsData.slate.total_odds).toFixed(2)}</p>
                    </div>
                    <div className="bg-secondary/40 rounded-xl p-4">
                      <p className="text-xs text-muted-foreground mb-1">Avg Confidence</p>
                      <p className="text-2xl font-bold text-foreground">
                        {Math.round(tenOddsData.picks.reduce((sum: number, p: any) => sum + (p.confidence || 0), 0) / tenOddsData.picks.length)}%
                      </p>
                    </div>
                  </div>

                  {/* Individual Picks */}
                  <div className="space-y-4">
                    {tenOddsData.picks.map((pick: any, index: number) => {
                      const confidence = pick.confidence || 0;
                      const confidenceColor = confidence >= 85 ? "text-purple-600" : confidence >= 75 ? "text-purple-500" : "text-purple-400";
                      
                      return (
                        <Card key={pick.id} className="border-purple-600/20">
                          <CardHeader>
                            <div className="flex items-start justify-between">
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-2 flex-wrap">
                                  <Badge variant="outline" className="border-purple-600/30 text-purple-600">Pick {index + 1}</Badge>
                                  <Badge className="bg-purple-600/10 text-purple-600 border-purple-600/30">{pick.market}</Badge>
                                  <Badge className={`${confidenceColor} bg-opacity-10 border-current`}>
                                    {confidence}%
                                  </Badge>
                                </div>
                                <CardTitle className="text-lg">
                                  {pick.home_team} vs {pick.away_team}
                                </CardTitle>
                                <CardDescription className="text-sm mt-1">
                                  <Calendar className="inline h-3 w-3 mr-1" />
                                  {format(new Date(pick.kickoff), "MMM dd • h:mm a")} • {pick.league}
                                </CardDescription>
                              </div>
                              <div className="text-right">
                                <p className="text-xs text-muted-foreground">Odds</p>
                                <p className="text-2xl font-bold text-purple-600">{Number(pick.odds).toFixed(2)}</p>
                              </div>
                            </div>
                          </CardHeader>
                          <CardContent>
                            <div className="bg-purple-600/5 rounded-lg p-4 border border-purple-600/10">
                              <p className="text-sm text-muted-foreground mb-1">Selection</p>
                              <p className="text-lg font-bold text-purple-600">{pick.selection}</p>
                            </div>
                            {pick.reason && (
                              <div className="bg-purple-600/5 rounded-lg p-4 mt-4 border border-purple-600/10">
                                <p className="text-sm text-muted-foreground">
                                  {pick.reason.replace(/✅/g, '').trim()}
                                </p>
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

            </div>
          ) : (
            <CountdownToMidnight />
          )}

          {/* Past Expert Pick Accumulators - ALWAYS SHOW */}
          {tenOddsHistory.slates.length > 0 && (
            <div className="mt-10">
              <h2 className="text-xl font-bold mb-4">Past Expert Pick Combos</h2>
              <div className="max-h-[600px] overflow-y-auto pr-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {tenOddsHistory.slates.slice(0, 20).map((slate: any) => {
                    const slatePicks = tenOddsHistory.picks.filter((p: any) => p.slate_id === slate.id);
                    const avgConfidence = slatePicks.length > 0 
                      ? Math.round(slatePicks.reduce((sum: number, p: any) => sum + (p.confidence || 0), 0) / slatePicks.length)
                      : 0;
                    
                    return (
                      <button
                        key={slate.id}
                        onClick={() => setSelectedTenOddsSlate({ slate, picks: slatePicks })}
                        className="group rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-purple-500/50 hover:shadow-md cursor-pointer"
                      >
                        {/* Date */}
                        <p className="text-xs text-muted-foreground mb-3">
                          {format(new Date(slate.slate_date), "MMM dd, yyyy")}
                        </p>

                        {/* Picks Count & Odds */}
                        <div className="space-y-2 mb-3">
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Picks</span>
                            <span className="font-semibold text-foreground">{slatePicks.length}</span>
                          </div>
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Odds</span>
                            <span className="font-mono font-semibold text-purple-600">
                              {Number(slate.total_odds).toFixed(2)}
                            </span>
                          </div>
                          {avgConfidence > 0 && (
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-muted-foreground">Confidence</span>
                              <span className="font-semibold text-foreground">{avgConfidence}%</span>
                            </div>
                          )}
                        </div>

                        {/* Status Badge */}
                        <div className="pt-3 border-t border-border">
                          <Badge 
                            variant={slate.status === "won" ? "default" : slate.status === "lost" ? "destructive" : "secondary"}
                            className="w-full justify-center"
                          >
                            {slate.status === "won" ? "Won ✓" : slate.status === "lost" ? "Lost ✗" : "Pending"}
                          </Badge>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Modals */}
      {selectedPick && (
        <PickDetailModal 
          pick={selectedPick} 
          open={!!selectedPick} 
          onClose={() => setSelectedPick(null)} 
        />
      )}
      
      {selectedAccSlate && (
        <AccSlateModal 
          slate={selectedAccSlate.slate}
          picks={selectedAccSlate.picks}
          open={!!selectedAccSlate} 
          onClose={() => setSelectedAccSlate(null)} 
        />
      )}

      {selectedTenOddsSlate && (
        <AccSlateModal 
          slate={selectedTenOddsSlate.slate}
          picks={selectedTenOddsSlate.picks}
          open={!!selectedTenOddsSlate} 
          onClose={() => setSelectedTenOddsSlate(null)} 
        />
      )}
    </div>
  );
}
