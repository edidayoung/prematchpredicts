// Simple authentication utilities with 6-hour session expiration

const SESSION_DURATION = 6 * 60 * 60 * 1000; // 6 hours in milliseconds

export function isAuthenticated(): boolean {
  if (typeof window === "undefined") return false;
  
  const authToken = localStorage.getItem("prematch_auth");
  const loginTime = localStorage.getItem("prematch_login_time");
  
  // Check if auth token exists
  if (authToken !== "authenticated" || !loginTime) {
    return false;
  }
  
  // Check if session has expired (6 hours)
  const now = Date.now();
  const sessionAge = now - parseInt(loginTime, 10);
  
  if (sessionAge > SESSION_DURATION) {
    // Session expired - clear storage
    logout();
    return false;
  }
  
  return true;
}

export function login(): void {
  if (typeof window !== "undefined") {
    localStorage.setItem("prematch_auth", "authenticated");
    localStorage.setItem("prematch_login_time", Date.now().toString());
  }
}

export function logout(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem("prematch_auth");
    localStorage.removeItem("prematch_login_time");
  }
}

export function requireAuth(): void {
  if (!isAuthenticated()) {
    throw new Error("Authentication required");
  }
}

export function getSessionTimeRemaining(): number | null {
  if (typeof window === "undefined") return null;
  
  const loginTime = localStorage.getItem("prematch_login_time");
  if (!loginTime) return null;
  
  const now = Date.now();
  const sessionAge = now - parseInt(loginTime, 10);
  const timeRemaining = SESSION_DURATION - sessionAge;
  
  return timeRemaining > 0 ? timeRemaining : 0;
}

