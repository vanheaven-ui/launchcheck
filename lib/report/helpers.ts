import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { SEVERITIES } from "@/lib/scanner/severity";
import type { Confidence, Severity } from "@/lib/scanner/types";

/**
 * Pure helpers for the Phase 4B report page. No DOM or Node imports.
 */

export type GaugeGeometry = {
  /** Score clamped to 0-100 (non-finite input becomes 0). */
  score: number;
  /** Needle rotation in degrees: -180 (score 0) to 0 (score 100). */
  needleRotation: number;
  /** Semicircular arc path for a 200x115 viewBox, center (100,105), r=78. */
  arcPath: string;
  /** Tick marks from score 0 to 100 in steps of 10. */
  ticks: { x1: number; y1: number; x2: number; y2: number }[];
};

const CX = 100;
const CY = 105;
const R = 78;
const TICK_INNER = 71;

function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: CX + radius * Math.cos(rad), y: CY - radius * Math.sin(rad) };
}

/** Deterministic semicircular gauge geometry for a 0-100 score. */
export function gaugeGeometry(score: number): GaugeGeometry {
  const clamped = Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : 0;
  const ticks: GaugeGeometry["ticks"] = [];
  for (let s = 0; s <= 100; s += 10) {
    // s=0 -> 180deg (left), s=100 -> 0deg (right)
    const angle = 180 - s * 1.8;
    const outer = polar(angle, R);
    const inner = polar(angle, TICK_INNER);
    ticks.push({ x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y });
  }
  return {
    score: clamped,
    needleRotation: clamped * 1.8 - 180,
    arcPath: `M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`,
    ticks,
  };
}

export function filterFindings<T extends { severity: Severity }>(
  findings: readonly T[],
  activeSeverities: ReadonlySet<Severity> | readonly Severity[],
): T[] {
  const active = activeSeverities instanceof Set ? activeSeverities : new Set(activeSeverities);
  if (active.size === 0) {
    return [...findings];
  }
  return findings.filter((finding) => active.has(finding.severity));
}

export function severityCounts(
  findings: readonly { severity: Severity }[],
): Record<Severity, number> {
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  for (const finding of findings) {
    counts[finding.severity] += 1;
  }
  return counts;
}

/** Effort chip text; the API already stores app labels. */
export function effortLabel(effort: EffortLevel | string | null | undefined): string {
  return effort != null && (EFFORT_LEVELS as readonly string[]).includes(effort)
    ? effort
    : "Not estimated";
}

/** Low-confidence findings get a "Potential issue" tag; others get none. */
export function confidenceLabel(confidence: Confidence): string | null {
  return confidence === "low" ? "Potential issue" : null;
}

export type CopyFinding = {
  title: string;
  evidence: string;
  location: string | null;
};

/** Plain-text version of a finding for the copy button. */
export function buildCopyText(finding: CopyFinding): string {
  const lines = [finding.title, "", "Evidence:", finding.evidence];
  if (finding.location) {
    lines.push("", `Location: ${finding.location}`);
  }
  return lines.join("\n");
}

/** Returns the URL only for http(s); everything else (javascript:, data:, file:) is null. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
