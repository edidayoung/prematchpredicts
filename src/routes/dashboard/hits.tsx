import { createFileRoute } from "@tanstack/react-router";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { getAccHistory } from "@/lib/acc.functions";
import { getTenOddsHistory } from "@/lib/ten-odds.functions";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageLoader } from "@/components/ui/page-loader";

export const Route = createFileRoute("/dashboard/hits")({
  loader: async () => {
    try {
      const board = await getBoard();
      const accData = await getAccHistory();
      const tenOddsData = await getTenOddsHistory();
      
      // Safely handle accData - ensure it has the expected structure
      const slates = Array.isArray(accData?.slates) ? accData.slates : [];
      const picks = Array.isArray(accData?.picks) ? accData.picks : [];
      
      // Combine slates with their picks
      const accHistory = slates.map((slate: any) => ({
        ...slate,
        acc_picks: picks.filter((p: any) => p.slate_id === slate.id),
      }));

      // Safely handle tenOddsData
      const tenOddsSlates = Array.isArray(tenOddsData?.slates) ? tenOddsData.slates : [];
      const tenOddsPicks = Array.isArray(tenOddsData?.picks) ? tenOddsData.picks : [];
      
      // Combine expert pick slates with their picks
      const tenOddsHistory = tenOddsSlates.map((slate: any) => ({
        ...slate,
        ten_odds_picks: tenOddsPicks.filter((p: any) => p.slate_id === slate.id),
      }));
      
      return { board, accHistory, tenOddsHistory, error: null };
    } catch (error) {
      console.error("[HITS_LOADER] Error loading data:", error);
      const errorMessage = error instanceof Error ? error.message : "Unknown error occurred";
      
      // Return safe defaults on error with error details
      return {
        board: {
          today: null,
          history: [],
          stats: {
            settled: 0,
            wins: 0,
            losses: 0,
            pushes: 0,
            winRate: 0,
            profit: 0,
            staked: 0,
            roi: 0,
            bankroll: 1000,
            streak: 0,
          },
          message: null,
        },
        accHistory: [],
        tenOddsHistory: [],
        error: `Failed to load hits data: ${errorMessage}. Please check your internet connection or try again later.`,
      };
    }
  },
  component: HitsPage,
  pendingComponent: () => (
    <div className="min-h-screen p-8">
      {/* Show header immediately */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Hits Calendar</h1>
        <p className="mt-2 text-muted-foreground">
          Visual history of all your predictions
        </p>
      </div>
      {/* Loader for content */}
      <PageLoader fullScreen={false} />
    </div>
  ),
});

function HitsPage() {
  const { board, accHistory, tenOddsHistory, error } = Route.useLoaderData();
  const { today, history } = board;
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedPick, setSelectedPick] = useState<Pick | null>(null);
  const [selectedAccSlate, setSelectedAccSlate] = useState<any | null>(null);
  const [selectedTenOddsSlate, setSelectedTenOddsSlate] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<"2odds" | "acc" | "10odds">("2odds");

  useAutoRefresh(5);

  // Show error alert if data failed to load
  if (error) {
    return (
      <div className="min-h-screen p-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-foreground">Hits Calendar</h1>
          <p className="mt-2 text-muted-foreground">
            Visual history of all your predictions
          </p>
        </div>

        {/* Error Alert */}
        <div className="rounded-xl border-2 border-destructive bg-destructive/10 p-6">
          <h2 className="text-xl font-bold text-destructive mb-2">Failed to Load Data</h2>
          <p className="text-muted-foreground">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-destructive px-4 py-2 font-semibold text-white transition-colors hover:bg-destructive/90"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // Combine today and history for calendar display
  const allPicks = today ? [today, ...history] : history;

  // Create a map of date -> pick for quick lookups
  const picksByDate = allPicks.reduce((acc, pick) => {
    acc[pick.pick_date] = pick;
    return acc;
  }, {} as Record<string, Pick>);

  // Get calendar data for current month
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startingDayOfWeek = firstDay.getDay(); // 0 = Sunday

  // Generate calendar days
  const calendarDays: (number | null)[] = [];
  
  // Add empty slots for days before month starts
  for (let i = 0; i < startingDayOfWeek; i++) {
    calendarDays.push(null);
  }
  
  // Add actual days
  for (let day = 1; day <= daysInMonth; day++) {
    calendarDays.push(day);
  }

  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const goToPreviousMonth = () => {
    setCurrentMonth(new Date(year, month - 1, 1));
  };

  const goToNextMonth = () => {
    setCurrentMonth(new Date(year, month + 1, 1));
  };

  const goToToday = () => {
    setCurrentMonth(new Date());
  };

  const formatDateKey = (year: number, month: number, day: number) => {
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "won":
        return "✓";
      case "lost":
        return "✗";
      case "push":
      case "void":
        return "−";
      case "pending":
        return "⋯";
      default:
        return "";
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "won":
        return "bg-success/20 border-success text-success";
      case "lost":
        return "bg-destructive/20 border-destructive text-destructive";
      case "push":
      case "void":
        return "bg-muted border-border text-muted-foreground";
      case "pending":
        return "bg-[#10B981]/20 border-[#10B981] text-[#10B981]";
      default:
        return "bg-secondary/40 border-border text-muted-foreground";
    }
  };

  return (
    <div className="min-h-screen p-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Hits Calendar</h1>
        <p className="mt-2 text-muted-foreground">
          Visual history of all your predictions
        </p>
      </div>

      {/* Show board message if it exists (database/network errors) */}
      {board.message && (
        <div className="mb-6 rounded-xl border-2 border-orange-500 bg-orange-500/10 p-4">
          <p className="text-sm font-medium text-orange-600 dark:text-orange-400">
            {board.message}
          </p>
        </div>
      )}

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
          <span className="hidden sm:inline">2-Odds Hits</span>
          <span className="sm:hidden">2-Odds</span>
        </button>
        <button
          onClick={() => setActiveTab("acc")}
          className={`flex-1 rounded-lg px-3 sm:px-6 py-2.5 text-sm sm:text-base font-semibold transition-all whitespace-nowrap ${
            activeTab === "acc"
              ? "bg-green-600 text-white shadow-md"
              : "bg-green-600/10 border border-green-600/30 text-green-600 hover:bg-green-600/20"
          }`}
        >
          <span className="hidden sm:inline">ACC Hits</span>
          <span className="sm:hidden">ACC</span>
        </button>
        <button
          onClick={() => setActiveTab("10odds")}
          className={`flex-1 rounded-lg px-3 sm:px-6 py-2.5 text-sm sm:text-base font-semibold transition-all whitespace-nowrap ${
            activeTab === "10odds"
              ? "bg-purple-600 text-white shadow-md"
              : "bg-purple-600/10 border border-purple-600/30 text-purple-600 hover:bg-purple-600/20"
          }`}
        >
          <span className="hidden sm:inline">Expert Pick Hits</span>
          <span className="sm:hidden">Expert</span>
        </button>
      </div>

      {/* 2-Odds Calendar */}
      {activeTab === "2odds" && (
        <>
          {/* Calendar Navigation */}
      <div className="mb-6 flex items-center justify-between gap-2">
        <button
          onClick={goToPreviousMonth}
          className="shrink-0 rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-foreground whitespace-nowrap">
            {monthNames[month]} {year}
          </h2>
          <button
            onClick={goToToday}
            className="shrink-0 rounded-lg border border-border bg-card px-3 py-1 text-sm font-medium transition-colors hover:bg-secondary/40"
          >
            Today
          </button>
        </div>

        <button
          onClick={goToNextMonth}
          className="shrink-0 rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Calendar Grid */}
      <div className="rounded-2xl border border-border bg-card p-6">
        {/* Day Names Header */}
        <div className="mb-4 grid grid-cols-7 gap-2">
          {dayNames.map((day) => (
            <div
              key={day}
              className="text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Calendar Days */}
        <div className="grid grid-cols-7 gap-2">
          {calendarDays.map((day, index) => {
            if (day === null) {
              return <div key={`empty-${index}`} className="aspect-square" />;
            }

            const dateKey = formatDateKey(year, month, day);
            const pick = picksByDate[dateKey];
            const isToday =
              day === new Date().getDate() &&
              month === new Date().getMonth() &&
              year === new Date().getFullYear();

            return (
              <div
                key={day}
                onClick={() => pick && setSelectedPick(pick)}
                className={`group relative aspect-square rounded-lg border transition-all ${
                  pick
                    ? `${getStatusColor(pick.status)} border-2 cursor-pointer hover:scale-105 hover:shadow-lg`
                    : "border-dashed border-border bg-secondary/10"
                } ${isToday ? "ring-2 ring-[#10B981] ring-offset-2" : ""}`}
                title={
                  pick
                    ? `${pick.away_team} @ ${pick.home_team} - ${pick.status.toUpperCase()}`
                    : ""
                }
              >
                {/* Day Number */}
                <div className="absolute left-1 top-1 text-xs font-semibold text-foreground">
                  {day}
                </div>

                {/* Status Icon */}
                {pick && (
                  <div className="flex h-full items-center justify-center">
                    <span className={`text-2xl font-bold ${
                      pick.status === "won" ? "text-success" :
                      pick.status === "lost" ? "text-destructive" :
                      pick.status === "push" || pick.status === "void" ? "text-muted-foreground" :
                      "text-[#10B981]"
                    }`}>
                      {getStatusIcon(pick.status)}
                    </span>
                  </div>
                )}

                {/* Hover Tooltip */}
                {pick && (
                  <div className="absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 rounded-lg border border-border bg-card p-3 shadow-lg group-hover:block w-64">
                    <p className="text-xs font-semibold text-foreground">
                      {pick.away_team} @ {pick.home_team}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {pick.selection} {Number(pick.line)} @ {Number(pick.odds).toFixed(2)}
                    </p>
                    {pick.profit != null && (
                      <p
                        className={`mt-1 text-xs font-semibold ${
                          Number(pick.profit) > 0
                            ? "text-success"
                            : Number(pick.profit) < 0
                              ? "text-destructive"
                              : "text-muted-foreground"
                        }`}
                      >
                        {Number(pick.profit) > 0 ? "+" : ""}₦{Number(pick.profit).toFixed(2)}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-4 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-success bg-success/20">
            <span className="text-lg font-bold text-success">✓</span>
          </div>
          <span className="text-sm font-medium text-foreground">Win</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-destructive bg-destructive/20">
            <span className="text-lg font-bold text-destructive">✗</span>
          </div>
          <span className="text-sm font-medium text-foreground">Loss</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-border bg-muted">
            <span className="text-lg font-bold text-muted-foreground">−</span>
          </div>
          <span className="text-sm font-medium text-foreground">Push</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-[#10B981] bg-[#10B981]/20">
            <span className="text-lg font-bold text-[#10B981]">⋯</span>
          </div>
          <span className="text-sm font-medium text-foreground">Pending</span>
        </div>
      </div>

      {/* Pick Detail Modal */}
      {selectedPick && (
        <PickDetailModal 
          pick={selectedPick} 
          open={!!selectedPick} 
          onClose={() => setSelectedPick(null)} 
        />
      )}
        </>
      )}

      {/* ACC Calendar */}
      {activeTab === "acc" && (
        <AccCalendar
          accHistory={accHistory}
          currentMonth={currentMonth}
          setCurrentMonth={setCurrentMonth}
          selectedAccSlate={selectedAccSlate}
          setSelectedAccSlate={setSelectedAccSlate}
        />
      )}

      {/* Expert Pick Calendar */}
      {activeTab === "10odds" && (
        <TenOddsCalendar
          tenOddsHistory={tenOddsHistory}
          currentMonth={currentMonth}
          setCurrentMonth={setCurrentMonth}
          selectedTenOddsSlate={selectedTenOddsSlate}
          setSelectedTenOddsSlate={setSelectedTenOddsSlate}
        />
      )}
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
            <span className={`rounded-full px-4 py-1.5 text-sm font-bold border ${
              pick.status === "won" ? "bg-success/15 text-success border-success/30" :
              pick.status === "lost" ? "bg-destructive/15 text-destructive border-destructive/30" :
              pick.status === "push" || pick.status === "void" ? "bg-muted text-muted-foreground border-border" :
              "bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30"
            }`}>
              {pick.status.toUpperCase()}
            </span>
            <span className="text-xs uppercase tracking-wider text-muted-foreground">
              {pick.sport_title}
            </span>
            <span className="text-sm text-muted-foreground">
              {new Date(pick.commence_time).toLocaleString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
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

          {/* Final Score & Result */}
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
                    profit && profit > 0 ? "text-success" : profit && profit < 0 ? "text-destructive" : "text-muted-foreground"
                  }`}>
                    {profit !== null ? `${profit > 0 ? '+' : ''}₦${profit.toFixed(2)}` : '₦0.00'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Analysis */}
          <div className="rounded-xl border border-border bg-secondary/20 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Analysis</p>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
              {pick.reasoning}
            </p>
          </div>

          {/* Bookmaker */}
          <div className="rounded-xl border border-border bg-secondary/20 p-4">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Bookmaker</p>
            <p className="mt-1 text-lg font-semibold text-foreground">{pick.bookmaker}</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}


// ACC Calendar Component
function AccCalendar({
  accHistory,
  currentMonth,
  setCurrentMonth,
  selectedAccSlate,
  setSelectedAccSlate,
}: {
  accHistory: any[];
  currentMonth: Date;
  setCurrentMonth: (date: Date) => void;
  selectedAccSlate: any;
  setSelectedAccSlate: (slate: any) => void;
}) {
  // Create a map of date -> acc slate
  const slatesByDate = accHistory.reduce((acc, slate) => {
    acc[slate.slate_date] = slate;
    return acc;
  }, {} as Record<string, any>);

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startingDayOfWeek = firstDay.getDay();

  const calendarDays: (number | null)[] = [];
  for (let i = 0; i < startingDayOfWeek; i++) {
    calendarDays.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    calendarDays.push(day);
  }

  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const goToPreviousMonth = () => {
    setCurrentMonth(new Date(year, month - 1, 1));
  };

  const goToNextMonth = () => {
    setCurrentMonth(new Date(year, month + 1, 1));
  };

  const goToToday = () => {
    setCurrentMonth(new Date());
  };

  const formatDateKey = (year: number, month: number, day: number) => {
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "won":
        return "✓";
      case "lost":
        return "✗";
      case "pending":
        return "⋯";
      default:
        return "";
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "won":
        return "bg-success/20 border-success text-success";
      case "lost":
        return "bg-destructive/20 border-destructive text-destructive";
      case "pending":
        return "bg-[#10B981]/20 border-[#10B981] text-[#10B981]";
      default:
        return "bg-secondary/40 border-border text-muted-foreground";
    }
  };

  return (
    <>
      {/* Calendar Navigation */}
      <div className="mb-6 flex items-center justify-between gap-2">
        <button
          onClick={goToPreviousMonth}
          className="shrink-0 rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-foreground whitespace-nowrap">
            {monthNames[month]} {year}
          </h2>
          <button
            onClick={goToToday}
            className="shrink-0 rounded-lg border border-border bg-card px-3 py-1 text-sm font-medium transition-colors hover:bg-secondary/40"
          >
            Today
          </button>
        </div>

        <button
          onClick={goToNextMonth}
          className="shrink-0 rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Calendar Grid */}
      <div className="rounded-2xl border border-border bg-card p-6">
        {/* Day Names Header */}
        <div className="mb-4 grid grid-cols-7 gap-2">
          {dayNames.map((day) => (
            <div
              key={day}
              className="text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Calendar Days */}
        <div className="grid grid-cols-7 gap-2">
          {calendarDays.map((day, index) => {
            if (day === null) {
              return <div key={`empty-${index}`} className="aspect-square" />;
            }

            const dateKey = formatDateKey(year, month, day);
            const slate = slatesByDate[dateKey];
            const isToday =
              day === new Date().getDate() &&
              month === new Date().getMonth() &&
              year === new Date().getFullYear();

            return (
              <div
                key={day}
                onClick={() => slate && setSelectedAccSlate(slate)}
                className={`group relative aspect-square rounded-lg border-2 transition-all ${
                  slate
                    ? `${getStatusColor(slate.status)} cursor-pointer hover:scale-105 hover:shadow-lg`
                    : "border-dashed border-border bg-secondary/10"
                } ${isToday ? "ring-2 ring-[#10B981] ring-offset-2" : ""}`}
              >
                {/* Day Number */}
                <div className="absolute left-2 top-2 text-xs font-semibold text-foreground opacity-60">
                  {day}
                </div>

                {/* Status Icon */}
                {slate && (
                  <div className="flex h-full items-center justify-center">
                    <span className={`text-3xl font-bold ${
                      slate.status === "won"
                        ? "text-success"
                        : slate.status === "lost"
                          ? "text-destructive"
                          : "text-[#10B981]"
                    }`}>
                      {getStatusIcon(slate.status)}
                    </span>
                  </div>
                )}

                {/* Hover Tooltip */}
                {slate && (
                  <div className="absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 rounded-lg border border-border bg-card p-3 shadow-lg group-hover:block w-64">
                    <p className="text-xs font-semibold text-foreground">
                      ACC Slate - {slate.acc_picks?.length || 0} Picks
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Total Odds: {Number(slate.total_odds).toFixed(2)}
                    </p>
                    {slate.profit != null && (
                      <p
                        className={`mt-1 text-xs font-semibold ${
                          Number(slate.profit) > 0
                            ? "text-success"
                            : Number(slate.profit) < 0
                              ? "text-destructive"
                              : "text-muted-foreground"
                        }`}
                      >
                        {Number(slate.profit) > 0 ? "+" : ""}₦{Number(slate.profit).toFixed(0)}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-4 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-success bg-success/20">
            <span className="text-lg font-bold text-success">✓</span>
          </div>
          <span className="text-sm font-medium text-foreground">Won</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-destructive bg-destructive/20">
            <span className="text-lg font-bold text-destructive">✗</span>
          </div>
          <span className="text-sm font-medium text-foreground">Lost</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-[#10B981] bg-[#10B981]/20">
            <span className="text-lg font-bold text-[#10B981]">⋯</span>
          </div>
          <span className="text-sm font-medium text-foreground">Pending</span>
        </div>
      </div>

      {/* ACC Slate Detail Modal */}
      {selectedAccSlate && (
        <Dialog open={!!selectedAccSlate} onOpenChange={() => setSelectedAccSlate(null)}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-2xl">
                ACC Slate - {new Date(selectedAccSlate.slate_date).toLocaleDateString()}
              </DialogTitle>
            </DialogHeader>
            
            <div className="space-y-6">
              {/* Status */}
              <div className="flex items-center gap-3">
                <span className={`rounded-full px-4 py-1.5 text-sm font-bold border ${
                  selectedAccSlate.status === "won" ? "bg-success/15 text-success border-success/30" :
                  selectedAccSlate.status === "lost" ? "bg-destructive/15 text-destructive border-destructive/30" :
                  "bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30"
                }`}>
                  {selectedAccSlate.status.toUpperCase()}
                </span>
              </div>

              {/* Slate Details */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-secondary/40 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Total Odds</p>
                  <p className="mt-1 font-mono text-xl font-bold text-success">{Number(selectedAccSlate.total_odds).toFixed(2)}</p>
                </div>
                <div className="rounded-xl border border-border bg-secondary/40 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Total Picks</p>
                  <p className="mt-1 font-mono text-xl font-bold text-foreground">{selectedAccSlate.acc_picks?.length || 0}</p>
                </div>
                <div className="rounded-xl border border-border bg-secondary/40 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Profit/Loss</p>
                  <p className={`mt-1 font-mono text-xl font-bold ${
                    selectedAccSlate.profit && selectedAccSlate.profit > 0 ? "text-success" :
                    selectedAccSlate.profit && selectedAccSlate.profit < 0 ? "text-destructive" :
                    "text-muted-foreground"
                  }`}>
                    {selectedAccSlate.profit ? `${selectedAccSlate.profit > 0 ? '+' : ''}₦${Number(selectedAccSlate.profit).toFixed(0)}` : '₦0'}
                  </p>
                </div>
              </div>

              {/* Individual Picks */}
              <div className="space-y-3">
                <h3 className="font-semibold text-foreground">Individual Picks</h3>
                {selectedAccSlate.acc_picks?.map((pick: any, index: number) => (
                  <div key={pick.id} className="rounded-xl border border-border bg-secondary/20 p-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1">
                        <p className="font-semibold text-foreground">
                          Pick {index + 1}: {pick.home_team} vs {pick.away_team}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {pick.league}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {new Date(pick.kickoff).toLocaleString('en-US', { 
                            month: 'short', 
                            day: 'numeric', 
                            hour: 'numeric', 
                            minute: '2-digit',
                            hour12: true 
                          })}
                        </p>
                        <p className="mt-1 text-sm font-medium text-foreground">
                          {pick.market}: {pick.selection} @ {Number(pick.odds).toFixed(2)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Confidence: {pick.confidence}%
                        </p>
                        {pick.reason && (
                          <p className="mt-2 text-xs text-muted-foreground">
                            {pick.reason}
                          </p>
                        )}
                      </div>
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                        pick.status === "won" ? "bg-success/15 text-success" :
                        pick.status === "lost" ? "bg-destructive/15 text-destructive" :
                        "bg-muted text-muted-foreground"
                      }`}>
                        {pick.status.toUpperCase()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}


// Expert Pick Calendar Component (Exact copy of ACC Calendar but for Expert Picks)
function TenOddsCalendar({
  tenOddsHistory,
  currentMonth,
  setCurrentMonth,
  selectedTenOddsSlate,
  setSelectedTenOddsSlate,
}: {
  tenOddsHistory: any[];
  currentMonth: Date;
  setCurrentMonth: (date: Date) => void;
  selectedTenOddsSlate: any;
  setSelectedTenOddsSlate: (slate: any) => void;
}) {
  // Create a map of date -> expert pick slate
  const slatesByDate = tenOddsHistory.reduce((acc, slate) => {
    acc[slate.slate_date] = slate;
    return acc;
  }, {} as Record<string, any>);

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startingDayOfWeek = firstDay.getDay();

  const calendarDays: (number | null)[] = [];
  for (let i = 0; i < startingDayOfWeek; i++) {
    calendarDays.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    calendarDays.push(day);
  }

  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const goToPreviousMonth = () => {
    setCurrentMonth(new Date(year, month - 1, 1));
  };

  const goToNextMonth = () => {
    setCurrentMonth(new Date(year, month + 1, 1));
  };

  const goToToday = () => {
    setCurrentMonth(new Date());
  };

  const formatDateKey = (year: number, month: number, day: number) => {
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "won":
        return "✓";
      case "lost":
        return "✗";
      case "pending":
        return "⋯";
      default:
        return "";
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "won":
        return "bg-success/20 border-success text-success";
      case "lost":
        return "bg-destructive/20 border-destructive text-destructive";
      case "pending":
        return "bg-purple-600/20 border-purple-600 text-purple-600";
      default:
        return "bg-secondary/40 border-border text-muted-foreground";
    }
  };

  return (
    <>
      {/* Calendar Navigation */}
      <div className="mb-6 flex items-center justify-between gap-2">
        <button
          onClick={goToPreviousMonth}
          className="shrink-0 rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-foreground whitespace-nowrap">
            {monthNames[month]} {year}
          </h2>
          <button
            onClick={goToToday}
            className="shrink-0 rounded-lg border border-border bg-card px-3 py-1 text-sm font-medium transition-colors hover:bg-secondary/40"
          >
            Today
          </button>
        </div>

        <button
          onClick={goToNextMonth}
          className="shrink-0 rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Calendar Grid */}
      <div className="rounded-2xl border border-border bg-card p-6">
        {/* Day Names Header */}
        <div className="mb-4 grid grid-cols-7 gap-2">
          {dayNames.map((day) => (
            <div
              key={day}
              className="text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Calendar Days */}
        <div className="grid grid-cols-7 gap-2">
          {calendarDays.map((day, index) => {
            if (day === null) {
              return <div key={`empty-${index}`} className="aspect-square" />;
            }

            const dateKey = formatDateKey(year, month, day);
            const slate = slatesByDate[dateKey];
            const isToday =
              day === new Date().getDate() &&
              month === new Date().getMonth() &&
              year === new Date().getFullYear();

            return (
              <div
                key={day}
                onClick={() => slate && setSelectedTenOddsSlate(slate)}
                className={`group relative aspect-square rounded-lg border-2 transition-all ${
                  slate
                    ? `${getStatusColor(slate.status)} cursor-pointer hover:scale-105 hover:shadow-lg`
                    : "border-dashed border-border bg-secondary/10"
                } ${isToday ? "ring-2 ring-purple-600 ring-offset-2" : ""}`}
              >
                {/* Day Number */}
                <div className="absolute left-2 top-2 text-xs font-semibold text-foreground opacity-60">
                  {day}
                </div>

                {/* Status Icon */}
                {slate && (
                  <div className="flex h-full items-center justify-center">
                    <span className={`text-3xl font-bold ${
                      slate.status === "won"
                        ? "text-success"
                        : slate.status === "lost"
                          ? "text-destructive"
                          : "text-purple-600"
                    }`}>
                      {getStatusIcon(slate.status)}
                    </span>
                  </div>
                )}

                {/* Hover Tooltip */}
                {slate && (
                  <div className="absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 rounded-lg border border-border bg-card p-3 shadow-lg group-hover:block w-64">
                    <p className="text-xs font-semibold text-foreground">
                      Expert Pick Slate - {slate.ten_odds_picks?.length || 0} Picks
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Total Odds: {Number(slate.total_odds).toFixed(2)}
                    </p>
                    {slate.profit != null && (
                      <p
                        className={`mt-1 text-xs font-semibold ${
                          Number(slate.profit) > 0
                            ? "text-success"
                            : Number(slate.profit) < 0
                              ? "text-destructive"
                              : "text-muted-foreground"
                        }`}
                      >
                        {Number(slate.profit) > 0 ? "+" : ""}₦{Number(slate.profit).toFixed(0)}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-4 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-success bg-success/20">
            <span className="text-lg font-bold text-success">✓</span>
          </div>
          <span className="text-sm font-medium text-foreground">Won</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-destructive bg-destructive/20">
            <span className="text-lg font-bold text-destructive">✗</span>
          </div>
          <span className="text-sm font-medium text-foreground">Lost</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-purple-600 bg-purple-600/20">
            <span className="text-lg font-bold text-purple-600">⋯</span>
          </div>
          <span className="text-sm font-medium text-foreground">Pending</span>
        </div>
      </div>

      {/* Expert Pick Slate Detail Modal */}
      {selectedTenOddsSlate && (
        <Dialog open={!!selectedTenOddsSlate} onOpenChange={() => setSelectedTenOddsSlate(null)}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-2xl">
                Expert Pick Slate - {new Date(selectedTenOddsSlate.slate_date).toLocaleDateString()}
              </DialogTitle>
            </DialogHeader>
            
            <div className="space-y-6">
              {/* Status */}
              <div className="flex items-center gap-3">
                <span className={`rounded-full px-4 py-1.5 text-sm font-bold border ${
                  selectedTenOddsSlate.status === "won" ? "bg-success/15 text-success border-success/30" :
                  selectedTenOddsSlate.status === "lost" ? "bg-destructive/15 text-destructive border-destructive/30" :
                  "bg-purple-600/15 text-purple-600 border-purple-600/30"
                }`}>
                  {selectedTenOddsSlate.status.toUpperCase()}
                </span>
              </div>

              {/* Slate Details */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-secondary/40 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Total Odds</p>
                  <p className="mt-1 font-mono text-xl font-bold text-purple-600">{Number(selectedTenOddsSlate.total_odds).toFixed(2)}</p>
                </div>
                <div className="rounded-xl border border-border bg-secondary/40 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Total Picks</p>
                  <p className="mt-1 font-mono text-xl font-bold text-foreground">{selectedTenOddsSlate.ten_odds_picks?.length || 0}</p>
                </div>
                <div className="rounded-xl border border-border bg-secondary/40 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Profit/Loss</p>
                  <p className={`mt-1 font-mono text-xl font-bold ${
                    selectedTenOddsSlate.profit && selectedTenOddsSlate.profit > 0 ? "text-success" :
                    selectedTenOddsSlate.profit && selectedTenOddsSlate.profit < 0 ? "text-destructive" :
                    "text-muted-foreground"
                  }`}>
                    {selectedTenOddsSlate.profit ? `${selectedTenOddsSlate.profit > 0 ? '+' : ''}₦${Number(selectedTenOddsSlate.profit).toFixed(0)}` : '₦0'}
                  </p>
                </div>
              </div>

              {/* Individual Picks */}
              <div className="space-y-3">
                <h3 className="font-semibold text-foreground">Individual Picks</h3>
                {selectedTenOddsSlate.ten_odds_picks?.map((pick: any, index: number) => (
                  <div key={pick.id} className="rounded-xl border border-border bg-secondary/20 p-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1">
                        <p className="font-semibold text-foreground">
                          Pick {index + 1}: {pick.home_team} vs {pick.away_team}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {pick.league}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {new Date(pick.kickoff).toLocaleString('en-US', { 
                            month: 'short', 
                            day: 'numeric', 
                            hour: 'numeric', 
                            minute: '2-digit',
                            hour12: true 
                          })}
                        </p>
                        <p className="mt-1 text-sm font-medium text-foreground">
                          {pick.market}: {pick.selection} @ {Number(pick.odds).toFixed(2)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Confidence: {pick.confidence}%
                        </p>
                        {pick.reason && (
                          <p className="mt-2 text-xs text-muted-foreground">
                            {pick.reason}
                          </p>
                        )}
                      </div>
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                        pick.status === "won" ? "bg-success/15 text-success" :
                        pick.status === "lost" ? "bg-destructive/15 text-destructive" :
                        "bg-muted text-muted-foreground"
                      }`}>
                        {pick.status.toUpperCase()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
