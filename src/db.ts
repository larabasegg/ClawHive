/**
 * PostgreSQL connection pool.
 */

import pg from "pg";
import { getLogger } from "./observability/logger.js";

const { Pool } = pg;

let _pool: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (!_pool) {
    throw new Error("Database pool not initialized. Call initPool() first.");
  }
  return _pool;
}

export async function initPool(connectionString: string): Promise<pg.Pool> {
  const log = getLogger();
  _pool = new Pool({
    connectionString,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  // Verify connectivity
  const client = await _pool.connect();
  try {
    await client.query("SELECT 1");
    log.info("PostgreSQL connected");
  } finally {
    client.release();
  }

  return _pool;
}

export async function closePool(): Promise<void> {
  if (_pool) {
    await _pool.end();
    _pool = null;
  }
}
