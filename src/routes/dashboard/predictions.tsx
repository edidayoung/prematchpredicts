import { createFileRoute, Link } from "@tanstack/react-router";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { getTodaySupportPick, getSupportPickHistory } from "@/lib/support-pick.functions";
import { getTodayComboPick, getComboPickHistory } from "@/lib/combo-pick.functions";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { useSwipe } from "@/hooks/use-swipe";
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
import { TeamLogo } from "@/components/ui/team-logo";
import { staffFetch } from "@/lib/staff-fetch";

export const Route = createFileRoute("/dashboard/predictions")({
  loader: async () => {
    // Call API endpoints to trigger generation if needed. The Daily Pick is not among them:
    // opening a page must never spend odds credits, so only the 6am job or the admin button makes it.
    await Promise.all([
      staffFetch("/api/support-pick/generate", { method: "GET" }).catch(() => null),
      staffFetch("/api/combo-pick/generate", { method: "GET" }).catch(() => null),
    ]);

    // Now fetch the actual data
    const [board, supportPickData, supportPickHistory, comboPickData, comboPickHistory] = await Promise.all([
      getBoard(),
      getTodaySupportPick(),
      getSupportPickHistory(),
      getTodayComboPick(),
      getComboPickHistory(),
    ]);
    
    return { board, supportPickData, supportPickHistory, comboPickData, comboPickHistory };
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
            {pick.home_team} <span className="text-muted-foreground">vs</span> {pick.away_team}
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

function SupportPickSlateModal() {
  return null; // Removed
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
  const confidence = pick.confidence || 0;
  const confidenceColor = confidence >= 85 ? "text-cyan-500" : confidence >= 75 ? "text-cyan-400" : "text-blue-400";

  return (
    <div className="space-y-3">
      {/* Summary Card */}
      <div className="bg-card rounded-xl border border-cyan-600/30 bg-cyan-600/5 p-4">
        <div className="flex items-start justify-between">
          <div>
            <span className="text-xs font-semibold text-cyan-500 uppercase tracking-wide">
              Daily Pick
            </span>
            <h3 className="text-lg font-bold text-foreground mt-0.5">
              {pick.sport_title}
            </h3>
          </div>
          <Badge className="bg-cyan-600 text-white text-xs flex-shrink-0 mt-0.5">
            {pick.status === "pending" ? "Awaiting" : pick.status.toUpperCase()}
          </Badge>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="bg-secondary/40 rounded-lg p-2 text-center">
            <p className="text-xs text-muted-foreground mb-0.5">Bookmaker</p>
            <p className="text-xs font-bold text-foreground text-ellipsis overflow-hidden">{pick.bookmaker}</p>
          </div>
          <div className="bg-secondary/40 rounded-lg p-2 text-center">
            <p className="text-xs text-muted-foreground mb-0.5">Odds</p>
            <p className="text-lg font-bold text-cyan-400">{Number(pick.odds).toFixed(2)}</p>
          </div>
          <div className="bg-secondary/40 rounded-lg p-2 text-center">
            <p className="text-xs text-muted-foreground mb-0.5">Confidence</p>
            <p className="text-lg font-bold text-foreground">{confidence}%</p>
          </div>
        </div>
      </div>

      {/* Main Pick Card */}
      <div className="relative bg-gradient-to-br from-cyan-600/10 to-blue-600/10 rounded-xl border border-cyan-600/20 overflow-hidden">
        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex-1">
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <Badge className={`${confidenceColor} bg-opacity-10 border-current text-xs`}>
                  {confidence}%
                </Badge>
              </div>
              <h2 className="text-lg font-bold text-foreground">
                {pick.home_team} <span className="text-muted-foreground">vs</span> {pick.away_team}
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                <Calendar className="inline h-3 w-3 mr-0.5" />
                {tipOff(pick.commence_time)}
              </p>
            </div>
          </div>

          {/* Selection */}
          <div className="bg-cyan-600/10 rounded-lg p-3 border border-cyan-600/20 mb-3">
            <p className="text-xs text-muted-foreground mb-1">Selection</p>
            <p className="text-base font-bold text-cyan-400">{pick.selection} {Number(pick.line)}</p>
          </div>

          {/* Full Analysis - No Truncation */}
          {pick.reasoning && (
            <div className="bg-secondary/40 rounded-lg p-3 border border-border text-xs">
              <p className="text-muted-foreground whitespace-pre-wrap">
                {pick.reasoning.replace(/✅/g, '').trim()}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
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

function SupportPickCarousel({ picks }: { picks: any[] }) {
  const [currentIndex, setCurrentIndex] = useState(0);

  const handleDotClick = (index: number) => {
    setCurrentIndex(index);
  };

  const handleSwipeLeft = () => {
    setCurrentIndex((prev) => (prev + 1) % picks.length);
  };

  const handleSwipeRight = () => {
    setCurrentIndex((prev) => (prev - 1 + picks.length) % picks.length);
  };

  const { handleTouchStart, handleTouchEnd } = useSwipe(
    handleSwipeLeft,
    handleSwipeRight,
    50
  );

  if (!picks || picks.length === 0) return null;

  const currentPick = picks[currentIndex];
  const confidence = currentPick.confidence || 0;
  const confidenceColor = confidence >= 85 ? "text-green-600" : confidence >= 75 ? "text-green-500" : "text-yellow-600";

  return (
    <div className="space-y-3">
      {/* Carousel Container */}
      <div 
        className="relative bg-gradient-to-br from-green-600/10 to-secondary/10 rounded-xl border border-green-600/20 overflow-hidden"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Slide Content */}
        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1">
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <Badge variant="outline" className="bg-green-600/10 border-green-600/30 text-green-600 text-xs">
                  Pick {currentIndex + 1} of {picks.length}
                </Badge>
                <Badge variant="secondary" className="text-xs">{currentPick.market}</Badge>
                <Badge className={`${confidenceColor} bg-opacity-10 border-current text-xs`}>
                  {confidence}%
                </Badge>
              </div>
              <div className="flex items-center gap-3 mb-1">
                <TeamLogo src={currentPick.home_team_logo} alt={currentPick.home_team} size="md" />
                <h3 className="text-lg font-bold text-foreground">
                  {currentPick.home_team} <span className="text-muted-foreground">vs</span> {currentPick.away_team}
                </h3>
                <TeamLogo src={currentPick.away_team_logo} alt={currentPick.away_team} size="md" />
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                <Calendar className="inline h-3 w-3 mr-0.5" />
                {format(new Date(currentPick.kickoff), "MMM dd • h:mm a")} • {currentPick.league}
              </p>
            </div>
            <div className="text-right flex-shrink-0">
              <p className="text-xs text-muted-foreground mb-0.5">Odds</p>
              <p className="text-2xl font-bold text-green-600">{Number(currentPick.odds).toFixed(2)}</p>
            </div>
          </div>

          {/* Selection */}
          <div className="bg-green-600/10 rounded-lg p-3 border border-green-600/20 mt-3 mb-3">
            <p className="text-xs text-muted-foreground mb-1">Selection</p>
            <p className="text-base font-bold text-green-600">{currentPick.selection}</p>
          </div>

          {/* Reason */}
          {currentPick.reason && (
            <div className="bg-secondary/40 rounded-lg p-3 border border-border text-xs">
              <p className="text-muted-foreground line-clamp-2">
                {currentPick.reason.replace(/✅/g, '').trim()}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Navigation Controls */}
      <div className="flex gap-2 justify-center items-center">
        {/* Previous Button - Desktop Only */}
        <button
          onClick={() => handleSwipeRight()}
          className="hidden md:flex items-center justify-center w-8 h-8 rounded-full bg-green-600/20 border border-green-600/40 text-green-600 hover:bg-green-600/30 transition-all"
          aria-label="Previous pick"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        {/* Dot Indicators */}
        {picks.map((_, index) => (
          <button
            key={index}
            onClick={() => handleDotClick(index)}
            className={`h-2 rounded-full transition-all ${
              index === currentIndex
                ? "bg-green-600 w-6"
                : "bg-green-600/30 hover:bg-green-600/50 w-2"
            }`}
            aria-label={`Go to pick ${index + 1}`}
          />
        ))}

        {/* Next Button - Desktop Only */}
        <button
          onClick={() => handleSwipeLeft()}
          className="hidden md:flex items-center justify-center w-8 h-8 rounded-full bg-green-600/20 border border-green-600/40 text-green-600 hover:bg-green-600/30 transition-all"
          aria-label="Next pick"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function ComboPickCarousel({ picks }: { picks: any[] }) {
  const [currentIndex, setCurrentIndex] = useState(0);

  const handleDotClick = (index: number) => {
    setCurrentIndex(index);
  };

  const handleSwipeLeft = () => {
    setCurrentIndex((prev) => (prev + 1) % picks.length);
  };

  const handleSwipeRight = () => {
    setCurrentIndex((prev) => (prev - 1 + picks.length) % picks.length);
  };

  const { handleTouchStart, handleTouchEnd } = useSwipe(
    handleSwipeLeft,
    handleSwipeRight,
    50
  );

  if (!picks || picks.length === 0) return null;

  const currentPick = picks[currentIndex];
  const confidence = currentPick.confidence || 0;
  const confidenceColor = confidence >= 85 ? "text-purple-600" : confidence >= 75 ? "text-purple-500" : "text-purple-400";

  return (
    <div className="space-y-3">
      {/* Carousel Container */}
      <div 
        className="relative bg-gradient-to-br from-purple-600/10 to-secondary/10 rounded-xl border border-purple-600/20 overflow-hidden"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Slide Content */}
        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1">
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <Badge variant="outline" className="bg-purple-600/10 border-purple-600/30 text-purple-600 text-xs">
                  Pick {currentIndex + 1} of {picks.length}
                </Badge>
                <Badge variant="secondary" className="bg-purple-600/10 text-purple-600 border-purple-600/30 text-xs">{currentPick.market}</Badge>
                <Badge className={`${confidenceColor} bg-opacity-10 border-current text-xs`}>
                  {confidence}%
                </Badge>
              </div>
              <div className="flex items-center gap-3 mb-1">
                <TeamLogo src={currentPick.home_team_logo} alt={currentPick.home_team} size="md" />
                <h3 className="text-lg font-bold text-foreground">
                  {currentPick.home_team} <span className="text-muted-foreground">vs</span> {currentPick.away_team}
                </h3>
                <TeamLogo src={currentPick.away_team_logo} alt={currentPick.away_team} size="md" />
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                <Calendar className="inline h-3 w-3 mr-0.5" />
                {format(new Date(currentPick.kickoff), "MMM dd • h:mm a")} • {currentPick.league}
              </p>
            </div>
            <div className="text-right flex-shrink-0">
              <p className="text-xs text-muted-foreground mb-0.5">Odds</p>
              <p className="text-2xl font-bold text-purple-600">{Number(currentPick.odds).toFixed(2)}</p>
            </div>
          </div>

          {/* Selection */}
          <div className="bg-purple-600/10 rounded-lg p-3 border border-purple-600/20 mt-3 mb-3">
            <p className="text-xs text-muted-foreground mb-1">Selection</p>
            <p className="text-base font-bold text-purple-600">{currentPick.selection}</p>
          </div>

          {/* Reason */}
          {currentPick.reason && (
            <div className="bg-secondary/40 rounded-lg p-3 border border-border text-xs">
              <p className="text-muted-foreground line-clamp-2">
                {currentPick.reason.replace(/✅/g, '').trim()}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Navigation Controls */}
      <div className="flex gap-2 justify-center items-center">
        {/* Previous Button - Desktop Only */}
        <button
          onClick={() => handleSwipeRight()}
          className="hidden md:flex items-center justify-center w-8 h-8 rounded-full bg-purple-600/20 border border-purple-600/40 text-purple-600 hover:bg-purple-600/30 transition-all"
          aria-label="Previous pick"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        {/* Dot Indicators */}
        {picks.map((_, index) => (
          <button
            key={index}
            onClick={() => handleDotClick(index)}
            className={`h-2 rounded-full transition-all ${
              index === currentIndex
                ? "bg-purple-600 w-6"
                : "bg-purple-600/30 hover:bg-purple-600/50 w-2"
            }`}
            aria-label={`Go to pick ${index + 1}`}
          />
        ))}

        {/* Next Button - Desktop Only */}
        <button
          onClick={() => handleSwipeLeft()}
          className="hidden md:flex items-center justify-center w-8 h-8 rounded-full bg-purple-600/20 border border-purple-600/40 text-purple-600 hover:bg-purple-600/30 transition-all"
          aria-label="Next pick"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function PredictionsPage() {
  const { board, supportPickData, supportPickHistory, comboPickData, comboPickHistory } = Route.useLoaderData();
  const { today, history, message } = board;
  const [selectedPick, setSelectedPick] = useState<Pick | null>(null);
  const [activeTab, setActiveTab] = useState<"2odds" | "supportPick" | "comboPick">("2odds");
  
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
              ? "bg-cyan-600 text-white shadow-md"
              : "bg-cyan-600/10 border border-cyan-600/30 text-cyan-600 hover:bg-cyan-600/20"
          }`}
        >
          <span className="hidden sm:inline">Today's Pick</span>
          <span className="sm:hidden">Today</span>
        </button>
        <button
          onClick={() => setActiveTab("supportPick")}
          className={`flex-1 rounded-lg px-3 sm:px-6 py-2.5 text-sm sm:text-base font-semibold transition-all whitespace-nowrap ${
            activeTab === "supportPick"
              ? "bg-green-600 text-white shadow-md"
              : "bg-green-600/10 border border-green-600/30 text-green-600 hover:bg-green-600/20"
          }`}
        >
          Support Pick
        </button>
        <button
          onClick={() => setActiveTab("comboPick")}
          className={`flex-1 rounded-lg px-3 sm:px-6 py-2.5 text-sm sm:text-base font-semibold transition-all whitespace-nowrap ${
            activeTab === "comboPick"
              ? "bg-purple-600 text-white shadow-md"
              : "bg-purple-600/10 border border-purple-600/30 text-purple-600 hover:bg-purple-600/20"
          }`}
        >
          Combo Pick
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
            <h2 className="mb-4 text-xl font-bold text-foreground">Recent Performance</h2>
            <div className="bg-card rounded-lg border border-border p-4">
              <div className="grid grid-cols-7 gap-1">
                {(() => {
                  const today = new Date();
                  const days = [];
                  for (let i = 13; i >= 0; i--) {
                    const date = new Date(today);
                    date.setDate(date.getDate() - i);
                    const dateStr = date.toISOString().split('T')[0];
                    const pick = history.find((p: any) => p.pick_date.startsWith(dateStr));
                    days.push({ date, pick });
                  }
                  return days.map(({ date, pick }) => (
                    <Link
                      key={date.toISOString()}
                      to={pick ? "/dashboard/hits" : undefined}
                      className={`aspect-square flex items-center justify-center font-semibold text-xs transition-all ${
                        pick?.status === 'won'
                          ? 'bg-emerald-600/60 text-white hover:bg-emerald-600/70'
                          : pick?.status === 'lost'
                            ? 'bg-rose-600/60 text-white hover:bg-rose-600/70'
                            : pick?.status === 'void'
                              ? 'bg-amber-600/60 text-white hover:bg-amber-600/70'
                              : 'bg-slate-700/40 text-slate-300 hover:bg-slate-700/50'
                      }`}
                      title={pick ? `${pick.status}` : ''}
                    >
                      <div className="flex flex-col items-center justify-center h-full">
                        <span className="text-sm">{date.getDate()}</span>
                        {pick && (
                          <span className="text-lg font-bold leading-none">
                            {pick.status === 'won' ? '✓' : pick.status === 'lost' ? '✕' : pick.status === 'void' ? '–' : '...'}
                          </span>
                        )}
                      </div>
                    </Link>
                  ));
                })()}
              </div>
              <div className="mt-4 flex gap-6 text-xs justify-center flex-wrap">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-emerald-600/60"></div>
                  <span>Won</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-rose-600/60"></div>
                  <span>Lost</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-amber-600/60"></div>
                  <span>Void</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-slate-700/40"></div>
                  <span>Pending</span>
                </div>
              </div>
            </div>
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

      {/* Support Pick Content */}
      {activeTab === "supportPick" && (
        <>
          {supportPickData.status === "ok" && supportPickData.slate && supportPickData.slate.status === "pending" && supportPickData.picks.length > 0 ? (
            <div className="space-y-6">
              {/* Summary Card */}
              <Card className="border-2 border-green-600/30 bg-green-600/5">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="text-xs font-semibold text-green-600 uppercase tracking-wide">
                        Support Pick
                      </span>
                      <CardTitle className="text-lg mt-0.5">
                        Single Selection
                      </CardTitle>
                    </div>
                    <Badge className="bg-green-600 text-white text-xs flex-shrink-0 mt-0.5">Active</Badge>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  {/* Support Pick Stats */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-secondary/40 rounded-lg p-2 text-center">
                      <p className="text-xs text-muted-foreground mb-0.5">Picks</p>
                      <p className="text-lg font-bold text-foreground">{supportPickData.picks.length}</p>
                    </div>
                    <div className="bg-secondary/40 rounded-lg p-2 text-center">
                      <p className="text-xs text-muted-foreground mb-0.5">Odds</p>
                      <p className="text-lg font-bold text-green-600">{Number(supportPickData.slate.total_odds).toFixed(2)}</p>
                    </div>
                    <div className="bg-secondary/40 rounded-lg p-2 text-center">
                      <p className="text-xs text-muted-foreground mb-0.5">Confidence</p>
                      <p className="text-lg font-bold text-foreground">
                        {Math.round(supportPickData.picks.reduce((sum: number, p: any) => sum + (p.confidence || 0), 0) / supportPickData.picks.length)}%
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Picks Carousel */}
              <SupportPickCarousel picks={supportPickData.picks} />
            </div>
          ) : (
            <CountdownToMidnight />
          )}

          {/* Past 14 Days Hits Display */}
          <div className="mt-10">
            <h2 className="text-xl font-bold mb-4">Recent Performance</h2>
            <div className="bg-card rounded-lg border border-border p-4">
              <div className="grid grid-cols-7 gap-1">
                {(() => {
                  const today = new Date();
                  const days = [];
                  for (let i = 13; i >= 0; i--) {
                    const date = new Date(today);
                    date.setDate(date.getDate() - i);
                    const dateStr = date.toISOString().split('T')[0];
                    const pick = supportPickHistory.slates.find((s: any) => s.slate_date.startsWith(dateStr));
                    days.push({ date, pick });
                  }
                  return days.map(({ date, pick }) => (
                    <Link
                      key={date.toISOString()}
                      to={pick ? "/dashboard/hits" : undefined}
                      className={`aspect-square flex items-center justify-center font-semibold text-xs transition-all ${
                        pick?.status === 'won'
                          ? 'bg-emerald-600/60 text-white hover:bg-emerald-600/70'
                          : pick?.status === 'lost'
                            ? 'bg-rose-600/60 text-white hover:bg-rose-600/70'
                            : 'bg-slate-700/40 text-slate-300 hover:bg-slate-700/50'
                      }`}
                      title={pick ? `${pick.status}` : ''}
                    >
                      <div className="flex flex-col items-center justify-center h-full">
                        <span className="text-sm">{date.getDate()}</span>
                        {pick && (
                          <span className="text-lg font-bold leading-none">
                            {pick.status === 'won' ? '✓' : pick.status === 'lost' ? '✕' : '...'}
                          </span>
                        )}
                      </div>
                    </Link>
                  ));
                })()}
              </div>
              <div className="mt-4 flex gap-6 text-xs justify-center flex-wrap">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-emerald-600/60"></div>
                  <span>Won</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-rose-600/60"></div>
                  <span>Lost</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-slate-700/40"></div>
                  <span>Pending</span>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Combo Pick Content */}
      {activeTab === "comboPick" && (
        <>
          {comboPickData.status === "ok" && comboPickData.slate && comboPickData.slate.status === "pending" && comboPickData.picks.length > 0 ? (
            <div className="space-y-6">
              {/* Summary Card */}
              <Card className="border-2 border-purple-600/30 bg-purple-600/5">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="text-xs font-semibold text-purple-600 uppercase tracking-wide">
                        Combo Picks
                      </span>
                      <CardTitle className="text-lg mt-0.5">
                        {comboPickData.picks.length}-Selections
                      </CardTitle>
                    </div>
                    <Badge className="bg-purple-600 text-white text-xs flex-shrink-0 mt-0.5">Active</Badge>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  {/* Support Pick Stats */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-secondary/40 rounded-lg p-2 text-center">
                      <p className="text-xs text-muted-foreground mb-0.5">Picks</p>
                      <p className="text-lg font-bold text-foreground">{comboPickData.picks.length}</p>
                    </div>
                    <div className="bg-secondary/40 rounded-lg p-2 text-center">
                      <p className="text-xs text-muted-foreground mb-0.5">Odds</p>
                      <p className="text-lg font-bold text-purple-600">{Number(comboPickData.slate.total_odds).toFixed(2)}</p>
                    </div>
                    <div className="bg-secondary/40 rounded-lg p-2 text-center">
                      <p className="text-xs text-muted-foreground mb-0.5">Confidence</p>
                      <p className="text-lg font-bold text-foreground">
                        {Math.round(comboPickData.picks.reduce((sum: number, p: any) => sum + (p.confidence || 0), 0) / comboPickData.picks.length)}%
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Picks Carousel */}
              <ComboPickCarousel picks={comboPickData.picks} />
            </div>
          ) : (
            <CountdownToMidnight />
          )}

          {/* Past Combo Pick Accumulators - ALWAYS SHOW */}
          {/* Past 14 Days Hits Display */}
          <div className="mt-10">
            <h2 className="text-xl font-bold mb-4">Recent Performance</h2>
            <div className="bg-card rounded-lg border border-border p-4">
              <div className="grid grid-cols-7 gap-1">
                {(() => {
                  const today = new Date();
                  const days = [];
                  for (let i = 13; i >= 0; i--) {
                    const date = new Date(today);
                    date.setDate(date.getDate() - i);
                    const dateStr = date.toISOString().split('T')[0];
                    const slate = comboPickHistory.slates.find((s: any) => s.slate_date.startsWith(dateStr));
                    days.push({ date, slate });
                  }
                  return days.map(({ date, slate }) => (
                    <Link
                      key={date.toISOString()}
                      to={slate ? "/dashboard/hits" : undefined}
                      className={`aspect-square flex items-center justify-center font-semibold text-xs transition-all ${
                        slate?.status === 'won'
                          ? 'bg-emerald-600/60 text-white hover:bg-emerald-600/70'
                          : slate?.status === 'lost'
                            ? 'bg-rose-600/60 text-white hover:bg-rose-600/70'
                            : 'bg-slate-700/40 text-slate-300 hover:bg-slate-700/50'
                      }`}
                      title={slate ? `${slate.status}` : ''}
                    >
                      <div className="flex flex-col items-center justify-center h-full">
                        <span className="text-sm">{date.getDate()}</span>
                        {slate && (
                          <span className="text-lg font-bold leading-none">
                            {slate.status === 'won' ? '✓' : slate.status === 'lost' ? '✕' : '...'}
                          </span>
                        )}
                      </div>
                    </Link>
                  ));
                })()}
              </div>
              <div className="mt-4 flex gap-6 text-xs justify-center flex-wrap">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-emerald-600/60"></div>
                  <span>Won</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-rose-600/60"></div>
                  <span>Lost</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-slate-700/40"></div>
                  <span>Pending</span>
                </div>
              </div>
            </div>
          </div>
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
    </div>
  );
}
