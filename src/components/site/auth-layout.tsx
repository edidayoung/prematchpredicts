import type { ReactNode } from "react";

/** The card every sign-in page sits in: logo on top, the form, then a line underneath. */
export function AuthLayout({ children, below }: { children: ReactNode; below?: ReactNode }) {
  return (
    <div className="auth-page">
      <img src="/Logo.png" alt="PrematchPredicts" className="auth-logo" />
      <div className="auth-card">{children}</div>
      {below ? <p className="auth-below">{below}</p> : null}
    </div>
  );
}
