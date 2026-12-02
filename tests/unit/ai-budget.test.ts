import { describe, expect, it } from "vitest";
import { createAiBudget, type DailyCounter } from "@/lib/ai/budget";

function fakeCounter(start = 0): DailyCounter & { keys: string[] } {
  const keys: string[] = [];
  let count = start;
  return {
    keys,
    async increment(key) {
      keys.push(key);
      count += 1;
      return count;
    },
  };
}

describe("createAiBudget", () => {
  it("allows calls up to the limit and rejects beyond it", async () => {
    const counter = fakeCounter();
    const budget = createAiBudget({ counter });
    expect(await budget.tryConsume(3)).toBe(true);
    expect(await budget.tryConsume(3)).toBe(true);
    expect(await budget.tryConsume(3)).toBe(true);
    expect(await budget.tryConsume(3)).toBe(false);
  });

  it("uses a per-day key with the launchcheck:ai: prefix", async () => {
    const counter = fakeCounter();
    const now = () => new Date("2026-12-02T15:00:00.000Z");
    const budget = createAiBudget({ counter, now });
    await budget.tryConsume(10);
    expect(counter.keys).toEqual(["launchcheck:ai:2026-12-02"]);
  });

  it("never throws when the counter fails; returns false", async () => {
    const budget = createAiBudget({
      counter: {
        async increment() {
          throw new Error("redis down");
        },
      },
    });
    expect(await budget.tryConsume(10)).toBe(false);
  });

  it("returns false when the counter reports failure (null)", async () => {
    const budget = createAiBudget({
      counter: {
        async increment() {
          return null;
        },
      },
    });
    expect(await budget.tryConsume(10)).toBe(false);
  });

  it("treats the budget as exhausted in production without a counter", async () => {
    const previous = process.env.UPSTASH_REDIS_REST_URL;
    const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    try {
      const budget = createAiBudget({ production: true });
      expect(await budget.tryConsume(10_000)).toBe(false);
    } finally {
      if (previous !== undefined) process.env.UPSTASH_REDIS_REST_URL = previous;
      if (previousToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = previousToken;
    }
  });

  it("uses an in-memory counter outside production without Upstash", async () => {
    const previousUrl = process.env.UPSTASH_REDIS_REST_URL;
    const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    try {
      const budget = createAiBudget({ production: false });
      expect(await budget.tryConsume(2)).toBe(true);
      expect(await budget.tryConsume(2)).toBe(true);
      expect(await budget.tryConsume(2)).toBe(false);
    } finally {
      if (previousUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = previousUrl;
      if (previousToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = previousToken;
    }
  });
});
