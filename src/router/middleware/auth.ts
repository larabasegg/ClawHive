/**
 * Authentication middleware — JWT bearer or API key.
 */

import type { Context, Next } from "hono";
import * as jose from "jose";
import type { Config } from "../../config.js";

export const ADMIN_SESSION_COOKIE = "clawhive_admin_session";

export interface AuthClaims {
  sub: string;
  role: "admin" | "tenant";
  iat: number;
  exp: number;
}

function readCookie(header: string | undefined, cookieName: string): string | null {
  if (!header) return null;
  const pairs = header.split(";");
  for (const pair of pairs) {
    const [name, ...rest] = pair.trim().split("=");
    if (name === cookieName) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

async function verifyJwt(token: string, jwtSecret: string): Promise<AuthClaims | null> {
  try {
    const secret = new TextEncoder().encode(jwtSecret);
    const { payload } = await jose.jwtVerify(token, secret);
    if (payload.sub && (payload.role === "admin" || payload.role === "tenant")) {
      return payload as unknown as AuthClaims;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Middleware that requires a valid JWT bearer token or admin API key.
 * Sets `c.set("claims", ...)` on success.
 */
export function requireAuth(config: Config) {
  return async (c: Context, next: Next) => {
    const authHeader = c.req.header("Authorization");

    if (authHeader) {
      // API key auth (admin only)
      if (authHeader === `Bearer ${config.adminApiKey}`) {
        c.set("claims", {
          sub: "admin",
          role: "admin",
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 3600,
        } satisfies AuthClaims);
        return next();
      }

      // JWT auth
      const token = authHeader.replace(/^Bearer\s+/i, "");
      if (!token) {
        return c.json({ error: "Invalid Authorization header" }, 401);
      }
      const claims = await verifyJwt(token, config.jwtSecret);
      if (!claims) {
        return c.json({ error: "Invalid or expired token" }, 401);
      }
      c.set("claims", claims);
      return next();
    }

    // Dashboard session cookie (short-lived admin JWT)
    const sessionToken = readCookie(c.req.header("Cookie"), ADMIN_SESSION_COOKIE);
    if (sessionToken) {
      const claims = await verifyJwt(sessionToken, config.jwtSecret);
      if (claims) {
        c.set("claims", claims);
        return next();
      }
    }

    return c.json({ error: "Missing Authorization header" }, 401);
  };
}

/**
 * Require the caller to be an admin.
 */
export function requireAdmin() {
  return async (c: Context, next: Next) => {
    const claims = c.get("claims") as AuthClaims | undefined;
    if (!claims || claims.role !== "admin") {
      return c.json({ error: "Admin access required" }, 403);
    }
    return next();
  };
}

/**
 * Issue a signed JWT for a given subject and role.
 */
export async function issueToken(
  jwtSecret: string,
  sub: string,
  role: "admin" | "tenant",
  expiresIn = "24h",
): Promise<string> {
  const secret = new TextEncoder().encode(jwtSecret);
  return new jose.SignJWT({ sub, role })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secret);
}
