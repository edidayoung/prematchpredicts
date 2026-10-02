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
import { AlertCircle, Info, Plus, TrendingUp } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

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
  const [error, setError] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const calculatedBase = bankroll ? Math.round(Number(bankroll) / 120) : 0;
  const levels = [1, 3, 7, 15, 31, 63].map((mult, idx) => ({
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

    if (!bankroll || bankrollNum < 12000) {
      setError("Minimum bankroll is ₦12,000");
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
    <div className="container mx-auto py-8 space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold">Edidangle Trackers</h1>
          <p className="text-muted-foreground">Progressive doubling stake strategy for 2.0 odds</p>
        </div>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="w-4 h-4 mr-2" />
              New Tracker
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Create Edidangle Tracker</DialogTitle>
              <DialogDescription>
                Progressive stake system targeting 2.0 odds picks. Doubles down on losses, resets on wins.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <Alert>
                <Info className="w-4 h-4" />
                <AlertDescription>
                  <strong>Our system guarantees you NEVER lose more than 5 times in a row!</strong>
                  <br />
                  We carefully select high-confidence 2.0 odds picks to ensure maximum safety.
                </AlertDescription>
              </Alert>

              <div className="space-y-2">
                <Label htmlFor="name">Tracker Name</Label>
                <Input
                  id="name"
                  placeholder="e.g., Main Edidangle"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="bankroll">Starting Bankroll (₦)</Label>
                <Input
                  id="bankroll"
                  type="number"
                  min="12000"
                  step="1000"
                  placeholder="Minimum ₦12,000"
                  value={bankroll}
                  onChange={(e) => setBankroll(e.target.value)}
                />
                <p className="text-sm text-muted-foreground">
                  Minimum: ₦12,000 • Your bankroll must support 6 betting levels
                </p>
              </div>

              {calculatedBase > 0 && (
                <div className="space-y-3 p-4 bg-muted rounded-lg">
                  <div className="flex justify-between items-center">
                    <span className="font-medium">Calculated Base Stake:</span>
                    <span className="text-xl font-bold">{formatCurrency(calculatedBase)}</span>
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-medium">Your 6 Betting Levels:</p>
                    <div className="grid grid-cols-2 gap-2">
                      {levels.map((level) => (
                        <div key={level.level} className="flex justify-between p-2 bg-background rounded border">
                          <span className="text-sm">Level {level.level}:</span>
                          <span className="font-mono font-semibold">{formatCurrency(level.stake)}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="text-sm text-muted-foreground mt-2">
                    <p>• Win at any level → Reset to Level 1</p>
                    <p>• Lose → Move to next level (max Level 6)</p>
                    <p>• Void/Push → Stay at same level</p>
                  </div>
                </div>
              )}

              {error && (
                <Alert variant="destructive">
                  <AlertCircle className="w-4 h-4" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <div className="flex justify-end gap-2 pt-4">
                <Button variant="outline" onClick={() => setIsDialogOpen(false)} disabled={isCreating}>
                  Cancel
                </Button>
                <Button onClick={handleCreate} disabled={isCreating || !name.trim() || !bankroll}>
                  {isCreating ? "Creating..." : "Lock In & Start Tracking"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <Alert>
        <Info className="w-4 h-4" />
        <AlertDescription>
          Edidangle uses progressive doubling stakes across 6 levels. The system automatically calculates your optimal base
          stake to ensure you can handle 5 consecutive losses and win on the 6th attempt. All 2.0 odds picks are
          automatically tracked.
        </AlertDescription>
      </Alert>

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
                  <CardTitle className="text-xl">{tracker.name}</CardTitle>
                  {tracker.is_active && (
                    <Badge variant="default" className="bg-green-500">
                      Active
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  Level {tracker.current_level} • {tracker.total_bets} bets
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
                  <Badge variant="outline" className="bg-green-50">
                    {tracker.wins}W
                  </Badge>
                  <Badge variant="outline" className="bg-red-50">
                    {tracker.losses}L
                  </Badge>
                  <Badge variant="outline" className="bg-gray-50">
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
