import { createFileRoute, Link } from "@tanstack/react-router";
import { getRolloverTracker, type RolloverTracker, type RolloverBet } from "@/lib/rollover.functions";
import { ArrowLeft, TrendingUp, Flame, Skull } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/dashboard/rollover/$trackerId")({
  loader: async ({ params }) => {
    const data = await getRolloverTracker({ data: { trackerId: params.trackerId } });
    return data;
  },
  component: RolloverDetailPage,
});

function RolloverDetailPage() {
  const { tracker, bets } = Route.useLoaderData();

  const formatCurrency = (num: number) => {
    return `₦${num.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  };

  const getROI = () => {
    if (tracker.starting_balance === 0) return "0%";
    const roi = ((tracker.current_balance - tracker.starting_balance) / tracker.starting_balance) * 100;
    return `${roi > 0 ? "+" : ""}${roi.toFixed(1)}%`;
  };

  const profitLoss = tracker.current_balance - tracker.starting_balance;
  const isProfit = profitLoss >= 0;
  const hasGoal = tracker.target_amount && tracker.target_amount > 0;
  const progress = hasGoal 
    ? Math.min((tracker.current_balance / tracker.target_amount!) * 100, 100)
    : 0;
  const isGoalReached = tracker.target_reached_at !== null;

  return (
    <div className="min-h-screen p-4 sm:p-6 lg:p-8">
      {/* Back Button */}
      <Link
        to="/dashboard/rollover"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-6"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Rollovers
      </Link>

      {/* Tracker Header */}
      <div className="mb-6">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground flex items-center gap-3">
              {tracker.name}
              {tracker.is_busted ? (
                <span className="rounded-full px-3 py-1 text-sm font-bold bg-destructive/20 text-destructive">
                  💀 BUSTED
                </span>
              ) : (
                <span className="rounded-full px-3 py-1 text-sm font-bold bg-[#10B981]/20 text-[#10B981]">
                  🔥 ACTIVE
                </span>
              )}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {tracker.is_busted
                ? `Busted ${tracker.busted_at ? new Date(tracker.busted_at).toLocaleDateString() : ""}`
                : `Created ${new Date(tracker.created_at).toLocaleDateString()}`}
            </p>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-8">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Current Balance</CardDescription>
            <CardTitle className={`text-xl md:text-2xl ${tracker.is_busted ? "text-destructive" : "text-[#10B981]"}`}>
              {formatCurrency(tracker.current_balance)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Started with {formatCurrency(tracker.starting_balance)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Total Profit/Loss</CardDescription>
            <CardTitle className={`text-xl md:text-2xl ${isProfit ? "text-success" : "text-destructive"}`}>
              {isProfit ? "+" : ""}{formatCurrency(profitLoss)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">ROI: {getROI()}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Record</CardDescription>
            <CardTitle className="text-xl md:text-2xl">
              {tracker.wins}W - {tracker.losses}L - {tracker.voids}V
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">{tracker.total_bets} total bets</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Win Rate</CardDescription>
            <CardTitle className="text-xl md:text-2xl">
              {tracker.total_bets > 0
                ? ((tracker.wins / tracker.total_bets) * 100).toFixed(1)
                : "0.0"}%
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {tracker.wins} of {tracker.total_bets} bets
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Goal Progress Card */}
      {hasGoal && !tracker.is_busted && (
        <Card className="mb-8 border-[#10B981]/30 bg-gradient-to-br from-[#10B981]/5 to-transparent">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {isGoalReached ? (
                <>
                  <span>🎉</span>
                  <span>Goal Reached!</span>
                </>
              ) : (
                <>
                  <TrendingUp className="h-5 w-5 text-[#10B981]" />
                  <span>Goal Progress</span>
                </>
              )}
            </CardTitle>
            <CardDescription>
              {isGoalReached
                ? `Reached ${new Date(tracker.target_reached_at!).toLocaleDateString()}`
                : `${formatCurrency(tracker.current_balance)} / ${formatCurrency(tracker.target_amount!)}`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-4 w-full rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#10B981] to-[#34D399] transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {progress.toFixed(1)}% complete
              {!isGoalReached && tracker.estimated_days && (
                <> • Est. {tracker.estimated_days} days @ {tracker.estimated_avg_odds?.toFixed(2)} avg odds</>
              )}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Selected Pick Card (if no pick selected and active) */}
      {!tracker.selected_pick_id && tracker.is_active && !tracker.is_busted && (
        <Card className="mb-8 border-amber-500/30 bg-gradient-to-br from-amber-500/5 to-transparent">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <span>⚠️</span>
              <span>No Pick Selected</span>
            </CardTitle>
            <CardDescription>
              This tracker is inactive until you select a pick from the admin panel. Once selected, the entire balance will be bet when that pick settles.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {/* Bet History Table */}
              {isGoalReached 
                ? `Reached ${new Date(tracker.target_reached_at!).toLocaleDateString()}` 
                : `Tracking progress to ₦${(tracker.target_amount! / 1000).toFixed(0)}k`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!isGoalReached && (
              <>
                <div className="mb-4">
                  <div className="flex justify-between text-sm mb-2">
                    <span className="font-semibold text-foreground">
                      {formatCurrency(tracker.current_balance)} / {formatCurrency(tracker.target_amount!)}
                    </span>
                    <span className="text-muted-foreground">
                      {progress.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-3 w-full rounded-full bg-secondary overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#10B981] to-[#10B981]/70 transition-all duration-500"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-muted-foreground mb-1">Days Elapsed</p>
                    <p className="font-bold text-foreground">{tracker.total_bets} days</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-1">Estimated Total</p>
                    <p className="font-bold text-foreground">
                      ~{tracker.estimated_days || "?"} days
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-1">Remaining</p>
                    <p className="font-bold text-foreground">
                      ₦{((tracker.target_amount! - tracker.current_balance) / 1000).toFixed(1)}k
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-1">Avg Odds</p>
                    <p className="font-bold text-foreground">
                      {tracker.estimated_avg_odds?.toFixed(2) || "1.15"}x
                    </p>
                  </div>
                </div>
              </>
            )}

            {isGoalReached && (
              <div className="text-center py-6">
                <p className="text-lg font-bold text-[#10B981] mb-2">
                  🏆 Congratulations!
                </p>
                <p className="text-sm text-muted-foreground">
                  You reached your goal of {formatCurrency(tracker.target_amount!)} in {tracker.total_bets} days
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Bet History */}
      <Card>
        <CardHeader>
          <CardTitle>Bet History</CardTitle>
          <CardDescription>Complete rollover transaction history</CardDescription>
        </CardHeader>
        <CardContent>
          {bets.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center">
              <p className="text-sm text-muted-foreground">No bets yet. Waiting for ACC Pick 1...</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Match</TableHead>
                    <TableHead>Pick</TableHead>
                    <TableHead>Odds</TableHead>
                    <TableHead>Stake</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead>Profit</TableHead>
                    <TableHead>Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bets.map((bet) => (
                    <TableRow key={bet.id}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {new Date(bet.slate_date).toLocaleDateString()}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="min-w-[150px]">
                          <p className="font-semibold">{bet.home_team} vs {bet.away_team}</p>
                          <p className="text-muted-foreground">{bet.league}</p>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="whitespace-nowrap">
                          {bet.market}: {bet.selection}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{Number(bet.odds).toFixed(2)}</TableCell>
                      <TableCell className="font-mono text-xs">{formatCurrency(bet.stake)}</TableCell>
                      <TableCell>
                        <span
                          className={`inline-block rounded-full px-2 py-1 text-xs font-semibold ${
                            bet.result === "won"
                              ? "bg-success/20 text-success"
                              : bet.result === "lost"
                                ? "bg-destructive/20 text-destructive"
                                : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {bet.result.toUpperCase()}
                        </span>
                      </TableCell>
                      <TableCell
                        className={`font-mono text-xs ${
                          bet.profit && bet.profit > 0
                            ? "text-success"
                            : bet.profit && bet.profit < 0
                              ? "text-destructive"
                              : "text-muted-foreground"
                        }`}
                      >
                        {bet.profit && bet.profit > 0 ? "+" : ""}{formatCurrency(bet.profit || 0)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{formatCurrency(bet.balance_after || 0)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
