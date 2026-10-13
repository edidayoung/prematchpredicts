// Site authentication (main login)
const isDev = typeof window !== "undefined" && window.location.hostname === "localhost";

export async function verifySitePassword(password: string): Promise<boolean> {
  if (isDev) {
    console.warn("[DEV MODE] localhost - site auth bypassed");
    return password.length > 0; // Any non-empty password works on localhost
  }

  try {
    const response = await fetch("/api/admin-auth?type=site", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
      credentials: "include",
    });

    const result = await response.json();
    return result.success === true;
  } catch (error) {
    console.error("Site auth error:", error);
    return false;
  }
}

export async function isSiteAuthenticated(): Promise<boolean> {
  if (isDev) {
    return true; // Always authenticated on localhost
  }

  try {
    const response = await fetch("/api/admin-auth?type=site", {
      method: "GET",
      credentials: "include",
    });

    const result = await response.json();
    return result.authenticated === true;
  } catch (error) {
    console.error("Site auth check error:", error);
    return false;
  }
}

export async function logoutSite(): Promise<void> {
  if (isDev) return;

  try {
    await fetch("/api/admin-auth?type=site", {
      method: "DELETE",
      credentials: "include",
    });
  } catch (error) {
    console.error("Site logout error:", error);
  }
}
