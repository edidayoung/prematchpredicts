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
import { AlertCircle, Info, Plus, TrendingUp, Calculator } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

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
  const [simWinRateMode, setSimWinRateMode] = useState<"platform" | "custom">("platform");
  const [simCustomWinRate, setSimCustomWinRate] = useState("55");
  const [simMaxStreak, setSimMaxStreak] = useState("5");
  const [simDays, setSimDays] = useState("30");
  const [simulating, setSimulating] = useState(false);
  const [simResults, setSimResults] = useState<any>(null);

  const LEVEL_MULTIPLIERS = {
    normal: {
      6: [1, 3, 7, 15, 31, 63],
      7: [1, 3, 7, 15, 31, 63, 127],
      8: [1, 3, 7, 15, 31, 63, 127, 255],
    },
    turtle: {
      8: [1, 1.5, 2.5, 4, 6, 9, 13, 18],
      9: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25],
      10: [1, 1.5, 2.5, 4, 6, 9, 13, 18, 25, 35],
    },
  };

  const multipliers = mode === "normal"
    ? LEVEL_MULTIPLIERS.normal[maxLevel as 6 | 7 | 8] || LEVEL_MULTIPLIERS.normal[6]
    : LEVEL_MULTIPLIERS.turtle[maxLevel as 8 | 9 | 10] || LEVEL_MULTIPLIERS.turtle[8];
  const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
  const minBankroll = multiplierSum * 100; // Min base stake is ₦100
  
  const calculatedBase = bankroll ? Math.round(Number(bankroll) / multiplierSum) : 0;
  const levels = multipliers.map((mult, idx) => ({
    level: idx + 1,
    multiplier: mult,
    stake: Math.round(calculatedBase * mult),
  }));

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
      const response = await fetch("/api/edidangle", {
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
            <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto sm:rounded-2xl">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Calculator className="w-5 h-5" />
                  Edidangle Simulator
                </DialogTitle>
                <DialogDescription>
                  Test different scenarios to see potential outcomes before committing real money
                </DialogDescription>
              </DialogHeader>
              
              <div className="space-y-6">
                {/* Error Message - Login style */}
                {error && (
                  <div className="flex items-start gap-3 p-4 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg animate-in fade-in slide-in-from-top-2 duration-300">
                    <AlertCircle className="h-5 w-5 flex-shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Mode Selection */}
                <div className="space-y-3">
                  <Label className="text-base font-semibold">Strategy Mode</Label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSimMode("normal");
                        setSimLevels(6);
                      }}
                      className={`relative p-3 rounded-xl border-2 transition-all ${
                        simMode === "normal"
                          ? "border-primary bg-primary/10 shadow-md"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xl">🔥</span>
                        <span className="font-bold">Normal</span>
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
                      className={`relative p-3 rounded-xl border-2 transition-all ${
                        simMode === "turtle"
                          ? "border-primary bg-primary/10 shadow-md"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xl">🐢</span>
                        <span className="font-bold">Turtle</span>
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

                <div className="grid grid-cols-2 gap-4">
                  {/* Levels */}
                  <div className="space-y-2">
                    <Label>Levels</Label>
                    <div className="grid grid-cols-3 gap-2">
                      {(simMode === "normal" ? [6, 7, 8] : [8, 9, 10]).map((level) => (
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

                  {/* Starting Bankroll */}
                  <div className="space-y-2">
                    <Label htmlFor="simBankroll">Starting Bankroll (₦)</Label>
                    <Input
                      id="simBankroll"
                      type="number"
                      min="1000"
                      max="100000000"
                      step="1000"
                      placeholder="e.g., 50,000"
                      value={simBankroll}
                      onChange={(e) => setSimBankroll(e.target.value)}
                      className="h-10"
                    />
                    <p className="text-xs text-muted-foreground">Max: ₦100M</p>
                  </div>
                </div>

                {/* Win Rate Selection */}
                <div className="space-y-3">
                  <Label className="text-base font-semibold">Win Rate</Label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setSimWinRateMode("platform")}
                      className={`relative p-3 rounded-xl border-2 transition-all text-left ${
                        simWinRateMode === "platform"
                          ? "border-primary bg-primary/10 shadow-md"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      <div className="font-semibold mb-1">Platform Data</div>
                      <div className="text-xs text-muted-foreground">Use real AI model win rate</div>
                      {simWinRateMode === "platform" && (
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
                      onClick={() => setSimWinRateMode("custom")}
                      className={`relative p-3 rounded-xl border-2 transition-all text-left ${
                        simWinRateMode === "custom"
                          ? "border-primary bg-primary/10 shadow-md"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      <div className="font-semibold mb-1">Custom Win Rate</div>
                      <div className="text-xs text-muted-foreground">Test specific scenarios</div>
                      {simWinRateMode === "custom" && (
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

                  {/* Custom Win Rate Input - REMOVED (moved to grid below) */}
                </div>

                {/* All inputs in one row - Win Rate, Max Streak & Days */}
                <div className={`grid gap-3 ${simWinRateMode === "custom" ? "grid-cols-3" : "grid-cols-1"}`}>
                  {/* Win Rate % (Custom mode only) */}
                  {simWinRateMode === "custom" && (
                    <div className="space-y-2">
                      <Label htmlFor="simCustomWinRate" className="text-sm">Win Rate (%)</Label>
                      <Input
                        id="simCustomWinRate"
                        type="number"
                        min="30"
                        max="80"
                        step="1"
                        value={simCustomWinRate}
                        onChange={(e) => setSimCustomWinRate(e.target.value)}
                        className="h-10"
                      />
                    </div>
                  )}

                  {/* Max Losing Streak - Only show for custom mode */}
                  {simWinRateMode === "custom" && (
                    <div className="space-y-2">
                      <Label htmlFor="simMaxStreak" className="text-sm">Max Streak</Label>
                      <Input
                        id="simMaxStreak"
                        type="number"
                        min="1"
                        max="10"
                        value={simMaxStreak}
                        onChange={(e) => setSimMaxStreak(e.target.value)}
                        className="h-10"
                      />
                    </div>
                  )}

                  {/* Days */}
                  <div className="space-y-2">
                    <Label htmlFor="simDays" className="text-sm">Days</Label>
                    <Input
                      id="simDays"
                      type="number"
                      min="14"
                      max="365"
                      value={simDays}
                      onChange={(e) => setSimDays(e.target.value)}
                      className="h-10"
                    />
                  </div>
                </div>

                {/* Helper text and warnings */}
                <div className="space-y-2">
                  {simWinRateMode === "custom" && Number(simMaxStreak) > 7 && (
                    <p className="text-xs text-amber-600 flex items-start gap-1">
                      <AlertCircle className="w-3 h-3 mt-0.5 flex-shrink-0" />
                      <span>Setting max streak above 7 may show unrealistic scenarios.</span>
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {simWinRateMode === "custom" 
                      ? "Win rate: 30-80% • Days: 14-365" 
                      : "Days: 14-365"}
                  </p>
                </div>

                {/* Results */}
                {simResults && (
                  <div className="space-y-4 p-4 bg-muted/50 rounded-xl border">
                    <h3 className="font-semibold text-lg">
                      Simulation Results
                      <span className="text-sm font-normal text-muted-foreground ml-2">
                        (1,000 paths over {simResults.days} days)
                      </span>
                    </h3>

                    <div className="space-y-3">
                      {/* Best Case */}
                      <div className="p-4 rounded-lg border bg-card">
                        <div className="text-xs text-muted-foreground text-center mb-2">BEST CASE (90TH PERCENTILE)</div>
                        <div className="text-2xl font-bold text-center text-green-600">
                          {formatCurrency(simResults.bestCase)}
                        </div>
                        <div className="text-sm font-medium text-center mt-1 text-green-600">
                          {simResults.bestCaseROI > 0 ? '+' : ''}{simResults.bestCaseROI.toFixed(2)}%
                        </div>
                      </div>

                      {/* Average */}
                      <div className="p-4 rounded-lg border bg-card">
                        <div className="text-xs text-muted-foreground text-center mb-2">AVERAGE (50TH PERCENTILE)</div>
                        <div className="text-2xl font-bold text-center">
                          {formatCurrency(simResults.avgCase)}
                        </div>
                        <div className={`text-sm font-medium text-center mt-1 ${simResults.avgCaseROI > 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {simResults.avgCaseROI > 0 ? '+' : ''}{simResults.avgCaseROI.toFixed(2)}%
                        </div>
                      </div>

                      {/* Worst Case */}
                      <div className="p-4 rounded-lg border bg-card">
                        <div className="text-xs text-muted-foreground text-center mb-2">WORST CASE (10TH PERCENTILE)</div>
                        <div className="text-2xl font-bold text-center text-red-600">
                          {formatCurrency(simResults.worstCase)}
                        </div>
                        <div className="text-sm font-medium text-center mt-1 text-red-600">
                          {simResults.worstCaseROI > 0 ? '+' : ''}{simResults.worstCaseROI.toFixed(2)}%
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-3 border-t">
                      <div>
                        <div className="text-sm text-muted-foreground mb-1">Bankruptcy Risk</div>
                        <div className={`text-2xl font-bold ${
                          simResults.bustRisk > 10 ? 'text-red-600' : 
                          simResults.bustRisk > 3 ? 'text-amber-600' : 'text-green-600'
                        }`}>
                          {simResults.bustRisk.toFixed(2)}%
                        </div>
                      </div>

                      <div>
                        <div className="text-sm text-muted-foreground mb-1">Max Level Hit</div>
                        <div className="text-2xl font-bold">
                          Level {simResults.maxLevelReached}
                        </div>
                      </div>
                    </div>

                    <div className="text-xs text-muted-foreground pt-2 border-t space-y-1">
                      <p>• Win rate used: {simResults.winRate.toFixed(2)}% ({simWinRateMode === "platform" ? "real platform data" : "custom"})</p>
                      <p>• Average odds: {simResults.avgOdds.toFixed(2)} (from historical picks)</p>
                      <p>• Base stake: {formatCurrency(simResults.baseStake)}</p>
                      <p>• Mode: {simMode === "normal" ? "Normal 🔥" : "Turtle 🐢"} ({simLevels} levels)</p>
                    </div>
                  </div>
                )}

                {/* Run Button */}
                <div className="flex justify-end gap-3 pt-4 border-t">
                  <Button 
                    variant="outline" 
                    onClick={() => {
                      setSimulatorOpen(false);
                      setSimResults(null);
                    }}
                    disabled={simulating}
                  >
                    Close
                  </Button>
                  <Button 
                    onClick={async () => {
                      // Validate inputs
                      const bankrollNum = Number(simBankroll);
                      const maxStreak = Number(simMaxStreak);
                      const days = Number(simDays);

                      if (!simBankroll || bankrollNum < 1000) {
                        alert("Please enter a bankroll of at least ₦1,000");
                        return;
                      }

                      if (bankrollNum > 100000000) {
                        alert("Maximum bankroll is ₦100,000,000");
                        return;
                      }

                      // Validate custom win rate
                      if (simWinRateMode === "custom") {
                        const customRate = Number(simCustomWinRate);
                        if (customRate < 30 || customRate > 80) {
                          alert("Custom win rate must be between 30% and 80% for realistic simulation");
                          return;
                        }
                      }

                      if (days < 14 || days > 365) {
                        alert("Days must be between 14 and 365");
                        return;
                      }

                      setSimulating(true);
                      setError("");
                      
                      try {
                        // Call API (same pattern as Monte Carlo)
                        const response = await fetch("/api/edidangle", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            action: "edidangle_simulate",
                            mode: simMode,
                            levels: simLevels,
                            startingBankroll: bankrollNum,
                            winRateMode: simWinRateMode,
                            customWinRate: simWinRateMode === "custom" ? Number(simCustomWinRate) : undefined,
                            maxStreak: simWinRateMode === "platform" ? 5 : maxStreak,
                            days,
                            numPaths: 1000,
                          }),
                        });

                        if (!response.ok) {
                          throw new Error(`API error: ${response.status}`);
                        }

                        const result = await response.json();
                        
                        if (!result.success) {
                          throw new Error(result.error || "Simulation failed");
                        }

                        setSimResults(result);
                      } catch (err) {
                        console.error("Simulation error:", err);
                        setError("Simulation failed. Please try again or adjust your parameters.");
                      } finally {
                        setSimulating(false);
                      }
                    }}
                    disabled={simulating || !simBankroll}
                  >
                    {simulating ? "Simulating..." : "Run Simulation"}
                  </Button>
                </div>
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
                      Smooth progression. Much safer.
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

              {/* Maximum Level */}
              <div className="space-y-2">
                <Label htmlFor="maxLevel">Maximum Level</Label>
                <div className="grid grid-cols-3 gap-3">
                  {(mode === "normal" ? [6, 7, 8] : [8, 9, 10]).map((level) => {
                    const levelMultipliers = mode === "normal"
                      ? LEVEL_MULTIPLIERS.normal[level as 6 | 7 | 8]
                      : LEVEL_MULTIPLIERS.turtle[level as 8 | 9 | 10];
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
                    Minimum: ₦{minBankroll.toLocaleString()} for {maxLevel} levels in {mode} mode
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
                    Base stake per level
                  </div>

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
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {trackers.map((tracker) => (
            <Card
              key={tracker.id}
              className="cursor-pointer hover:shadow-lg transition-shadow"
              onClick={() => navigate({ to: `/dashboard/edidangle/${tracker.id}` })}
            >
              <CardHeader>
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-xl">{tracker.name}</CardTitle>
                    {tracker.mode === "turtle" && (
                      <span className="text-xl" title="Turtle Mode">🐢</span>
                    )}
                    {tracker.mode === "normal" && (
                      <span className="text-xl" title="Normal Mode">🔥</span>
                    )}
                  </div>
                  {tracker.is_active && (
                    <Badge variant="default" className="bg-green-500">
                      Active
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  Level {tracker.current_level} • {tracker.total_bets} bets
                  {tracker.mode && tracker.max_level && (
                    <span className="text-muted-foreground"> • {tracker.mode === "turtle" ? "Turtle" : "Normal"} {tracker.max_level}L</span>
                  )}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Current Bankroll:</span>
                    <span className="font-semibold">{formatCurrency(tracker.current_bankroll)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Total Profit:</span>
                    <span
                      className={`font-semibold ${
                        tracker.total_profit > 0 ? "text-green-600" : tracker.total_profit < 0 ? "text-red-600" : ""
                      }`}
                    >
                      {tracker.total_profit > 0 ? "+" : ""}
                      {formatCurrency(tracker.total_profit)}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t">
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-muted-foreground">Win Rate:</span>
                    <span className="font-medium">{getWinRate(tracker)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">ROI:</span>
                    <span className="font-medium">{getROI(tracker)}</span>
                  </div>
                </div>

                <div className="flex gap-2 text-xs">
                  <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
                    {tracker.wins}W
                  </Badge>
                  <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">
                    {tracker.losses}L
                  </Badge>
                  <Badge variant="outline" className="bg-gray-100 text-gray-700 border-gray-300">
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
