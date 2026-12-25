import { createFileRoute } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { AlertCircle, Info, Plus, TrendingUp, Calculator, CalendarIcon } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { format } from "date-fns";
import { staffFetch } from "@/lib/staff-fetch";

type EdidangleTracker = {
  id: string;
  name: string;
  starting_bankroll: number;
  current_bankroll: number;
  base_stake: number;
  current_level: number;
  mode?: string;
  max_level?: number;
  total_bets: number;
  wins: number;
  losses: number;
  voids: number;
  total_profit: number;
  total_deposits: number;
  total_withdrawals: number;
  compounding_enabled: boolean;
  compounding_enabled_at: string | null;
  is_active: boolean;
  created_at: string;
};

export const Route = createFileRoute("/dashboard/edidangle/")({
  component: EdidanglePage,
  loader: async () => {
    const { data: trackers, error } = await supabase
      .from("edidangle_trackers")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;
    return { trackers: trackers as EdidangleTracker[] };
  },
});

function EdidanglePage() {
  const { trackers } = Route.useLoaderData();
  const navigate = Route.useNavigate();

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [bankroll, setBankroll] = useState("");
  const [mode, setMode] = useState<"normal" | "turtle">("normal");
  const [maxLevel, setMaxLevel] = useState<number>(6);
  const [error, setError] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  // Simulator state
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [simMode, setSimMode] = useState<"normal" | "turtle">("normal");
  const [simLevels, setSimLevels] = useState<number>(6);
  const [simBankroll, setSimBankroll] = useState("");
  const [simCompounding, setSimCompounding] = useState(false);
  const [dateRange, setDateRange] = useState<{ from: Date | undefined; to: Date | undefined }>({
    from: undefined,
    to: undefined,
  });
  const [simulating, setSimulating] = useState(false);
  const [simResults, setSimResults] = useState<any>(null);
  const [dateRangeError, setDateRangeError] = useState("");

  const LEVEL_MULTIPLIERS = {
    normal: {
      6: [1, 3, 7, 15, 31, 63],
      7: [1, 3, 7, 15, 31, 63, 127],
      8: [1, 3, 7, 15, 31, 63, 127, 255],
    },
  };

  const TURTLE_MIN_BANKROLL = 10000; // ₦10,000 minimum for Turtle

  // Calculate min bankroll and base stake based on mode
  let minBankroll: number;
  let calculatedBase: number;
  let levels: Array<{ level: number; multiplier: number; stake: number }>;

  if (mode === "turtle") {
    minBankroll = TURTLE_MIN_BANKROLL;
    calculatedBase = bankroll ? Math.round(Number(bankroll) * 0.05) : 0; // 5% of bankroll
    levels = [{ level: 1, multiplier: 1, stake: calculatedBase }]; // Single "level" for display
  } else {
    const multipliers = LEVEL_MULTIPLIERS.normal[maxLevel as 6 | 7 | 8] || LEVEL_MULTIPLIERS.normal[6];
    const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
    minBankroll = multiplierSum * 100; // Min base stake is ₦100
    calculatedBase = bankroll ? Math.round(Number(bankroll) / multiplierSum) : 0;
    levels = multipliers.map((mult, idx) => ({
      level: idx + 1,
      multiplier: mult,
      stake: Math.round(calculatedBase * mult),
    }));
  }

  const handleCreate = async () => {
    setError("");
    const bankrollNum = Number(bankroll);

    if (!name.trim()) {
      setError("Please enter a tracker name");
      return;
    }

    if (!bankroll || bankrollNum < minBankroll) {
      setError(`Minimum bankroll for ${maxLevel} levels is ₦${minBankroll.toLocaleString()}`);
      return;
    }

    if (calculatedBase < 100) {
      setError("Base stake must be at least ₦100. Increase your bankroll.");
      return;
    }

    setIsCreating(true);
    try {
      const response = await staffFetch("/api/edidangle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: name.trim(),
          startingBankroll: bankrollNum,
          maxLevel: maxLevel,
          mode: mode,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to create tracker");
      }

      setIsDialogOpen(false);
      setName("");
      setBankroll("");
      window.location.reload(); // Reload to show new tracker
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create tracker");
    } finally {
      setIsCreating(false);
    }
  };

  const getWinRate = (tracker: EdidangleTracker) => {
    if (tracker.total_bets === 0) return "0%";
    return `${Math.round((tracker.wins / tracker.total_bets) * 100)}%`;
  };

  const getROI = (tracker: EdidangleTracker) => {
    if (tracker.starting_bankroll === 0) return "0%";
    return `${((tracker.total_profit / tracker.starting_bankroll) * 100).toFixed(1)}%`;
  };

  return (
    <div className="container mx-auto py-4 px-4 sm:py-6 sm:px-6 lg:py-8 lg:px-8 space-y-6">
      {/* Header Section */}
      <div className="space-y-4">
        <div>
          <h1 className="text-3xl font-bold">Edidangle Trackers</h1>
          <p className="text-muted-foreground">Progressive doubling stake strategy for daily picks</p>
        </div>

        {/* Buttons below header on mobile, right side on desktop */}
        <div className="flex gap-2">
          <Dialog open={simulatorOpen} onOpenChange={setSimulatorOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className="flex-1 sm:flex-initial">
                <Calculator className="w-4 h-4 mr-2" />
                Simulate
              </Button>
            </DialogTrigger>
            <DialogContent className="w-[calc(100vw-1.5rem)] max-w-[calc(100vw-1.5rem)] sm:max-w-5xl lg:max-w-6xl max-h-[90vh] overflow-y-auto overflow-x-hidden p-4 sm:p-6 sm:rounded-2xl">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
                  <Calculator className="w-5 h-5 flex-shrink-0" />
                  <span className="truncate">Edidangle Simulator - Real Platform Data</span>
                </DialogTitle>
                <DialogDescription className="text-xs sm:text-sm">
                  Simulate using actual historical picks and results from the platform
                </DialogDescription>
              </DialogHeader>
              
              <div className="space-y-6 min-w-0 w-full">
                {/* Error Messages */}
                {(error || dateRangeError) && (
                  <div className="flex items-start gap-3 p-4 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg animate-in fade-in slide-in-from-top-2 duration-300 min-w-0">
                    <AlertCircle className="h-5 w-5 flex-shrink-0 mt-0.5" />
                    <span className="min-w-0">{error || dateRangeError}</span>
                  </div>
                )}

                {/* Mode Selection */}
                <div className="space-y-3 min-w-0">
                  <Label className="text-base font-semibold">Strategy Mode</Label>
                  <div className="grid grid-cols-2 gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSimMode("normal");
                        setSimLevels(6);
                      }}
                      className={`relative p-3 rounded-xl border-2 transition-all min-w-0 ${
                        simMode === "normal"
                          ? "border-primary bg-primary/10 shadow-md"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xl flex-shrink-0">🔥</span>
                        <span className="font-bold truncate">Normal</span>
                      </div>
                      {simMode === "normal" && (
                        <div className="absolute top-2 right-2">
                          <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                            <svg className="w-2.5 h-2.5 text-primary-foreground" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                            </svg>
                          </div>
                        </div>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSimMode("turtle");
                        setSimLevels(8);
                      }}
                      className={`relative p-3 rounded-xl border-2 transition-all min-w-0 ${
                        simMode === "turtle"
                          ? "border-primary bg-primary/10 shadow-md"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xl flex-shrink-0">🐢</span>
                        <span className="font-bold truncate">Turtle</span>
                      </div>
                      {simMode === "turtle" && (
                        <div className="absolute top-2 right-2">
                          <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                            <svg className="w-2.5 h-2.5 text-primary-foreground" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                            </svg>
                          </div>
                        </div>
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
                  {/* Levels - Only show for Normal Mode */}
                  {simMode === "normal" && (
                    <div className="space-y-2 min-w-0">
                      <Label>Levels</Label>
                      <div className="grid grid-cols-3 gap-2 min-w-0">
                        {[6, 7, 8].map((level) => (
                          <button
                            key={level}
                            type="button"
                            onClick={() => setSimLevels(level)}
                            className={`p-2 rounded-lg border-2 transition-all ${
                              simLevels === level
                                ? "border-primary bg-primary/10 font-bold"
                                : "border-border hover:border-primary/50"
                            }`}
                          >
                            {level}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Starting Bankroll with Compounding Toggle */}
                  <div className="space-y-2 min-w-0">
                    <Label htmlFor="simBankroll">Starting Bankroll (₦)</Label>
                    <div className="relative">
                      <Input
                        id="simBankroll"
                        type="number"
                        min="1000"
                        max="100000000"
                        step="1000"
                        placeholder="e.g., 50,000"
                        value={simBankroll}
                        onChange={(e) => setSimBankroll(e.target.value)}
                        className="h-10 w-full pr-24"
                      />
                      <button
                        type="button"
                        onClick={() => setSimCompounding(!simCompounding)}
                        className={`absolute right-1 top-1 h-8 px-3 rounded-md text-xs font-medium transition-all flex items-center gap-1 ${
                          simCompounding
                            ? "bg-green-500 text-white hover:bg-green-600"
                            : "bg-muted text-muted-foreground hover:bg-muted/80"
                        }`}
                      >
                        {simCompounding ? "✓" : "✗"}
                        <span className="hidden sm:inline">Compound</span>
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {simMode === "turtle" 
                        ? (simCompounding ? "5% stake grows with bankroll" : "Fixed 5% of starting bankroll")
                        : (simCompounding ? "Base stake will grow with wins" : "Fixed base stake")
                      }
                    </p>
                  </div>
                </div>

                <div className="min-w-0">
                  {/* Date Range Selection */}
                  <div className="space-y-2 min-w-0">
                    <Label>Time Period</Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          className={`w-full justify-start text-left font-normal h-auto min-h-10 whitespace-normal ${
                            !dateRange.from && !dateRange.to && "text-muted-foreground"
                          }`}
                        >
                          <CalendarIcon className="mr-2 h-4 w-4 flex-shrink-0" />
                          <span className="break-words min-w-0">
                            {dateRange.from ? (
                              dateRange.to ? (
                                <>
                                  {format(dateRange.from, "MMM dd, yyyy")} - {format(dateRange.to, "MMM dd, yyyy")}
                                </>
                              ) : (
                                format(dateRange.from, "MMM dd, yyyy")
                              )
                            ) : (
                              "Pick a range"
                            )}
                          </span>
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="range"
                          selected={dateRange}
                          onSelect={(range) => {
                            setDateRange(range || { from: undefined, to: undefined });
                            setDateRangeError("");
                          }}
                          numberOfMonths={1}
                          disabled={(date) => date > new Date()}
                        />
                      </PopoverContent>
                    </Popover>
                    <p className="text-xs text-muted-foreground">
                      {dateRange.from && dateRange.to ? (
                        <>
                          {Math.ceil((dateRange.to.getTime() - dateRange.from.getTime()) / (1000 * 60 * 60 * 24))} days
                        </>
                      ) : (
                        "Select start and end dates"
                      )}
                    </p>
                  </div>
                </div>

                {/* Run Button - Moved up here */}
                <div className="flex justify-end gap-3 pt-2">
                  <Button 
                    variant="outline" 
                    onClick={() => {
                      setSimulatorOpen(false);
                      setSimResults(null);
                      setDateRangeError("");
                    }}
                    disabled={simulating}
                  >
                    Close
                  </Button>
                  <Button 
                    onClick={async () => {
                      // Validate inputs
                      const bankrollNum = Number(simBankroll);

                      if (!simBankroll || bankrollNum < 1000) {
                        setError("Please enter a bankroll of at least ₦1,000");
                        return;
                      }

                      if (bankrollNum > 100000000) {
                        setError("Maximum bankroll is ₦100,000,000");
                        return;
                      }

                      if (!dateRange.from || !dateRange.to) {
                        setDateRangeError("Please select both start and end dates");
                        return;
                      }

                      if (dateRange.from >= dateRange.to) {
                        setDateRangeError("Start date must be before end date");
                        return;
                      }

                      setSimulating(true);
                      setError("");
                      setDateRangeError("");
                      
                      try {
                        // Format dates for API
                        const startDate = format(dateRange.from, "yyyy-MM-dd");
                        const endDate = format(dateRange.to, "yyyy-MM-dd");

                        // Call NEW API endpoint
                        const response = await staffFetch("/api/edidangle", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            action: "simulate_real_data",
                            mode: simMode,
                            levels: simLevels,
                            startingBankroll: bankrollNum,
                            startDate,
                            endDate,
                            compounding: simCompounding,
                          }),
                        });

                        if (!response.ok) {
                          const errorData = await response.json();
                          throw new Error(errorData.error || `API error: ${response.status}`);
                        }

                        const result = await response.json();
                        
                        if (!result.success) {
                          throw new Error(result.error || "Simulation failed");
                        }

                        setSimResults(result);
                      } catch (err) {
                        console.error("Simulation error:", err);
                        if (err instanceof Error) {
                          if (err.message.includes("No data available")) {
                            setDateRangeError(err.message);
                          } else {
                            setError(err.message);
                          }
                        } else {
                          setError("Simulation failed. Please try again or adjust your parameters.");
                        }
                      } finally {
                        setSimulating(false);
                      }
                    }}
                    disabled={simulating || !simBankroll || !dateRange.from || !dateRange.to}
                  >
                    {simulating ? "Simulating..." : "Run Simulation"}
                  </Button>
                </div>

                {/* Results - Bet History Table */}
                {simResults && (
                  <div className="space-y-4 min-w-0">
                    {/* Date Adjustment Warning */}
                    {simResults.wasAdjusted && simResults.adjustmentMessage && (
                      <div className="text-xs text-muted-foreground italic border-l-2 border-muted pl-3 py-1">
                        {simResults.adjustmentMessage}
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-lg">
                        Simulation Results
                      </h3>
                      <Badge variant="outline">
                        {simResults.totalBets} Bets
                      </Badge>
                    </div>

                    {/* Summary Stats */}
                    <div className="grid grid-cols-2 gap-3 min-w-0">
                      <div className="p-3 rounded-lg border bg-card min-w-0">
                        <div className="text-xs text-muted-foreground mb-1">Starting</div>
                        <div className="text-base sm:text-lg font-bold truncate">{formatCurrency(simResults.startingBankroll)}</div>
                      </div>

                      <div className="p-3 rounded-lg border bg-card min-w-0">
                        <div className="text-xs text-muted-foreground mb-1">Final</div>
                        <div className={`text-base sm:text-lg font-bold truncate ${
                          simResults.finalBankroll >= simResults.startingBankroll ? "text-green-600" : "text-red-600"
                        }`}>
                          {formatCurrency(simResults.finalBankroll)}
                        </div>
                      </div>

                      <div className="p-3 rounded-lg border bg-card min-w-0">
                        <div className="text-xs text-muted-foreground mb-1">Profit/Loss</div>
                        <div className={`text-base sm:text-lg font-bold truncate ${
                          simResults.totalProfit >= 0 ? "text-green-600" : "text-red-600"
                        }`}>
                          {simResults.totalProfit > 0 ? "+" : ""}{formatCurrency(simResults.totalProfit)}
                        </div>
                      </div>

                      <div className="p-3 rounded-lg border bg-card min-w-0">
                        <div className="text-xs text-muted-foreground mb-1">Win Rate</div>
                        <div className="text-base sm:text-lg font-bold">
                          {simResults.winRate.toFixed(1)}%
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {simResults.wins}W-{simResults.losses}L-{simResults.voids}V
                        </div>
                      </div>
                    </div>

                    {/* Bet History - Exact same structure as tracker detail page */}
                    <div className="min-w-0">
                      <h4 className="font-semibold mb-2">Bet-by-Bet History</h4>
                      {simResults.bets.length === 0 ? (
                        <div className="text-center py-8 text-muted-foreground">
                          No bets in this simulation
                        </div>
                      ) : (
                        <>
                          {/* Mobile Card Layout */}
                          <div className="block sm:hidden space-y-2">
                            {simResults.bets.map((bet: any, idx: number) => (
                              <div key={idx} className="rounded-lg border p-3 space-y-2 bg-card">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="font-medium text-sm truncate flex-1 min-w-0">
                                    {bet.homeTeam} vs {bet.awayTeam}
                                  </div>
                                  <div className="flex-shrink-0">
                                    {bet.result === "won" && <Badge variant="default" className="bg-green-500 text-xs">Won</Badge>}
                                    {bet.result === "lost" && <Badge variant="destructive" className="text-xs">Lost</Badge>}
                                    {bet.result === "void" && <Badge variant="outline" className="text-xs">Void</Badge>}
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                  <div className="text-muted-foreground">Level:</div>
                                  <div className="font-medium">Level {bet.level}</div>
                                  
                                  <div className="text-muted-foreground">Stake:</div>
                                  <div className="font-mono">{formatCurrency(bet.stake)}</div>
                                  
                                  <div className="text-muted-foreground">Odds:</div>
                                  <div className="font-mono">{bet.odds.toFixed(2)}</div>
                                  
                                  <div className="text-muted-foreground">Profit:</div>
                                  <div className={`font-mono ${
                                    bet.profit > 0 ? "text-green-600" : bet.profit < 0 ? "text-red-600" : ""
                                  }`}>
                                    {bet.profit > 0 ? "+" : ""}{formatCurrency(bet.profit)}
                                  </div>
                                  
                                  <div className="text-muted-foreground">Bankroll:</div>
                                  <div className="font-mono">{formatCurrency(bet.bankrollAfter)}</div>
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Desktop Table - hidden on mobile */}
                          <div className="hidden sm:block overflow-x-auto -mx-2 px-2">
                        <div className="rounded-md border inline-block min-w-full">
                            <Table>
                              <TableHeader>
                                <TableRow>
                                  <TableHead className="text-xs whitespace-nowrap">Date</TableHead>
                                  <TableHead className="text-xs">Match</TableHead>
                                  <TableHead className="text-xs whitespace-nowrap">Selection</TableHead>
                                  <TableHead className="text-xs whitespace-nowrap">Level</TableHead>
                                  <TableHead className="text-xs whitespace-nowrap">Stake</TableHead>
                                  <TableHead className="text-xs whitespace-nowrap">Odds</TableHead>
                                  <TableHead className="text-xs whitespace-nowrap">Result</TableHead>
                                  <TableHead className="text-xs whitespace-nowrap">Profit</TableHead>
                                  <TableHead className="text-xs whitespace-nowrap">Bankroll</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {simResults.bets.map((bet: any, idx: number) => (
                                  <TableRow key={idx}>
                                    <TableCell className="text-xs py-2 whitespace-nowrap">
                                      {format(new Date(bet.date), "MMM d")}
                                    </TableCell>
                                    <TableCell className="text-xs py-2 max-w-[120px] truncate">
                                      {bet.homeTeam} vs {bet.awayTeam}
                                    </TableCell>
                                    <TableCell className="text-xs py-2">{bet.selection}</TableCell>
                                    <TableCell className="py-2 whitespace-nowrap">
                                      <Badge variant="outline" className="text-xs whitespace-nowrap">Lv {bet.level}</Badge>
                                    </TableCell>
                                    <TableCell className="font-mono text-xs py-2 whitespace-nowrap">{formatCurrency(bet.stake)}</TableCell>
                                    <TableCell className="font-mono text-xs py-2 whitespace-nowrap">{bet.odds.toFixed(2)}</TableCell>
                                    <TableCell className="py-2 whitespace-nowrap">
                                      {bet.result === "won" && <Badge variant="default" className="bg-green-500 text-xs whitespace-nowrap">Won</Badge>}
                                      {bet.result === "lost" && <Badge variant="destructive" className="text-xs whitespace-nowrap">Lost</Badge>}
                                      {bet.result === "void" && <Badge variant="outline" className="text-xs whitespace-nowrap">Void</Badge>}
                                    </TableCell>
                                    <TableCell className={`font-mono text-xs py-2 whitespace-nowrap ${
                                      bet.profit > 0 ? "text-green-600" : bet.profit < 0 ? "text-red-600" : ""
                                    }`}>
                                      {bet.profit > 0 ? "+" : ""}{formatCurrency(bet.profit)}
                                    </TableCell>
                                    <TableCell className="font-mono text-xs py-2 whitespace-nowrap">{formatCurrency(bet.bankrollAfter)}</TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          </div>
                        </div>
                        </>
                      )}
                    </div>

                    <div className="text-xs text-muted-foreground pt-2 border-t space-y-1">
                      <p>• Mode: {simResults.mode === "normal" ? "Normal 🔥" : "Turtle 🐢"} ({simResults.levels} levels)</p>
                      <p>• Base Stake: {formatCurrency(simResults.baseStake)}</p>
                      <p>• Date Range: {new Date(simResults.startDate).toLocaleDateString()} - {new Date(simResults.endDate).toLocaleDateString()}</p>
                      <p>• Uses real platform picks with actual historical results</p>
                    </div>
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger asChild>
              <Button className="flex-1 sm:flex-initial">
                <Plus className="w-4 h-4 mr-2" />
                New Tracker
              </Button>
            </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto sm:rounded-2xl">
            <DialogHeader>
              <DialogTitle>Create Edidangle Tracker</DialogTitle>
              <DialogDescription>
                Progressive stake system for daily picks. Choose your strategy.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-6">
              {/* Mode Selection */}
              <div className="space-y-3">
                <Label className="text-base font-semibold">Strategy Mode</Label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("normal");
                      setMaxLevel(6);
                    }}
                    className={`relative p-4 rounded-xl border-2 transition-all ${
                      mode === "normal"
                        ? "border-primary bg-primary/10 shadow-md"
                        : "border-border hover:border-primary/50"
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-2xl">🔥</span>
                      <span className="font-bold text-lg">Normal</span>
                    </div>
                    <p className="text-xs text-muted-foreground text-left">
                      Aggressive doubling. Higher profit potential.
                    </p>
                    {mode === "normal" && (
                      <div className="absolute top-2 right-2">
                        <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                          <svg className="w-3 h-3 text-primary-foreground" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        </div>
                      </div>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMode("turtle");
                      setMaxLevel(8);
                    }}
                    className={`relative p-4 rounded-xl border-2 transition-all ${
                      mode === "turtle"
                        ? "border-primary bg-primary/10 shadow-md"
                        : "border-border hover:border-primary/50"
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-2xl">🐢</span>
                      <span className="font-bold text-lg">Turtle</span>
                    </div>
                    <p className="text-xs text-muted-foreground text-left">
                      Flat 5% stake. Steady & safe.
                    </p>
                    {mode === "turtle" && (
                      <div className="absolute top-2 right-2">
                        <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                          <svg className="w-3 h-3 text-primary-foreground" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        </div>
                      </div>
                    )}
                  </button>
                </div>
              </div>

              {/* Tracker Name */}
              <div className="space-y-2">
                <Label htmlFor="name">Tracker Name</Label>
                <Input
                  id="name"
                  placeholder="e.g., Main Edidangle"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-12"
                />
              </div>

              {/* Maximum Level - Only show for Normal mode */}
              {mode === "normal" && (
              <div className="space-y-2">
                <Label htmlFor="maxLevel">Maximum Level</Label>
                <div className="grid grid-cols-3 gap-3">
                  {[6, 7, 8].map((level) => {
                    const levelMultipliers = LEVEL_MULTIPLIERS.normal[level as 6 | 7 | 8];
                    const levelSum = levelMultipliers.reduce((a, b) => a + b, 0);
                    const levelMin = levelSum * 100;
                    
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setMaxLevel(level)}
                        className={`p-3 sm:p-4 rounded-xl border-2 transition-all ${
                          maxLevel === level
                            ? "border-primary bg-primary/10 shadow-md"
                            : "border-border hover:border-primary/50"
                        }`}
                      >
                        <div className="text-center">
                          <div className="text-xl sm:text-2xl font-bold mb-1">{level}</div>
                          <div className="text-xs text-muted-foreground">Levels</div>
                          <div className="text-xs font-medium text-primary mt-2">
                            Min: ₦{(levelMin / 1000).toFixed(1)}k
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-sm text-muted-foreground">
                  {mode === "normal" 
                    ? "More levels = Lower risk per level, but higher minimum bankroll needed." 
                    : "Turtle mode uses smooth multipliers for safer progression."}
                </p>
              </div>
              )}

              {/* Starting Bankroll */}
              <div className="space-y-2">
                <Label htmlFor="bankroll">Starting Bankroll (₦)</Label>
                <Input
                  id="bankroll"
                  type="number"
                  min={minBankroll}
                  step="1000"
                  placeholder={`Minimum ₦${minBankroll.toLocaleString()}`}
                  value={bankroll}
                  onChange={(e) => setBankroll(e.target.value)}
                  className="h-12 text-lg"
                />
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">
                    {mode === "turtle" 
                      ? `Minimum: ₦${minBankroll.toLocaleString()} for Turtle mode`
                      : `Minimum: ₦${minBankroll.toLocaleString()} for ${maxLevel} levels in Normal mode`
                    }
                  </p>
                </div>
              </div>

              {/* Stake Breakdown Preview */}
              {calculatedBase > 0 && (
                <div className="space-y-3 p-4 sm:p-5 bg-muted/50 rounded-xl border">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold flex items-center gap-2">
                      <span className="text-2xl">{mode === "normal" ? "🔥" : "🐢"}</span>
                      <span>Your {mode === "normal" ? "Normal" : "Turtle"} Strategy</span>
                    </span>
                    <span className="text-xl font-bold">{formatCurrency(calculatedBase)}</span>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {mode === "turtle" ? "Flat 5% stake" : "Base stake per level"}
                  </div>

                  {mode === "turtle" ? (
                    // Turtle Mode: Show flat 5% explanation
                    <div className="space-y-3 mt-4">
                      <div className="p-4 bg-background rounded-lg border">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-sm font-medium">Every Bet Stake</span>
                          <span className="text-2xl font-bold">{formatCurrency(calculatedBase)}</span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Always 5% of your {bankroll ? "current" : ""} bankroll
                        </p>
                      </div>

                      <div className="text-xs text-muted-foreground space-y-1 pt-3 border-t">
                        <p className="font-semibold mb-2">How Turtle Mode Works:</p>
                        <p className="flex items-center gap-1">
                          <span className="text-green-500">✓</span> <strong>Win:</strong> Bankroll grows → Next stake increases (if compounding on)
                        </p>
                        <p className="flex items-center gap-1">
                          <span className="text-red-500">✗</span> <strong>Lose:</strong> Bankroll drops → Stake stays same until next win
                        </p>
                        <p className="flex items-center gap-1">
                          <span className="text-gray-500">↻</span> <strong>Void/Push:</strong> Money returned → No change
                        </p>
                        <p className="mt-2 text-xs italic">
                          💡 No levels to worry about - just consistent 5% betting every day
                        </p>
                      </div>
                    </div>
                  ) : (
                    // Normal Mode: Show all betting levels
                  <div className="space-y-2 mt-4">
                    <p className="text-sm font-semibold">Your {maxLevel} Betting Levels:</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {levels.map((level) => (
                        <div 
                          key={level.level} 
                          className="flex flex-col p-3 bg-background rounded-lg border hover:border-primary/50 transition-colors"
                        >
                          <span className="text-xs text-muted-foreground mb-1">Level {level.level}</span>
                          <span className="font-mono font-bold text-sm sm:text-base">{formatCurrency(level.stake)}</span>
                          <span className="text-xs text-muted-foreground mt-1">×{level.multiplier}</span>
                        </div>
                      ))}
                    </div>

                    <div className="text-xs text-muted-foreground mt-4 space-y-1 pt-3 border-t">
                      <p className="flex items-center gap-1">
                        <span className="text-green-500">✓</span> Win → Reset to Level 1
                      </p>
                      <p className="flex items-center gap-1">
                        <span className="text-red-500">✗</span> Lose → Move to next level (max Level {maxLevel})
                      </p>
                      <p className="flex items-center gap-1">
                        <span className="text-gray-500">↻</span> Void/Push → Stay at same level
                      </p>
                    </div>
                  </div>
                  )}
                </div>
              )}

              {error && (
                <Alert variant="destructive">
                  <AlertCircle className="w-4 h-4" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <div className="flex flex-col sm:flex-row justify-end gap-3 pt-4">
                <Button 
                  variant="outline" 
                  onClick={() => setIsDialogOpen(false)} 
                  disabled={isCreating}
                  className="h-12"
                >
                  Cancel
                </Button>
                <Button 
                  onClick={handleCreate} 
                  disabled={isCreating || !name.trim() || !bankroll}
                  className="h-12"
                >
                  {isCreating ? "Creating..." : "Lock In & Start Tracking"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {trackers.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <TrendingUp className="w-12 h-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">No Trackers Yet</h3>
            <p className="text-muted-foreground mb-4">Create your first Edidangle tracker to get started</p>
            <Button onClick={() => setIsDialogOpen(true)}>
              <Plus className="w-4 h-4 mr-2" />
              Create First Tracker
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-2 lg:grid-cols-3">
          {trackers.map((tracker) => (
            <Card
              key={tracker.id}
              className="cursor-pointer hover:shadow-lg transition-shadow"
              onClick={() => navigate({ to: `/dashboard/edidangle/${tracker.id}` })}
            >
              <CardHeader className="pb-3 space-y-1">
                <div className="flex justify-between items-start gap-1">
                  <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden relative group">
                    <div className="overflow-hidden flex-1 max-w-[75%]">
                      <CardTitle className="text-sm md:text-xl whitespace-nowrap inline-block animate-marquee-auto group-hover:[animation-play-state:paused]">
                        {tracker.name}
                      </CardTitle>
                    </div>
                    {tracker.mode === "turtle" && (
                      <span className="text-sm md:text-xl flex-shrink-0 ml-0.5" title="Turtle Mode">🐢</span>
                    )}
                    {tracker.mode === "normal" && (
                      <span className="text-sm md:text-xl flex-shrink-0 ml-0.5" title="Normal Mode">🔥</span>
                    )}
                  </div>
                  {tracker.is_active && (
                    <Badge variant="default" className="bg-green-500 text-[10px] flex-shrink-0 px-1.5 py-0">
                      Active
                    </Badge>
                  )}
                </div>
                <CardDescription className="text-xs">
                  <span className="hidden md:inline">Level {tracker.current_level} • {tracker.total_bets} bets</span>
                  <span className="md:hidden">L{tracker.current_level} • {tracker.total_bets}</span>
                  {tracker.mode && tracker.max_level && (
                    <span className="text-muted-foreground"> • {tracker.mode === "turtle" ? "🐢" : "🔥"}{tracker.max_level}L</span>
                  )}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 md:space-y-3">
                <div className="space-y-0.5 md:space-y-1">
                  <div className="flex justify-between text-xs md:text-sm">
                    <span className="text-muted-foreground text-xs">Bankroll:</span>
                    <span className="font-semibold text-xs md:text-sm">{formatCurrency(tracker.current_bankroll)}</span>
                  </div>
                  <div className="flex justify-between text-xs md:text-sm">
                    <span className="text-muted-foreground text-xs">Profit:</span>
                    <span
                      className={`font-semibold text-xs md:text-sm ${
                        tracker.total_profit > 0 ? "text-green-600" : tracker.total_profit < 0 ? "text-red-600" : ""
                      }`}
                    >
                      {tracker.total_profit > 0 ? "+" : ""}
                      {formatCurrency(tracker.total_profit)}
                    </span>
                  </div>
                </div>

                <div className="pt-1.5 md:pt-2 border-t space-y-0.5 md:space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Win Rate:</span>
                    <span className="font-medium">{getWinRate(tracker)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">ROI:</span>
                    <span className="font-medium">{getROI(tracker)}</span>
                  </div>
                </div>

                <div className="flex gap-1.5 md:gap-2 text-xs flex-wrap">
                  <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200 text-[10px] md:text-xs px-1.5 md:px-2">
                    {tracker.wins}W
                  </Badge>
                  <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200 text-[10px] md:text-xs px-1.5 md:px-2">
                    {tracker.losses}L
                  </Badge>
                  <Badge variant="outline" className="bg-gray-100 text-gray-700 border-gray-300 text-[10px] md:text-xs px-1.5 md:px-2">
                    {tracker.voids}V
                  </Badge>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
