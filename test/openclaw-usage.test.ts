import { describe, expect, it } from "vitest";
import { deriveUsageBreakdown, estimateTokens } from "../src/openclaw/client.js";

describe("openclaw usage accounting helpers", () => {
  it("uses provider usage when available (OpenAI-compatible field names)", () => {
    const usage = deriveUsageBreakdown(
      { usage: { prompt_tokens: 12, completion_tokens: 7, total_tokens: 19 } },
      "prompt",
      "response",
    );
    expect(usage).toEqual({
      promptTokens: 12,
      completionTokens: 7,
      totalTokens: 19,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      estimated: false,
      costDollars: 0,
    });
  });

  it("uses provider usage with OpenClaw field names (input/output/totalTokens)", () => {
    const usage = deriveUsageBreakdown(
      {
        usage: {
          input: 1851,
          output: 31,
          cacheRead: 8576,
          cacheWrite: 0,
          totalTokens: 10458,
          cost: {
            input: 0.00323925,
            output: 0.000434,
            cacheRead: 0.0015008,
            cacheWrite: 0,
            total: 0.00517405,
          },
        },
      },
      "prompt",
      "response",
    );
    expect(usage.estimated).toBe(false);
    expect(usage.promptTokens).toBe(1851);
    expect(usage.completionTokens).toBe(31);
    expect(usage.totalTokens).toBe(10458);
    expect(usage.cacheReadTokens).toBe(8576);
    expect(usage.cacheWriteTokens).toBe(0);
    expect(usage.costDollars).toBeCloseTo(0.00517405, 6);
  });

  it("extracts cost even with OpenAI-compatible token names", () => {
    const usage = deriveUsageBreakdown(
      {
        usage: {
          prompt_tokens: 100,
          completion_tokens: 50,
          total_tokens: 150,
          cost: { input: 0.001, output: 0.002, total: 0.003 },
        },
      },
      "prompt",
      "response",
    );
    expect(usage.costDollars).toBeCloseTo(0.003, 6);
    expect(usage.estimated).toBe(false);
  });

  it("falls back to estimated token counts when usage is missing", () => {
    const usage = deriveUsageBreakdown({}, "hello world", "ok");
    expect(usage.estimated).toBe(true);
    expect(usage.totalTokens).toBe(estimateTokens("hello world") + estimateTokens("ok"));
    expect(usage.costDollars).toBe(0);
    expect(usage.cacheReadTokens).toBe(0);
    expect(usage.cacheWriteTokens).toBe(0);
  });

  it("falls back when usage exists but totalTokens is 0", () => {
    const usage = deriveUsageBreakdown(
      { usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } },
      "hello",
      "world",
    );
    expect(usage.estimated).toBe(true);
    expect(usage.totalTokens).toBeGreaterThan(0);
  });

  it("handles negative or invalid cost gracefully", () => {
    const usage = deriveUsageBreakdown(
      { usage: { totalTokens: 100, cost: { total: -5 } } },
      "",
      "",
    );
    expect(usage.costDollars).toBe(0);
    expect(usage.totalTokens).toBe(100);
  });

  it("handles missing cost object gracefully", () => {
    const usage = deriveUsageBreakdown({ usage: { totalTokens: 100 } }, "", "");
    expect(usage.costDollars).toBe(0);
  });

  it("prefers prompt_tokens over input when both exist", () => {
    const usage = deriveUsageBreakdown(
      { usage: { prompt_tokens: 500, input: 300, total_tokens: 600 } },
      "",
      "",
    );
    expect(usage.promptTokens).toBe(500);
  });
});
