import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { getBoard, settlePick, type Pick } from "@/lib/picks.functions";
import { getKellyTrackers, deleteKellyTracker, type KellyTracker } from "@/lib/kelly.functions";
import { getHandicapBoard, settleHandicapAccumulator } from "@/lib/handicaps.functions";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { verifyAdminPin, isAdminAuthenticated } from "@/lib/admin-auth";
import { getActiveSessions } from "@/lib/session-tracker";
import { Users, Settings } from "lucide-react";
import { 
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/dashboard/admin")({
  loader: async () => {
    const board = await getBoard();
    const kellyTrackers = await getKellyTrackers();
    // const handicapBoard = await getHandicapBoard(); // DISABLED - Not needed
    return { board, kellyTrackers, handicapBoard: null };
  },
  component: AdminPage,
});

function AdminPage() {
  const { board, kellyTrackers, handicapBoard } = Route.useLoaderData() as any;
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  
  // Admin PIN protection
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  
  // Active users
  const [activeUsers, setActiveUsers] = useState<any[]>([]);
  const [userCount, setUserCount] = useState(0);
  
  // Settlement state (Over/Under)
  const [selectedPick, setSelectedPick] = useState<Pick | null>(null);
  const [settlementStatus, setSettlementStatus] = useState("");
  const [finalTotal, setFinalTotal] = useState("");
  const [settling, setSettling] = useState(false);

  // Double Chance settlement state
  const [settlingDoubleChance, setSettlingDoubleChance] = useState(false);
  const [pick1Result, setPick1Result] = useState("");
  const [pick2Result, setPick2Result] = useState("");
  const [pick1Score, setPick1Score] = useState("");
  const [pick2Score, setPick2Score] = useState("");

  // Delete confirmation state
  const [trackerToDelete, setTrackerToDelete] = useState<KellyTracker | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);

  const pendingPicks = board.history.filter((p: Pick) => p.status === "pending");

  // Check if admin is already authenticated
  useEffect(() => {
    setIsAuthorized(isAdminAuthenticated());
  }, []);

  // Fetch active users every 10 seconds
  useEffect(() => {
    if (!isAuthorized) return;
    
    const fetchUsers = async () => {
      const sessions = await getActiveSessions();
      setActiveUsers(sessions);
      setUserCount(sessions.length);
    };
    
    fetchUsers(); // Initial fetch
    const interval = setInterval(fetchUsers, 10000); // Every 10 seconds
    
    return () => clearInterval(interval);
  }, [isAuthorized]);

  const handlePinSubmit = () => {
    if (verifyAdminPin(pin)) {
      setIsAuthorized(true);
      setPinError("");
    } else {
      setPinError("Incorrect PIN. Try again.");
      setPin("");
    }
  };

  const handleSettlement = async () => {
    if (!selectedPick || !settlementStatus || finalTotal === "") {
      setError("Please fill all fields");
      return;
    }

    setSettling(true);
    setError(null);
    setMessage(null);

    try {
      const result = await settlePick({
        data: {
          pickId: selectedPick.id,
          status: settlementStatus,
          finalTotal: Number(finalTotal),
        }
      });

      if (result.success) {
        setMessage(`Pick settled as ${settlementStatus.toUpperCase()}! Profit: ₦${result.profit.toFixed(2)}`);
        setTimeout(() => window.location.reload(), 1500);
      }
    } catch (err: any) {
      setError(err.message || "Settlement failed");
    } finally {
      setSettling(false);
    }
  };

  const handleDoubleChanceSettlement = async () => {
    if (!handicapBoard || !pick1Result || !pick2Result) {
      setError("Please select result for both picks");
      return;
    }

    setSettlingDoubleChance(true);
    setError(null);
    setMessage(null);

    try {
      const picks = handicapBoard.picks;
      const result = await settleHandicapAccumulator({
        data: {
          accumulatorId: handicapBoard.accumulator.id,
          picks: [
            {
              pickId: picks[0].id,
              status: pick1Result as "won" | "lost" | "void",
              finalScore: pick1Score || undefined,
            },
            {
              pickId: picks[1].id,
              status: pick2Result as "won" | "lost" | "void",
              finalScore: pick2Score || undefined,
            },
          ],
        },
      });

      setMessage(
        `Accumulator settled as ${result.status.toUpperCase()}! Profit: ₦${result.profit.toFixed(0)}`
      );
      setTimeout(() => window.location.reload(), 1500);
    } catch (err: any) {
      setError(err.message || "Double Chance settlement failed");
    } finally {
      setSettlingDoubleChance(false);
    }
  };

  const handleDeleteTracker = async () => {
    if (!trackerToDelete) return;
    
    // Check if user typed the tracker name correctly
    if (deleteConfirmation !== trackerToDelete.name) {
      setError("Tracker name doesn't match. Deletion cancelled.");
      setTrackerToDelete(null);
      setDeleteConfirmation("");
      return;
    }

    setDeleting(true);
    setError(null);

    try {
      await deleteKellyTracker({ data: { trackerId: trackerToDelete.id } });
      setMessage(`Tracker "${trackerToDelete.name}" deleted successfully`);
      setTrackerToDelete(null);
      setDeleteConfirmation("");
      setTimeout(() => window.location.reload(), 1500);
    } catch (err) {
      setError("Failed to delete tracker");
    } finally {
      setDeleting(false);
    }
  };

  // Show PIN entry if not authorized
  if (!isAuthorized) {
    return (
      <div className="flex min-h-screen items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="rounded-3xl border border-border bg-card p-8 shadow-lg">
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#10B981]/10">
                <Settings className="h-8 w-8 text-[#10B981]" />
              </div>
              <h1 className="text-2xl font-bold text-foreground">Admin Access</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Enter 6-digit PIN to access admin panel
              </p>
            </div>

            <div className="mt-6">
              <Label className="text-sm font-medium text-foreground">PIN Code</Label>
              <div className="mt-3 flex justify-center">
                <InputOTP
                  maxLength={6}
                  value={pin}
                  onChange={(value) => setPin(value)}
                  onComplete={handlePinSubmit}
                >
                  <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                    <InputOTPSlot index={2} />
                    <InputOTPSlot index={3} />
                    <InputOTPSlot index={4} />
                    <InputOTPSlot index={5} />
                  </InputOTPGroup>
                </InputOTP>
              </div>
              {pinError && (
                <p className="mt-3 text-center text-sm text-destructive">{pinError}</p>
              )}
              <p className="mt-4 text-center text-xs text-muted-foreground">
                Session expires after 30 minutes of inactivity
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen p-4 sm:p-6 lg:p-8">
      <header className="mb-6 sm:mb-9">
        <h1 className="text-2xl sm:text-3xl font-bold mb-2">Admin Panel</h1>
        <p className="text-sm sm:text-base text-muted-foreground">
          Manage predictions, settle games, and view active users
        </p>
      </header>

      {/* Active Users Box */}
      <section className="mb-6 sm:mb-8 rounded-2xl sm:rounded-3xl border border-border bg-card p-4 sm:p-6 lg:p-8 shadow-lg">
        <div className="flex items-center gap-2 sm:gap-3 mb-4">
          <Users className="h-5 w-5 sm:h-6 sm:w-6 text-[#10B981]" />
          <h2 className="text-lg sm:text-xl font-bold text-foreground">Active Users</h2>
        </div>
        
        <div className="rounded-xl sm:rounded-2xl border border-border bg-secondary/40 p-4 sm:p-6">
          <div className="text-center">
            <p className="text-4xl sm:text-5xl font-bold text-[#10B981]">{userCount}</p>
            <p className="mt-2 text-xs sm:text-sm text-muted-foreground">
              {userCount === 1 ? "User" : "Users"} Online
            </p>
          </div>
          
          {activeUsers.length > 0 && (
            <div className="mt-4 sm:mt-6 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Last Logins:</p>
              {activeUsers.slice(0, 5).map((session, idx) => (
                <div key={session.session_id} className="flex items-center justify-between rounded-lg border border-border bg-secondary/20 p-2 sm:p-3">
                  <span className="text-xs sm:text-sm text-foreground">Session {idx + 1}</span>
                  <span className="text-xs text-muted-foreground">
                    {new Date(session.last_seen).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Manual Settlement Section */}
      <section className="mb-6 sm:mb-8 rounded-2xl sm:rounded-3xl border border-border bg-card p-4 sm:p-6 lg:p-8 shadow-lg">
        <h2 className="text-lg sm:text-xl font-bold text-foreground">Manual Game Settlement</h2>
        <p className="mt-2 text-xs sm:text-sm text-muted-foreground">
          Settle pending games manually to conserve API credits.
        </p>

        {pendingPicks.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            No pending games to settle
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {/* Pending Picks List */}
            <div>
              <Label className="text-sm font-semibold text-foreground">Select Game</Label>
              <div className="mt-2 space-y-2">
                {pendingPicks.map((pick: Pick) => (
                  <button
                    key={pick.id}
                    onClick={() => {
                      setSelectedPick(pick);
                      setSettlementStatus("");
                      setFinalTotal("");
                    }}
                    className={`w-full rounded-xl border p-4 text-left transition-colors ${
                      selectedPick?.id === pick.id
                        ? "border-[#10B981] bg-[#10B981]/10"
                        : "border-border bg-secondary/40 hover:bg-secondary/60"
                    }`}
                  >
                    <p className="font-semibold text-foreground">
                      {pick.away_team} @ {pick.home_team}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {pick.pick_date} · {pick.selection} {Number(pick.line)} @ {Number(pick.odds).toFixed(2)}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Settlement Form */}
            {selectedPick && (
              <div className="space-y-4 rounded-2xl border border-border bg-secondary/20 p-6">
                <h3 className="font-semibold text-foreground">
                  Settle: {selectedPick.away_team} @ {selectedPick.home_team}
                </h3>

                {/* Status Selector */}
                <div>
                  <Label htmlFor="status">Result</Label>
                  <Select value={settlementStatus} onValueChange={setSettlementStatus}>
                    <SelectTrigger id="status" className="mt-2">
                      <SelectValue placeholder="Select result..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="won">Won ✅</SelectItem>
                      <SelectItem value="lost">Lost ❌</SelectItem>
                      <SelectItem value="push">Push (Void) ⚪</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Final Total Input */}
                <div>
                  <Label htmlFor="finalTotal">Final Total Score</Label>
                  <Input
                    id="finalTotal"
                    type="number"
                    step="0.5"
                    placeholder="e.g., 3"
                    value={finalTotal}
                    onChange={(e) => setFinalTotal(e.target.value)}
                    className="mt-2"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Selection: {selectedPick.selection} {Number(selectedPick.line)}
                  </p>
                </div>

                {/* Settle Button */}
                <button
                  onClick={handleSettlement}
                  disabled={settling || !settlementStatus || finalTotal === ""}
                  className="w-full rounded-xl bg-[#10B981] px-6 py-3 font-semibold text-white transition-colors hover:bg-[#10B981]/90 disabled:opacity-50"
                >
                  {settling ? "Settling..." : "💾 Settle Game"}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Messages */}
        {message && (
          <div className="mt-4 rounded-2xl border border-success/30 bg-success/15 p-4 text-sm text-success">
            ✅ {message}
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/15 p-4 text-sm text-destructive">
            ❌ {error}
          </div>
        )}
      </section>

      {/* Double Chance Accumulator Settlement */}
      {handicapBoard && handicapBoard.accumulator.status === "pending" && (
        <section className="mb-6 sm:mb-8 rounded-2xl sm:rounded-3xl border border-border bg-card p-4 sm:p-6 lg:p-8 shadow-lg">
          <h2 className="text-lg sm:text-xl font-bold text-foreground">Double Chance Accumulator Settlement</h2>
          <p className="mt-2 text-xs sm:text-sm text-muted-foreground">
            Settle today's double chance accumulator (both picks must be settled)
          </p>

          <div className="mt-6 space-y-6">
            {/* Pick 1 */}
            <div className="rounded-2xl border border-border bg-secondary/20 p-4">
              <h3 className="font-semibold text-foreground mb-3">
                Pick 1: {handicapBoard.picks[0].home_team} vs {handicapBoard.picks[0].away_team}
              </h3>
              <p className="text-sm text-muted-foreground mb-3">
                Selection: {handicapBoard.picks[0].selection || "Double Chance"} @ {handicapBoard.picks[0].odds}
              </p>
              
              <div className="space-y-3">
                <div>
                  <Label>Result</Label>
                  <Select value={pick1Result} onValueChange={setPick1Result}>
                    <SelectTrigger className="mt-2">
                      <SelectValue placeholder="Select result..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="won">Won ✅</SelectItem>
                      <SelectItem value="lost">Lost ❌</SelectItem>
                      <SelectItem value="void">Void ⚪</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                <div>
                  <Label>Final Score (optional)</Label>
                  <Input
                    placeholder="e.g., 2-1"
                    value={pick1Score}
                    onChange={(e) => setPick1Score(e.target.value)}
                    className="mt-2"
                  />
                </div>
              </div>
            </div>

            {/* Pick 2 */}
            <div className="rounded-2xl border border-border bg-secondary/20 p-4">
              <h3 className="font-semibold text-foreground mb-3">
                Pick 2: {handicapBoard.picks[1].home_team} vs {handicapBoard.picks[1].away_team}
              </h3>
              <p className="text-sm text-muted-foreground mb-3">
                Selection: {handicapBoard.picks[1].selection || "Double Chance"} @ {handicapBoard.picks[1].odds}
              </p>
              
              <div className="space-y-3">
                <div>
                  <Label>Result</Label>
                  <Select value={pick2Result} onValueChange={setPick2Result}>
                    <SelectTrigger className="mt-2">
                      <SelectValue placeholder="Select result..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="won">Won ✅</SelectItem>
                      <SelectItem value="lost">Lost ❌</SelectItem>
                      <SelectItem value="void">Void ⚪</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                <div>
                  <Label>Final Score (optional)</Label>
                  <Input
                    placeholder="e.g., 1-0"
                    value={pick2Score}
                    onChange={(e) => setPick2Score(e.target.value)}
                    className="mt-2"
                  />
                </div>
              </div>
            </div>

            {/* Settle Button */}
            <button
              onClick={handleDoubleChanceSettlement}
              disabled={settlingDoubleChance || !pick1Result || !pick2Result}
              className="w-full rounded-xl bg-[#10B981] px-6 py-3 font-semibold text-white transition-colors hover:bg-[#10B981]/90 disabled:opacity-50"
            >
              {settlingDoubleChance ? "Settling..." : "💾 Settle Accumulator"}
            </button>
          </div>

          {/* Messages */}
          {message && (
            <div className="mt-4 rounded-2xl border border-success/30 bg-success/15 p-4 text-sm text-success">
              ✅ {message}
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/15 p-4 text-sm text-destructive">
              ❌ {error}
            </div>
          )}
        </section>
      )}

      {/* Kelly Tracker Management */}
      <section className="mt-6 sm:mt-8 rounded-xl sm:rounded-2xl border border-border bg-card p-4 sm:p-6">
        <h2 className="text-base sm:text-lg font-bold text-foreground">Kelly Criterion Trackers</h2>
        <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
          Manage all Kelly Criterion bankroll trackers
        </p>

        {kellyTrackers.length === 0 ? (
          <div className="mt-4 sm:mt-6 rounded-lg border border-dashed border-border p-6 sm:p-8 text-center">
            <p className="text-xs sm:text-sm text-muted-foreground">
              No Kelly trackers created yet
            </p>
          </div>
        ) : (
          <div className="mt-4 sm:mt-6 space-y-3">
            {kellyTrackers.map((tracker: KellyTracker) => {
              const profitLoss = Number(tracker.current_bankroll) - Number(tracker.starting_bankroll);
              const isProfit = profitLoss >= 0;
              
              return (
                <div
                  key={tracker.id}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-secondary/20 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4"
                >
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-foreground text-sm sm:text-base truncate">{tracker.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 sm:gap-4 text-xs sm:text-sm text-muted-foreground">
                      <span className="whitespace-nowrap">₦{Number(tracker.current_bankroll).toLocaleString()}</span>
                      <span className={`whitespace-nowrap ${isProfit ? "text-success" : "text-destructive"}`}>
                        {isProfit ? "+" : ""}₦{Math.abs(profitLoss).toLocaleString()}
                      </span>
                      <span className="whitespace-nowrap">{tracker.total_bets} bets</span>
                      <span className="whitespace-nowrap">{tracker.wins}W-{tracker.losses}L</span>
                    </div>
                  </div>
                  <button
                    onClick={() => setTrackerToDelete(tracker)}
                    className="w-full sm:w-auto shrink-0 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2 text-xs sm:text-sm font-semibold text-destructive transition-colors hover:bg-destructive/20"
                  >
                    Delete
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
      
      {/* Delete Tracker Confirmation Dialog */}
      <AlertDialog open={!!trackerToDelete} onOpenChange={(open) => {
        if (!open) {
          setTrackerToDelete(null);
          setDeleteConfirmation("");
        }
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>⚠️ Delete Kelly Tracker?</AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <p>
                You are about to permanently delete the tracker <strong>"{trackerToDelete?.name}"</strong>.
              </p>
              <p className="text-destructive font-semibold">
                This action cannot be undone. All bet history will be lost.
              </p>
              <div className="mt-4">
                <Label htmlFor="delete-confirmation" className="text-foreground">
                  Type the tracker name to confirm:
                </Label>
                <Input
                  id="delete-confirmation"
                  value={deleteConfirmation}
                  onChange={(e) => setDeleteConfirmation(e.target.value)}
                  placeholder={trackerToDelete?.name || ""}
                  className="mt-2"
                  disabled={deleting}
                />
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDeleteTracker();
              }}
              disabled={deleting || deleteConfirmation !== trackerToDelete?.name}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Deleting..." : "Delete Permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
