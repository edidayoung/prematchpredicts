import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TrendingUp, Calculator, Download, Info } from "lucide-react";
import { getMonteCarloData } from "@/lib/monte-carlo.functions";
import { useState } from "react";
import { PageLoader } from "@/components/ui/page-loader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { staffFetch } from "@/lib/staff-fetch";

// Type for API response
type MonteCarloResult = {
  success?: boolean;
  pathsRun: number;
  betsSimulated: number;
  winRateP10: number;
  winRateP50: number;
  winRateP90: number;
  probWinRateAbove50: number;
  probWinRateAbove60: number;
  profitP10: number;
  profitP50: number;
  profitP90: number;
  probProfitable: number;
  probROIAbove5: number;
  probROIAbove50: number;
  probLosingStreak: {
    4: number;
    5: number;
    6: number;
    7: number;
    8: number;
    9: number;
  };
  expectedStreakTimes: {
    4: number;
    5: number;
    6: number;
    7: number;
    8: number;
    9: number;
  };
  maxDrawdownP10: number;
  maxDrawdownP50: number;
  maxDrawdownP90: number;
};

export const Route = createFileRoute("/dashboard/future")({
  loader: () => getMonteCarloData(),
  component: FuturePage,
  pendingComponent: () => (
    <div className="min-h-screen bg-background p-4 sm:p-6 lg:p-8">
      <PageLoader fullScreen={false} />
    </div>
  ),
});

function FuturePage() {
  const data = Route.useLoaderData();
  const [simulating, setSimulating] = useState(false);
  const [results, setResults] = useState<MonteCarloResult | null>(null);

  const handleRunSimulation = async () => {
    setSimulating(true);
    try {
      const response = await staffFetch("/api/edidangle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "montecarlo",
          numPaths: 10000,
          numFutureBets: 1000,
          stakeSize: 100,
        }),
      });

      if (!response.ok) {
        throw new Error(`API error: ${response.status}`);
      }

      const result = await response.json();
      setResults(result);
    } catch (error) {
      console.error("Simulation error:", error);
      alert("Simulation failed. Check console for details.");
    } finally {
      setSimulating(false);
    }
  };

  const handleDownloadCSV = () => {
    const csv = data.historicalData
      .map((row) => `${row.date},${row.outcome},${row.odds},${row.stake}`)
      .join("\n");
    const blob = new Blob([`date,outcome,odds,stake\n${csv}`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "prematchpredicts-historical-data.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-background p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl font-bold text-foreground sm:text-3xl">
          Future Forecast
        </h1>
        <p className="mt-2 text-sm text-muted-foreground sm:text-base">
          Monte Carlo simulation of your next 1,000 daily picks
        </p>
      </div>

      {/* Warning Alert */}
      <Alert className="mb-6 border-amber-500/50 bg-amber-500/10">
        <Info className="h-4 w-4 text-amber-500" />
        <AlertTitle className="text-amber-500">Simulation, Not Prediction</AlertTitle>
        <AlertDescription className="text-amber-500/90">
          This forecast shows <strong>possible outcomes</strong>, not guaranteed results. 
          It uses the model's performance since September 6, 2026 to estimate uncertainty.
          {data.settled < 1000 && (
            <span className="block mt-2 font-semibold">
              Sample size warning: Only {data.settled} settled bets. Confidence intervals will be WIDE. Need 1,000+ bets for statistical certainty.
            </span>
          )}
        </AlertDescription>
      </Alert>

      {/* Historical Summary */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 mb-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Settled Bets</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{data.settled}</p>
            <p className="text-xs text-muted-foreground mt-1">Since Sept 6, 2026</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Win Rate</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-success">{data.winRate.toFixed(1)}%</p>
            <p className="text-xs text-muted-foreground mt-1">{data.wins}W - {data.losses}L - {data.pushes}P</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Avg Odds</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{data.avgOdds.toFixed(2)}</p>
            <p className="text-xs text-muted-foreground mt-1">Median: {data.medianOdds.toFixed(2)}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Actual ROI</CardTitle>
          </CardHeader>
          <CardContent>
            <p className={`text-2xl font-bold ${data.roi >= 0 ? 'text-success' : 'text-destructive'}`}>
              {data.roi >= 0 ? '+' : ''}{data.roi.toFixed(1)}%
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              ₦{data.profit >= 0 ? '+' : ''}{data.profit.toFixed(0)} profit
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-3 mb-6">
        <Button
          onClick={handleRunSimulation}
          disabled={simulating || data.settled < 5}
          size="lg"
          className="gap-2"
        >
          <Calculator className="h-4 w-4" />
          {simulating ? "Simulating..." : "Run 10,000 Simulations"}
        </Button>
        
        <Button
          onClick={handleDownloadCSV}
          variant="outline"
          size="lg"
          className="gap-2"
        >
          <Download className="h-4 w-4" />
          Download CSV
        </Button>
      </div>

      {/* Simulation Results */}
      {results && (
        <div className="space-y-6">
          {/* Key Probabilities */}
          <Card>
            <CardHeader>
              <CardTitle>Key Probabilities (Next 1,000 Bets)</CardTitle>
              <CardDescription>
                Based on {results.pathsRun.toLocaleString()} simulated futures
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                <div className="rounded-lg border border-border bg-secondary/20 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Win Rate &gt; 50%</p>
                  <p className="mt-2 text-3xl font-bold text-foreground">
                    {results.probWinRateAbove50.toFixed(1)}%
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Probability</p>
                </div>

                <div className="rounded-lg border border-border bg-secondary/20 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Win Rate &gt; 55%</p>
                  <p className="mt-2 text-3xl font-bold text-success">
                    {results.probWinRateAbove60.toFixed(1)}%
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Probability</p>
                </div>

                <div className="rounded-lg border border-border bg-secondary/20 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Profitable (ROI &gt; 0%)</p>
                  <p className="mt-2 text-3xl font-bold text-success">
                    {results.probProfitable.toFixed(1)}%
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Probability</p>
                </div>

                <div className="rounded-lg border border-border bg-secondary/20 p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">ROI &gt; 30%</p>
                  <p className="mt-2 text-3xl font-bold text-success">
                    {results.probROIAbove50.toFixed(1)}%
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Probability</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Win Rate Distribution */}
          <Card>
            <CardHeader>
              <CardTitle>Final Win Rate Distribution</CardTitle>
              <CardDescription>What your win rate might be after 1,000 more bets</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 grid-cols-1 lg:grid-cols-3">
                <div className="text-center">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">10th Percentile</p>
                  <p className="text-2xl font-bold mt-1">{results.winRateP10.toFixed(1)}%</p>
                  <p className="text-xs text-muted-foreground">Pessimistic</p>
                  <p className="text-[10px] text-muted-foreground mt-1">90% of outcomes are better</p>
                </div>
                <div className="text-center">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">50th Percentile (Median)</p>
                  <p className="text-2xl font-bold mt-1 text-foreground">{results.winRateP50.toFixed(1)}%</p>
                  <p className="text-xs text-muted-foreground">Most likely</p>
                  <p className="text-[10px] text-success mt-1 font-semibold">Expected outcome</p>
                </div>
                <div className="text-center">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">90th Percentile</p>
                  <p className="text-2xl font-bold mt-1 text-success">{results.winRateP90.toFixed(1)}%</p>
                  <p className="text-xs text-muted-foreground">Optimistic</p>
                  <p className="text-[10px] text-muted-foreground mt-1">Only 10% are better</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Profit Distribution */}
          <Card>
            <CardHeader>
              <CardTitle>Profit Distribution (₦100 stake)</CardTitle>
              <CardDescription>Your bankroll after 1,000 more bets</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 grid-cols-1 lg:grid-cols-3">
                <div className="text-center">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">10th Percentile</p>
                  <p className={`text-2xl font-bold mt-1 ${results.profitP10 >= 0 ? 'text-success' : 'text-destructive'}`}>
                    ₦{results.profitP10 >= 0 ? '+' : ''}{results.profitP10.toFixed(0)}
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">50th Percentile</p>
                  <p className={`text-2xl font-bold mt-1 ${results.profitP50 >= 0 ? 'text-success' : 'text-destructive'}`}>
                    ₦{results.profitP50 >= 0 ? '+' : ''}{results.profitP50.toFixed(0)}
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">90th Percentile</p>
                  <p className={`text-2xl font-bold mt-1 ${results.profitP90 >= 0 ? 'text-success' : 'text-destructive'}`}>
                    ₦{results.profitP90 >= 0 ? '+' : ''}{results.profitP90.toFixed(0)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Losing Streaks */}
          <Card>
            <CardHeader>
              <CardTitle>Losing Streak Risk</CardTitle>
              <CardDescription>Expected occurrences in 1,000 future bets</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {/* Probability Table */}
                <div>
                  <p className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
                    Probability of experiencing each streak
                  </p>
                  <div className="grid gap-2 grid-cols-2 lg:grid-cols-6">
                    {[4, 5, 6, 7, 8, 9].map((n) => {
                      const prob = results.probLosingStreak[n as keyof typeof results.probLosingStreak] ?? 0;
                      return (
                        <div key={n} className="rounded-lg border border-border bg-secondary/20 p-3 text-center">
                          <p className="text-xs uppercase tracking-wider text-muted-foreground">{n}+ Losses</p>
                          <p className={`text-lg font-bold mt-1 ${
                            prob > 75 ? 'text-destructive' : 
                            prob > 50 ? 'text-amber-500' : 
                            'text-muted-foreground'
                          }`}>
                            {prob.toFixed(1)}%
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Expected Times Table */}
                <div>
                  <p className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
                    Expected times you'll see this streak in 1,000 bets
                  </p>
                  <div className="grid gap-2 grid-cols-2 lg:grid-cols-6">
                    {[4, 5, 6, 7, 8, 9].map((n) => {
                      const times = results.expectedStreakTimes[n as keyof typeof results.expectedStreakTimes] ?? 0;
                      return (
                        <div key={n} className="rounded-lg border border-border bg-secondary/20 p-3 text-center">
                          <p className="text-xs uppercase tracking-wider text-muted-foreground">{n}+ Losses</p>
                          <p className={`text-xl font-bold mt-1 ${
                            times > 50 ? 'text-destructive' : 
                            times > 10 ? 'text-amber-500' : 
                            'text-success'
                          }`}>
                            {times.toFixed(0)}×
                          </p>
                          <p className="text-[10px] text-muted-foreground mt-1">times</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Methodology Note */}
          <Card className="border-muted">
            <CardHeader>
              <CardTitle className="text-base">Understanding the Results</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground space-y-2">
              <p>
                <strong>Percentiles:</strong> The 50th percentile (median) is your most likely outcome. 
                The 10th and 90th show the range - 80% of outcomes fall between them.
              </p>
              <p>
                <strong>Sample Size:</strong> With {data.settled} bets, your true win probability is uncertain. 
                More data = narrower predictions. Re-run this monthly as you accumulate bets.
              </p>
              <p>
                <strong>Losing Streaks:</strong> These are normal in betting. Even profitable models experience them. 
                The simulation shows how often to expect each streak length.
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* No Results Yet */}
      {!results && !simulating && (
        <Card>
          <CardHeader>
            <CardTitle>Ready to Forecast</CardTitle>
            <CardDescription>
              Click "Run 10,000 Simulations" to see what your next 1,000 bets might look like
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2">
            <p>The simulation will show:</p>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>Probability your win rate stays above 50%</li>
              <li>Expected profit range (10th to 90th percentile)</li>
              <li>Risk of experiencing 4, 5, 6, or 7+ losing streaks</li>
              <li>How uncertainty decreases as you accumulate more bets</li>
            </ul>
            <p className="mt-4">
              <strong>Note:</strong> This uses ONLY your settled picks since September 6, 2026 (frozen model period).
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
