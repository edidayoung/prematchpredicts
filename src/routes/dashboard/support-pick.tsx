import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Trophy, Calendar, Target, RefreshCw, AlertCircle } from "lucide-react";
import { getTodaySupportPick, getSupportPickHistory, forceRefreshSupportPick } from "@/lib/support-pick.functions";
import { format } from "date-fns";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { useState } from "react";
import { PageLoader } from "@/components/ui/page-loader";
import { TeamLogo } from "@/components/ui/team-logo";

export const Route = createFileRoute("/dashboard/support-pick")({
  component: SupportPickPage,
  loader: async () => {
    const [today, history] = await Promise.all([
      getTodaySupportPick(),
      getSupportPickHistory(),
    ]);

    return { today, history };
  },
  pendingComponent: () => (
    <div className="container mx-auto py-8 px-4">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Support Pick</h1>
        <p className="text-muted-foreground">
          Single high-confidence pick (1.30-1.50 odds) • Powered by API-Football
        </p>
      </div>
      <PageLoader fullScreen={false} />
    </div>
  ),
});

function SupportPickPage() {
  const { today, history } = Route.useLoaderData();
  const { timeRemaining } = useAutoRefresh();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleForceRefresh = async () => {
    if (!confirm("⚠️ This will delete today's Support Pick and generate a new one. Continue?")) {
      return;
    }

    setIsRefreshing(true);
    try {
      await forceRefreshSupportPick();
      window.location.reload();
    } catch (error) {
      console.error("Force refresh failed:", error);
      alert("Failed to refresh. Please try again.");
      setIsRefreshing(false);
    }
  };

  // Handle different states
  if (today.status === "needs_api_key") {
    return (
      <div className="container mx-auto py-8 px-4">
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">Support Pick</h1>
          <p className="text-muted-foreground">
            Single high-confidence pick (1.30-1.50 odds) • Powered by API-Football
          </p>
        </div>

        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            API-Football key is missing. Please configure API_FOOTBALL_KEY in environment variables.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (today.status === "api_error") {
    return (
      <div className="container mx-auto py-8 px-4">
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">Support Pick</h1>
          <p className="text-muted-foreground">
            Single high-confidence pick (1.30-1.50 odds) • Powered by API-Football
          </p>
        </div>

        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            Failed to fetch odds from API-Football. Please try again later.
          </AlertDescription>
        </Alert>

        {history.slates.length > 0 && <HistorySection history={history} />}
      </div>
    );
  }

  if (today.status === "no_games" || !today.slate || today.picks.length === 0) {
    return (
      <div className="container mx-auto py-8 px-4">
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">Support Pick</h1>
          <p className="text-muted-foreground">
            Single high-confidence pick (1.30-1.50 odds) • Powered by API-Football
          </p>
        </div>

        <Alert>
          <Target className="h-4 w-4" />
          <AlertDescription>
            No Support Pick available today. No games met the criteria (1.30-1.50 odds). Check back tomorrow!
          </AlertDescription>
        </Alert>

        {history.slates.length > 0 && <HistorySection history={history} />}
      </div>
    );
  }

  const { slate, picks } = today;
  const totalOdds = Number(slate.total_odds);

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="mb-8">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-bold mb-2">Today's Support Pick</h1>
            <p className="text-muted-foreground">
              Single high-confidence pick • 1.30-1.50 odds range
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              Auto-refresh: {timeRemaining}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleForceRefresh}
            disabled={isRefreshing}
          >
            {isRefreshing ? (
              <>
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                Refreshing...
              </>
            ) : (
              <>
                <RefreshCw className="mr-2 h-4 w-4" />
                Force Refresh
              </>
            )}
          </Button>
        </div>
      </div>

      <Card className="mb-8 border-2 border-primary">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-2xl">Today's Selection</CardTitle>
              <CardDescription>Single high-confidence pick with best odds</CardDescription>
            </div>
            <Badge variant="default" className="bg-green-600">
              <Trophy className="h-3 w-3 mr-1" />
              Active
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-6">
            <div>
              <p className="text-sm text-muted-foreground mb-1">Picks</p>
              <p className="text-3xl font-bold">{picks.length}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground mb-1">Odds</p>
              <p className="text-3xl font-bold text-green-600">{totalOdds.toFixed(2)}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground mb-1">Source</p>
              <p className="text-lg font-semibold capitalize">{today.source}</p>
            </div>
          </div>

          <Alert className="mt-6 bg-blue-50 border-blue-200">
            <Target className="h-4 w-4 text-blue-600" />
            <AlertDescription className="text-blue-800">
              <strong>Smart Selection:</strong> Picked from 12 football markets using margin-removed fair probability. 
              Highest odds among all qualified picks (70%+ confidence, 5+ bookmakers).
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>

      <div className="mb-8">
        <h2 className="text-xl font-semibold mb-4">Pick Details</h2>
        <div className="grid gap-4">
          {picks.map((pick: any, index: number) => {
            const confidence = pick.confidence || 0;
            const confidenceColor = confidence >= 95 ? "text-green-600" : confidence >= 90 ? "text-green-500" : "text-yellow-600";
            
            return (
              <Card key={pick.id}>
                <CardHeader>
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2 flex-wrap">
                        <Badge variant="outline">Pick {index + 1}</Badge>
                        <Badge variant="secondary">{pick.market}</Badge>
                        <Badge className={`${confidenceColor} bg-opacity-10 border-current`}>
                          {confidence}% confidence
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3 mb-1">
                        <TeamLogo src={pick.home_team_logo} alt={pick.home_team} size="md" />
                        <CardTitle className="text-lg">
                          {pick.home_team} <span className="text-muted-foreground">vs</span> {pick.away_team}
                        </CardTitle>
                        <TeamLogo src={pick.away_team_logo} alt={pick.away_team} size="md" />
                      </div>
                      <CardDescription className="text-sm">
                        <Calendar className="inline h-3 w-3 mr-1" />
                        {format(new Date(pick.kickoff), "MMM dd, yyyy • h:mm a")} • {pick.league}
                      </CardDescription>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">Odds</p>
                      <p className="text-2xl font-bold text-green-600">{Number(pick.odds).toFixed(2)}</p>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    <div className="bg-primary/5 rounded-lg p-4">
                      <p className="text-sm text-muted-foreground mb-1">Selection</p>
                      <p className="text-xl font-bold mb-2">{pick.selection}</p>
                    </div>

                    <div className="bg-secondary/20 rounded-lg p-4">
                      <p className="text-sm font-semibold mb-2">Analysis</p>
                      <p className="text-sm text-muted-foreground">{pick.reason}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      <Card className="mb-8">
        <CardHeader>
          <CardTitle>How Support Pick Works</CardTitle>
          <CardDescription>Understanding the Support Pick strategy</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <h4 className="font-semibold mb-2">🎯 Smart Confidence Scoring</h4>
            <p className="text-sm text-muted-foreground">
              We analyze every game using multiple factors: <strong>bookmaker consensus</strong> (how many bookies agree), 
              <strong>implied probability</strong> (mathematical win chance), <strong>odds stability</strong> (sharp vs soft lines), 
              and <strong>league quality</strong> (top leagues = more reliable). Only picks scoring 75%+ confidence make the cut.
            </p>
          </div>
          <div>
            <h4 className="font-semibold mb-2">📊 Why This Works</h4>
            <p className="text-sm text-muted-foreground">
              Instead of blindly picking "safe odds" (1.12-1.65), we calculate each game's true confidence. 
              A 1.40 odd backed by 20 bookmakers in a top league gets a higher score than a 1.30 odd with 
              only 5 bookmakers in a lower league. <strong>Quality over quantity.</strong>
            </p>
          </div>
          <div>
            <h4 className="font-semibold mb-2">🎲 Target ~2.0 Odds Strategy</h4>
            <p className="text-sm text-muted-foreground">
              We combine high-confidence picks to reach 1.97-2.30 total odds — realistic chance to double your money. 
              We prioritize average confidence over number of picks. Sometimes 3 excellent picks (85%+ each) 
              beats 5 decent picks (75% each). <strong>All picks must win to collect.</strong>
            </p>
          </div>
        </CardContent>
      </Card>

      {history.slates.length > 0 && <HistorySection history={history} />}
    </div>
  );
}

function HistorySection({ history }: { history: any }) {
  if (!history.slates || history.slates.length === 0) return null;

  return (
    <div>
      <h2 className="text-xl font-semibold mb-4">Past Support Picks</h2>
      <div className="space-y-4">
        {history.slates.slice(0, 10).map((slate: any) => {
          const slatePicks = history.picks.filter((p: any) => p.slate_id === slate.id);
          
          return (
            <Card key={slate.id}>
              <CardContent className="py-4">
                <div className="flex items-center justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-3">
                      <p className="font-semibold">
                        {format(new Date(slate.slate_date), "MMM dd, yyyy")}
                      </p>
                      <Badge variant="secondary">
                        {slatePicks.length} picks
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Combined odds: {Number(slate.total_odds).toFixed(2)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-muted-foreground">Source</p>
                    <p className="font-semibold capitalize">
                      {slate.api_called ? "API" : "Cached"}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
