import type { Confidence, Severity } from "@/lib/scanner/types";

/**
 * Launch readiness score (SPEC section 5).
 *
 * Start at 100 and deduct per finding: critical 25, high 12, medium 5,
 * low 2, info 0. A finding with confidence "low" deducts half. Per check id
 * the total deduction is capped at twice the largest BASE deduction among
 * that check's findings, so one noisy check cannot zero the score.
 * Score = max(0, round(100 - sum over check ids)).
 */

const BASE_DEDUCTION: Record<Severity, number> = {
  critical: 25,
  high: 12,
  medium: 5,
  low: 2,
  info: 0,
};

export type ScoreGrade = "Looks good" | "Needs attention" | "Risky" | "Not launch-ready";

export type ScoreResult = {
  score: number;
  grade: ScoreGrade;
};

export type ScoreFinding = {
  checkId: string;
  severity: Severity;
  confidence: Confidence;
};

function gradeFor(score: number): ScoreGrade {
  if (score >= 90) {
    return "Looks good";
  }
  if (score >= 70) {
    return "Needs attention";
  }
  if (score >= 40) {
    return "Risky";
  }
  return "Not launch-ready";
}

export function computeScore(findings: readonly ScoreFinding[]): ScoreResult {
  // Per check id: running sum of (halved-for-low-confidence) deductions and
  // the largest BASE deduction seen, which sets the cap.
  const perCheck = new Map<string, { sum: number; maxBase: number }>();

  for (const finding of findings) {
    const base = BASE_DEDUCTION[finding.severity];
    const deduction = finding.confidence === "low" ? base * 0.5 : base;
    const entry = perCheck.get(finding.checkId) ?? { sum: 0, maxBase: 0 };
    entry.sum += deduction;
    entry.maxBase = Math.max(entry.maxBase, base);
    perCheck.set(finding.checkId, entry);
  }

  let total = 0;
  for (const { sum, maxBase } of perCheck.values()) {
    total += Math.min(sum, 2 * maxBase);
  }

  const score = Math.max(0, Math.round(100 - total));
  return { score, grade: gradeFor(score) };
}
