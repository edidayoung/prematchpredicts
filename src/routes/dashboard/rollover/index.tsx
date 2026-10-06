import { createFileRoute, Link } from "@tanstack/react-router";
import { getRolloverTrackers, type RolloverTracker } from "@/lib/rollover.functions";
import { useState } from "react";
import { TrendingUp, Plus, Flame, Skull } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/rollover/")({
  loader: async () => {
    const trackers = await getRolloverTrackers();
    return { trackers };
  },
  component: RolloverPage,
});

function RolloverPage() {
  const { trackers } = Route.useLoaderData();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [startingBalance, setStartingBalance] = useState("");
  const [error, setError] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const activeTrackers = trackers.filter((t) => t.is_active && !t.is_busted);
  const bustedTrackers = trackers.filter((t) => t.is_busted);

  const handleCreate = async () => {
    setError("");
    const balance = Number(startingBalance);

    if (!name.trim()) {
      setError("Please enter a tracker name");
      return;
    }

    if (!startingBalance || balance < 1000) {
      setError("Minimum starting balance is ₦1,000");
      return;
    }

    setIsCreating(true);

    try {
      const response = await fetch("/api/rollover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: name.trim(),
          startingBalance: balance,
        }),
      });

      const result = await response.json();

      if (result.success) {
        setIsDialogOpen(false);
        setName("");
        setStartingBalance("");
        window.location.reload();
      } else {
        setError(result.error || "Failed to create tracker");
      }
    } catch (err: any) {
      setError(err.message || "Failed to create tracker");
    } finally {
      setIsCreating(false);
    }
  };

  const formatCurrency = (num: number) => {
    return `₦${num.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  };

  const getROI = (tracker: RolloverTracker) => {
    if (tracker.starting_balance === 0) return "0%";
    const roi = ((tracker.current_balance - tracker.starting_balance) / tracker.starting_balance) * 100;
    return `${roi > 0 ? "+" : ""}${roi.toFixed(1)}%`;
  };

  return (
    <div className="min-h-screen p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="mb-6 sm:mb-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground">Rollover Tracker</h1>
            <p className="mt-2 text-sm sm:text-base text-muted-foreground">
              Compound your wins with ACC Pick 1 • All or nothing
            </p>
          </div>
          <Button
            onClick={() => setIsDialogOpen(true)}
            className="bg-[#10B981] hover:bg-[#10B981]/90"
          >
            <Plus className="mr-2 h-4 w-4" />
            <span className="hidden sm:inline">New Rollover</span>
            <span className="sm:hidden">New</span>
          </Button>
        </div>
      </div>

      {/* Active Trackers */}
      {activeTrackers.length > 0 && (
        <div className="mb-8">
          <h2 className="mb-4 text-lg font-bold text-foreground flex items-center gap-2">
            <Flame className="h-5 w-5 text-[#10B981]" />
            Active Rollovers ({activeTrackers.length})
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {activeTrackers.map((tracker) => {
              const profitLoss = tracker.current_balance - tracker.starting_balance;
              const isProfit = profitLoss >= 0;
              const roi = getROI(tracker);

              return (
                <Link
                  key={tracker.id}
                  to={`/dashboard/rollover/${tracker.id}`}
                  className="block rounded-xl border border-border bg-card p-4 transition-all hover:border-[#10B981] hover:shadow-lg"
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-foreground truncate">{tracker.name}</h3>
                      <p className="text-xs text-muted-foreground mt-1">
                        Started {new Date(tracker.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <div className={`rounded-full px-2 py-1 text-xs font-bold ${isProfit ? "bg-success/20 text-success" : "bg-muted text-muted-foreground"}`}>
                      {roi}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Current:</span>
                      <span className="font-bold text-[#10B981]">{formatCurrency(tracker.current_balance)}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Profit:</span>
                      <span className={`font-semibold ${isProfit ? "text-success" : "text-muted-foreground"}`}>
                        {isProfit ? "+" : ""}{formatCurrency(profitLoss)}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Record:</span>
                      <span className="font-mono text-xs">
                        {tracker.wins}W-{tracker.losses}L-{tracker.voids}V
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Busted Trackers (Graveyard) */}
      {bustedTrackers.length > 0 && (
        <div>
          <h2 className="mb-4 text-lg font-bold text-muted-foreground flex items-center gap-2">
            <Skull className="h-5 w-5" />
            Graveyard 💀 ({bustedTrackers.length})
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {bustedTrackers.map((tracker) => (
              <Link
                key={tracker.id}
                to={`/dashboard/rollover/${tracker.id}`}
                className="block rounded-xl border border-destructive/30 bg-destructive/5 p-4 opacity-60 transition-all hover:opacity-100"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-foreground truncate">{tracker.name}</h3>
                    <p className="text-xs text-destructive mt-1">
                      Busted {tracker.busted_at ? new Date(tracker.busted_at).toLocaleDateString() : ""}
                    </p>
                  </div>
                  <div className="rounded-full px-2 py-1 text-xs font-bold bg-destructive/20 text-destructive">
                    BUSTED
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Started:</span>
                    <span className="font-semibold">{formatCurrency(tracker.starting_balance)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Record:</span>
                    <span className="font-mono text-xs">
                      {tracker.wins}W-{tracker.losses}L-{tracker.voids}V
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Empty State */}
      {activeTrackers.length === 0 && bustedTrackers.length === 0 && (
        <div className="rounded-xl border border-dashed border-border p-12 text-center">
          <TrendingUp className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-lg font-semibold text-foreground mb-2">No Rollover Trackers Yet</h3>
          <p className="text-sm text-muted-foreground mb-6">
            Create your first rollover tracker to start compounding wins with ACC Pick 1
          </p>
          <Button onClick={() => setIsDialogOpen(true)} className="bg-[#10B981] hover:bg-[#10B981]/90">
            <Plus className="mr-2 h-4 w-4" />
            Create Rollover Tracker
          </Button>
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Rollover Tracker</DialogTitle>
            <DialogDescription>
              Start a new compounding rollover with ACC Pick 1
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label htmlFor="name">Tracker Name</Label>
              <Input
                id="name"
                placeholder="e.g., October Challenge"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-2"
              />
            </div>

            <div>
              <Label htmlFor="balance">Starting Balance (₦)</Label>
              <Input
                id="balance"
                type="number"
                min="1000"
                step="1000"
                placeholder="Minimum ₦1,000"
                value={startingBalance}
                onChange={(e) => setStartingBalance(e.target.value)}
                className="mt-2"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                This amount will roll over daily with ACC Pick 1
              </p>
            </div>

            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </div>
            )}
          </div>

          <div className="flex gap-3 mt-6">
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} className="flex-1">
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              disabled={isCreating || !name.trim() || !startingBalance}
              className="flex-1 bg-[#10B981] hover:bg-[#10B981]/90"
            >
              {isCreating ? "Creating..." : "Create Tracker"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
