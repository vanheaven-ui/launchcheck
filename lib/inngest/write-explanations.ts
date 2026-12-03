import { eq } from "drizzle-orm";
import type { ExplainedFinding, ExplainOutcome } from "@/lib/ai/explain";
import type { getDb } from "@/lib/db";
import { findings, scans } from "@/lib/db/schema";
import { toDbEffort } from "@/lib/effort";

type Db = ReturnType<typeof getDb>;

export type WriteOutcome = {
  /** True when the write failed; the scan must still finalize. */
  writeFailed: boolean;
};

function logWriteFailure(context: string, error: unknown): void {
  // Never log error messages, SQL, parameters, URLs, or finding text —
  // scanned content is untrusted. The error NAME is safe and useful.
  console.error(
    `explain step: ${context} failed`,
    error instanceof Error ? error.name : "UnknownError",
  );
}

/**
 * Persist explanation fields onto findings rows (chunked db.batch, max 50
 * per batch). On ANY database error this logs only the error name and
 * returns { writeFailed: true }; callers must not rethrow. The report API
 * recomputes missing explanation fields with fallbacks at read time, so a
 * failed write degrades gracefully.
 */
export async function writeFindingExplanations(
  db: Db,
  results: readonly ExplainedFinding[],
): Promise<WriteOutcome> {
  try {
    const updates = results.map((result) =>
      db
        .update(findings)
        .set({
          plainTitle: result.plainTitle,
          whyItMatters: result.whyItMatters,
          suggestedFix: result.suggestedFix,
          effort: toDbEffort(result.effort),
        })
        .where(eq(findings.id, result.id)),
    );

    for (let i = 0; i < updates.length; i += 50) {
      const chunk = updates.slice(i, i + 50) as [
        (typeof updates)[number],
        ...(typeof updates)[number][],
      ];
      await db.batch(chunk);
    }

    return { writeFailed: false };
  } catch (error) {
    logWriteFailure("persist explanations", error);
    return { writeFailed: true };
  }
}

/**
 * Record AI token usage on the scan. Runs in its OWN try/catch so a failed
 * findings write cannot lose the counts and a failed token write cannot
 * fail the scan. Writes 0-token counts whenever an AI request was attempted
 * (even when the provider reported no usage — the columns then honestly show
 * 0, and the step flags usageUnavailable); leaves the columns NULL when no
 * AI request was made at all.
 */
export async function writeTokenUsage(
  db: Db,
  scanId: string,
  outcome: Pick<ExplainOutcome, "aiAttempted" | "usage">,
): Promise<WriteOutcome> {
  if (!outcome.aiAttempted) {
    return { writeFailed: false };
  }
  try {
    await db
      .update(scans)
      .set({
        aiInputTokens: outcome.usage.inputTokens,
        aiOutputTokens: outcome.usage.outputTokens,
      })
      .where(eq(scans.id, scanId));
    return { writeFailed: false };
  } catch (error) {
    logWriteFailure("record token usage", error);
    return { writeFailed: true };
  }
}
