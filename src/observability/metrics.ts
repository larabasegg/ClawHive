/**
 * Platform + per-tenant metrics collection.
 *
 * Lightweight in-memory counters; exported via admin API.
 */

const counters = new Map<string, number>();

export function increment(key: string, amount = 1): void {
  counters.set(key, (counters.get(key) ?? 0) + amount);
}

export function getCounter(key: string): number {
  return counters.get(key) ?? 0;
}

export function getAllCounters(): Record<string, number> {
  return Object.fromEntries(counters);
}

export function resetCounters(): void {
  counters.clear();
}

// ── Convenience helpers ──

export function countRequest(channel: string): void {
  increment("requests.total");
  increment(`requests.${channel}`);
}

export function countTenantRequest(userId: string): void {
  increment(`tenant.${userId}.requests`);
}

export function countForward(ok: boolean): void {
  increment(ok ? "forwards.ok" : "forwards.error");
}

export function countDedupe(): void {
  increment("dedupe.hits");
}

export function countQuotaBlock(): void {
  increment("quota.blocks");
}

export function countInjectionDetected(): void {
  increment("security.injections");
}
