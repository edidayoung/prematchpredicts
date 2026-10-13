// DEV MODE: Skip API on localhost (API routes don't work with Vite dev server)
const isDev = window.location.hostname === "localhost";

export async function verifyAdminPin(pin: string): Promise<boolean> {

  if (isDev) {
    console.warn("[DEV MODE] localhost");
    return pin.length === 6;
  }

  try {
    const response = await fetch("/api/admin-auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
      credentials: "include",
    });

    const result = await response.json();
    return result.success === true;
  } catch (error) {
    console.error("Admin auth error:", error);
    return false;
  }
}

export async function isAdminAuthenticated(): Promise<boolean> {
  if (isDev) {
    return true;
  }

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
  if (isDev) return;

  try {
    await fetch("/api/admin-auth", {
      method: "DELETE",
      credentials: "include",
    });
  } catch (error) {
    console.error("Admin logout error:", error);
  }
}
