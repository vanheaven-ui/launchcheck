import { type EffortLevel, fromDbEffort } from "@/lib/effort";
import { type FallbackExplanation, fallbackExplanation } from "@/lib/explanations/fallbacks";
import { countBySeverity, severityRank } from "@/lib/scanner/severity";
import type { Category, Confidence, Severity } from "@/lib/scanner/types";
import { GITHUB_REPO_URL } from "@/lib/scanner/validation";

/**
 * Pure builder for GET /api/scans/[id]/report (Phase 4A).
 *
 * Server-side gating: when `unlocked` is false the payload contains ONLY the
 * top 3 non-info findings as { id, severity, title } plus lockedCount — no
 * explanations, evidence, locations, check ids, or titles beyond those three.
 * When unlocked, every finding exposes the full stored (already redacted)
 * fields.
 */

export type ReportScanInput = {
  id: string;
  score: number | null;
  grade: string | null;
  siteUrl: string | null;
  repoUrl: string | null;
};

/**
 * The columns a LOCKED report is allowed to read. Deliberately excludes
 * whyItMatters, suggestedFix, effort, evidenceRedacted and location so the
 * locked branch cannot leak detail fields even by accident — the route
 * selects exactly this set for locked scans.
 */
export type LockedReportFindingInput = {
  id: string;
  checkId: string;
  category: Category;
  severity: Severity;
  confidence: Confidence;
  title: string;
  plainTitle: string | null;
};

export type ReportFindingInput = LockedReportFindingInput & {
  whyItMatters: string | null;
  suggestedFix: string | null;
  effort: string | null;
  evidenceRedacted: string;
  location: string | null;
};

/**
 * Discriminated on `unlocked`: the locked variant only accepts rows without
 * detail fields, so code that tries to emit them in the locked branch fails
 * typechecking.
 */
export type BuildReportPayloadInput =
  | {
      scan: ReportScanInput;
      unlocked: true;
      findings: readonly ReportFindingInput[];
    }
  | {
      scan: ReportScanInput;
      unlocked: false;
      findings: readonly LockedReportFindingInput[];
    };

export type ReportPayload = {
  id: string;
  score: number | null;
  grade: string | null;
  counts: Record<Severity, number>;
  targets: { site?: string; repo?: string };
  locked: boolean;
  lockedCount: number;
  findings: Record<string, unknown>[];
};

const CONFIDENCE_RANK: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };
const LOCKED_FINDINGS_LIMIT = 3;

type SortableFinding = {
  id: string;
  checkId: string;
  severity: Severity;
  confidence: Confidence;
};

function sortFindings<T extends SortableFinding>(findings: readonly T[]): T[] {
  return [...findings].sort((a, b) => {
    const bySeverity = severityRank(a.severity) - severityRank(b.severity);
    if (bySeverity !== 0) {
      return bySeverity;
    }
    const byConfidence = CONFIDENCE_RANK[a.confidence] - CONFIDENCE_RANK[b.confidence];
    if (byConfidence !== 0) {
      return byConfidence;
    }
    const byCheck = a.checkId.localeCompare(b.checkId);
    if (byCheck !== 0) {
      return byCheck;
    }
    return a.id.localeCompare(b.id);
  });
}

function siteHostname(siteUrl: string | null): string | undefined {
  if (!siteUrl) {
    return undefined;
  }
  try {
    return new URL(siteUrl).hostname;
  } catch {
    return undefined;
  }
}

function repoSlug(repoUrl: string | null): string | undefined {
  if (!repoUrl) {
    return undefined;
  }
  const match = GITHUB_REPO_URL.exec(repoUrl.trim());
  const owner = match?.[1];
  const repo = match?.[2]?.replace(/\.git$/i, "");
  return owner && repo ? `${owner}/${repo}` : undefined;
}

/**
 * The report must be complete even when the explain step never wrote (old
 * scans, failed writes): if ANY explanation column is NULL — or effort holds
 * a value outside the app labels — the whole explanation is recomputed with
 * the deterministic fallback so plainTitle/whyItMatters/suggestedFix/effort
 * are always present and mutually consistent. Stored effort is mapped back
 * to the app label via fromDbEffort.
 */
function resolveExplanation(finding: ReportFindingInput): FallbackExplanation {
  const effort: EffortLevel | null = fromDbEffort(finding.effort);
  if (finding.plainTitle && finding.whyItMatters && finding.suggestedFix && effort) {
    return {
      plainTitle: finding.plainTitle,
      whyItMatters: finding.whyItMatters,
      suggestedFix: finding.suggestedFix,
      effort,
    };
  }
  return fallbackExplanation({
    checkId: finding.checkId,
    severity: finding.severity,
    confidence: finding.confidence,
    title: finding.title,
    evidence: finding.evidenceRedacted,
  });
}

export function buildReportPayload(input: BuildReportPayloadInput): ReportPayload {
  const { scan } = input;
  const sorted = sortFindings(input.findings);
  const targets: { site?: string; repo?: string } = {};
  const site = siteHostname(scan.siteUrl);
  const repo = repoSlug(scan.repoUrl);
  if (site) {
    targets.site = site;
  }
  if (repo) {
    targets.repo = repo;
  }

  const base = {
    id: scan.id,
    score: scan.score,
    grade: scan.grade,
    counts: countBySeverity(sorted),
    targets,
  };

  if (input.unlocked) {
    return {
      ...base,
      locked: false,
      lockedCount: 0,
      findings: sortFindings(input.findings).map((finding) => ({
        id: finding.id,
        severity: finding.severity,
        confidence: finding.confidence,
        checkId: finding.checkId,
        category: finding.category,
        title: finding.title,
        ...resolveExplanation(finding),
        evidence: finding.evidenceRedacted,
        location: finding.location,
      })),
    };
  }

  // input.findings is narrowed to LockedReportFindingInput[] here: detail
  // fields are not even present on the type, let alone selectable.
  const nonInfo = sorted.filter((finding) => finding.severity !== "info");
  const shown = nonInfo.slice(0, LOCKED_FINDINGS_LIMIT);
  return {
    ...base,
    locked: true,
    lockedCount: Math.max(0, nonInfo.length - shown.length),
    findings: shown.map((finding) => ({
      id: finding.id,
      severity: finding.severity,
      title: finding.plainTitle ?? finding.title,
    })),
  };
}
