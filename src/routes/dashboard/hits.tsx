import { createFileRoute } from "@tanstack/react-router";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { getSupportPickHistory } from "@/lib/support-pick.functions";
import { getComboPickHistory } from "@/lib/combo-pick.functions";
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
import { TeamLogo } from "@/components/ui/team-logo";

export const Route = createFileRoute("/dashboard/hits")({
  loader: async () => {
    try {
      const board = await getBoard();
      const supportPickData = await getSupportPickHistory();
      const comboPickData = await getComboPickHistory();
      
      // Safely handle supportPickData - ensure it has the expected structure
      const slates = Array.isArray(supportPickData?.slates) ? supportPickData.slates : [];
      const picks = Array.isArray(supportPickData?.picks) ? supportPickData.picks : [];
      
      // Combine slates with their picks
      const supportPickHistory = slates.map((slate: any) => ({
        ...slate,
        support_picks: picks.filter((p: any) => p.slate_id === slate.id),
      }));

      // Safely handle comboPickData
      const comboPickSlates = Array.isArray(comboPickData?.slates) ? comboPickData.slates : [];
      const comboPicks = Array.isArray(comboPickData?.picks) ? comboPickData.picks : [];
      
      // Combine combo pick slates with their picks
      const comboPickHistory = comboPickSlates.map((slate: any) => ({
        ...slate,
        combo_picks: comboPicks.filter((p: any) => p.slate_id === slate.id),
      }));
      
      return { board, supportPickHistory, comboPickHistory, error: null };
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
        supportPickHistory: [],
        comboPickHistory: [],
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
  const { board, supportPickHistory, comboPickHistory, error } = Route.useLoaderData();
  const { today, history } = board;
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedPick, setSelectedPick] = useState<Pick | null>(null);
  const [selectedSupportPickSlate, setSelectedSupportPickSlate] = useState<any | null>(null);
  const [selectedComboPickSlate, setSelectedComboPickSlate] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<"2odds" | "supportPick" | "comboPick">("2odds");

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
              ? "bg-cyan-600 text-white shadow-md"
              : "bg-cyan-600/10 border border-cyan-600/30 text-cyan-600 hover:bg-cyan-600/20"
          }`}
        >
          <span className="hidden sm:inline">2-Odds Hits</span>
          <span className="sm:hidden">2-Odds</span>
        </button>
        <button
          onClick={() => setActiveTab("supportPick")}
          className={`flex-1 rounded-lg px-3 sm:px-6 py-2.5 text-sm sm:text-base font-semibold transition-all whitespace-nowrap ${
            activeTab === "supportPick"
              ? "bg-green-600 text-white shadow-md"
              : "bg-green-600/10 border border-green-600/30 text-green-600 hover:bg-green-600/20"
          }`}
        >
          <span className="hidden sm:inline">Support Pick Hits</span>
          <span className="sm:hidden">Support Pick</span>
        </button>
        <button
          onClick={() => setActiveTab("comboPick")}
          className={`flex-1 rounded-lg px-3 sm:px-6 py-2.5 text-sm sm:text-base font-semibold transition-all whitespace-nowrap ${
            activeTab === "comboPick"
              ? "bg-purple-600 text-white shadow-md"
              : "bg-purple-600/10 border border-purple-600/30 text-purple-600 hover:bg-purple-600/20"
          }`}
        >
          <span className="hidden sm:inline">Combo Pick Hits</span>
          <span className="sm:hidden">Combo</span>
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
                    ? `${pick.home_team} vs ${pick.away_team} - ${pick.status.toUpperCase()}`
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
                      {pick.home_team} vs {pick.away_team}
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
      <div className="mt-6 flex flex-nowrap items-center justify-center gap-2 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-success bg-success/20 flex-shrink-0">
            <span className="text-sm font-bold text-success">✓</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Win</span>
        </div>
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-destructive bg-destructive/20 flex-shrink-0">
            <span className="text-sm font-bold text-destructive">✗</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Loss</span>
        </div>
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-border bg-muted flex-shrink-0">
            <span className="text-sm font-bold text-muted-foreground">−</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Push</span>
        </div>
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-[#10B981] bg-[#10B981]/20 flex-shrink-0">
            <span className="text-sm font-bold text-[#10B981]">⋯</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Pending</span>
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

      {/* Support Pick Calendar */}
      {activeTab === "supportPick" && (
        <SupportPickCalendar
          supportPickHistory={supportPickHistory}
          currentMonth={currentMonth}
          setCurrentMonth={setCurrentMonth}
          selectedSupportPickSlate={selectedSupportPickSlate}
          setSelectedSupportPickSlate={setSelectedSupportPickSlate}
        />
      )}

      {/* Combo Pick Calendar */}
      {activeTab === "comboPick" && (
        <ComboPickCalendar
          comboPickHistory={comboPickHistory}
          currentMonth={currentMonth}
          setCurrentMonth={setCurrentMonth}
          selectedComboPickSlate={selectedComboPickSlate}
          setSelectedComboPickSlate={setSelectedComboPickSlate}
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
      <DialogContent className="w-[95vw] max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6 [&>button]:hidden">
        {/* Custom Header */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-4">
            <button
              onClick={onClose}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
            >
              Back
            </button>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
              pick.status === "won" ? "bg-success/15 text-success" :
              pick.status === "lost" ? "bg-destructive/15 text-destructive" :
              pick.status === "push" || pick.status === "void" ? "bg-muted text-muted-foreground" :
              "bg-cyan-600/15 text-cyan-600"
            }`}>
              {pick.status.toUpperCase()}
            </span>
          </div>
    
          <div className="text-center">
            <h2 className="text-base sm:text-lg font-bold text-foreground leading-tight">
              {pick.away_team} at {pick.home_team}
            </h2>
            <p className="text-xs text-muted-foreground mt-2">
              {new Date(pick.commence_time).toLocaleString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          </div>
        </div>

        {/* Selection Details - 3 Column Grid */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="bg-secondary/40 rounded-lg p-2 text-center">
            <p className="text-xs text-muted-foreground mb-0.5">Selection</p>
            <p className="text-base font-bold text-foreground">{pick.selection} {Number(pick.line)}</p>
          </div>
          <div className="bg-secondary/40 rounded-lg p-2 text-center">
            <p className="text-xs text-muted-foreground mb-0.5">Odds</p>
            <p className="text-lg font-bold text-cyan-400">{Number(pick.odds).toFixed(2)}</p>
          </div>
          <div className="bg-secondary/40 rounded-lg p-2 text-center">
            <p className="text-xs text-muted-foreground mb-0.5">Stake</p>
            <p className="text-base font-bold text-foreground">₦{Number(pick.stake).toFixed(2)}</p>
          </div>
        </div>

        {/* Sport & Bookmaker */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          <div className="bg-secondary/40 rounded-lg p-2 text-center">
            <p className="text-xs text-muted-foreground mb-0.5">Sport</p>
            <p className="text-xs font-bold text-foreground">{pick.sport_title}</p>
          </div>
          <div className="bg-secondary/40 rounded-lg p-2 text-center">
            <p className="text-xs text-muted-foreground mb-0.5">Bookmaker</p>
            <p className="text-xs font-bold text-foreground truncate">{pick.bookmaker}</p>
          </div>
        </div>

        {/* Final Result (if settled) */}
        {pick.status !== "pending" && finalTotal !== null && (
          <div className="grid grid-cols-2 gap-2 mb-4">
            <div className="bg-secondary/40 rounded-lg p-2 text-center">
              <p className="text-xs text-muted-foreground mb-0.5">Final Total</p>
              <p className="text-lg font-bold text-foreground">{finalTotal}</p>
            </div>
            <div className="bg-secondary/40 rounded-lg p-2 text-center">
              <p className="text-xs text-muted-foreground mb-0.5">Profit/Loss</p>
              <p className={`text-lg font-bold ${
                profit && profit > 0 ? "text-success" : profit && profit < 0 ? "text-destructive" : "text-muted-foreground"
              }`}>
                {profit !== null ? `${profit > 0 ? '+' : ''}₦${profit.toFixed(2)}` : '₦0.00'}
              </p>
            </div>
          </div>
        )}

        {/* Analysis */}
        {pick.reasoning && (
          <div className="bg-secondary/30 rounded-lg p-2.5 text-xs">
            <p className="text-muted-foreground whitespace-pre-wrap">
              {pick.reasoning.replace(/✅/g, '').trim()}
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}


// Support Pick Calendar Component
function SupportPickCalendar({
  supportPickHistory,
  currentMonth,
  setCurrentMonth,
  selectedSupportPickSlate,
  setSelectedSupportPickSlate,
}: {
  supportPickHistory: any[];
  currentMonth: Date;
  setCurrentMonth: (date: Date) => void;
  selectedSupportPickSlate: any;
  setSelectedSupportPickSlate: (slate: any) => void;
}) {
  // Create a map of date -> Support Pick slate
  const slatesByDate = supportPickHistory.reduce((acc, slate) => {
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
                onClick={() => slate && setSelectedSupportPickSlate(slate)}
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
                      Support Pick Slate - {slate.support_picks?.length || 0} Picks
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
      <div className="mt-6 flex flex-nowrap items-center justify-center gap-2 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-success bg-success/20 flex-shrink-0">
            <span className="text-sm font-bold text-success">✓</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Won</span>
        </div>
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-destructive bg-destructive/20 flex-shrink-0">
            <span className="text-sm font-bold text-destructive">✗</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Lost</span>
        </div>
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-[#10B981] bg-[#10B981]/20 flex-shrink-0">
            <span className="text-sm font-bold text-[#10B981]">⋯</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Pending</span>
        </div>
      </div>

      {/* Support Pick Slate Detail Modal */}
      {selectedSupportPickSlate && (
        <Dialog open={!!selectedSupportPickSlate} onOpenChange={() => setSelectedSupportPickSlate(null)}>
          <DialogContent className="w-[95vw] max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6 [&>button]:hidden">
            {/* Custom Header - No automatic close button */}
            <div className="pb-3 flex items-center justify-center gap-3 relative mb-4">
              <button
                onClick={() => setSelectedSupportPickSlate(null)}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors absolute left-0"
              >
                Back
              </button>
              <div className="flex-1 text-center">
                <h2 className="text-lg sm:text-xl font-bold text-foreground">Support Pick Slate</h2>
                <p className="text-xs text-muted-foreground mt-1">
                  {new Date(selectedSupportPickSlate.slate_date).toLocaleDateString('en-US', { 
                    weekday: 'short', 
                    month: 'short', 
                    day: 'numeric' 
                  })}
                </p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap absolute right-0 ${
                selectedSupportPickSlate.status === "won" ? "bg-success/15 text-success" :
                selectedSupportPickSlate.status === "lost" ? "bg-destructive/15 text-destructive" :
                "bg-green-600/15 text-green-600"
              }`}>
                {selectedSupportPickSlate.status.toUpperCase()}
              </span>
            </div>

            {/* Summary Stats - 3 Column Grid */}
            <div className="grid grid-cols-3 gap-2 mb-4">
              <div className="bg-secondary/40 rounded-lg p-2 text-center">
                <p className="text-xs text-muted-foreground mb-0.5">Odds</p>
                <p className="text-lg font-bold text-green-600">{Number(selectedSupportPickSlate.total_odds).toFixed(2)}</p>
              </div>
              <div className="bg-secondary/40 rounded-lg p-2 text-center">
                <p className="text-xs text-muted-foreground mb-0.5">Picks</p>
                <p className="text-lg font-bold text-foreground">{selectedSupportPickSlate.support_picks?.length || 0}</p>
              </div>
              <div className="bg-secondary/40 rounded-lg p-2 text-center">
                <p className="text-xs text-muted-foreground mb-0.5">Profit/Loss</p>
                <p className={`text-lg font-bold ${
                  selectedSupportPickSlate.profit && selectedSupportPickSlate.profit > 0 ? "text-success" :
                  selectedSupportPickSlate.profit && selectedSupportPickSlate.profit < 0 ? "text-destructive" :
                  "text-muted-foreground"
                }`}>
                  {selectedSupportPickSlate.profit ? `${selectedSupportPickSlate.profit > 0 ? '+' : ''}₦${Number(selectedSupportPickSlate.profit).toFixed(0)}` : '₦0'}
                </p>
              </div>
            </div>

            {/* Individual Picks - Compact List */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Selections</p>
              {selectedSupportPickSlate.support_picks?.map((pick: any, index: number) => (
                <div key={pick.id} className="bg-secondary/30 rounded-lg p-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <TeamLogo src={pick.home_team_logo} alt={pick.home_team} size="sm" />
                        <p className="font-semibold text-foreground truncate">
                          {index + 1}. {pick.home_team} vs {pick.away_team}
                        </p>
                        <TeamLogo src={pick.away_team_logo} alt={pick.away_team} size="sm" />
                      </div>
                      <p className="text-muted-foreground text-xs">
                        {pick.market}: {pick.selection} @ {Number(pick.odds).toFixed(2)}
                      </p>
                    </div>
                    <span className={`rounded px-2 py-0.5 text-xs font-semibold whitespace-nowrap flex-shrink-0 ${
                      pick.status === "won" ? "bg-success/15 text-success" :
                      pick.status === "lost" ? "bg-destructive/15 text-destructive" :
                      "bg-muted text-muted-foreground"
                    }`}>
                      {pick.status === "won" ? "✓" : pick.status === "lost" ? "✕" : "..."}
                    </span>
                  </div>
                  <p className="text-muted-foreground text-xs">{Number(pick.confidence)}% • {pick.league}</p>
                  <p className="text-muted-foreground text-xs mt-0.5">
                    {new Date(pick.kickoff).toLocaleString('en-US', { 
                      month: 'short', 
                      day: 'numeric', 
                      hour: 'numeric', 
                      minute: '2-digit',
                      hour12: true 
                    })}
                  </p>
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}


// Combo Pick Calendar Component (Exact copy of Support Pick Calendar but for Combo Picks)
function ComboPickCalendar({
  comboPickHistory,
  currentMonth,
  setCurrentMonth,
  selectedComboPickSlate,
  setSelectedComboPickSlate,
}: {
  comboPickHistory: any[];
  currentMonth: Date;
  setCurrentMonth: (date: Date) => void;
  selectedComboPickSlate: any;
  setSelectedComboPickSlate: (slate: any) => void;
}) {
  // Create a map of date -> combo pick slate
  const slatesByDate = comboPickHistory.reduce((acc, slate) => {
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
                onClick={() => slate && setSelectedComboPickSlate(slate)}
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
                      Combo Pick Slate - {slate.combo_picks?.length || 0} Picks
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
      <div className="mt-6 flex flex-nowrap items-center justify-center gap-2 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-success bg-success/20 flex-shrink-0">
            <span className="text-sm font-bold text-success">✓</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Won</span>
        </div>
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-destructive bg-destructive/20 flex-shrink-0">
            <span className="text-sm font-bold text-destructive">✗</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Lost</span>
        </div>
        <div className="flex items-center gap-1.5 flex-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-purple-600 bg-purple-600/20 flex-shrink-0">
            <span className="text-sm font-bold text-purple-600">⋯</span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">Pending</span>
        </div>
      </div>

      {/* Combo Pick Slate Detail Modal */}
      {selectedComboPickSlate && (
        <Dialog open={!!selectedComboPickSlate} onOpenChange={() => setSelectedComboPickSlate(null)}>
          <DialogContent className="w-[95vw] max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6 [&>button]:hidden">
            {/* Custom Header */}
            <div className="pb-3 flex items-center justify-center gap-3 relative mb-4">
              <button
                onClick={() => setSelectedComboPickSlate(null)}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors absolute left-0"
              >
                Back
              </button>
              <div className="flex-1 text-center">
                <h2 className="text-lg sm:text-xl font-bold text-foreground">Combo Pick Slate</h2>
                <p className="text-xs text-muted-foreground mt-1">
                  {new Date(selectedComboPickSlate.slate_date).toLocaleDateString('en-US', { 
                    weekday: 'short', 
                    month: 'short', 
                    day: 'numeric' 
                  })}
                </p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap absolute right-0 ${
                selectedComboPickSlate.status === "won" ? "bg-success/15 text-success" :
                selectedComboPickSlate.status === "lost" ? "bg-destructive/15 text-destructive" :
                "bg-purple-600/15 text-purple-600"
              }`}>
                {selectedComboPickSlate.status.toUpperCase()}
              </span>
            </div>

            {/* Summary Stats - 3 Column Grid */}
            <div className="grid grid-cols-3 gap-2 mb-4">
              <div className="bg-secondary/40 rounded-lg p-2 text-center">
                <p className="text-xs text-muted-foreground mb-0.5">Odds</p>
                <p className="text-lg font-bold text-purple-600">{Number(selectedComboPickSlate.total_odds).toFixed(2)}</p>
              </div>
              <div className="bg-secondary/40 rounded-lg p-2 text-center">
                <p className="text-xs text-muted-foreground mb-0.5">Picks</p>
                <p className="text-lg font-bold text-foreground">{selectedComboPickSlate.combo_picks?.length || 0}</p>
              </div>
              <div className="bg-secondary/40 rounded-lg p-2 text-center">
                <p className="text-xs text-muted-foreground mb-0.5">Profit/Loss</p>
                <p className={`text-lg font-bold ${
                  selectedComboPickSlate.profit && selectedComboPickSlate.profit > 0 ? "text-success" :
                  selectedComboPickSlate.profit && selectedComboPickSlate.profit < 0 ? "text-destructive" :
                  "text-muted-foreground"
                }`}>
                  {selectedComboPickSlate.profit ? `${selectedComboPickSlate.profit > 0 ? '+' : ''}₦${Number(selectedComboPickSlate.profit).toFixed(0)}` : '₦0'}
                </p>
              </div>
            </div>

            {/* Individual Picks - Compact List */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Selections</p>
              {selectedComboPickSlate.combo_picks?.map((pick: any, index: number) => (
                <div key={pick.id} className="bg-secondary/30 rounded-lg p-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <TeamLogo src={pick.home_team_logo} alt={pick.home_team} size="sm" />
                        <p className="font-semibold text-foreground truncate">
                          {index + 1}. {pick.home_team} vs {pick.away_team}
                        </p>
                        <TeamLogo src={pick.away_team_logo} alt={pick.away_team} size="sm" />
                      </div>
                      <p className="text-muted-foreground text-xs">
                        {pick.market}: {pick.selection} @ {Number(pick.odds).toFixed(2)}
                      </p>
                    </div>
                    <span className={`rounded px-2 py-0.5 text-xs font-semibold whitespace-nowrap flex-shrink-0 ${
                      pick.status === "won" ? "bg-success/15 text-success" :
                      pick.status === "lost" ? "bg-destructive/15 text-destructive" :
                      "bg-muted text-muted-foreground"
                    }`}>
                      {pick.status === "won" ? "✓" : pick.status === "lost" ? "✕" : "..."}
                    </span>
                  </div>
                  <p className="text-muted-foreground text-xs">{Number(pick.confidence)}% • {pick.league}</p>
                  <p className="text-muted-foreground text-xs mt-0.5">
                    {new Date(pick.kickoff).toLocaleString('en-US', { 
                      month: 'short', 
                      day: 'numeric', 
                      hour: 'numeric', 
                      minute: '2-digit',
                      hour12: true 
                    })}
                  </p>
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
