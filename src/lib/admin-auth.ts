// Admin authentication - Server-side only, no client-side secrets

export async function verifyAdminPin(pin: string): Promise<boolean> {
  try {
    const response = await fetch("/api/admin-auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
      credentials: "include", // Include cookies
    });

    const result = await response.json();
    return result.success === true;
  } catch (error) {
    console.error("Admin auth error:", error);
    return false;
  }
}

export async function isAdminAuthenticated(): Promise<boolean> {
  try {
    const response = await fetch("/api/admin-auth", {
      method: "GET",
      credentials: "include",
    });

    const result = await response.json();
    return result.authenticated === true;
  } catch (error) {
    console.error("Admin auth check error:", error);
    return false;
  }
}

export async function logoutAdmin(): Promise<void> {
  try {
    await fetch("/api/admin-auth", {
      method: "DELETE",
      credentials: "include",
    });
  } catch (error) {
    console.error("Admin logout error:", error);
  }
}
