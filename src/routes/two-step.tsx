import { createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { Check, Copy, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuthLayout } from "@/components/site/auth-layout";
import { supabase } from "@/integrations/supabase/client";
import { loadMe, safeNext, signOutStaff } from "@/lib/staff-auth";

type Search = { next?: string };

export const Route = createFileRoute("/two-step")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search.next === "string" ? { next: search.next } : {},
  beforeLoad: async ({ search, context }) => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw redirect({ to: "/login", search: { next: search.next } });
    // Accounts without an admin role are turned away before they ever set up 2-step.
    await loadMe(context.queryClient, data.session.user.id, search.next);

    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal2") throw redirect({ href: safeNext(search.next) });

    const { data: factors } = await supabase.auth.mfa.listFactors();
    const verified = factors?.totp.find((f) => f.status === "verified");
    return {
      mode: verified ? ("verify" as const) : ("setup" as const),
      factorId: verified?.id,
      email: data.session.user.email ?? "",
    };
  },
  pendingComponent: () => <div className="min-h-screen bg-background" />,
  component: TwoStep,
});

type Enrolment = { factorId: string; qr: string; secret: string };

function TwoStep() {
  const { mode, factorId: verifiedId, email, queryClient } = Route.useRouteContext();
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();

  const [enrol, setEnrol] = useState<Enrolment | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);

  // First time: create an authenticator entry and show its QR code.
  // It uses the same name as HQ's, so one entry in the app works for both sites.
  useEffect(() => {
    if (mode !== "setup" || started.current) return;
    started.current = true;
    (async () => {
      // Clear half-finished attempts so the new one can use the same name.
      const { data: factors } = await supabase.auth.mfa.listFactors();
      for (const f of factors?.all ?? []) {
        if (f.factor_type === "totp" && f.status === "unverified") {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "HQ authenticator",
        issuer: "PrematchPredicts HQ",
      });
      if (error || !data) {
        setError(error?.message ?? "Couldn't start 2-step setup. Reload the page to try again.");
        return;
      }
      setEnrol({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
  }, [mode]);

  const factorId = mode === "verify" ? verifiedId : enrol?.factorId;

  async function submit(value: string) {
    if (!factorId || value.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: value });
    if (error) {
      setError(
        "That code didn't work. Use the newest code in your app, and check your phone's clock is set automatically.",
      );
      setCode("");
      setBusy(false);
      return;
    }
    navigate({ href: safeNext(next), replace: true });
  }

  function onChange(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    if (digits.length === 6) void submit(digits);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit(code);
  }

  async function useAnotherAccount() {
    await signOutStaff(queryClient);
    await router.invalidate();
    navigate({ to: "/login", search: {}, replace: true });
  }

  async function copySecret() {
    if (!enrol) return;
    await navigator.clipboard.writeText(enrol.secret);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const codeInput = (
    <input
      aria-label="6-digit code"
      inputMode="numeric"
      autoComplete="one-time-code"
      autoFocus
      placeholder="000000"
      value={code}
      onChange={(e) => onChange(e.target.value)}
      disabled={busy || !factorId}
      className="auth-field auth-code"
    />
  );

  return (
    <AuthLayout
      below={
        <>
          Signed in as {email} ·{" "}
          <button type="button" onClick={useAnotherAccount} className="auth-link">
            Use another account
          </button>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        {mode === "setup" ? (
          <>
            <h1>Set up 2-step login</h1>
            <p className="auth-lead">
              The admin needs a code from an authenticator app every time you sign in. You only set
              this up once, and the same code works on HQ.
            </p>

            <p className="auth-step">1. Scan this with your authenticator app</p>
            <div className="auth-qr">
              {enrol ? (
                <img src={enrol.qr} alt="QR code for your authenticator app" />
              ) : (
                <Loader2
                  size={24}
                  className="animate-spin"
                  color="#7f8882"
                  aria-label="Loading QR code"
                />
              )}
            </div>
            {enrol ? (
              <div className="auth-secret">
                Can't scan? Enter this key instead:
                <button type="button" onClick={copySecret}>
                  {enrol.secret}
                  {copied ? (
                    <Check size={14} color="#1bd44b" aria-label="Copied" />
                  ) : (
                    <Copy size={14} aria-label="Copy key" />
                  )}
                </button>
              </div>
            ) : null}

            <p className="auth-step">2. Enter the 6-digit code it shows</p>
            {codeInput}
          </>
        ) : (
          <>
            <h1>Enter your code</h1>
            <p className="auth-lead" style={{ marginBottom: 22 }}>
              Open your authenticator app and enter the 6-digit code for PrematchPredicts HQ. It's
              the same code you use for HQ.
            </p>
            {codeInput}
          </>
        )}

        {error ? (
          <p role="alert" className="auth-error">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy || code.length !== 6 || !factorId}
          className="auth-btn"
        >
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
          {busy ? "Checking…" : mode === "setup" ? "Turn on 2-step login" : "Continue"}
        </button>
      </form>
    </AuthLayout>
  );
}
