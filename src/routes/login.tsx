import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login } from "@/lib/auth";

export const Route = createFileRoute("/login")({
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const response = await fetch("/api/login-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
        credentials: "include",
      });

      const result = await response.json();

      if (result.success) {
        login();
        await new Promise(resolve => setTimeout(resolve, 800));
        navigate({ to: "/dashboard" });
      } else {
        setError("Incorrect password");
        setLoading(false);
      }
    } catch (error) {
      setError("Login failed. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="mb-8 text-center">
          <img 
            src="/Logo.png" 
            alt="PrematchPredicts" 
            className="mx-auto h-16 w-auto"
          />
          <h1 className="mt-6 text-2xl font-bold text-foreground">
            Welcome Back
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Enter your password to access the dashboard
          </p>
        </div>

        {/* Current Perks/Events Card */}
        <div className="mb-6 rounded-2xl border border-[#10B981]/30 bg-[#10B981]/10 p-6 shadow-lg">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-[#10B981] animate-pulse" />
              <h2 className="text-sm font-semibold text-[#10B981] uppercase tracking-wide">
                Current Prematch Perks
              </h2>
            </div>
            <div className="text-xs font-bold text-[#10B981] bg-[#10B981]/20 px-3 py-1 rounded-full">
              83/100
            </div>
          </div>
          
          <div className="mb-4 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30">
            <p className="text-xs font-semibold text-amber-600 dark:text-amber-500">
              Freemuim: Free access for first 100 users only!
            </p>
          </div>

          <ul className="space-y-2 text-sm text-foreground">
            <li className="flex items-start gap-2">
              <span className="text-[#10B981] mt-0.5">✓</span>
              <span><strong>Rollover Challenge:</strong> ₦1,000 → ₦1,000,000</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-[#10B981] mt-0.5">✓</span>
              <span><strong>Daily 2.0+ Odds</strong> with 90%+ confidence</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-[#10B981] mt-0.5">✓</span>
              <span><strong>100% Free</strong> - No subscriptions, No bills</span>
            </li>
          </ul>
        </div>

        {/* Login Form */}
        <div className="rounded-2xl border border-border bg-card p-8 shadow-lg">
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="password" className="text-sm font-medium text-foreground">
                Password
              </Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="h-12 bg-secondary/40 border-border text-foreground placeholder:text-muted-foreground"
                disabled={loading}
                autoFocus
              />
              {error && (
                <p className="text-sm text-destructive">{error}</p>
              )}
              <p className="text-xs text-muted-foreground pt-1">
                Don't have access?{" "}
                <a 
                  href="https://x.com/prematchpredict?s=11" 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="text-[#10B981] hover:underline font-medium"
                >
                  Contact admin for password
                </a>
              </p>
            </div>

            <Button
              type="submit"
              disabled={loading || !password}
              className="w-full h-12 bg-[#10B981] hover:bg-[#059669] text-white font-semibold rounded-xl transition-colors disabled:opacity-50"
            >
              {loading ? (
                <div className="flex items-center gap-2">
                  <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  <span>Logging in...</span>
                </div>
              ) : (
                "Login"
              )}
            </Button>
          </form>
        </div>

        {/* Footer */}
        <p className="mt-6 text-center text-xs text-muted-foreground">
          PrematchPredicts © 2026 · Daily Sports Predictions
        </p>
      </div>
    </div>
  );
}
