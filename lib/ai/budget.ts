/**
 * Daily AI call budget (SPEC section 6 free-tier survival rules).
 *
 * One batched AI call per scan still adds up across scans, so every
 * explainFindings invocation must first consume a token from a per-day
 * counter: `launchcheck:ai:YYYY-MM-DD` (UTC date) in Upstash Redis when
 * configured, with a 26-hour expiry so the key outlives the day it counts.
 * Outside production an in-memory counter is used when Redis is absent;
 * in production without Redis the budget counts as exhausted so the app
 * degrades to fallback templates instead of overspending.
 *
 * tryConsume NEVER throws: any store error returns false and the caller
 * falls back to templates.
 */

import { Redis } from "@upstash/redis";

const KEY_PREFIX = "launchcheck:ai:";
const EXPIRY_SECONDS = 26 * 60 * 60; // 26 hours
const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 10_000;

export type AiBudget = {
  /** Consume one call from today's budget. False means "use fallbacks". */
  tryConsume(limit: number): Promise<boolean>;
};

/**
 * Minimal counter contract so tests can inject a fake store.
 * `increment` returns the new count for the day, or null on failure.
 */
export type DailyCounter = {
  increment(key: string): Promise<number | null>;
};

export type AiBudgetOptions = {
  /** Injected counter; when omitted the production wiring is used. */
  counter?: DailyCounter;
  /** Injected clock for the day key and tests. */
  now?: () => Date;
  /** Production flag override; defaults to NODE_ENV === "production". */
  production?: boolean;
};

function dayKey(now: Date): string {
  return `${KEY_PREFIX}${now.toISOString().slice(0, 10)}`;
}

function upstashCounter(): DailyCounter | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    return null;
  }
  const redis = new Redis({ url, token });
  return {
    async increment(key) {
      const count = await redis.incr(key);
      if (count === 1) {
        // First call of the day: give the key a 26h expiry. A failure here
        // must not break the budget check, so it is swallowed.
        try {
          await redis.expire(key, EXPIRY_SECONDS);
        } catch {
          // Expiry is best-effort; the counter still works without it.
        }
      }
      return count;
    },
  };
}

/** In-memory counter, one count per UTC day key. Non-production only. */
function memoryCounter(): DailyCounter {
  const counts = new Map<string, number>();
  return {
    async increment(key) {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    },
  };
}

/**
 * Build a daily AI budget. Resolution order:
 *  1. Injected `counter` (tests).
 *  2. Upstash Redis when UPSTASH_REDIS_REST_URL/TOKEN are set.
 *  3. In-memory counter when NODE_ENV is not production.
 *  4. Exhausted budget in production without Redis.
 */
export function createAiBudget(options: AiBudgetOptions = {}): AiBudget {
  const now = options.now ?? (() => new Date());
  const production = options.production ?? process.env.NODE_ENV === "production";

  let counter = options.counter ?? null;
  if (!counter) {
    counter = upstashCounter() ?? (production ? null : memoryCounter());
  }

  return {
    async tryConsume(limit) {
      if (!counter) {
        return false;
      }
      try {
        const count = await counter.increment(dayKey(now()));
        return count !== null && count <= limit;
      } catch {
        return false;
      }
    },
  };
}

const limitSchema = /^\d+$/;

/** AI_DAILY_CALL_LIMIT: integer 1-10000, default 200. */
export function dailyCallLimit(): number {
  const raw = process.env.AI_DAILY_CALL_LIMIT;
  if (raw === undefined || !limitSchema.test(raw.trim())) {
    return DEFAULT_LIMIT;
  }
  const value = Number.parseInt(raw.trim(), 10);
  if (value < 1 || value > MAX_LIMIT) {
    return DEFAULT_LIMIT;
  }
  return value;
}
