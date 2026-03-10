/**
 * Bootstrap script — creates the first admin tenant and issues an API key.
 */

import "dotenv/config";
import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/observability/logger.js";
import { initPool, closePool } from "../src/db.js";
import { findOrCreateUserByIdentity } from "../src/identity/store.js";
import { issueToken } from "../src/router/middleware/auth.js";

async function main() {
  const config = loadConfig();
  const log = createLogger(config.logLevel);

  await initPool(config.databaseUrl);

  log.info("Bootstrapping admin tenant...");

  const { userId, created } = await findOrCreateUserByIdentity("bootstrap", "admin");
  if (created) {
    log.info({ userId }, "Created admin user");
  } else {
    log.info({ userId }, "Admin user already exists");
  }

  const token = await issueToken(config.jwtSecret, userId, "admin", "365d");
  console.log("\n============================");
  console.log("Admin user ID:", userId);
  console.log("Admin JWT token:", token);
  console.log("============================\n");
  console.log("Use this token in the Authorization header:");
  console.log(`  Authorization: Bearer ${token}`);

  await closePool();
}

main().catch((err) => {
  console.error("Bootstrap error:", err);
  process.exit(1);
});
