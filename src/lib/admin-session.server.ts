import { createHmac, timingSafeEqual } from "crypto";

/**
 * The admin session cookie. It holds when it runs out, signed with a key only the server has, so
 * it can't be made up or stretched. The key is the PIN's hash, which already lives on the server.
 */

const COOKIE = "admin_session";

function sign(value: string): string {
  return createHmac("sha256", process.env.ADMIN_PIN_HASH || "")
    .update(`admin-session:${value}`)
    .digest("hex");
}

/** A fresh session that lasts `ms` from now. */
export function makeAdminToken(ms: number): string {
  const until = String(Date.now() + ms);
  return `${until}.${sign(until)}`;
}

/** Whether a session is one this server signed and hasn't run out. */
export function isAdminToken(token: string | undefined): boolean {
  if (!token || !process.env.ADMIN_PIN_HASH) return false;
  const [until, mark] = token.split(".");
  if (!until || !mark || !(Number(until) > Date.now())) return false;
  const expected = Buffer.from(sign(until));
  const given = Buffer.from(mark);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** The admin session out of a request's cookies. */
export function adminTokenFrom(cookies: string | undefined): string | undefined {
  const found = cookies
    ?.split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${COOKIE}=`));
  return found?.slice(COOKIE.length + 1);
}

/** Whether a request comes from a signed-in admin. */
export function isAdminRequest(cookies: string | undefined): boolean {
  return isAdminToken(adminTokenFrom(cookies));
}
