import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Trophy, Calendar, Target } from "lucide-react";
import { getHandicapBoard, getHandicapHistory, getHandicapStats } from "@/lib/handicaps.functions";
import { format } from "date-fns";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";

export const Route = createFileRoute("/dashboard/handicaps")({
  component: HandicapsPage,
  loader: async () => {
    const [board, history, stats] = await Promise.all([
      getHandicapBoard(),
      getHandicapHistory(),
      getHandicapStats(),
    ]);

    return { board, history, stats };
  },
});

function HandicapsPage() {
  const { board, history, stats } = Route.useLoaderData();
  const { timeRemaining } = useAutoRefresh();

  if (!board) {
    return (
      <div className="container mx-auto py-8 px-4">
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">Handicap Accumulators</h1>
          <p className="text-muted-foreground">
            2-game Asian handicap accumulator • ₦1,000 stake • 1.3x - 1.7x odds
          </p>
        </div>

        <Alert>
          <Target className="h-4 w-4" />
          <AlertDescription>
            No handicap accumulator available today. Check back later or try again tomorrow.
          </AlertDescription>
        </Alert>

        {stats.totalBets > 0 && (
          <div className="mt-8">
            <h2 className="text-xl font-semibold mb-4">Overall Performance</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Card>
                <CardHeader className="pb-3">
                  <CardDescription>Total Bets</CardDescription>
                  <CardTitle className="text-2xl">{stats.totalBets}</CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-3">
                  <CardDescription>Win Rate</CardDescription>
                  <CardTitle className="text-2xl text-green-600">
                    {stats.winRate}%
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-3">
                  <CardDescription>Total Profit</CardDescription>
                  <CardTitle className="text-2xl">
                    ₦{stats.totalProfit.toFixed(0)}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-3">
                  <CardDescription>ROI</CardDescription>
                  <CardTitle className="text-2xl">{stats.roi}%</CardTitle>
                </CardHeader>
              </Card>
            </div>
          </div>
        )}

        {history && history.length > 0 && (
          <div className="mt-8">
            <h2 className="text-xl font-semibold mb-4">Past Accumulators</h2>
            <HistoryTable history={history} />
          </div>
        )}
      </div>
    );
  }

  const { accumulator, picks } = board;
  const potentialProfit = accumulator.stake * accumulator.combined_odds - accumulator.stake;

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Today's Handicap Accumulator</h1>
        <p className="text-muted-foreground">
          2-game Asian handicap • Both must win • ₦{accumulator.stake.toLocaleString()} stake
        </p>
        <p className="text-sm text-muted-foreground mt-1">
          Auto-refresh: {timeRemaining}
        </p>
      </div>

      <Card className="mb-8 border-2 border-primary">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-2xl">Combined Accumulator</CardTitle>
              <CardDescription>Both picks must win to collect profit</CardDescription>
            </div>
            <StatusBadge status={accumulator.status} />
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            <div>
              <p className="text-sm text-muted-foreground mb-1">Combined Odds</p>
              <p className="text-3xl font-bold">{accumulator.combined_odds.toFixed(2)}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground mb-1">Stake</p>
              <p className="text-3xl font-bold">₦{accumulator.stake.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground mb-1">Potential Profit</p>
              <p className="text-3xl font-bold text-green-600">
                ₦{potentialProfit.toFixed(0)}
              </p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground mb-1">Total Return</p>
              <p className="text-3xl font-bold">
                ₦{(accumulator.stake * accumulator.combined_odds).toFixed(0)}
              </p>
            </div>
          </div>

          {accumulator.status === "won" && (
            <Alert className="mt-6 bg-green-50 border-green-200">
              <Trophy className="h-4 w-4 text-green-600" />
              <AlertDescription className="text-green-800">
                Accumulator Won! Profit: ₦{accumulator.profit?.toFixed(0)}
              </AlertDescription>
            </Alert>
          )}

          {accumulator.status === "lost" && (
            <Alert className="mt-6 bg-red-50 border-red-200">
              <AlertDescription className="text-red-800">
                Accumulator Lost. Better luck next time!
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <div className="mb-8">
        <h2 className="text-xl font-semibold mb-4">Individual Picks</h2>
        <div className="grid md:grid-cols-2 gap-6">
          {picks.map((pick: any, index: number) => (
            <Card key={pick.id} className="relative">
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <Badge variant="outline">Pick {index + 1}</Badge>
                      <Badge variant="secondary">{pick.sport_title}</Badge>
                    </div>
                    <CardTitle className="text-lg mb-1">
                      {pick.home_team} vs {pick.away_team}
                    </CardTitle>
                    <CardDescription className="text-sm">
                      <Calendar className="inline h-3 w-3 mr-1" />
                      {format(new Date(pick.commence_time), "MMM dd, yyyy • h:mm a")}
                    </CardDescription>
                  </div>
                  <StatusBadge status={pick.status} />
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="bg-primary/5 rounded-lg p-4">
                    <p className="text-sm text-muted-foreground mb-1">Betting On</p>
                    <p className="text-xl font-bold mb-3">
                      {pick.team} +{pick.handicap}
                    </p>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <p className="text-xs text-muted-foreground">Odds</p>
                        <p className="text-lg font-semibold">{pick.odds.toFixed(2)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Confidence</p>
                        <p className="text-lg font-semibold">{pick.confidence}%</p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Bookmaker</span>
                    <span className="font-medium">{pick.bookmaker}</span>
                  </div>

                  {pick.final_score && (
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Final Score</span>
                      <span className="font-medium">{pick.final_score}</span>
                    </div>
                  )}

                  <Alert className="bg-blue-50 border-blue-200">
                    <Target className="h-4 w-4 text-blue-600" />
                    <AlertDescription className="text-xs text-blue-800">
                      Wins if {pick.team} doesn't lose by more than {pick.handicap} goals
                    </AlertDescription>
                  </Alert>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <Separator className="my-8" />

      <Card className="mb-8">
        <CardHeader>
          <CardTitle>Asian Handicap Strategy</CardTitle>
          <CardDescription>How this system works</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <h4 className="font-semibold mb-2">What is Asian Handicap?</h4>
            <p className="text-sm text-muted-foreground">
              Asian handicap gives the underdog a head start. A +2.5 handicap means the team starts with a 2.5 goal advantage.
              They win the bet even if they lose the match by up to 2 goals.
            </p>
          </div>
          <div>
            <h4 className="font-semibold mb-2">Why +2.5 and +3.5?</h4>
            <p className="text-sm text-muted-foreground">
              These handicaps provide a large safety cushion. Most soccer games don't exceed 3-4 goal differences,
              making these bets relatively safe while maintaining decent odds (1.15-1.3).
            </p>
          </div>
          <div>
            <h4 className="font-semibold mb-2">Accumulator Strategy</h4>
            <p className="text-sm text-muted-foreground">
              By combining 2 picks, we achieve better combined odds (typically 1.3x - 1.7x) while maintaining
              a strong probability of success. Both picks must win for the accumulator to pay out.
            </p>
          </div>
        </CardContent>
      </Card>

      {stats.totalBets > 0 && (
        <div className="mb-8">
          <h2 className="text-xl font-semibold mb-4">Overall Performance</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="pb-3">
                <CardDescription>Total Bets</CardDescription>
                <CardTitle className="text-2xl">{stats.totalBets}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-3">
                <CardDescription>Win Rate</CardDescription>
                <CardTitle className="text-2xl text-green-600">
                  {stats.winRate}%
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-3">
                <CardDescription>Total Profit</CardDescription>
                <CardTitle className="text-2xl">
                  ₦{stats.totalProfit.toFixed(0)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-3">
                <CardDescription>ROI</CardDescription>
                <CardTitle className="text-2xl">{stats.roi}%</CardTitle>
              </CardHeader>
            </Card>
          </div>
        </div>
      )}

      {history && history.length > 0 && (
        <div>
          <h2 className="text-xl font-semibold mb-4">Past Accumulators</h2>
          <HistoryTable history={history} />
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === "won") {
    return (
      <Badge className="bg-green-600 hover:bg-green-700">
        <Trophy className="h-3 w-3 mr-1" />
        Won
      </Badge>
    );
  }

  if (status === "lost") {
    return <Badge variant="destructive">Lost</Badge>;
  }

  return <Badge variant="secondary">Pending</Badge>;
}

function HistoryTable({ history }: { history: any[] }) {
  return (
    <div className="space-y-4">
      {history.slice(0, 10).map((acc: any) => (
        <Card key={acc.id}>
          <CardContent className="py-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-3">
                  <p className="font-semibold">
                    {format(new Date(acc.pick_date), "MMM dd, yyyy")}
                  </p>
                  <StatusBadge status={acc.status} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {acc.handicap_picks?.length || 0} picks • {acc.combined_odds.toFixed(2)} odds
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm text-muted-foreground">Stake</p>
                <p className="font-semibold">₦{acc.stake.toLocaleString()}</p>
                {acc.status !== "pending" && (
                  <p
                    className={`text-sm font-semibold ${
                      (acc.profit || 0) > 0 ? "text-green-600" : "text-red-600"
                    }`}
                  >
                    {(acc.profit || 0) > 0 ? "+" : ""}₦{acc.profit?.toFixed(0) || 0}
                  </p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
