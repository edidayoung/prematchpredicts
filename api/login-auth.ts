import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHash } from "crypto";

const PASSWORD_HASH = "75e0f38a93ca246108577b38049d49de792948451ee4f85099d23d503aeb0f0c"; 
const SESSION_DURATION = 7 * 24 * 60 * 60 * 1000;

function hashPassword(password: string): string {
  return createHash("sha256").update(password).digest("hex");
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "POST") {
    // VERIFY PASSWORD
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({ error: "Password required" });
    }

    const hashedInput = hashPassword(password);

    if (hashedInput === PASSWORD_HASH) {
      // Create secure session token
      const sessionToken = createHash("sha256")
        .update(`${Date.now()}_${Math.random()}`)
        .digest("hex");

      // Store in HTTP-only cookie
      res.setHeader(
        "Set-Cookie",
        `user_session=${sessionToken}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_DURATION / 1000}`
      );

      return res.status(200).json({ success: true });
    } else {
      return res.status(401).json({ error: "Incorrect password" });
    }
  } else if (req.method === "GET") {
    // CHECK SESSION
    const cookies = req.headers.cookie || "";
    const sessionCookie = cookies
      .split(";")
      .find((c) => c.trim().startsWith("user_session="));

    if (sessionCookie) {
      return res.status(200).json({ authenticated: true });
    } else {
      return res.status(200).json({ authenticated: false });
    }
  } else if (req.method === "DELETE") {
    // LOGOUT
    res.setHeader(
      "Set-Cookie",
      "user_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0"
    );
    return res.status(200).json({ success: true });
  }

  return res.status(405).json({ error: "Method not allowed" });
}
