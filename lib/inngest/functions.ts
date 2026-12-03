import { eq } from "drizzle-orm";
import { NonRetriableError } from "inngest";
import { z } from "zod";
import { createAiBudget } from "@/lib/ai/budget";
import { explainFindings } from "@/lib/ai/explain";
import { getDb } from "@/lib/db";
import { findings, scans } from "@/lib/db/schema";
import { getEnv } from "@/lib/env";
import { inngest } from "@/lib/inngest/client";
import { writeFindingExplanations, writeTokenUsage } from "@/lib/inngest/write-explanations";
import { productionFetcher } from "@/lib/scanner/fetcher";
import { createOctokitGithubClient } from "@/lib/scanner/github";
import { createOsvClient } from "@/lib/scanner/osv";
import { persistFindings } from "@/lib/scanner/persist";
import { runRepoScan, unreadableRepoFinding } from "@/lib/scanner/scan-repo";
import { runSiteScan } from "@/lib/scanner/scan-site";
import { STEP } from "@/lib/scanner/steps";
import { validateTargetUrl } from "@/lib/scanner/url-validation";
import { repoUrlField } from "@/lib/scanner/validation";
import { computeScore } from "@/lib/scoring";

const scanRequestedEvent = z.object({
  name: z.literal("scan/requested"),
  data: z.object({ scanId: z.string().uuid() }),
});

type Db = ReturnType<typeof getDb>;

async function setScanStep(db: Db, scanId: string, step: string | null) {
  await db.update(scans).set({ step }).where(eq(scans.id, scanId));
}

async function markScanFailed(db: Db, scanId: string) {
  await db
    .update(scans)
    .set({ status: "failed", error: "Scan failed unexpectedly. Please try again." })
    .where(eq(scans.id, scanId));
}

/**
 * scan.run — current pipeline (Phase 3A):
 *   validate-and-resolve → mark-running → scan-site (site scans only)
 *   → scan-repo (repo scans only) → finalize
 *
 * scan-site builds the site snapshot, runs the registered site checks, and
 * scan-repo does the same for repo checks; both persist inside ONE step and
 * return only { findingCount } so step output stays small. Scoring/AI land
 * in Phase 4.
 *
 * Failure handling:
 * - Transient errors are retried by Inngest (2 retries). We do NOT mark the
 *   scan failed on the first error, because the UI treats "failed" as final.
 * - Permanent problems (bad payload, missing scan, invalid stored URL,
 *   unreachable site) throw NonRetriableError so they fail immediately.
 * - onFailure runs once, after the final failure, and marks the scan failed.
 *   The scans.step value is kept so the UI can show which step failed.
 */
export const scanRun = inngest.createFunction(
  {
    id: "scan.run",
    retries: 2,
    triggers: [{ event: "scan/requested" }],
    onFailure: async ({ event, step }) => {
      // The failed function's original event is nested inside the failure event.
      const original = scanRequestedEvent.safeParse((event.data as { event?: unknown }).event);
      if (!original.success) {
        return;
      }
      const { scanId } = original.data.data;
      await step.run("mark-scan-failed", async () => {
        await markScanFailed(getDb(), scanId);
      });
    },
  },
  async ({ event, step }) => {
    const parsedEvent = scanRequestedEvent.safeParse(event);
    if (!parsedEvent.success) {
      throw new NonRetriableError("Invalid scan/requested event payload.");
    }
    const { scanId } = parsedEvent.data.data;
    const db = getDb();

    const resolved = await step.run(STEP.validate, async () => {
      await setScanStep(db, scanId, STEP.validate);

      const [scan] = await db
        .select({ siteUrl: scans.siteUrl, repoUrl: scans.repoUrl })
        .from(scans)
        .where(eq(scans.id, scanId))
        .limit(1);

      if (!scan || (!scan.siteUrl && !scan.repoUrl)) {
        throw new NonRetriableError("scan_not_found");
      }

      // Re-validate stored URLs. DNS resolution happens inside safeFetch
      // later, so it is intentionally not duplicated here.
      if (scan.siteUrl) {
        const site = validateTargetUrl(scan.siteUrl);
        if (!site.ok) {
          throw new NonRetriableError("invalid_site_url");
        }
      }
      if (scan.repoUrl && !repoUrlField.safeParse(scan.repoUrl).success) {
        throw new NonRetriableError("invalid_repo_url");
      }

      return { siteUrl: scan.siteUrl, repoUrl: scan.repoUrl };
    });

    await step.run(STEP.running, async () => {
      await setScanStep(db, scanId, STEP.running);
      await db.update(scans).set({ status: "running" }).where(eq(scans.id, scanId));
    });

    // Site scans only: snapshot, check, and persist inside ONE step so the
    // step output stays small (never return the snapshot or bundle bodies).
    const siteUrl = resolved.siteUrl;
    if (siteUrl) {
      await step.run(STEP.scanSite, async () => {
        await setScanStep(db, scanId, STEP.scanSite);
        const result = await runSiteScan({
          siteUrl,
          fetcher: productionFetcher,
        });
        if (!result.ok) {
          throw new NonRetriableError("site_unreachable");
        }
        await persistFindings(db, scanId, result.findings, { scope: "site" });
        return { findingCount: result.findings.length };
      });
    }

    // Repo scans: snapshot, check, and persist inside ONE step so the step
    // output stays small (never return the snapshot or file contents).
    const repoUrl = resolved.repoUrl;
    if (repoUrl) {
      await step.run(STEP.scanRepo, async () => {
        await setScanStep(db, scanId, STEP.scanRepo);
        const github = createOctokitGithubClient(getEnv().GITHUB_TOKEN);
        const result = await runRepoScan({
          repoUrl,
          github,
          fetcher: productionFetcher,
          osv: createOsvClient(),
        });
        if (!result.ok) {
          if (resolved.siteUrl) {
            // `both` mode: the site findings stand; record why the repo failed.
            await persistFindings(db, scanId, [unreadableRepoFinding(result.reason)], {
              scope: "repo",
            });
            return { findingCount: 1 };
          }
          // Include the allowlisted GithubErrorCode so the Inngest run shows
          // the real reason (repo_not_found / repo_rate_limited / repo_unreachable)
          // instead of a single collapsed code.
          throw new NonRetriableError(`repo_unreachable:${result.reason}`);
        }
        await persistFindings(db, scanId, result.findings, { scope: "repo" });
        return { findingCount: result.findings.length };
      });
    }

    // Score every persisted finding and store score + grade on the scan.
    await step.run(STEP.score, async () => {
      await setScanStep(db, scanId, STEP.score);
      const rows = await db
        .select({
          checkId: findings.checkId,
          severity: findings.severity,
          confidence: findings.confidence,
        })
        .from(findings)
        .where(eq(findings.scanId, scanId));
      const { score, grade } = computeScore(rows);
      await db.update(scans).set({ score, grade }).where(eq(scans.id, scanId));
      return { score };
    });

    // Write plain-English explanations. AI problems are handled inside
    // explainFindings (fallbacks); a failed explanation WRITE is logged and
    // reported via writeFailed but never fails the scan — the report API
    // recomputes missing explanation fields with fallbacks at read time.
    await step.run(STEP.explain, async () => {
      await setScanStep(db, scanId, STEP.explain);
      const rows = await db
        .select({
          id: findings.id,
          checkId: findings.checkId,
          severity: findings.severity,
          confidence: findings.confidence,
          title: findings.title,
          evidenceRedacted: findings.evidenceRedacted,
        })
        .from(findings)
        .where(eq(findings.scanId, scanId));

      const outcome = await explainFindings({
        findings: rows.map((row) => ({
          id: row.id,
          checkId: row.checkId,
          severity: row.severity,
          confidence: row.confidence,
          title: row.title,
          evidence: row.evidenceRedacted,
        })),
        budget: createAiBudget(),
      });

      // Findings write and token-usage write are independent: each has its
      // own try/catch inside the helpers so one failing cannot lose the other
      // or fail the scan.
      const { writeFailed } = await writeFindingExplanations(db, outcome.results);
      const { writeFailed: tokensWriteFailed } = await writeTokenUsage(db, scanId, outcome);

      console.info("explain", {
        aiUsed: outcome.aiUsed,
        explained: outcome.results.length,
        inputTokens: outcome.usage.inputTokens,
        outputTokens: outcome.usage.outputTokens,
        usageUnavailable: outcome.usageUnavailable,
      });

      return {
        explained: outcome.results.length,
        aiUsed: outcome.aiUsed,
        writeFailed,
        tokensWriteFailed,
        usageUnavailable: outcome.usageUnavailable,
      };
    });

    await step.run(STEP.finalize, async () => {
      await setScanStep(db, scanId, STEP.finalize);
      await db
        .update(scans)
        .set({ status: "completed", step: null, completedAt: new Date() })
        .where(eq(scans.id, scanId));
    });

    return { ok: true, scanId };
  },
);
