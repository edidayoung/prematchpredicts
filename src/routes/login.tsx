import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { AuthLayout } from "@/components/site/auth-layout";
import { supabase } from "@/integrations/supabase/client";
import { safeNext } from "@/lib/staff-auth";

type LoginSearch = { next?: string };

export const Route = createFileRoute("/login")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): LoginSearch =>
    typeof search.next === "string" ? { next: search.next } : {},
  beforeLoad: async ({ search }) => {
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ href: safeNext(search.next) });
  },
  pendingComponent: () => <div className="min-h-screen bg-background" />,
  component: LoginPage,
});

function friendlyError(message: string) {
  const m = message.toLowerCase();
  if (m.includes("invalid login")) return "Wrong email or password.";
  if (m.includes("rate") || m.includes("too many"))
    return "Too many tries. Wait a minute, then try again.";
  if (m.includes("fetch") || m.includes("network"))
    return "Can't reach the server. Check your connection.";
  return message;
}

function LoginPage() {
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(friendlyError(error.message));
      setBusy(false);
      return;
    }
    // The dashboard sends them on to 2-step, or to "no access" if their account has no admin role.
    navigate({ href: safeNext(next), replace: true });
  }

  return (
    <AuthLayout
      below={
        <>
          Don't have access?{" "}
          <a href="https://wa.me/2349039147130" target="_blank" rel="noopener noreferrer">
            Contact the owner on WhatsApp
          </a>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        <h1>Sign in to the admin</h1>
        <p className="auth-lead">Use your staff account, the same one as HQ.</p>

        <div className="auth-fields">
          <label className="auth-label">
            Email
            <input
              type="email"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
              className="auth-field"
            />
          </label>
          <label className="auth-label">
            Password
            <span className="auth-pass">
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
                className="auth-field"
              />
              <button
                type="button"
                className="auth-eye"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>
        </div>

        {error ? (
          <p role="alert" className="auth-error">
            {error}
          </p>
        ) : null}

        <button type="submit" disabled={busy || !email || !password} className="auth-btn">
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </AuthLayout>
  );
}
