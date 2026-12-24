import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHash, createHmac, timingSafeEqual } from "crypto";

// Load from environment variables (keep hashes private!)
const ADMIN_PIN_HASH = process.env.ADMIN_PIN_HASH || "";
const SITE_PASSWORD_HASH = process.env.SITE_PASSWORD_HASH || "";
const ADMIN_SESSION_DURATION = 7 * 60 * 1000; // 7 minutes
const SITE_SESSION_DURATION = 24 * 60 * 60 * 1000; // 24 hours

function hashPassword(password: string): string {
  return createHash("sha256").update(password).digest("hex");
}

/*
 * The admin session holds when it runs out, signed with the PIN's hash, which only the server has,
 * so it can't be made up or stretched. api/picks/generate.ts checks it the same way. It lives in
 * each file because these routes can't import shared code at the top (it crashes them on Vercel).
 */
function signSession(until: string): string {
  return createHmac("sha256", ADMIN_PIN_HASH).update(`admin-session:${until}`).digest("hex");
}

function makeAdminToken(ms: number): string {
  const until = String(Date.now() + ms);
  return `${until}.${signSession(until)}`;
}

function isAdminRequest(cookies: string | undefined): boolean {
  const token = cookies
    ?.split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith("admin_session="))
    ?.slice("admin_session=".length);
  if (!token || !ADMIN_PIN_HASH) return false;
  const [until, mark] = token.split(".");
  if (!until || !mark || !(Number(until) > Date.now())) return false;
  const expected = Buffer.from(signSession(until));
  const given = Buffer.from(mark);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Check if we're in production (HTTPS) or localhost (HTTP)
  const isProduction = process.env.NODE_ENV === "production" || req.headers.host?.includes("vercel.app");
  const secureFlag = isProduction ? "Secure;" : "";

  // Determine if this is admin or site auth based on query param
  const authType = (req.query.type as string) || "admin"; // default to admin for backward compatibility
  const isAdmin = authType === "admin";
  const cookieName = isAdmin ? "admin_session" : "site_session";
  const passwordHash = isAdmin ? ADMIN_PIN_HASH : SITE_PASSWORD_HASH;
  const sessionDuration = isAdmin ? ADMIN_SESSION_DURATION : SITE_SESSION_DURATION;

  if (req.method === "POST") {
    // VERIFY PIN/PASSWORD
    const { pin, password } = req.body;
    const inputValue = isAdmin ? pin : password;

    if (!inputValue) {
      return res.status(400).json({ error: `${isAdmin ? "PIN" : "Password"} required` });
    }

    const hashedInput = hashPassword(inputValue);

    if (hashedInput === passwordHash) {
      // An admin session is signed, so the server can tell it apart from a made-up cookie
      const sessionToken = isAdmin
        ? makeAdminToken(ADMIN_SESSION_DURATION)
        : createHash("sha256").update(`${Date.now()}_${Math.random()}`).digest("hex");

      // Store in HTTP-only cookie (Secure only in production)
      res.setHeader(
        "Set-Cookie",
        `${cookieName}=${sessionToken}; HttpOnly; ${secureFlag} SameSite=Strict; Path=/; Max-Age=${sessionDuration / 1000}`
      );

      return res.status(200).json({ success: true });
    } else {
      return res.status(401).json({ error: `Incorrect ${isAdmin ? "PIN" : "password"}` });
    }
  } else if (req.method === "GET") {
    // CHECK SESSION
    const cookies = req.headers.cookie || "";
    const sessionCookie = cookies
      .split(";")
      .find((c) => c.trim().startsWith(`${cookieName}=`));

    // An admin session counts only if it's signed and hasn't run out, not just because it exists
    const isSignedIn = isAdmin ? isAdminRequest(cookies) : Boolean(sessionCookie);
    if (isSignedIn) {
      return res.status(200).json({ authenticated: true });
    } else {
      return res.status(200).json({ authenticated: false });
    }
  } else if (req.method === "DELETE") {
    // LOGOUT
    res.setHeader(
      "Set-Cookie",
      `${cookieName}=; HttpOnly; ${secureFlag} SameSite=Strict; Path=/; Max-Age=0`
    );
    return res.status(200).json({ success: true });
  }

  return res.status(405).json({ error: "Method not allowed" });
}
