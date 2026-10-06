import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHash } from "crypto";

// Hash the PIN server-side (store this hash, never the plain PIN)
// To generate: echo -n "225588" | sha256sum
const ADMIN_PIN_HASH = "d57db24fdd370321b60666c7ec59ab8a46d13bab67ab98acc2247cb240dfedda"; // SHA256 of "005533"
const SESSION_DURATION = 5 * 60 * 1000; // 5 minutes

function hashPin(pin: string): string {
  return createHash("sha256").update(pin).digest("hex");
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "POST") {
    // VERIFY PIN
    const { pin } = req.body;

    if (!pin) {
      return res.status(400).json({ error: "PIN required" });
    }

    const hashedInput = hashPin(pin);

    if (hashedInput === ADMIN_PIN_HASH) {
      // Create secure session token
      const sessionToken = createHash("sha256")
        .update(`${Date.now()}_${Math.random()}`)
        .digest("hex");

      // Store in HTTP-only cookie
      res.setHeader(
        "Set-Cookie",
        `admin_session=${sessionToken}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_DURATION / 1000}`
      );

      return res.status(200).json({ success: true });
    } else {
      return res.status(401).json({ error: "Incorrect PIN" });
    }
  } else if (req.method === "GET") {
    // CHECK SESSION
    const cookies = req.headers.cookie || "";
    const sessionCookie = cookies
      .split(";")
      .find((c) => c.trim().startsWith("admin_session="));

    if (sessionCookie) {
      return res.status(200).json({ authenticated: true });
    } else {
      return res.status(200).json({ authenticated: false });
    }
  } else if (req.method === "DELETE") {
    // LOGOUT
    res.setHeader(
      "Set-Cookie",
      "admin_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0"
    );
    return res.status(200).json({ success: true });
  } else if (req.method === "PATCH") {
    // EXTEND SESSION (add 2 minutes)
    const cookies = req.headers.cookie || "";
    const sessionCookie = cookies
      .split(";")
      .find((c) => c.trim().startsWith("admin_session="));

    if (sessionCookie) {
      // Extend by 2 minutes
      const EXTEND_DURATION = 2 * 60; // 2 minutes in seconds
      res.setHeader(
        "Set-Cookie",
        `${sessionCookie.trim()}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${EXTEND_DURATION}`
      );
      return res.status(200).json({ success: true, extended: true });
    } else {
      return res.status(401).json({ error: "No active session" });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}
