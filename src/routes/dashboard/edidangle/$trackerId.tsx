import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Info, TrendingUp, TrendingDown, ArrowLeft } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { format } from "date-fns";

type EdidangleTracker = {
  id: string;
  name: string;
  starting_bankroll: number;
  current_bankroll: number;
  base_stake: number;
  current_level: number;
  total_bets: number;
  wins: number;
  losses: number;
  voids: number;
  total_profit: number;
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

    return { 
      tracker: tracker as EdidangleTracker,
      bets: bets as EdidangleBet[]
    };
  },
});

function EdidangleDetailPage() {
  const { tracker, bets } = Route.useLoaderData();
  const navigate = useNavigate();

  const levels = [1, 3, 7, 15, 31, 63].map((mult, idx) => ({
    level: idx + 1,
    multiplier: mult,
    stake: Math.round(tracker.base_stake * mult),
  }));

  const getWinRate = () => {
    if (tracker.total_bets === 0) return "0%";
    return `${Math.round((tracker.wins / tracker.total_bets) * 100)}%`;
  };

  const getROI = () => {
    if (tracker.starting_bankroll === 0) return "0%";
    return `${((tracker.total_profit / tracker.starting_bankroll) * 100).toFixed(1)}%`;
  };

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

  return (
    <div className="container mx-auto py-4 px-4 sm:py-6 sm:px-6 lg:py-8 lg:px-8 space-y-6">
      <div className="flex items-center gap-4">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate({ to: "/dashboard/edidangle" })}
          className="gap-2"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </Button>
        <div className="flex-1">
          <h1 className="text-3xl font-bold">{tracker.name}</h1>
          <p className="text-muted-foreground">
            Created {format(new Date(tracker.created_at), "PPP")}
          </p>
        </div>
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
            <CardDescription className="text-xs">Current Level</CardDescription>
            <CardTitle className="text-xl md:text-2xl">Level {tracker.current_level}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Next stake: {formatCurrency(levels[tracker.current_level - 1]?.stake || 0)}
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

      <Card>
        <CardHeader>
          <CardTitle>Betting Levels</CardTitle>
          <CardDescription>
            Your 6 progressive stake levels based on ₦{tracker.base_stake.toLocaleString()} base
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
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
                {level.level === tracker.current_level && (
                  <Badge variant="default" className="mt-2 text-xs">Current</Badge>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Bet History</CardTitle>
          <CardDescription>{tracker.total_bets} total bets placed</CardDescription>
        </CardHeader>
        <CardContent>
          {bets.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No bets yet. Waiting for 2.0 odds picks to be settled.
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
          )}
        </CardContent>
      </Card>
    </div>
  );
}
