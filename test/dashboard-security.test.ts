import fs from "node:fs";
import { describe, expect, it } from "vitest";

const source = fs.readFileSync(
  new URL("../src/router/routes/dashboard.ts", import.meta.url),
  "utf-8",
);

describe("dashboard security regressions", () => {
  it("does not persist admin credentials in browser storage", () => {
    expect(source.includes("localStorage.setItem('apiKey'")).toBe(false);
    expect(source.includes('localStorage.setItem("apiKey"')).toBe(false);
    expect(source.includes("sessionStorage.setItem('apiKey'")).toBe(false);
    expect(source.includes('sessionStorage.setItem("apiKey"')).toBe(false);
  });

  it("renders audit rows without string-concatenated innerHTML and uses text binding", () => {
    expect(source.includes("tb.innerHTML = d.events.map")).toBe(false);
    expect(source.includes("x-text=\"e.detail || '-'\"")).toBe(true);
  });

  it("uses server session endpoint for admin login", () => {
    expect(source.includes("fetch('/_admin/session'")).toBe(true);
  });

  it("includes quota management page and quota admin API hooks", () => {
    expect(source.includes('label: "Quotas"')).toBe(true);
    expect(source.includes('href: "/_admin/quotas"')).toBe(true);
    expect(source.includes("apiFetch('/api/v1/admin/quotas')")).toBe(true);
    expect(source.includes("apiFetch('/api/v1/admin/quotas/bulk'")).toBe(true);
  });
});
