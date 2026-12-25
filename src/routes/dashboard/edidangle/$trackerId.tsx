import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Info, TrendingUp, TrendingDown, ArrowLeft, Calculator, Wallet, Plus, Minus, ChevronDown } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { format } from "date-fns";
import { useState, useMemo, useEffect } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { staffFetch } from "@/lib/staff-fetch";

type EdidangleTracker = {
  id: string;
  name: string;
  starting_bankroll: number;
  current_bankroll: number;
  base_stake: number;
  current_level: number;
  max_level: number;
  mode?: string;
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

type EdidangleBet = {
  id: string;
  tracker_id: string;
  pick_id: string;
  level: number;
  stake: number;
  result: string;
  profit: number;
  bankroll_before: number;
  bankroll_after: number;
  created_at: string;
  settled_at: string | null;
  pick: {
    home_team: string;
    away_team: string;
    selection: string;
    odds: number;
    pick_date: string;
  };
};

type EdidangleTransaction = {
  id: string;
  tracker_id: string;
  type: "deposit" | "withdrawal" | "rebase";
  amount: number;
  bankroll_before: number;
  bankroll_after: number;
  base_stake_before: number | null;
  base_stake_after: number | null;
  note: string | null;
  created_at: string;
};

export const Route = createFileRoute("/dashboard/edidangle/$trackerId")({
  component: EdidangleDetailPage,
  loader: async ({ params }) => {
    const { data: tracker, error: trackerError } = await supabase
      .from("edidangle_trackers")
      .select("*")
      .eq("id", params.trackerId)
      .single();

    if (trackerError) throw trackerError;

    const { data: bets, error: betsError } = await supabase
      .from("edidangle_bets")
      .select(`
        *,
        pick:daily_picks(home_team, away_team, selection, odds, pick_date)
      `)
      .eq("tracker_id", params.trackerId)
      .order("created_at", { ascending: false });

    if (betsError) throw betsError;

    const { data: transactions, error: transactionsError } = await supabase
      .from("edidangle_transactions")
      .select("*")
      .eq("tracker_id", params.trackerId)
      .order("created_at", { ascending: false });

    if (transactionsError) throw transactionsError;

    return { 
      tracker: tracker as EdidangleTracker,
      bets: bets as EdidangleBet[],
      transactions: transactions as EdidangleTransaction[]
    };
  },
});

function EdidangleDetailPage() {
  const { tracker, bets, transactions } = Route.useLoaderData();
  const navigate = useNavigate();
  const [projectionDays, setProjectionDays] = useState<string>("30");
  
  // Deposit/Withdrawal state
  const [depositDialogOpen, setDepositDialogOpen] = useState(false);
  const [depositAmount, setDepositAmount] = useState("");
  const [depositProcessing, setDepositProcessing] = useState(false);
  const [depositError, setDepositError] = useState("");

  // Withdrawal state
  const [withdrawDialogOpen, setWithdrawDialogOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawProcessing, setWithdrawProcessing] = useState(false);
  const [withdrawError, setWithdrawError] = useState("");
  const [withdrawWarning, setWithdrawWarning] = useState<{
    type: "rebase" | "block";
    message: string;
    newBase?: number;
  } | null>(null);

  // Compounding state
  const [compoundingProcessing, setCompoundingProcessing] = useState(false);
  const [compoundingError, setCompoundingError] = useState("");

  // ROI Projection visibility
  const [roiExpanded, setRoiExpanded] = useState(false);

  // History view toggle (bets or transactions)
  const [historyView, setHistoryView] = useState<"bets" | "transactions">("bets");

  // Force scroll to top - aggressive approach
  useEffect(() => {
    // Multiple attempts to ensure scroll happens
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    
    // Also try after next paint
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    });
    
    // And one more after a tiny delay
    setTimeout(() => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }, 10);
  }, [tracker.id]);

  // Dynamic levels based on max_level and mode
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

  const trackerMode = (tracker.mode || "normal") as "normal" | "turtle";
  const multipliers = trackerMode === "normal"
    ? LEVEL_MULTIPLIERS.normal[tracker.max_level as 6 | 7 | 8] || LEVEL_MULTIPLIERS.normal[6]
    : LEVEL_MULTIPLIERS.turtle[tracker.max_level as 8 | 9 | 10] || LEVEL_MULTIPLIERS.turtle[8];
  
  const levels = multipliers.map((mult, idx) => ({
    level: idx + 1,
    multiplier: mult,
    stake: Math.round(tracker.base_stake * mult),
  }));

  // Calculate minimum bankroll needed to maintain current base stake
  const multiplierSum = multipliers.reduce((a, b) => a + b, 0);
  const minimumBankroll = tracker.base_stake * multiplierSum;
  const maxSafeWithdrawal = Math.max(0, tracker.current_bankroll - minimumBankroll);

  // Calculate what base stake WOULD be if compounding were on
  const theoreticalBase = Math.floor(tracker.current_bankroll / multiplierSum);

  // Check if compounding is locked
  const isCompoundingLocked = useMemo(() => {
    if (!tracker.compounding_enabled || !tracker.compounding_enabled_at) {
      return false;
    }
    const enabledAt = new Date(tracker.compounding_enabled_at);
    const unlockAt = new Date(enabledAt.getTime() + 7 * 24 * 60 * 60 * 1000); // 7 days
    return new Date() < unlockAt;
  }, [tracker.compounding_enabled, tracker.compounding_enabled_at]);

  // Calculate days remaining in lock
  const daysRemainingInLock = useMemo(() => {
    if (!isCompoundingLocked || !tracker.compounding_enabled_at) return 0;
    const enabledAt = new Date(tracker.compounding_enabled_at);
    const unlockAt = new Date(enabledAt.getTime() + 7 * 24 * 60 * 60 * 1000);
    const msRemaining = unlockAt.getTime() - new Date().getTime();
    return Math.ceil(msRemaining / (24 * 60 * 60 * 1000));
  }, [isCompoundingLocked, tracker.compounding_enabled_at]);

  const getWinRate = () => {
    if (tracker.total_bets === 0) return "0%";
    return `${Math.round((tracker.wins / tracker.total_bets) * 100)}%`;
  };

  const getROI = () => {
    if (tracker.starting_bankroll === 0) return "0%";
    return `${((tracker.total_profit / tracker.starting_bankroll) * 100).toFixed(1)}%`;
  };

  // Calculate ROI projection based on historical performance
  const roiProjection = useMemo(() => {
    const days = parseInt(projectionDays);
    const totalSettledBets = tracker.wins + tracker.losses; // Don't count voids
    
    if (totalSettledBets === 0) {
      const avgStake = levels[1]?.stake || tracker.base_stake * 3;
      
      return {
        days,
        expectedBets: days,
        expectedBankroll: tracker.current_bankroll,
        expectedProfit: 0,
        expectedROI: 0,
        winRate: 0,
        avgOdds: 2.0,
        avgStake,
        isLowSample: true,
        projectionMethod: "level2-fallback",
      };
    }

    // Historical win rate (excluding voids)
    const winRate = tracker.wins / totalSettledBets;

    // Calculate average odds from bet history
    const wonBets = bets.filter(b => b.result === "won");
    const avgOdds = wonBets.length > 0
      ? wonBets.reduce((sum, bet) => sum + bet.pick.odds, 0) / wonBets.length
      : 2.0; // Default fallback

    // Use ACTUAL historical average stake from bet history (most realistic)
    // Falls back to Level 1 if no bets yet
    const avgStake = bets.length > 0
      ? Math.round(bets.reduce((sum, bet) => sum + bet.stake, 0) / bets.length)
      : tracker.base_stake;
    
    const expectedBets = days;

    // Expected profit per bet
    const expectedProfitPerBet = (winRate * avgStake * (avgOdds - 1)) - ((1 - winRate) * avgStake);

    // Total expected profit over period
    const expectedProfit = expectedProfitPerBet * expectedBets;
    const expectedBankroll = tracker.current_bankroll + expectedProfit;
    const expectedROI = (expectedProfit / tracker.current_bankroll) * 100;

    return {
      days,
      expectedBets,
      expectedBankroll,
      expectedProfit,
      expectedROI,
      winRate: winRate * 100,
      avgOdds,
      avgStake,
      isLowSample: totalSettledBets < 10,
      projectionMethod: bets.length >= 10 ? "historical-average" : "partial-history",
    };
  }, [projectionDays, tracker, bets, levels]);

  const getBetResultBadge = (result: string) => {
    switch (result) {
      case "won":
        return <Badge variant="default" className="bg-green-500">Won</Badge>;
      case "lost":
        return <Badge variant="destructive">Lost</Badge>;
      case "void":
        return <Badge variant="outline">Void</Badge>;
      case "push":
        return <Badge variant="outline">Push</Badge>;
      default:
        return <Badge variant="secondary">Pending</Badge>;
    }
  };

  const handleDeposit = async () => {
    setDepositError("");
    const amount = Number(depositAmount);

    if (!depositAmount || amount <= 0) {
      setDepositError("Please enter a valid amount");
      return;
    }

    if (amount < 100) {
      setDepositError("Minimum deposit is ₦100");
      return;
    }

    setDepositProcessing(true);
    try {
      const response = await staffFetch("/api/edidangle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deposit",
          trackerId: tracker.id,
          amount,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to deposit");
      }

      setDepositDialogOpen(false);
      setDepositAmount("");
      window.location.reload(); // Reload to show updated tracker
    } catch (err) {
      setDepositError(err instanceof Error ? err.message : "Failed to deposit");
    } finally {
      setDepositProcessing(false);
    }
  };

  // Validate withdrawal amount and show warnings
  const validateWithdrawal = (amount: number) => {
    setWithdrawWarning(null);
    
    if (amount <= 0) return;

    const remainingBankroll = tracker.current_bankroll - amount;
    
    // Check if remaining bankroll can cover the full ladder
    if (remainingBankroll < minimumBankroll) {
      // Calculate what the new base would need to be
      const newBase = Math.floor(remainingBankroll / multiplierSum);
      
      if (newBase < 100) {
        // Would go below minimum - block it
        setWithdrawWarning({
          type: "block",
          message: `Cannot withdraw this amount. It would require lowering your base stake to ₦${newBase}, which is below the minimum of ₦100.`,
        });
      } else {
        // Show rebase option
        setWithdrawWarning({
          type: "rebase",
          message: `Withdrawing ₦${amount.toLocaleString()} will lower your base stake from ₦${tracker.base_stake.toLocaleString()} to ₦${newBase.toLocaleString()}. All level stakes will be reduced proportionally.`,
          newBase,
        });
      }
    }
  };

  const handleWithdraw = async (acceptRebase: boolean = false) => {
    setWithdrawError("");
    const amount = Number(withdrawAmount);

    if (!withdrawAmount || amount <= 0) {
      setWithdrawError("Please enter a valid amount");
      return;
    }

    if (amount < 100) {
      setWithdrawError("Minimum withdrawal is ₦100");
      return;
    }

    if (amount > tracker.current_bankroll) {
      setWithdrawError("Cannot withdraw more than current bankroll");
      return;
    }

    // If there's a blocking warning, don't proceed
    if (withdrawWarning?.type === "block" && !acceptRebase) {
      return;
    }

    setWithdrawProcessing(true);
    try {
      const response = await staffFetch("/api/edidangle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "withdraw",
          trackerId: tracker.id,
          amount,
          acceptRebase,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to withdraw");
      }

      setWithdrawDialogOpen(false);
      setWithdrawAmount("");
      setWithdrawWarning(null);
      window.location.reload(); // Reload to show updated tracker
    } catch (err) {
      setWithdrawError(err instanceof Error ? err.message : "Failed to withdraw");
    } finally {
      setWithdrawProcessing(false);
    }
  };

  const handleCompoundingToggle = async () => {
    setCompoundingError("");

    // If trying to turn OFF and it's locked, block it
    if (tracker.compounding_enabled && isCompoundingLocked) {
      setCompoundingError(`Compounding is locked for ${daysRemainingInLock} more day${daysRemainingInLock > 1 ? 's' : ''}. You must keep it enabled for 7 days after turning it on.`);
      return;
    }

    const newState = !tracker.compounding_enabled;

    setCompoundingProcessing(true);
    try {
      const response = await staffFetch("/api/edidangle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_compounding",
          trackerId: tracker.id,
          enabled: newState,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to toggle compounding");
      }

      window.location.reload(); // Reload to show updated tracker
    } catch (err) {
      setCompoundingError(err instanceof Error ? err.message : "Failed to toggle compounding");
    } finally {
      setCompoundingProcessing(false);
    }
  };

  return (
    <div className="container mx-auto py-4 px-4 sm:py-6 sm:px-6 lg:py-8 lg:px-8 space-y-6">
      {/* Header - Mobile Optimized */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          {/* Left: Back + Title */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate({ to: "/dashboard/edidangle" })}
              className="gap-2 flex-shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-xl sm:text-2xl md:text-3xl font-bold truncate">{tracker.name}</h1>
              {tracker.mode === "turtle" && (
                <span className="text-xl sm:text-2xl flex-shrink-0" title="Turtle Mode">🐢</span>
              )}
              {tracker.mode === "normal" && (
                <span className="text-xl sm:text-2xl flex-shrink-0" title="Normal Mode">🔥</span>
              )}
            </div>
          </div>
          
          {/* Right: Mode Badge */}
          <Badge variant="outline" className="flex-shrink-0">
            {tracker.mode === "turtle" ? "Turtle" : "Normal"}
          </Badge>
        </div>
        
        {/* Meta info below */}
        <p className="text-sm text-muted-foreground">
          Created {format(new Date(tracker.created_at), "PPP")}
          {tracker.mode !== "turtle" && ` • ${tracker.max_level} Levels`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Current Bankroll</CardDescription>
            <CardTitle className="text-xl md:text-2xl">{formatCurrency(tracker.current_bankroll)}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Started with {formatCurrency(tracker.starting_bankroll)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Total Profit</CardDescription>
            <div className="flex items-center gap-2">
              {tracker.total_profit >= 0 ? (
                <TrendingUp className="w-4 h-4 md:w-5 md:h-5 text-green-600" />
              ) : (
                <TrendingDown className="w-4 h-4 md:w-5 md:h-5 text-red-600" />
              )}
              <CardTitle className={`text-xl md:text-2xl ${
                tracker.total_profit >= 0 ? "text-green-600" : "text-red-600"
              }`}>
                {tracker.total_profit > 0 ? "+" : ""}{formatCurrency(tracker.total_profit)}
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className={`text-xs ${
              tracker.total_profit >= 0 ? "text-green-600/70" : "text-red-600/70"
            }`}>
              ROI: {getROI()}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              {tracker.mode === "turtle" ? "Next Stake (5%)" : "Current Level"}
            </CardDescription>
            <CardTitle className="text-xl md:text-2xl">
              {tracker.mode === "turtle" 
                ? formatCurrency(
                    tracker.compounding_enabled 
                      ? Math.round(tracker.current_bankroll * 0.05)
                      : Math.round(tracker.starting_bankroll * 0.05)
                  )
                : `Level ${tracker.current_level}`
              }
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {tracker.mode === "turtle"
                ? (tracker.compounding_enabled ? "Compounding enabled" : "Fixed 5% stake")
                : `Next stake: ${formatCurrency(levels[tracker.current_level - 1]?.stake || 0)}`
              }
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Win Rate</CardDescription>
            <CardTitle className="text-xl md:text-2xl">{getWinRate()}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2 text-xs">
              <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">{tracker.wins}W</Badge>
              <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">{tracker.losses}L</Badge>
              <Badge variant="outline" className="bg-gray-100 text-gray-700 border-gray-300">{tracker.voids}V</Badge>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Manage Funds Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wallet className="w-5 h-5" />
            Manage Funds
          </CardTitle>
          <CardDescription>
            Add or withdraw money from this tracker
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Dialog open={depositDialogOpen} onOpenChange={setDepositDialogOpen}>
              <Button 
                variant="default" 
                className="w-full"
                onClick={() => setDepositDialogOpen(true)}
              >
                <Plus className="w-4 h-4 mr-2" />
                Deposit
              </Button>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Deposit Funds</DialogTitle>
                  <DialogDescription>
                    Add money to your tracker's bankroll
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-4">
                  {depositError && (
                    <Alert variant="destructive">
                      <AlertDescription>{depositError}</AlertDescription>
                    </Alert>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="depositAmount">Amount (₦)</Label>
                    <Input
                      id="depositAmount"
                      type="number"
                      min="100"
                      step="100"
                      placeholder="e.g., 5000"
                      value={depositAmount}
                      onChange={(e) => setDepositAmount(e.target.value)}
                      disabled={depositProcessing}
                    />
                    <p className="text-xs text-muted-foreground">
                      Minimum: ₦100
                    </p>
                  </div>

                  <div className="p-3 bg-muted rounded-lg space-y-1 text-sm">
                    <p><strong>Current Bankroll:</strong> {formatCurrency(tracker.current_bankroll)}</p>
                    {depositAmount && Number(depositAmount) > 0 && (
                      <p><strong>New Bankroll:</strong> {formatCurrency(tracker.current_bankroll + Number(depositAmount))}</p>
                    )}
                  </div>

                  {!tracker.compounding_enabled && depositAmount && Number(depositAmount) > 0 && (
                    <Alert>
                      <Info className="h-4 w-4" />
                      <AlertDescription>
                        💡 Your base stake will not change. Consider turning on compounding to use your full bankroll.
                      </AlertDescription>
                    </Alert>
                  )}
                </div>

                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setDepositDialogOpen(false);
                      setDepositAmount("");
                      setDepositError("");
                    }}
                    disabled={depositProcessing}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleDeposit}
                    disabled={depositProcessing || !depositAmount || Number(depositAmount) <= 0}
                  >
                    {depositProcessing ? "Processing..." : "Confirm Deposit"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog open={withdrawDialogOpen} onOpenChange={setWithdrawDialogOpen}>
              <Button 
                variant="outline" 
                className="w-full"
                onClick={() => setWithdrawDialogOpen(true)}
                disabled={tracker.current_level !== 1}
              >
                <Minus className="w-4 h-4 mr-2" />
                Withdraw
              </Button>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Withdraw Funds</DialogTitle>
                  <DialogDescription>
                    Remove money from your tracker's bankroll
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-4">
                  {/* Level Check Warning */}
                  {tracker.current_level !== 1 && (
                    <Alert variant="destructive">
                      <AlertDescription>
                        ❌ Withdrawals are only allowed at Level 1. You're currently at Level {tracker.current_level}.
                      </AlertDescription>
                    </Alert>
                  )}

                  {withdrawError && (
                    <Alert variant="destructive">
                      <AlertDescription>{withdrawError}</AlertDescription>
                    </Alert>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="withdrawAmount">Amount (₦)</Label>
                    <Input
                      id="withdrawAmount"
                      type="number"
                      min="100"
                      max={tracker.current_bankroll}
                      step="100"
                      placeholder="e.g., 2000"
                      value={withdrawAmount}
                      onChange={(e) => {
                        setWithdrawAmount(e.target.value);
                        validateWithdrawal(Number(e.target.value));
                      }}
                      disabled={withdrawProcessing || tracker.current_level !== 1}
                    />
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Available: {formatCurrency(tracker.current_bankroll)}</span>
                      {maxSafeWithdrawal > 0 && (
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() => {
                            setWithdrawAmount(maxSafeWithdrawal.toString());
                            validateWithdrawal(maxSafeWithdrawal);
                          }}
                        >
                          Max safe: {formatCurrency(maxSafeWithdrawal)}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3 bg-muted rounded-lg space-y-1 text-sm">
                    <p><strong>Current Bankroll:</strong> {formatCurrency(tracker.current_bankroll)}</p>
                    <p><strong>Current Base Stake:</strong> {formatCurrency(
                      tracker.mode === "turtle" 
                        ? (tracker.compounding_enabled 
                            ? Math.round(tracker.current_bankroll * 0.05)
                            : Math.round(tracker.starting_bankroll * 0.05))
                        : tracker.base_stake
                    )}</p>
                    <p><strong>Minimum Bankroll Needed:</strong> {formatCurrency(minimumBankroll)}</p>
                    {withdrawAmount && Number(withdrawAmount) > 0 && (
                      <>
                        <p className="pt-2 border-t"><strong>After Withdrawal:</strong></p>
                        <p>New Bankroll: {formatCurrency(tracker.current_bankroll - Number(withdrawAmount))}</p>
                      </>
                    )}
                  </div>

                  {/* Rebase Warning */}
                  {withdrawWarning?.type === "rebase" && (
                    <Alert>
                      <Info className="h-4 w-4" />
                      <AlertDescription>
                        <div className="space-y-2">
                          <p className="font-semibold">⚠️ Base Stake Will Be Lowered</p>
                          <p className="text-sm">{withdrawWarning.message}</p>
                          <div className="text-xs text-muted-foreground">
                            New stakes: 
                            {multipliers.slice(0, 3).map((mult, i) => (
                              <span key={i}> L{i+1}: {formatCurrency(Math.round((withdrawWarning.newBase || 0) * mult))}</span>
                            ))}...
                          </div>
                        </div>
                      </AlertDescription>
                    </Alert>
                  )}

                  {/* Block Warning */}
                  {withdrawWarning?.type === "block" && (
                    <Alert variant="destructive">
                      <AlertDescription>
                        {withdrawWarning.message}
                      </AlertDescription>
                    </Alert>
                  )}
                </div>

                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setWithdrawDialogOpen(false);
                      setWithdrawAmount("");
                      setWithdrawError("");
                      setWithdrawWarning(null);
                    }}
                    disabled={withdrawProcessing}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => handleWithdraw(withdrawWarning?.type === "rebase")}
                    disabled={
                      withdrawProcessing || 
                      !withdrawAmount || 
                      Number(withdrawAmount) <= 0 ||
                      tracker.current_level !== 1 ||
                      withdrawWarning?.type === "block"
                    }
                    variant={withdrawWarning?.type === "rebase" ? "destructive" : "default"}
                  >
                    {withdrawProcessing ? "Processing..." : 
                     withdrawWarning?.type === "rebase" ? "Accept & Lower Base" : 
                     "Confirm Withdrawal"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </CardContent>
      </Card>

      {/* Compounding Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Compounding
          </CardTitle>
          <CardDescription>
            Automatically increase your base stake as your bankroll grows
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {compoundingError && (
            <Alert variant="destructive">
              <AlertDescription>{compoundingError}</AlertDescription>
            </Alert>
          )}

          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label htmlFor="compounding-toggle" className="text-base font-semibold">
                Compounding {tracker.compounding_enabled ? "ON" : "OFF"}
              </Label>
              <p className="text-sm text-muted-foreground">
                {tracker.compounding_enabled 
                  ? "Base stake increases on wins at Level 1" 
                  : "Base stake stays fixed at current amount"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {isCompoundingLocked && (
                <span className="text-xs text-muted-foreground">
                  🔒 {daysRemainingInLock}d
                </span>
              )}
              <Switch
                id="compounding-toggle"
                checked={tracker.compounding_enabled}
                onCheckedChange={handleCompoundingToggle}
                disabled={compoundingProcessing || (tracker.compounding_enabled && isCompoundingLocked)}
              />
            </div>
          </div>

          {isCompoundingLocked && (
            <Alert>
              <Info className="h-4 w-4" />
              <AlertDescription>
                Compounding is locked for {daysRemainingInLock} more day{daysRemainingInLock > 1 ? 's' : ''}. 
                You must keep it enabled for 7 days after turning it on.
              </AlertDescription>
            </Alert>
          )}

          <div className="p-4 bg-muted rounded-lg space-y-3 relative">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted-foreground mb-1">Current Base Stake</p>
                <p className="text-xl font-bold">{formatCurrency(
                  tracker.mode === "turtle" 
                    ? (tracker.compounding_enabled 
                        ? Math.round(tracker.current_bankroll * 0.05)
                        : Math.round(tracker.starting_bankroll * 0.05))
                    : tracker.base_stake
                )}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">Current Bankroll</p>
                <p className="text-xl font-bold">{formatCurrency(tracker.current_bankroll)}</p>
              </div>
            </div>

            {!tracker.compounding_enabled && theoreticalBase > tracker.base_stake && (
              <div className="pt-3 border-t">
                <p className="text-sm font-medium mb-2">If compounding were ON:</p>
                <div className="space-y-1 text-sm">
                  <p>Base Stake would be: <strong>{formatCurrency(theoreticalBase)}</strong></p>
                  <p className="text-green-600">
                    ↑ +{Math.round(((theoreticalBase - tracker.base_stake) / tracker.base_stake) * 100)}% higher stakes
                  </p>
                </div>
              </div>
            )}

            {tracker.compounding_enabled && tracker.current_level !== 1 && (
              <Alert>
                <Info className="h-4 w-4" />
                <AlertDescription>
                  Base stake will recalculate on your next win when you return to Level 1.
                </AlertDescription>
              </Alert>
            )}

            {/* Info Icon - Bottom Right */}
            <Popover>
              <PopoverTrigger asChild>
                <button className="absolute bottom-2 right-2 p-1.5 rounded-full hover:bg-background transition-colors">
                  <Info className="h-4 w-4 text-primary" />
                </button>
              </PopoverTrigger>
              <PopoverContent 
                className="w-80 sm:w-96" 
                align="end" 
                alignOffset={-20}
                side="top" 
                sideOffset={8}
              >
                <div className="space-y-2">
                  <h4 className="font-semibold text-sm">How it works:</h4>
                  <ul className="text-xs space-y-1.5 text-muted-foreground">
                    <li>• Base only increases, never decreases (protects you on losses)</li>
                    <li>• All level stakes scale automatically with the new base</li>
                    <li>• Works with deposits and withdrawals</li>
                    <li>• Can turn ON anytime, but stays ON for minimum 7 days</li>
                  </ul>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </CardContent>
      </Card>

      {/* ROI Projection Toggle Panel */}
      <div className="relative">
        <button
          onClick={() => setRoiExpanded(!roiExpanded)}
          className="w-full py-3 px-4 bg-card border border-border rounded-lg transition-colors flex items-center justify-between group"
        >
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-primary" />
            <span className="font-semibold text-sm">ROI Projection</span>
          </div>
          <ChevronDown 
            className={`w-4 h-4 text-muted-foreground transition-transform duration-200 ${
              roiExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {/* ROI Projection Card (Collapsible) */}
      {roiExpanded && (
        <Card className="animate-in slide-in-from-top-2 duration-200">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Calculator className="w-5 h-5" />
                  ROI Projection
                </CardTitle>
                <CardDescription>
                  Expected returns based on your historical performance
                </CardDescription>
              </div>
              <ToggleGroup 
                type="single" 
                value={projectionDays} 
                onValueChange={(value) => value && setProjectionDays(value)}
                className="gap-1"
              >
                <ToggleGroupItem value="14" size="sm">14d</ToggleGroupItem>
                <ToggleGroupItem value="30" size="sm">30d</ToggleGroupItem>
                <ToggleGroupItem value="90" size="sm">90d</ToggleGroupItem>
                <ToggleGroupItem value="183" size="sm">183d</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {roiProjection.isLowSample && (
            <Alert>
              <Info className="h-4 w-4" />
              <AlertDescription>
                Projection accuracy improves with more historical data. Currently based on {tracker.wins + tracker.losses} settled bets.
              </AlertDescription>
            </Alert>
          )}

          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Expected Bets</p>
              <p className="text-2xl font-bold">{roiProjection.expectedBets}</p>
              <p className="text-xs text-muted-foreground">Over {roiProjection.days} days</p>
            </div>

            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Expected Bankroll</p>
              <p className="text-2xl font-bold">{formatCurrency(roiProjection.expectedBankroll)}</p>
              <p className={`text-xs ${roiProjection.expectedProfit >= 0 ? "text-green-600" : "text-red-600"}`}>
                {roiProjection.expectedProfit > 0 ? "+" : ""}{formatCurrency(roiProjection.expectedProfit)}
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Expected ROI</p>
              <p className={`text-2xl font-bold ${roiProjection.expectedROI >= 0 ? "text-green-600" : "text-red-600"}`}>
                {roiProjection.expectedROI > 0 ? "+" : ""}{roiProjection.expectedROI.toFixed(1)}%
              </p>
              <p className="text-xs text-muted-foreground">Based on current bankroll</p>
            </div>

            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Assumptions</p>
              <p className="text-sm font-medium">{roiProjection.winRate.toFixed(1)}% win rate</p>
              <p className="text-xs text-muted-foreground">Avg odds: {roiProjection.avgOdds.toFixed(2)}</p>
            </div>
          </div>

          <div className="pt-2 border-t">
            <p className="text-xs text-muted-foreground">
              <strong>Note:</strong> Projections use {
                roiProjection.projectionMethod === "historical-average" 
                  ? "your actual average stake from past bets"
                  : roiProjection.projectionMethod === "partial-history"
                  ? `your average stake (${formatCurrency(roiProjection.avgStake)}) from ${bets.length} bets so far`
                  : `Level 2 stake (${formatCurrency(roiProjection.avgStake)}) as baseline estimate`
              } and assumes 1 bet per day. 
              Actual results vary based on winning/losing streaks and level progression.
            </p>
          </div>
        </CardContent>
      </Card>
      )}

      {/* Betting Levels - Hide for Turtle mode */}
      {tracker.mode !== "turtle" && (
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                Betting Levels
                <span className="text-xl">🔥</span>
              </CardTitle>
              <CardDescription>
                Your {tracker.max_level} progressive stake levels based on ₦{tracker.base_stake.toLocaleString()} base
              </CardDescription>
            </div>
            <Badge variant="outline">Normal Mode</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className={`grid grid-cols-2 md:grid-cols-3 gap-3 ${tracker.max_level === 8 ? 'lg:grid-cols-4' : 'lg:grid-cols-6'}`}>
            {levels.map((level) => (
              <div
                key={level.level}
                className={`p-4 rounded-lg border-2 text-center ${
                  level.level === tracker.current_level
                    ? "border-primary bg-primary/5"
                    : "border-muted"
                }`}
              >
                <p className="text-sm font-medium text-muted-foreground mb-1">Level {level.level}</p>
                <p className="text-lg font-bold">{formatCurrency(level.stake)}</p>
                <p className="text-xs text-muted-foreground mt-1">×{level.multiplier}</p>
                {level.level === tracker.current_level && (
                  <Badge variant="default" className="mt-2 text-xs">Current</Badge>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>History</CardTitle>
              <CardDescription>
                {historyView === "bets" 
                  ? `${tracker.total_bets} total bets placed`
                  : `${transactions.length} transactions`
                }
              </CardDescription>
            </div>
            
            {/* Toggle between Bet History and Transaction History */}
            <ToggleGroup 
              type="single" 
              value={historyView} 
              onValueChange={(value) => value && setHistoryView(value as "bets" | "transactions")}
              className="gap-1"
            >
              <ToggleGroupItem value="bets" size="sm">Bets</ToggleGroupItem>
              <ToggleGroupItem value="transactions" size="sm">Transactions</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </CardHeader>
        <CardContent>
          {historyView === "bets" ? (
            // BET HISTORY VIEW
            bets.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                No bets yet. Waiting for picks to be settled.
              </div>
            ) : (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Match</TableHead>
                      <TableHead>Selection</TableHead>
                      <TableHead>Level</TableHead>
                      <TableHead>Stake</TableHead>
                      <TableHead>Result</TableHead>
                      <TableHead>Profit</TableHead>
                      <TableHead>Bankroll</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bets.map((bet) => (
                      <TableRow key={bet.id}>
                        <TableCell className="text-sm">
                          {format(new Date(bet.pick.pick_date), "MMM d, yyyy")}
                        </TableCell>
                        <TableCell className="font-medium">
                          {bet.pick.home_team} vs {bet.pick.away_team}
                        </TableCell>
                        <TableCell className="text-sm">{bet.pick.selection}</TableCell>
                        <TableCell>
                          <Badge variant="outline">Level {bet.level}</Badge>
                        </TableCell>
                        <TableCell className="font-mono">{formatCurrency(bet.stake)}</TableCell>
                        <TableCell>{getBetResultBadge(bet.result)}</TableCell>
                        <TableCell className={`font-mono ${
                          bet.profit > 0 ? "text-green-600" : bet.profit < 0 ? "text-red-600" : ""
                        }`}>
                          {bet.profit > 0 ? "+" : ""}{formatCurrency(bet.profit)}
                        </TableCell>
                        <TableCell className="font-mono">{formatCurrency(bet.bankroll_after)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )
          ) : (
            // TRANSACTION HISTORY VIEW
            transactions.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                No transactions yet. Deposits and withdrawals will appear here.
              </div>
            ) : (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Bankroll Before</TableHead>
                      <TableHead>Bankroll After</TableHead>
                      <TableHead>Base Stake Change</TableHead>
                      <TableHead>Note</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transactions.map((txn) => (
                      <TableRow key={txn.id}>
                        <TableCell className="text-sm">
                          {format(new Date(txn.created_at), "MMM d, yyyy h:mm a")}
                        </TableCell>
                        <TableCell>
                          <Badge 
                            variant="outline"
                            className={
                              txn.type === "deposit" ? "bg-green-50 text-green-700 border-green-200" :
                              txn.type === "withdrawal" ? "bg-red-50 text-red-700 border-red-200" :
                              "bg-blue-50 text-blue-700 border-blue-200"
                            }
                          >
                            {txn.type === "deposit" ? "Deposit" :
                             txn.type === "withdrawal" ? "Withdrawal" :
                             "Rebase"}
                          </Badge>
                        </TableCell>
                        <TableCell className={`font-mono font-medium ${
                          txn.type === "deposit" ? "text-green-600" :
                          txn.type === "withdrawal" ? "text-red-600" :
                          ""
                        }`}>
                          {txn.type === "deposit" ? "+" : txn.type === "withdrawal" ? "-" : ""}
                          {formatCurrency(txn.amount)}
                        </TableCell>
                        <TableCell className="font-mono">{formatCurrency(txn.bankroll_before)}</TableCell>
                        <TableCell className="font-mono">{formatCurrency(txn.bankroll_after)}</TableCell>
                        <TableCell className="font-mono text-sm">
                          {txn.base_stake_before && txn.base_stake_after ? (
                            txn.base_stake_before !== txn.base_stake_after ? (
                              <span className={txn.base_stake_after > txn.base_stake_before ? "text-green-600" : "text-red-600"}>
                                {formatCurrency(txn.base_stake_before)} → {formatCurrency(txn.base_stake_after)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">No change</span>
                            )
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground max-w-xs truncate">
                          {txn.note || "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )
          )}
        </CardContent>
      </Card>
    </div>
  );
}
