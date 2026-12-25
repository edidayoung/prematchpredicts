import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { getBoard, type Pick } from "@/lib/picks.functions";
import { getEdidangleTrackers, type EdidangleTracker } from "@/lib/edidangle.functions";
import { getPendingSupportPickSlates } from "@/lib/support-pick.functions";
import { getPendingComboPickSlates } from "@/lib/combo-pick.functions";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { verifyAdminPin, isAdminAuthenticated } from "@/lib/admin-auth";
import { staffFetch } from "@/lib/staff-fetch";
import { GeneratePick } from "@/components/site/generate-pick";
import { getActiveSessions } from "@/lib/session-tracker";
import { Users, Settings, Target, Flame, TrendingUp, Shield } from "lucide-react";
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
      const pendingSupportPickSlates = await getPendingSupportPickSlates();
      const pendingComboPickSlates = await getPendingComboPickSlates();
      return { 
        board, 
        edidangleTrackers, 
        pendingSupportPickSlates, 
        pendingComboPickSlates 
      };
    } catch (error) {
      console.error("[ADMIN_LOADER] Error:", error);
      return {
        board: { todaysPick: null, history: [], stats: { streak: 0 } },
        edidangleTrackers: [],
        pendingSupportPickSlates: [],
        pendingComboPickSlates: []
      };
    }
  },
  component: AdminPage,
});

function AdminPage() {
  const { board, edidangleTrackers, pendingSupportPickSlates, pendingComboPickSlates } = Route.useLoaderData() as any;
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  
  // Admin PIN protection
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  
  // Session timer (7 minutes)
  const [timeRemaining, setTimeRemaining] = useState(420); // 7 minutes in seconds
  
  // Active users
  const [activeUsers, setActiveUsers] = useState<any[]>([]);
  const [userCount, setUserCount] = useState(0);
  
  // Daily pick settlement state
  const [selectedPick, setSelectedPick] = useState<Pick | null>(null);
  const [settling, setSettling] = useState(false);
  const [finalTotal, setFinalTotal] = useState("");

  // Support Pick settlement state
  const [settlingSupportPick, setSettlingSupportPick] = useState(false);
  const [supportPickResults, setSupportPickResults] = useState<Record<string, string>>({});

  // Combo Pick settlement state
  const [settlingComboPick, setSettlingComboPick] = useState(false);
  const [comboPickResults, setComboPickResults] = useState<Record<string, string>>({});

  // Edidangle delete state
  const [edidangleTrackerToDelete, setEdidangleTrackerToDelete] = useState<EdidangleTracker | null>(null);
  const [edidangleDeleteConfirmation, setEdidangleDeleteConfirmation] = useState("");
  const [deletingEdidangle, setDeletingEdidangle] = useState(false);

  // Regeneration delete states
  const [deletingDaily, setDeletingDaily] = useState(false);
  const [deletingSupportPick, setDeletingSupportPick] = useState(false);
  const [deletingComboPick, setDeletingComboPick] = useState(false);
  const [regenerationMessage, setRegenerationMessage] = useState<string | null>(null);
  const [regenerationError, setRegenerationError] = useState<string | null>(null);
  const [regenerationConfirm, setRegenerationConfirm] = useState<string | null>(null);

  // Get current dates for display
  const [todayDisplay, setTodayDisplay] = useState("");

  useEffect(() => {
    const today = new Date();
    const displayDate = today.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
    setTodayDisplay(displayDate);
  }, []);

  // ONLY daily picks for manual settlement (not Support Pick or Combo Picks)
  const pendingDailyPicks = board.history.filter((p: Pick) => p.status === "pending");

  // Check admin auth
  useEffect(() => {
    const checkAuth = async () => {
      const authenticated = await isAdminAuthenticated();
      setIsAuthorized(authenticated);
      
      if (authenticated) {
        const storedExpiry = sessionStorage.getItem('admin_session_expiry');
        if (storedExpiry) {
          const expiryTime = parseInt(storedExpiry, 10);
          const now = Date.now();
          const remaining = Math.max(0, Math.floor((expiryTime - now) / 1000));
          
          if (remaining > 0) {
            setTimeRemaining(remaining);
          } else {
            setIsAuthorized(false);
            sessionStorage.removeItem('admin_session_expiry');
          }
        } else {
          const expiryTime = Date.now() + (420 * 1000); // 7 minutes
          sessionStorage.setItem('admin_session_expiry', expiryTime.toString());
          setTimeRemaining(420);
        }
      }
    };
    checkAuth();
  }, []);

  // Fetch active users
  useEffect(() => {
    if (!isAuthorized) return;
    
    const fetchUsers = async () => {
      const sessions = await getActiveSessions();
      setActiveUsers(sessions);
      setUserCount(sessions.length);
    };
    
    fetchUsers();
    const interval = setInterval(fetchUsers, 10000);
    
    return () => clearInterval(interval);
  }, [isAuthorized]);

  // Session countdown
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
        setIsAuthorized(false);
        sessionStorage.removeItem('admin_session_expiry');
        clearInterval(timer);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [isAuthorized]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const handlePinSubmit = async () => {
    const verified = await verifyAdminPin(pin);
    if (verified) {
      const expiryTime = Date.now() + (420 * 1000); // 7 minutes
      sessionStorage.setItem('admin_session_expiry', expiryTime.toString());
      setTimeRemaining(420);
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
      const response = await staffFetch("/api/settle-pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pickId: selectedPick.id,
          status: status,
          finalTotal: finalTotal ? parseFloat(finalTotal) : null,
        }),
      });

      const result = await response.json();

      if (result.success) {
        setMessage(`Pick settled as ${status.toUpperCase()}! Profit: ₦${result.profit.toFixed(2)}`);
        setFinalTotal("");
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

  const handleDeleteDailyPick = async () => {
    setDeletingDaily(true);
    setRegenerationError(null);
    setRegenerationMessage(null);

    try {
      const response = await staffFetch("/api/picks/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete" }),
      });

      const result = await response.json();

      if (result.success) {
        setRegenerationMessage(`Daily pick for ${result.displayDate} deleted at ${new Date().toLocaleTimeString()}`);
        setRegenerationConfirm(null);
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setRegenerationError(result.error || "Failed to delete daily pick");
      }
    } catch (err: any) {
      console.error("Delete daily pick error:", err);
      setRegenerationError(err.message || "Failed to delete daily pick");
    } finally {
      setDeletingDaily(false);
    }
  };

  const handleDeleteSupportPickSlate = async () => {
    setDeletingSupportPick(true);
    setRegenerationError(null);
    setRegenerationMessage(null);

    try {
      const response = await staffFetch("/api/support-pick/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete" }),
      });

      const result = await response.json();

      if (result.success) {
        setRegenerationMessage(`Support Pick slate for ${result.displayDate} deleted at ${new Date().toLocaleTimeString()}`);
        setRegenerationConfirm(null);
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setRegenerationError(result.error || "Failed to delete Support Pick slate");
      }
    } catch (err: any) {
      console.error("Delete Support Pick slate error:", err);
      setRegenerationError(err.message || "Failed to delete Support Pick slate");
    } finally {
      setDeletingSupportPick(false);
    }
  };

  const handleDeleteComboPickSlate = async () => {
    setDeletingComboPick(true);
    setRegenerationError(null);
    setRegenerationMessage(null);

    try {
      const response = await staffFetch("/api/combo-pick/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete" }),
      });

      const result = await response.json();

      if (result.success) {
        setRegenerationMessage(`Combo Pick slate for ${result.displayDate} deleted at ${new Date().toLocaleTimeString()}`);
        setRegenerationConfirm(null);
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setRegenerationError(result.error || "Failed to delete Combo Pick slate");
      }
    } catch (err: any) {
      console.error("Delete Combo Pick slate error:", err);
      setRegenerationError(err.message || "Failed to delete Combo Pick slate");
    } finally {
      setDeletingComboPick(false);
    }
  };

  // PIN entry screen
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
                Session expires after 7 minutes of inactivity
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <header className="mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold mb-2">Admin Panel</h1>
            <p className="text-sm text-muted-foreground">
              Manage predictions, settle games, and track performance
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm text-muted-foreground">Session expires in</p>
            <p className={`text-2xl font-bold ${timeRemaining <= 120 ? "text-destructive" : "text-[#10B981]"}`}>
              {formatTime(timeRemaining)}
            </p>
          </div>
        </div>
      </header>

      {/* Active Users */}
      <section className="mb-6 rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-lg">
        <div className="flex items-center gap-3 mb-3">
          <Users className="h-5 w-5 text-[#10B981]" />
          <h2 className="text-lg font-bold text-foreground">Active Users</h2>
        </div>
        
        <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/40 p-4">
          <div>
            <p className="text-3xl font-bold text-[#10B981]">{userCount}</p>
            <p className="text-xs text-muted-foreground">{userCount === 1 ? "User" : "Users"} Online</p>
          </div>
          {activeUsers.length > 0 && (
            <div className="text-right text-xs text-muted-foreground">
              Last: {new Date(activeUsers[0].last_seen).toLocaleTimeString()}
            </div>
          )}
        </div>
      </section>

      {/* TODAY'S DAILY PICK: only made from here */}
      <GeneratePick today={board?.today ?? null} />

      {/* REGENERATION CONTROLS - COLLAPSIBLE */}
      <section className="mb-6">
        <button
          onClick={() => setRegenerationConfirm(regenerationConfirm === "menu" ? null : "menu")}
          className="w-full flex items-center justify-between rounded-lg border border-red-500 bg-red-500/20 px-4 py-3 transition-colors hover:bg-red-500/30"
        >
          <div className="flex items-center gap-3">
            <Shield className="h-5 w-5 text-red-500" />
            <div className="text-left">
              <p className="text-sm font-semibold text-foreground">Danger Zone</p>
              <p className="text-xs text-muted-foreground">Delete picks to regenerate</p>
            </div>
          </div>
          <span className={`text-red-500 transition-transform ${regenerationConfirm === "menu" ? "rotate-180" : ""}`}>
            ▼
          </span>
        </button>

        {regenerationConfirm === "menu" && (
          <div className="mt-2 rounded-lg border border-border bg-card p-2">
            {/* Single Row - 3 Buttons */}
            <div className="grid grid-cols-3 gap-2">
              {/* Daily Pick */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setRegenerationConfirm("daily");
                }}
                className="rounded-lg border border-cyan-500 bg-cyan-500/20 px-2 py-1.5 text-xs font-medium text-cyan-400 transition-colors hover:bg-cyan-500/30"
                disabled={deletingDaily}
              >
                Daily
              </button>

              {/* Support Pick */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setRegenerationConfirm("supportPick");
                }}
                className="rounded-lg border border-green-500 bg-green-500/20 px-2 py-1.5 text-xs font-medium text-green-400 transition-colors hover:bg-green-500/30"
                disabled={deletingSupportPick}
              >
                Roll
              </button>

              {/* Combo Picks */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setRegenerationConfirm("combo-pick");
                }}
                className="rounded-lg border border-purple-500 bg-purple-500/20 px-2 py-1.5 text-xs font-medium text-purple-400 transition-colors hover:bg-purple-500/30"
                disabled={deletingComboPick}
              >
                Combo
              </button>
            </div>
          </div>
        )}

        {/* Daily Pick Alert Dialog */}
        <AlertDialog open={regenerationConfirm === "daily"} onOpenChange={(open) => {
          if (!open) setRegenerationConfirm("menu");
        }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Today's Daily Pick?</AlertDialogTitle>
              <AlertDialogDescription className="pt-3">
                <p className="font-semibold text-foreground mb-2">Delete pick for <span className="text-cyan-600">{todayDisplay}</span>?</p>
                <p className="text-sm text-muted-foreground">Allows regeneration on next page load.</p>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setRegenerationConfirm("menu")}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDeleteDailyPick}
                disabled={deletingDaily}
                className="bg-destructive hover:bg-destructive/90"
              >
                {deletingDaily ? "Deleting..." : "Delete"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Support Pick Alert Dialog */}
        <AlertDialog open={regenerationConfirm === "supportPick"} onOpenChange={(open) => {
          if (!open) setRegenerationConfirm("menu");
        }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Today's Support Pick?</AlertDialogTitle>
              <AlertDialogDescription className="pt-3">
                <p className="font-semibold text-foreground mb-2">Delete slate for <span className="text-green-600">{todayDisplay}</span>?</p>
                <p className="text-sm text-muted-foreground">Deletes all picks and allows regeneration.</p>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setRegenerationConfirm("menu")}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDeleteSupportPickSlate}
                disabled={deletingSupportPick}
                className="bg-destructive hover:bg-destructive/90"
              >
                {deletingSupportPick ? "Deleting..." : "Delete"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Combo Picks Alert Dialog */}
        <AlertDialog open={regenerationConfirm === "combo-pick"} onOpenChange={(open) => {
          if (!open) setRegenerationConfirm("menu");
        }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Today's Combo Picks?</AlertDialogTitle>
              <AlertDialogDescription className="pt-3">
                <p className="font-semibold text-foreground mb-2">Delete slate for <span className="text-purple-600">{todayDisplay}</span>?</p>
                <p className="text-sm text-muted-foreground">Deletes all picks and allows regeneration.</p>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setRegenerationConfirm("menu")}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDeleteComboPickSlate}
                disabled={deletingComboPick}
                className="bg-destructive hover:bg-destructive/90"
              >
                {deletingComboPick ? "Deleting..." : "Delete"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {regenerationMessage && (
          <div className="mt-2 rounded-lg border border-success/30 bg-success/10 p-3 text-sm text-success">
            {regenerationMessage}
          </div>
        )}
        {regenerationError && (
          <div className="mt-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {regenerationError}
          </div>
        )}
      </section>

      {/* TABS */}
      <Tabs defaultValue="daily" className="w-full">
        <TabsList className="grid w-full grid-cols-4 mb-6">
          <TabsTrigger value="daily" className="flex items-center gap-2">
            <Target className="h-4 w-4" />
            <span className="hidden sm:inline">Daily Pick</span>
            <span className="sm:hidden">Daily</span>
          </TabsTrigger>
          <TabsTrigger value="supportPick" className="flex items-center gap-2">
            <Flame className="h-4 w-4" />
            <span className="hidden sm:inline">Support Pick Slate</span>
            <span className="sm:hidden">Support Pick</span>
          </TabsTrigger>
          <TabsTrigger value="combo-pick" className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4" />
            <span className="hidden sm:inline">Combo Pick</span>
            <span className="sm:hidden">Combo</span>
          </TabsTrigger>
          <TabsTrigger value="trackers" className="flex items-center gap-2">
            <Shield className="h-4 w-4" />
            <span className="hidden sm:inline">Trackers</span>
            <span className="sm:hidden">Track</span>
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: DAILY PICK */}
        <TabsContent value="daily">
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-lg">
            <h2 className="text-xl font-bold text-foreground">Daily Pick Settlement</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Settle today's 2.0+ odds pick
            </p>

            {pendingDailyPicks.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                No pending daily picks
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                <div>
                  <Label className="text-sm font-semibold text-foreground">Select Game</Label>
                  <div className="mt-2 space-y-2">
                    {pendingDailyPicks.map((pick: Pick) => (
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
                    </div>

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
                  </div>
                )}
              </div>
            )}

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
        </TabsContent>

        {/* TAB 2: Support Pick SLATE */}
        <TabsContent value="supportPick">
          {pendingSupportPickSlates && pendingSupportPickSlates.length > 0 ? (
            pendingSupportPickSlates.map((supportPickData: any) => (
              <section key={supportPickData.slate.id} className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-lg">
                <h2 className="text-xl font-bold text-foreground">
                  Support Pick Slate - {new Date(supportPickData.slate.slate_date).toLocaleDateString()}
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Single high-confidence pick settlement
                </p>

                <div className="mt-6 space-y-4">
                  {supportPickData.picks.map((pick: any, index: number) => (
                    <div key={pick.id} className="rounded-2xl border border-border bg-secondary/20 p-4">
                      <div className="mb-3">
                        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Pick {index + 1}
                        </span>
                      </div>

                      <h3 className="text-lg font-bold text-foreground mb-2">
                        {pick.home_team} vs {pick.away_team}
                      </h3>

                      <p className="text-xs text-muted-foreground mb-3">{pick.league}</p>

                      <div className="mb-3 rounded-xl bg-[#10B981]/20 border-2 border-[#10B981] p-3">
                        <p className="text-sm font-bold text-[#10B981]">
                          {pick.market}: {pick.selection} @ {Number(pick.odds).toFixed(2)}
                        </p>
                      </div>

                      <div>
                        <Label>Result</Label>
                        <Select 
                          value={supportPickResults[pick.id] || ""} 
                          onValueChange={(value) => setSupportPickResults(prev => ({ ...prev, [pick.id]: value }))}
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

                  <button
                    onClick={async () => {
                      const allPicks = supportPickData.picks;
                      const allSettled = allPicks.every((p: any) => supportPickResults[p.id]);
                      
                      if (!allSettled) {
                        setError("Please settle all picks");
                        return;
                      }

                      setSettlingSupportPick(true);
                      setError(null);
                      setMessage(null);

                      try {
                        const anyLost = allPicks.some((p: any) => supportPickResults[p.id] === "lost");
                        const allWonOrVoid = allPicks.every((p: any) => 
                          supportPickResults[p.id] === "won" || supportPickResults[p.id] === "void"
                        );
                        const slateStatus = anyLost ? "lost" : (allWonOrVoid ? "won" : "lost");

                        const response = await staffFetch("/api/settle-support-pick", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            slateId: supportPickData.slate.id,
                            slateStatus,
                            pickResults: allPicks.map((p: any) => ({
                              pickId: p.id,
                              status: supportPickResults[p.id],
                            })),
                          }),
                        });

                        const result = await response.json();

                        if (result.success) {
                          setMessage(`Support Pick settled as ${slateStatus.toUpperCase()}! Profit: ₦${result.profit.toFixed(2)}`);
                          setTimeout(() => window.location.reload(), 1500);
                        } else {
                          setError(result.error || "Settlement failed");
                        }
                      } catch (err: any) {
                        setError(err.message || "Settlement failed");
                      } finally {
                        setSettlingSupportPick(false);
                      }
                    }}
                    disabled={settlingSupportPick || !supportPickData.picks.every((p: any) => supportPickResults[p.id])}
                    className="w-full rounded-xl bg-[#10B981] px-6 py-3 font-semibold text-white transition-colors hover:bg-[#10B981]/90 disabled:opacity-50"
                  >
                    {settlingSupportPick ? "Settling..." : "Settle Support Pick Slate"}
                  </button>
                </div>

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
            ))
          ) : (
            <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
              No pending Support Pick slates
            </div>
          )}
        </TabsContent>

        {/* TAB 3: COMBO PICK SLATE */}
        <TabsContent value="combo-pick">
          {pendingComboPickSlates && pendingComboPickSlates.length > 0 ? (
            pendingComboPickSlates.map((comboPickData: any) => (
              <section key={comboPickData.slate.id} className="rounded-2xl border border-purple-500/50 bg-card p-4 sm:p-6 shadow-lg">
                <h2 className="text-xl font-bold text-foreground">
                  Combo Pick Slate - {new Date(comboPickData.slate.slate_date).toLocaleDateString()}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {comboPickData.picks.length} picks • {Number(comboPickData.slate.total_odds).toFixed(2)} total odds
                </p>

                <div className="mt-6 space-y-3">
                  {comboPickData.picks.map((pick: any, index: number) => (
                    <div key={pick.id} className="rounded-xl border border-border bg-secondary/20 p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex-1">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Pick {index + 1}
                          </p>
                          <p className="mt-1 font-semibold text-foreground">
                            {pick.home_team} vs {pick.away_team}
                          </p>
                          <p className="text-xs text-muted-foreground">{pick.league}</p>
                          <div className="mt-2 flex items-center gap-2 text-sm">
                            <span className="rounded-full border border-border bg-secondary px-3 py-1">
                              {pick.market}: {pick.selection}
                            </span>
                            <span className="font-mono font-semibold text-purple-600">
                              {Number(pick.odds).toFixed(2)}
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0">
                          <Label className="block text-xs font-semibold text-muted-foreground mb-2">
                            Result
                          </Label>
                          <Select
                            value={comboPickResults[pick.id] || ""}
                            onValueChange={(value) =>
                              setComboPickResults((prev) => ({ ...prev, [pick.id]: value }))
                            }
                          >
                            <SelectTrigger className="w-32">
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

                <div className="mt-6">
                  <button
                    onClick={async () => {
                      setSettlingComboPick(true);
                      setMessage(null);
                      setError(null);

                      const allPicks = comboPickData.picks;

                      try {
                        // Only count actual losses, not voids
                        const anyLost = allPicks.some((p: any) => comboPickResults[p.id] === "lost");
                        const allWonOrVoid = allPicks.every((p: any) => 
                          comboPickResults[p.id] === "won" || comboPickResults[p.id] === "void"
                        );
                        const slateStatus = anyLost ? "lost" : (allWonOrVoid ? "won" : "lost");

                        const response = await staffFetch("/api/settle-combo-pick", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            slateId: comboPickData.slate.id,
                            slateStatus,
                            pickResults: allPicks.map((p: any) => ({
                              pickId: p.id,
                              status: comboPickResults[p.id],
                            })),
                          }),
                        });

                        const result = await response.json();

                        if (result.success) {
                          setMessage(`Combo Pick settled as ${slateStatus.toUpperCase()}! Profit: ₦${result.profit.toFixed(2)}`);
                          setTimeout(() => window.location.reload(), 1500);
                        } else {
                          setError(result.error || "Settlement failed");
                        }
                      } catch (err: any) {
                        setError(err.message || "Settlement failed");
                      } finally {
                        setSettlingComboPick(false);
                      }
                    }}
                    disabled={settlingComboPick || !comboPickData.picks.every((p: any) => comboPickResults[p.id])}
                    className="w-full rounded-xl bg-purple-600 px-6 py-3 font-semibold text-white transition-colors hover:bg-purple-600/90 disabled:opacity-50"
                  >
                    {settlingComboPick ? "Settling..." : "Settle Combo Pick Slate"}
                  </button>
                </div>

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
            ))
          ) : (
            <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
              No pending Combo Pick slates
            </div>
          )}
        </TabsContent>

        {/* TAB 4: TRACKERS */}
        <TabsContent value="trackers">
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-lg">
            <h2 className="text-lg font-bold text-foreground">Edidangle Trackers</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage progressive stake trackers
            </p>

            {edidangleTrackers.length === 0 ? (
              <div className="mt-6 rounded-lg border border-dashed border-border p-8 text-center">
                <p className="text-sm text-muted-foreground">
                  No trackers created yet
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-3">
                {edidangleTrackers.map((tracker: EdidangleTracker) => {
                  const profitLoss = Number(tracker.total_profit);
                  const isProfit = profitLoss >= 0;
                  
                  return (
                    <div
                      key={tracker.id}
                      className="flex flex-col gap-3 rounded-lg border border-border bg-secondary/20 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex-1">
                        <p className="font-semibold text-foreground">{tracker.name}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                          <span>₦{Number(tracker.current_bankroll).toLocaleString()}</span>
                          <span className={isProfit ? "text-success" : "text-destructive"}>
                            {isProfit ? "+" : ""}₦{Math.abs(profitLoss).toLocaleString()}
                          </span>
                          <span>Level {tracker.current_level}</span>
                          <span>{tracker.total_bets} bets</span>
                          <span>{tracker.wins}W-{tracker.losses}L-{tracker.voids}V</span>
                        </div>
                      </div>
                      <button
                        onClick={() => setEdidangleTrackerToDelete(tracker)}
                        className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/20"
                      >
                        Delete
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </TabsContent>
      </Tabs>

      {/* Delete Edidangle Tracker Dialog */}
      <AlertDialog open={!!edidangleTrackerToDelete} onOpenChange={(open) => {
        if (!open) {
          setEdidangleTrackerToDelete(null);
          setEdidangleDeleteConfirmation("");
        }
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>⚠️ Delete Tracker?</AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <p>
                Delete tracker <strong>"{edidangleTrackerToDelete?.name}"</strong>?
              </p>
              <p className="text-destructive font-semibold">
                This action cannot be undone.
              </p>
              <div className="mt-4">
                <Label htmlFor="delete-confirmation" className="text-foreground">
                  Type tracker name to confirm:
                </Label>
                <Input
                  id="delete-confirmation"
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
    </div>
  );
}
