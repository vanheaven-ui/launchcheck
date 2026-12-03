import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExplainedFinding, ExplainOutcome } from "@/lib/ai/explain";
import { findingEffortEnum, findings as findingsTable, scans as scansTable } from "@/lib/db/schema";
import { EFFORT_LEVELS } from "@/lib/effort";
import { writeFindingExplanations, writeTokenUsage } from "@/lib/inngest/write-explanations";

const SCAN_ID = "11111111-2222-3333-4444-555555555555";

function explained(overrides: Partial<ExplainedFinding> = {}): ExplainedFinding {
  return {
    id: "f-1",
    checkId: "site.headers.hsts",
    severity: "medium",
    confidence: "high",
    plainTitle: "Plain title",
    whyItMatters: "Why it matters.",
    suggestedFix: "Fix it.",
    effort: "1 hour",
    source: "fallback",
    ...overrides,
  };
}

function outcome(overrides: Partial<ExplainOutcome> = {}): ExplainOutcome {
  return {
    results: [explained()],
    usage: { inputTokens: 3, outputTokens: 4 },
    aiUsed: true,
    aiAttempted: true,
    usageUnavailable: false,
    ...overrides,
  };
}

type WriteDb = Parameters<typeof writeFindingExplanations>[0];

/**
 * Minimal fake of the drizzle surface the helpers use: update().set().where()
 * builders plus a direct awaited update for scans.
 */
function fakeDb(options: { failBatch?: boolean; failScanUpdate?: boolean } = {}) {
  const findingSets: Record<string, unknown>[] = [];
  const scanSets: Record<string, unknown>[] = [];
  const batches: unknown[][] = [];
  const db = {
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          if (table === scansTable && options.failScanUpdate) {
            const err = new Error("connection reset") as Error & { name: string };
            err.name = "NeonDbError";
            return Promise.reject(err);
          }
          (table === findingsTable ? findingSets : scanSets).push(values);
          return Promise.resolve();
        },
      }),
    }),
    batch: async (items: unknown[]) => {
      batches.push(items);
      if (options.failBatch) {
        const err = new Error("duplicate key value violates enum") as Error & {
          name: string;
        };
        err.name = "NeonDbError";
        throw err;
      }
    },
  };
  return { db: db as unknown as WriteDb, findingSets, scanSets, batches };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("writeFindingExplanations", () => {
  it("writes mapped effort values that are all inside finding_effort.enumValues", async () => {
    const results = EFFORT_LEVELS.map((effort, i) => explained({ id: `f-${i}`, effort }));
    const { db, findingSets, batches } = fakeDb();
    const result = await writeFindingExplanations(db, results);
    expect(result).toEqual({ writeFailed: false });
    expect(batches).toHaveLength(1);
    expect(findingSets).toHaveLength(EFFORT_LEVELS.length);
    for (const set of findingSets) {
      expect(findingEffortEnum.enumValues).toContain(set.effort);
    }
  });

  it("chunks updates into batches of at most 50", async () => {
    const results = Array.from({ length: 51 }, (_, i) => explained({ id: `f-${i}` }));
    const { db, batches } = fakeDb();
    const result = await writeFindingExplanations(db, results);
    expect(result.writeFailed).toBe(false);
    expect(batches.map((b) => b.length)).toEqual([50, 1]);
  });

  it("does not throw when a write fails; logs only the error name", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = fakeDb({ failBatch: true });
    const result = await writeFindingExplanations(db, [explained()]);
    expect(result).toEqual({ writeFailed: true });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [message, name] = errorSpy.mock.calls[0] as [string, string];
    expect(message).toBe("explain step: persist explanations failed");
    expect(name).toBe("NeonDbError");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("duplicate key value violates");
  });
});

describe("writeTokenUsage", () => {
  it("records token counts whenever an AI request was attempted", async () => {
    const { db, scanSets } = fakeDb();
    const result = await writeTokenUsage(db, SCAN_ID, outcome());
    expect(result).toEqual({ writeFailed: false });
    expect(scanSets).toEqual([{ aiInputTokens: 3, aiOutputTokens: 4 }]);
  });

  it("writes 0-token counts when AI was attempted but usage was unavailable", async () => {
    const { db, scanSets } = fakeDb();
    await writeTokenUsage(
      db,
      SCAN_ID,
      outcome({
        aiUsed: false,
        usage: { inputTokens: 0, outputTokens: 0 },
        usageUnavailable: true,
      }),
    );
    expect(scanSets).toEqual([{ aiInputTokens: 0, aiOutputTokens: 0 }]);
  });

  it("leaves the columns untouched when no AI request was made", async () => {
    const { db, scanSets } = fakeDb();
    const result = await writeTokenUsage(
      db,
      SCAN_ID,
      outcome({ aiAttempted: false, aiUsed: false, usageUnavailable: false }),
    );
    expect(result).toEqual({ writeFailed: false });
    expect(scanSets).toHaveLength(0);
  });

  it("a failing findings write does not lose the token counts", async () => {
    const { db, scanSets } = fakeDb({ failBatch: true });
    const findingsResult = await writeFindingExplanations(db, [explained()]);
    const tokensResult = await writeTokenUsage(db, SCAN_ID, outcome());
    expect(findingsResult.writeFailed).toBe(true);
    expect(tokensResult.writeFailed).toBe(false);
    expect(scanSets).toEqual([{ aiInputTokens: 3, aiOutputTokens: 4 }]);
  });

  it("a failing token write does not fail and reports tokensWriteFailed", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = fakeDb({ failScanUpdate: true });
    const result = await writeTokenUsage(db, SCAN_ID, outcome());
    expect(result).toEqual({ writeFailed: true });
    const [message, name] = errorSpy.mock.calls[0] as [string, string];
    expect(message).toBe("explain step: record token usage failed");
    expect(name).toBe("NeonDbError");
  });
});
