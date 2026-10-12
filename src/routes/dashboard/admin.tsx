import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { getEdidangleTrackers, type EdidangleTracker } from "@/lib/edidangle.functions";
import { getRolloverTrackers, type RolloverTracker } from "@/lib/rollover.functions";
import { getPendingAccSlates } from "@/lib/acc.functions";
import { getPendingTenOddsSlates } from "@/lib/ten-odds.functions";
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
    try {
      const board = await getBoard();
      const edidangleTrackers = await getEdidangleTrackers();
      const rolloverTrackers = await getRolloverTrackers();
      const pendingAccSlates = await getPendingAccSlates();
      const pendingTenOddsSlates = await getPendingTenOddsSlates();
      return { 
        board, 
        edidangleTrackers, 
        rolloverTrackers,
        pendingAccSlates, 
        pendingTenOddsSlates 
      };
    } catch (error) {
      console.error("[ADMIN_LOADER] Error:", error);
      // Return empty data if there's an error
      return {
        board: { todaysPick: null, history: [] },
        edidangleTrackers: [],
        rolloverTrackers: [],
        pendingAccSlates: [],
        pendingTenOddsSlates: []
      };
    }
  },
  component: AdminPage,
});

function AdminPage() {
  const { board, edidangleTrackers, rolloverTrackers, pendingAccSlates, pendingTenOddsSlates } = Route.useLoaderData() as any;
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  
  // Admin PIN protection
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  
  // Session timer
  const [timeRemaining, setTimeRemaining] = useState(300); // 5 minutes in seconds
  const [showWarning, setShowWarning] = useState(false);
  
  // Active users
  const [activeUsers, setActiveUsers] = useState<any[]>([]);
  const [userCount, setUserCount] = useState(0);
  
  // Settlement state
  const [selectedPick, setSelectedPick] = useState<Pick | null>(null);
  const [settling, setSettling] = useState(false);
  const [finalTotal, setFinalTotal] = useState("");

  // ACC settlement state
  const [settlingAcc, setSettlingAcc] = useState(false);
  const [accPickResults, setAccPickResults] = useState<Record<string, string>>({});

  // 10-Odds settlement state
  const [settlingTenOdds, setSettlingTenOdds] = useState(false);
  const [tenOddsPickResults, setTenOddsPickResults] = useState<Record<string, string>>({});

  // Edidangle delete state
  const [edidangleTrackerToDelete, setEdidangleTrackerToDelete] = useState<EdidangleTracker | null>(null);
  const [edidangleDeleteConfirmation, setEdidangleDeleteConfirmation] = useState("");
  const [deletingEdidangle, setDeletingEdidangle] = useState(false);

  // Rollover delete state
  const [rolloverTrackerToDelete, setRolloverTrackerToDelete] = useState<RolloverTracker | null>(null);
  const [rolloverDeleteConfirmation, setRolloverDeleteConfirmation] = useState("");
  const [deletingRollover, setDeletingRollover] = useState(false);

  // Rollover pick selection state
  const [selectingPickForTracker, setSelectingPickForTracker] = useState<RolloverTracker | null>(null);
  const [updatingRolloverPick, setUpdatingRolloverPick] = useState(false);

  // Combine pending picks from all sources (daily picks, ACC, 10-odds)
  const pendingPicks = [
    // Daily picks (from board.history) - mapped to common format
    ...board.history
      .filter((p: Pick) => p.status === "pending")
      .map((p: Pick) => ({
        id: p.id,
        home_team: p.home_team,
        away_team: p.away_team,
        league: p.sport_title, // Map sport_title to league for consistency
        kickoff: p.commence_time, // Map commence_time to kickoff
        market: "Totals", // Daily picks are always totals
        selection: p.selection,
        odds: Number(p.odds),
        confidence: p.confidence || 0, // Default to 0 if not set
        status: p.status,
      })),
    
    // ACC picks (from pending slates, flattened)
    ...pendingAccSlates.flatMap((slate: any) => 
      slate.picks
        .filter((p: any) => p.status === "pending")
        .map((p: any) => ({
          id: p.id,
          home_team: p.home_team,
          away_team: p.away_team,
          league: p.league,
          kickoff: p.kickoff,
          market: p.market,
          selection: p.selection,
          odds: Number(p.odds),
          confidence: p.confidence,
          status: p.status,
        }))
    ),
    
    // 10-Odds picks (from pending slates, flattened)
    ...pendingTenOddsSlates.flatMap((slate: any) => 
      slate.picks
        .filter((p: any) => p.status === "pending")
        .map((p: any) => ({
          id: p.id,
          home_team: p.home_team,
          away_team: p.away_team,
          league: p.league,
          kickoff: p.kickoff,
          market: p.market,
          selection: p.selection,
          odds: Number(p.odds),
          confidence: p.confidence,
          status: p.status,
        }))
    ),
  ];

  // Check if admin is already authenticated and load session expiry
  useEffect(() => {
    const checkAuth = async () => {
      const authenticated = await isAdminAuthenticated();
      setIsAuthorized(authenticated);
      
      if (authenticated) {
        // Load session expiry from sessionStorage
        const storedExpiry = sessionStorage.getItem('admin_session_expiry');
        if (storedExpiry) {
          const expiryTime = parseInt(storedExpiry, 10);
          const now = Date.now();
          const remaining = Math.max(0, Math.floor((expiryTime - now) / 1000));
          
          if (remaining > 0) {
            setTimeRemaining(remaining);
          } else {
            // Session expired
            setIsAuthorized(false);
            sessionStorage.removeItem('admin_session_expiry');
          }
        } else {
          // No stored expiry, set new one (5 minutes from now)
          const expiryTime = Date.now() + (300 * 1000);
          sessionStorage.setItem('admin_session_expiry', expiryTime.toString());
          setTimeRemaining(300);
        }
      }
    };
    checkAuth();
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

  // Session countdown timer (synced with sessionStorage)
  useEffect(() => {
    if (!isAuthorized) return;

    const timer = setInterval(() => {
      const storedExpiry = sessionStorage.getItem('admin_session_expiry');
      if (!storedExpiry) {
        setIsAuthorized(false);
        return;
      }

      const expiryTime = parseInt(storedExpiry, 10);
      const now = Date.now();
      const remaining = Math.max(0, Math.floor((expiryTime - now) / 1000));

      setTimeRemaining(remaining);

      if (remaining <= 0) {
        // Session expired
        setIsAuthorized(false);
        sessionStorage.removeItem('admin_session_expiry');
        clearInterval(timer);
      } else if (remaining === 60) {
        // Show warning at 1 minute remaining
        setShowWarning(true);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [isAuthorized]);

  const handleExtendSession = async () => {
    try {
      const response = await fetch("/api/admin-auth", {
        method: "PATCH",
        credentials: "include",
      });

      if (response.ok) {
        // Extend by 2 minutes from now
        const newExpiry = Date.now() + (120 * 1000);
        sessionStorage.setItem('admin_session_expiry', newExpiry.toString());
        setTimeRemaining(120);
        setShowWarning(false);
      }
    } catch (error) {
      console.error("Failed to extend session:", error);
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const handlePinSubmit = async () => {
    const verified = await verifyAdminPin(pin);
    if (verified) {
      // Set session expiry (5 minutes from now)
      const expiryTime = Date.now() + (300 * 1000);
      sessionStorage.setItem('admin_session_expiry', expiryTime.toString());
      setTimeRemaining(300);
      setIsAuthorized(true);
      setPinError("");
    } else {
      setPinError("Incorrect PIN. Try again.");
      setPin("");
    }
  };

  const handleSettlement = async (status: string) => {
    if (!selectedPick) {
      setError("Please select a pick first");
      return;
    }

    setSettling(true);
    setError(null);
    setMessage(null);

    try {
      // Use REST API endpoint instead of server function
      const response = await fetch("/api/settle-pick", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          pickId: selectedPick.id,
          status: status,
          finalTotal: finalTotal ? parseFloat(finalTotal) : null,
        }),
      });

      const result = await response.json();

      if (result.success) {
        setMessage(`Pick settled as ${status.toUpperCase()}! Profit: ₦${result.profit.toFixed(2)}`);
        setFinalTotal(""); // Clear the input
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setError(result.error || "Settlement failed");
      }
    } catch (err: any) {
      console.error("Settlement error:", err);
      setError(err.message || "Settlement failed");
    } finally {
      setSettling(false);
    }
  };

  const handleDeleteEdidangleTracker = async () => {
    if (!edidangleTrackerToDelete) return;
    
    if (edidangleDeleteConfirmation !== edidangleTrackerToDelete.name) {
      setError("Tracker name doesn't match. Deletion cancelled.");
      setEdidangleTrackerToDelete(null);
      setEdidangleDeleteConfirmation("");
      return;
    }

    setDeletingEdidangle(true);
    setError(null);

    try {
      const response = await fetch("/api/edidangle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          action: "delete",
          trackerId: edidangleTrackerToDelete.id 
        }),
      });

      const result = await response.json();

      if (result.success) {
        setMessage(`Edidangle tracker "${edidangleTrackerToDelete.name}" deleted successfully`);
        setEdidangleTrackerToDelete(null);
        setEdidangleDeleteConfirmation("");
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setError(result.error || "Failed to delete Edidangle tracker");
      }
    } catch (err: any) {
      console.error("Delete Edidangle tracker error:", err);
      setError(err.message || "Failed to delete Edidangle tracker");
    } finally {
      setDeletingEdidangle(false);
    }
  };

  const handleDeleteRolloverTracker = async () => {
    if (!rolloverTrackerToDelete) return;
    
    if (rolloverDeleteConfirmation !== rolloverTrackerToDelete.name) {
      setError("Tracker name doesn't match. Deletion cancelled.");
      setRolloverTrackerToDelete(null);
      setRolloverDeleteConfirmation("");
      return;
    }

    setDeletingRollover(true);
    setError(null);

    try {
      const response = await fetch("/api/rollover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          action: "delete",
          trackerId: rolloverTrackerToDelete.id 
        }),
      });

      const result = await response.json();

      if (result.success) {
        setMessage(`Rollover tracker "${rolloverTrackerToDelete.name}" deleted successfully`);
        setRolloverTrackerToDelete(null);
        setRolloverDeleteConfirmation("");
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setError(result.error || "Failed to delete Rollover tracker");
      }
    } catch (err: any) {
      console.error("Delete Rollover tracker error:", err);
      setError(err.message || "Failed to delete Rollover tracker");
    } finally {
      setDeletingRollover(false);
    }
  };

  const handleUpdateRolloverPick = async (pickId: string) => {
    if (!selectingPickForTracker) return;

    setUpdatingRolloverPick(true);
    setError(null);

    try {
      const response = await fetch("/api/rollover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-pick",
          trackerId: selectingPickForTracker.id,
          pickId: pickId,
        }),
      });

      const result = await response.json();

      if (result.success) {
        setMessage(`Pick selected for "${selectingPickForTracker.name}"`);
        setSelectingPickForTracker(null);
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setError(result.error || "Failed to update pick selection");
      }
    } catch (err: any) {
      console.error("Update rollover pick error:", err);
      setError(err.message || "Failed to update pick selection");
    } finally {
      setUpdatingRolloverPick(false);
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
                Session expires after 5 minutes of inactivity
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
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold mb-2">Admin Panel</h1>
            <p className="text-sm sm:text-base text-muted-foreground">
              Manage predictions, settle games, and view active users
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm text-muted-foreground">Session expires in</p>
            <p className={`text-2xl font-bold ${timeRemaining <= 60 ? "text-destructive" : "text-[#10B981]"}`}>
              {formatTime(timeRemaining)}
            </p>
          </div>
        </div>
      </header>

      {/* Session Warning */}
      {showWarning && (
        <div className="mb-6 rounded-2xl border border-amber-500/50 bg-amber-500/10 p-4 shadow-lg">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-2xl">⚠️</span>
              <div>
                <p className="font-semibold text-amber-600 dark:text-amber-500">
                  Session Expiring Soon!
                </p>
                <p className="text-sm text-amber-600/80 dark:text-amber-500/80">
                  Your session will expire in {formatTime(timeRemaining)}
                </p>
              </div>
            </div>
            <button
              onClick={handleExtendSession}
              className="rounded-lg border-2 border-amber-500 bg-amber-500/20 px-4 py-2 font-semibold text-amber-600 transition-colors hover:bg-amber-500/30 dark:text-amber-500"
            >
              Extend +2 min
            </button>
          </div>
        </div>
      )}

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
                    onClick={() => setSelectedPick(pick)}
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

            {/* Settlement Buttons */}
            {selectedPick && (
              <div className="space-y-4 rounded-2xl border border-border bg-secondary/20 p-6">
                <div>
                  <h3 className="font-semibold text-foreground">
                    Settle: {selectedPick.away_team} @ {selectedPick.home_team}
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {selectedPick.selection} {Number(selectedPick.line)} @ {Number(selectedPick.odds).toFixed(2)}
                  </p>
                </div>

                {/* Final Total Input */}
                <div>
                  <Label htmlFor="finalTotal" className="text-sm font-medium text-foreground">
                    Final Total (optional)
                  </Label>
                  <Input
                    id="finalTotal"
                    type="number"
                    step="0.5"
                    placeholder="e.g., 4.5"
                    value={finalTotal}
                    onChange={(e) => setFinalTotal(e.target.value)}
                    className="mt-2"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Enter the final total for this game (for display purposes)
                  </p>
                </div>

                {/* Settlement Buttons - Like daily-2-odds */}
                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    onClick={() => handleSettlement("won")}
                    disabled={settling}
                    className="flex-1 rounded-xl border-2 border-success bg-success/10 px-6 py-4 font-semibold text-success transition-all hover:bg-success/20 disabled:opacity-50"
                  >
                    ✅ Won
                  </button>
                  <button
                    onClick={() => handleSettlement("lost")}
                    disabled={settling}
                    className="flex-1 rounded-xl border-2 border-destructive bg-destructive/10 px-6 py-4 font-semibold text-destructive transition-all hover:bg-destructive/20 disabled:opacity-50"
                  >
                    ❌ Lost
                  </button>
                  <button
                    onClick={() => handleSettlement("void")}
                    disabled={settling}
                    className="flex-1 rounded-xl border-2 border-border bg-muted px-6 py-4 font-semibold text-muted-foreground transition-all hover:bg-muted/80 disabled:opacity-50"
                  >
                    ⚪ Void
                  </button>
                </div>

                {settling && (
                  <p className="text-center text-sm text-muted-foreground">
                    Settling pick...
                  </p>
                )}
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

      {/* ACC Slate Settlement - ALL PENDING SLATES */}
      {pendingAccSlates && pendingAccSlates.length > 0 && pendingAccSlates.map((accData: any) => (
        <section key={accData.slate.id} className="mb-6 sm:mb-8 rounded-2xl sm:rounded-3xl border border-border bg-card p-4 sm:p-6 lg:p-8 shadow-lg">
          <h2 className="text-lg sm:text-xl font-bold text-foreground">
            ACC Slate Settlement - {new Date(accData.slate.slate_date).toLocaleDateString()}
          </h2>
          <p className="mt-2 text-xs sm:text-sm text-muted-foreground">
            Settle today's ACC slate (ALL picks must win for slate to win, 1 loss = slate lost)
          </p>

          <div className="mt-6 space-y-4">
            {/* ACC Picks */}
            {accData.picks.map((pick: any, index: number) => (
              <div key={pick.id} className="rounded-2xl border border-border bg-secondary/20 p-4 sm:p-5">
                {/* Pick Number */}
                <div className="mb-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Pick {index + 1}
                  </span>
                </div>

                {/* Team Names - Bigger & Bolder */}
                <h3 className="text-lg sm:text-xl font-bold text-foreground mb-3">
                  {pick.home_team} vs {pick.away_team}
                </h3>

                {/* League */}
                <p className="text-xs text-muted-foreground mb-3">
                  {pick.league}
                </p>

                {/* Prediction - Bright Green, Stands Out */}
                <div className="mb-3 rounded-xl bg-[#10B981]/20 border-2 border-[#10B981] p-3">
                  <p className="text-sm font-bold text-[#10B981]">
                    {pick.market}: {pick.selection} @ {Number(pick.odds).toFixed(2)}
                  </p>
                </div>

                {/* Confidence */}
                <p className="text-xs text-muted-foreground mb-4">
                  Confidence: {pick.confidence}%
                </p>
                
                {/* Result Dropdown */}
                <div>
                  <Label>Result</Label>
                  <Select 
                    value={accPickResults[pick.id] || ""} 
                    onValueChange={(value) => setAccPickResults(prev => ({ ...prev, [pick.id]: value }))}
                  >
                    <SelectTrigger className="mt-2">
                      <SelectValue placeholder="Select result..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="won">Won ✅</SelectItem>
                      <SelectItem value="lost">Lost ❌</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ))}

            {/* Settle Button */}
            <button
              onClick={async () => {
                const allPicks = accData.picks;
                const allSettled = allPicks.every((p: any) => accPickResults[p.id]);
                
                if (!allSettled) {
                  setError("Please settle all picks before submitting");
                  return;
                }

                setSettlingAcc(true);
                setError(null);
                setMessage(null);

                try {
                  // Check if ANY pick lost
                  const anyLost = allPicks.some((p: any) => accPickResults[p.id] === "lost");
                  const slateStatus = anyLost ? "lost" : "won";

                  // Use REST API endpoint for ACC settlement
                  const response = await fetch("/api/settle-acc", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      slateId: accData.slate.id,
                      slateStatus,
                      pickResults: allPicks.map((p: any) => ({
                        pickId: p.id,
                        status: accPickResults[p.id],
                      })),
                    }),
                  });

                  const result = await response.json();

                  if (result.success) {
                    setMessage(`ACC Slate settled as ${slateStatus.toUpperCase()}! Profit: ₦${result.profit.toFixed(2)}`);
                    setTimeout(() => window.location.reload(), 1500);
                  } else {
                    setError(result.error || "Settlement failed");
                  }
                } catch (err: any) {
                  console.error("ACC settlement error:", err);
                  setError(err.message || "Settlement failed");
                } finally {
                  setSettlingAcc(false);
                }
              }}
              disabled={settlingAcc || !accData.picks.every((p: any) => accPickResults[p.id])}
              className="w-full rounded-xl bg-[#10B981] px-6 py-3 font-semibold text-white transition-colors hover:bg-[#10B981]/90 disabled:opacity-50"
            >
              {settlingAcc ? "Settling..." : "💾 Settle ACC Slate"}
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
      ))}

      {/* 10-Odds Slate Settlement - ALL PENDING SLATES */}
      {pendingTenOddsSlates && pendingTenOddsSlates.length > 0 && pendingTenOddsSlates.map((tenOddsData: any) => (
        <section key={tenOddsData.slate.id} className="mb-6 sm:mb-8 rounded-2xl sm:rounded-3xl border border-purple-500/50 bg-card p-4 sm:p-6 lg:p-8 shadow-lg">
          <h2 className="text-lg sm:text-xl font-bold text-foreground">
            10-Odds Slate - {new Date(tenOddsData.slate.slate_date).toLocaleDateString()}
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            {tenOddsData.picks.length} picks • {Number(tenOddsData.slate.total_odds).toFixed(2)} total odds
          </p>

          {/* Individual Picks */}
          <div className="mt-4 sm:mt-6 space-y-3 sm:space-y-4">
            {tenOddsData.picks.map((pick: any, index: number) => (
              <div
                key={pick.id}
                className="overflow-hidden rounded-xl border border-border bg-secondary/20 p-3 sm:p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Pick {index + 1}
                    </p>
                    <p className="mt-1 font-semibold text-foreground text-sm sm:text-base">
                      {pick.home_team} vs {pick.away_team}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{pick.league}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                      <span className="rounded-full border border-border bg-secondary px-2 py-0.5 sm:px-3 sm:py-1">
                        {pick.market}: {pick.selection}
                      </span>
                      <span className="font-mono font-semibold text-purple-600">
                        {Number(pick.odds).toFixed(2)}
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0">
                    <Label className="block text-xs font-semibold text-muted-foreground mb-1 sm:mb-2 whitespace-nowrap">
                      Result
                    </Label>
                    <Select
                      value={tenOddsPickResults[pick.id] || ""}
                      onValueChange={(value) =>
                        setTenOddsPickResults((prev) => ({ ...prev, [pick.id]: value }))
                      }
                    >
                      <SelectTrigger className="w-full sm:w-32 text-xs sm:text-sm h-8 sm:h-10">
                        <SelectValue placeholder="Choose" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="won">✓ Won</SelectItem>
                        <SelectItem value="lost">✗ Lost</SelectItem>
                        <SelectItem value="void">⊘ Void</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Settle Button */}
          <div className="mt-4 sm:mt-6">
            <button
              onClick={async () => {
                setSettlingTenOdds(true);
                setMessage(null);
                setError(null);

                const allPicks = tenOddsData.picks;

                try {
                  // Check if ANY pick lost or void
                  const anyLost = allPicks.some((p: any) => tenOddsPickResults[p.id] === "lost");
                  const anyVoid = allPicks.some((p: any) => tenOddsPickResults[p.id] === "void");
                  
                  // If any pick lost or void, whole slate is lost
                  const slateStatus = (anyLost || anyVoid) ? "lost" : "won";

                  // Create settle API endpoint
                  const response = await fetch("/api/settle-ten-odds", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      slateId: tenOddsData.slate.id,
                      slateStatus,
                      pickResults: allPicks.map((p: any) => ({
                        pickId: p.id,
                        status: tenOddsPickResults[p.id],
                      })),
                    }),
                  });

                  const result = await response.json();

                  if (result.success) {
                    setMessage(`10-Odds Slate settled as ${slateStatus.toUpperCase()}! Profit: ₦${result.profit.toFixed(2)}`);
                    setTimeout(() => window.location.reload(), 1500);
                  } else {
                    setError(result.error || "Settlement failed");
                  }
                } catch (err: any) {
                  console.error("10-Odds settlement error:", err);
                  setError(err.message || "Settlement failed");
                } finally {
                  setSettlingTenOdds(false);
                }
              }}
              disabled={settlingTenOdds || !tenOddsData.picks.every((p: any) => tenOddsPickResults[p.id])}
              className="w-full rounded-xl bg-purple-600 px-6 py-3 font-semibold text-white transition-colors hover:bg-purple-600/90 disabled:opacity-50"
            >
              {settlingTenOdds ? "Settling..." : "💾 Settle 10-Odds Slate"}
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
      ))}

      {/* Edidangle Tracker Management */}
      <section className="mt-6 sm:mt-8 rounded-xl sm:rounded-2xl border border-border bg-card p-4 sm:p-6">
        <h2 className="text-base sm:text-lg font-bold text-foreground">Edidangle Trackers</h2>
        <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
          Manage all Edidangle progressive stake trackers
        </p>

        {edidangleTrackers.length === 0 ? (
          <div className="mt-4 sm:mt-6 rounded-lg border border-dashed border-border p-6 sm:p-8 text-center">
            <p className="text-xs sm:text-sm text-muted-foreground">
              No Edidangle trackers created yet
            </p>
          </div>
        ) : (
          <div className="mt-4 sm:mt-6 space-y-3">
            {edidangleTrackers.map((tracker: EdidangleTracker) => {
              const profitLoss = Number(tracker.total_profit);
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
                      <span className="whitespace-nowrap">Level {tracker.current_level}</span>
                      <span className="whitespace-nowrap">{tracker.total_bets} bets</span>
                      <span className="whitespace-nowrap">{tracker.wins}W-{tracker.losses}L-{tracker.voids}V</span>
                    </div>
                  </div>
                  <button
                    onClick={() => setEdidangleTrackerToDelete(tracker)}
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

      {/* Rollover Tracker Management */}
      <section className="mt-6 sm:mt-8 rounded-xl sm:rounded-2xl border border-border bg-card p-4 sm:p-6">
        <h2 className="text-base sm:text-lg font-bold text-foreground">Rollover Trackers</h2>
        <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
          Manage all Rollover bet trackers
        </p>

        {rolloverTrackers.length === 0 ? (
          <div className="mt-4 sm:mt-6 rounded-lg border border-dashed border-border p-6 sm:p-8 text-center">
            <p className="text-xs sm:text-sm text-muted-foreground">
              No Rollover trackers created yet
            </p>
          </div>
        ) : (
          <div className="mt-4 sm:mt-6 space-y-3">
            {rolloverTrackers.map((tracker: RolloverTracker) => {
              const profitLoss = Number(tracker.current_balance) - Number(tracker.starting_balance);
              const isProfit = profitLoss >= 0;
              const progress = (Number(tracker.current_balance) / Number(tracker.target_amount)) * 100;
              
              // Find the selected pick details if one is selected (search all pick sources)
              const selectedPick = tracker.selected_pick_id 
                ? pendingPicks.find((p: any) => p.id === tracker.selected_pick_id) || 
                  // Also check settled picks from board.history (mapped to common format)
                  (() => {
                    const settledPick = board.history.find((p: Pick) => p.id === tracker.selected_pick_id);
                    if (!settledPick) return null;
                    return {
                      id: settledPick.id,
                      home_team: settledPick.home_team,
                      away_team: settledPick.away_team,
                      league: settledPick.sport_title,
                      kickoff: settledPick.commence_time,
                      market: "Totals",
                      selection: settledPick.selection,
                      odds: Number(settledPick.odds),
                      confidence: settledPick.confidence || 0,
                      status: settledPick.status,
                    };
                  })()
                : null;
              
              return (
                <div
                  key={tracker.id}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-secondary/20 p-3 sm:p-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-foreground text-sm sm:text-base truncate">{tracker.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 sm:gap-4 text-xs sm:text-sm text-muted-foreground">
                        <span className="whitespace-nowrap">₦{Number(tracker.current_balance).toLocaleString()}</span>
                        <span className="whitespace-nowrap">Target: ₦{Number(tracker.target_amount).toLocaleString()}</span>
                        <span className="whitespace-nowrap">{progress.toFixed(0)}% complete</span>
                        <span className={`whitespace-nowrap ${isProfit ? "text-success" : "text-destructive"}`}>
                          {isProfit ? "+" : ""}₦{Math.abs(profitLoss).toLocaleString()}
                        </span>
                        <span className="whitespace-nowrap">{tracker.total_bets} bets</span>
                        <span className="whitespace-nowrap">{tracker.wins}W-{tracker.losses}L-{tracker.voids}V</span>
                      </div>
                      
                      {/* Show selected pick info */}
                      {selectedPick && (
                        <div className="mt-2 rounded-md bg-primary/10 border border-primary/20 p-2">
                          <p className="text-xs font-semibold text-primary">📌 Selected Pick:</p>
                          <p className="text-xs text-foreground mt-1">
                            {selectedPick.home_team} vs {selectedPick.away_team} • {selectedPick.market}: {selectedPick.selection} @ {selectedPick.odds}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(selectedPick.kickoff).toLocaleString()} • {selectedPick.league}
                          </p>
                        </div>
                      )}
                      
                      {!tracker.selected_pick_id && tracker.is_active && !tracker.is_busted && (
                        <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                          ⚠️ No pick selected - tracker inactive until pick is chosen
                        </p>
                      )}
                    </div>
                    
                    <div className="flex flex-row sm:flex-col gap-2 shrink-0">
                      {tracker.is_active && !tracker.is_busted && (
                        <button
                          onClick={() => setSelectingPickForTracker(tracker)}
                          className="flex-1 sm:flex-initial rounded-lg border border-primary/30 bg-primary/10 px-4 py-2 text-xs sm:text-sm font-semibold text-primary transition-colors hover:bg-primary/20"
                        >
                          {tracker.selected_pick_id ? "Change Pick" : "Select Pick"}
                        </button>
                      )}
                      <button
                        onClick={() => setRolloverTrackerToDelete(tracker)}
                        className="flex-1 sm:flex-initial rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2 text-xs sm:text-sm font-semibold text-destructive transition-colors hover:bg-destructive/20"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Delete Edidangle Tracker Confirmation Dialog */}
      <AlertDialog open={!!edidangleTrackerToDelete} onOpenChange={(open) => {
        if (!open) {
          setEdidangleTrackerToDelete(null);
          setEdidangleDeleteConfirmation("");
        }
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>⚠️ Delete Edidangle Tracker?</AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <p>
                You are about to permanently delete the tracker <strong>"{edidangleTrackerToDelete?.name}"</strong>.
              </p>
              <p className="text-destructive font-semibold">
                This action cannot be undone. All bet history will be lost.
              </p>
              <div className="mt-4">
                <Label htmlFor="edidangle-delete-confirmation" className="text-foreground">
                  Type the tracker name to confirm:
                </Label>
                <Input
                  id="edidangle-delete-confirmation"
                  value={edidangleDeleteConfirmation}
                  onChange={(e) => setEdidangleDeleteConfirmation(e.target.value)}
                  placeholder={edidangleTrackerToDelete?.name || ""}
                  className="mt-2"
                  disabled={deletingEdidangle}
                />
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingEdidangle}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDeleteEdidangleTracker();
              }}
              disabled={deletingEdidangle || edidangleDeleteConfirmation !== edidangleTrackerToDelete?.name}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingEdidangle ? "Deleting..." : "Delete Permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Rollover Tracker Confirmation Dialog */}
      <AlertDialog open={!!rolloverTrackerToDelete} onOpenChange={(open) => {
        if (!open) {
          setRolloverTrackerToDelete(null);
          setRolloverDeleteConfirmation("");
        }
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>⚠️ Delete Rollover Tracker?</AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <p>
                You are about to permanently delete the tracker <strong>"{rolloverTrackerToDelete?.name}"</strong>.
              </p>
              <p className="text-destructive font-semibold">
                This action cannot be undone. All bet history will be lost.
              </p>
              <div className="mt-4">
                <Label htmlFor="rollover-delete-confirmation" className="text-foreground">
                  Type the tracker name to confirm:
                </Label>
                <Input
                  id="rollover-delete-confirmation"
                  value={rolloverDeleteConfirmation}
                  onChange={(e) => setRolloverDeleteConfirmation(e.target.value)}
                  placeholder={rolloverTrackerToDelete?.name || ""}
                  className="mt-2"
                  disabled={deletingRollover}
                />
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingRollover}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDeleteRolloverTracker();
              }}
              disabled={deletingRollover || rolloverDeleteConfirmation !== rolloverTrackerToDelete?.name}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingRollover ? "Deleting..." : "Delete Permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Select Pick for Rollover Tracker Dialog */}
      <AlertDialog open={!!selectingPickForTracker} onOpenChange={(open) => {
        if (!open) {
          setSelectingPickForTracker(null);
        }
      }}>
        <AlertDialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>Select Pick for "{selectingPickForTracker?.name}"</AlertDialogTitle>
            <AlertDialogDescription>
              Choose a pending pick to follow with this rollover tracker. When the pick settles, your entire balance will be bet on it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          
          <div className="space-y-2 mt-4">
            {pendingPicks.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                No pending picks available. Generate today's pick first.
              </p>
            ) : (
              pendingPicks.map((pick: Pick) => (
                <button
                  key={pick.id}
                  onClick={() => handleUpdateRolloverPick(pick.id)}
                  disabled={updatingRolloverPick}
                  className="w-full text-left rounded-lg border border-border bg-secondary/20 p-4 transition-colors hover:bg-secondary/40 hover:border-primary/50 disabled:opacity-50"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-foreground text-sm">
                        {pick.home_team} vs {pick.away_team}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {pick.league} • {new Date(pick.kickoff).toLocaleString()}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
                          {pick.market}: {pick.selection}
                        </span>
                        <span className="rounded-full bg-success/10 px-2 py-1 text-xs font-medium text-success">
                          @ {pick.odds}
                        </span>
                        <span className="rounded-full bg-blue-500/10 px-2 py-1 text-xs font-medium text-blue-600 dark:text-blue-400">
                          {pick.confidence}% confidence
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold text-foreground">
                        Stake: ₦{Number(selectingPickForTracker?.current_balance || 0).toLocaleString()}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Win: ₦{(Number(selectingPickForTracker?.current_balance || 0) * Number(pick.odds)).toLocaleString()}
                      </p>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
          
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updatingRolloverPick}>Cancel</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
