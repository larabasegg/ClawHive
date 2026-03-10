/**
 * Tenant self-service routes — profile, channel links.
 */

import { Hono } from "hono";
import type { AuthClaims } from "../middleware/auth.js";
import {
  ChannelLinkConflictError,
  getUserById,
  getChannelLinksForUser,
  linkChannel,
  unlinkChannel,
} from "../../identity/store.js";

export const tenantRoutes = new Hono();

// Get own profile
tenantRoutes.get("/tenant/profile", async (c) => {
  const claims = (c as { get: (key: string) => unknown }).get("claims") as AuthClaims;
  const user = await getUserById(claims.sub);
  if (!user) {
    return c.json({ error: "User not found" }, 404);
  }
  const links = await getChannelLinksForUser(claims.sub);
  return c.json({ user, channel_links: links });
});

// List own channel links
tenantRoutes.get("/tenant/links", async (c) => {
  const claims = (c as { get: (key: string) => unknown }).get("claims") as AuthClaims;
  const links = await getChannelLinksForUser(claims.sub);
  return c.json({ links });
});

// Add a channel link
tenantRoutes.post("/tenant/links", async (c) => {
  const claims = (c as { get: (key: string) => unknown }).get("claims") as AuthClaims;
  const body = await c.req.json<{ channel: string; channel_user_id: string }>();

  if (!body.channel || !body.channel_user_id) {
    return c.json({ error: "channel and channel_user_id are required" }, 400);
  }

  try {
    await linkChannel(claims.sub, body.channel, body.channel_user_id);
  } catch (err) {
    if (err instanceof ChannelLinkConflictError) {
      return c.json({ error: "Channel link already belongs to another user" }, 409);
    }
    throw err;
  }
  return c.json({ ok: true });
});

// Remove a channel link
tenantRoutes.delete("/tenant/links", async (c) => {
  const claims = (c as { get: (key: string) => unknown }).get("claims") as AuthClaims;
  const body = await c.req.json<{ channel: string; channel_user_id: string }>();

  if (!body.channel || !body.channel_user_id) {
    return c.json({ error: "channel and channel_user_id are required" }, 400);
  }

  // Ensure the link belongs to this user (prevent unlinking other users)
  const links = await getChannelLinksForUser(claims.sub);
  const owns = links.some(
    (l) => l.channel === body.channel && l.channel_user_id === body.channel_user_id,
  );
  if (!owns) {
    return c.json({ error: "Channel link not found or not owned by you" }, 404);
  }

  await unlinkChannel(body.channel, body.channel_user_id);
  return c.json({ ok: true });
});
