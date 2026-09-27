import { createFileRoute } from "@tanstack/react-router";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { getHandicapHistory } from "@/lib/handicaps.functions";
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
    const board = await getBoard();
    // const handicapHistory = await getHandicapHistory(); // DISABLED - Not needed
    return { board, handicapHistory: [] };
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
  const { board, handicapHistory } = Route.useLoaderData();
  const { today, history } = board;
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedPick, setSelectedPick] = useState<Pick | null>(null);
  const [selectedAccumulator, setSelectedAccumulator] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<"2odds" | "double">("2odds");

  useAutoRefresh(5);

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
          2-Odds Hits
        </button>
        <button
          onClick={() => setActiveTab("double")}
          className={`rounded-lg px-6 py-2.5 font-semibold transition-all ${
            activeTab === "double"
              ? "bg-[#10B981] text-white shadow-md"
              : "bg-card border border-border text-muted-foreground hover:bg-secondary/40"
          }`}
        >
          Double Chance Hits
        </button>
      </div>

      {/* 2-Odds Calendar */}
      {activeTab === "2odds" && (
        <>
          {/* Calendar Navigation */}
      <div className="mb-6 flex items-center justify-between">
        <button
          onClick={goToPreviousMonth}
          className="rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-3">
          <h2 className="text-2xl font-bold text-foreground">
            {monthNames[month]} {year}
          </h2>
          <button
            onClick={goToToday}
            className="rounded-lg border border-border bg-card px-3 py-1 text-sm font-medium transition-colors hover:bg-secondary/40"
          >
            Today
          </button>
        </div>

        <button
          onClick={goToNextMonth}
          className="rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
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
                      pick.status === "push" ? "text-muted-foreground" :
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

      {/* Double Chance Calendar */}
      {activeTab === "double" && (
        <DoubleChanceCalendar
          handicapHistory={handicapHistory}
          currentMonth={currentMonth}
          setCurrentMonth={setCurrentMonth}
          selectedAccumulator={selectedAccumulator}
          setSelectedAccumulator={setSelectedAccumulator}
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
              pick.status === "push" ? "bg-muted text-muted-foreground border-border" :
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


// Double Chance Calendar Component
function DoubleChanceCalendar({
  handicapHistory,
  currentMonth,
  setCurrentMonth,
  selectedAccumulator,
  setSelectedAccumulator,
}: {
  handicapHistory: any[];
  currentMonth: Date;
  setCurrentMonth: (date: Date) => void;
  selectedAccumulator: any;
  setSelectedAccumulator: (acc: any) => void;
}) {
  // Create a map of date -> accumulator
  const accumulatorsByDate = handicapHistory.reduce((acc, accumulator) => {
    acc[accumulator.pick_date] = accumulator;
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
      <div className="mb-6 flex items-center justify-between">
        <button
          onClick={goToPreviousMonth}
          className="rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-4">
          <h2 className="text-xl font-bold text-foreground">
            {monthNames[month]} {year}
          </h2>
          <button
            onClick={goToToday}
            className="rounded-lg border border-border bg-card px-3 py-1 text-sm font-medium transition-colors hover:bg-secondary/40"
          >
            Today
          </button>
        </div>

        <button
          onClick={goToNextMonth}
          className="rounded-lg border border-border bg-card p-2 transition-colors hover:bg-secondary/40"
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
            const accumulator = accumulatorsByDate[dateKey];
            const isToday =
              day === new Date().getDate() &&
              month === new Date().getMonth() &&
              year === new Date().getFullYear();

            return (
              <div
                key={day}
                onClick={() => accumulator && setSelectedAccumulator(accumulator)}
                className={`group relative aspect-square cursor-pointer rounded-lg border-2 transition-all hover:scale-105 hover:shadow-lg ${
                  accumulator
                    ? getStatusColor(accumulator.status)
                    : "border-dashed border-border bg-secondary/10"
                } ${isToday ? "ring-2 ring-[#10B981] ring-offset-2" : ""}`}
              >
                {/* Day Number */}
                <div className="absolute left-2 top-2 text-xs font-semibold text-foreground opacity-60">
                  {day}
                </div>

                {/* Status Icon */}
                {accumulator && (
                  <div className="flex h-full items-center justify-center">
                    <span className={`text-3xl font-bold ${
                      accumulator.status === "won"
                        ? "text-success"
                        : accumulator.status === "lost"
                          ? "text-destructive"
                          : "text-[#10B981]"
                    }`}>
                      {getStatusIcon(accumulator.status)}
                    </span>
                  </div>
                )}

                {/* Hover Tooltip */}
                {accumulator && (
                  <div className="absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 rounded-lg border border-border bg-card p-3 shadow-lg group-hover:block w-64">
                    <p className="text-xs font-semibold text-foreground">
                      Double Chance Accumulator
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Combined Odds: {accumulator.combined_odds.toFixed(2)}
                    </p>
                    {accumulator.profit != null && (
                      <p
                        className={`mt-1 text-xs font-semibold ${
                          Number(accumulator.profit) > 0
                            ? "text-success"
                            : Number(accumulator.profit) < 0
                              ? "text-destructive"
                              : "text-muted-foreground"
                        }`}
                      >
                        {Number(accumulator.profit) > 0 ? "+" : ""}₦{Number(accumulator.profit).toFixed(0)}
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

      {/* Accumulator Detail Modal */}
      {selectedAccumulator && (
        <Dialog open={!!selectedAccumulator} onOpenChange={() => setSelectedAccumulator(null)}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-2xl">
                Double Chance Accumulator
              </DialogTitle>
            </DialogHeader>
            
            <div className="space-y-6">
              {/* Status */}
              <div className="flex items-center gap-3">
                <span className={`rounded-full px-4 py-1.5 text-sm font-bold border ${
                  selectedAccumulator.status === "won" ? "bg-success/15 text-success border-success/30" :
                  selectedAccumulator.status === "lost" ? "bg-destructive/15 text-destructive border-destructive/30" :
                  "bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30"
                }`}>
                  {selectedAccumulator.status.toUpperCase()}
                </span>
                <span className="text-sm text-muted-foreground">
                  {new Date(selectedAccumulator.pick_date).toLocaleDateString()}
                </span>
              </div>

              {/* Accumulator Details */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-secondary/40 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Combined Odds</p>
                  <p className="mt-1 font-mono text-xl font-bold text-success">{selectedAccumulator.combined_odds.toFixed(2)}</p>
                </div>
                <div className="rounded-xl border border-border bg-secondary/40 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Stake</p>
                  <p className="mt-1 font-mono text-xl font-bold text-foreground">₦{selectedAccumulator.stake.toLocaleString()}</p>
                </div>
                <div className="rounded-xl border border-border bg-secondary/40 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Profit/Loss</p>
                  <p className={`mt-1 font-mono text-xl font-bold ${
                    selectedAccumulator.profit && selectedAccumulator.profit > 0 ? "text-success" :
                    selectedAccumulator.profit && selectedAccumulator.profit < 0 ? "text-destructive" :
                    "text-muted-foreground"
                  }`}>
                    {selectedAccumulator.profit ? `${selectedAccumulator.profit > 0 ? '+' : ''}₦${selectedAccumulator.profit.toFixed(0)}` : '₦0'}
                  </p>
                </div>
              </div>

              {/* Individual Picks */}
              <div className="space-y-3">
                <h3 className="font-semibold text-foreground">Individual Picks</h3>
                {selectedAccumulator.handicap_picks?.map((pick: any, index: number) => (
                  <div key={pick.id} className="rounded-xl border border-border bg-secondary/20 p-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-semibold text-foreground">
                          Pick {index + 1}: {pick.home_team} vs {pick.away_team}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {pick.selection} @ {pick.odds.toFixed(2)}
                        </p>
                        {pick.final_score && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Score: {pick.final_score}
                          </p>
                        )}
                      </div>
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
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
