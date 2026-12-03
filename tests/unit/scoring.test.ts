import { describe, expect, it } from "vitest";
import type { Confidence, Severity } from "@/lib/scanner/types";
import { computeScore, type ScoreFinding } from "@/lib/scoring";

function f(checkId: string, severity: Severity, confidence: Confidence = "high"): ScoreFinding {
  return { checkId, severity, confidence };
}

describe("computeScore", () => {
  it("returns 100 / Looks good for an empty list", () => {
    expect(computeScore([])).toEqual({ score: 100, grade: "Looks good" });
  });

  it("ignores info findings entirely", () => {
    const result = computeScore([
      f("site.snapshot.notes", "info"),
      f("repo.snapshot.notes", "info", "low"),
    ]);
    expect(result).toEqual({ score: 100, grade: "Looks good" });
  });

  it.each([
    ["critical", 25],
    ["high", 12],
    ["medium", 5],
    ["low", 2],
    ["info", 0],
  ] as const)("deducts the base amount for a single %s finding", (severity, deduction) => {
    const result = computeScore([f("site.headers.hsts", severity)]);
    expect(result.score).toBe(100 - deduction);
  });

  it("halves the deduction for low-confidence findings", () => {
    expect(computeScore([f("site.headers.hsts", "critical", "low")]).score).toBe(88); // 25 * 0.5 = 12.5 -> 87.5 -> 88
    expect(computeScore([f("site.headers.hsts", "medium", "low")]).score).toBe(98); // 2.5 -> 97.5 -> 98
    expect(computeScore([f("site.headers.hsts", "low", "low")]).score).toBe(99); // 1 -> 99
  });

  it("caps one check's total deduction at twice its largest base deduction", () => {
    // 10 low findings of one check: raw sum 20, cap is 2 * base(low) = 4.
    const findings = Array.from({ length: 10 }, () => f("site.cookies", "low"));
    expect(computeScore(findings).score).toBe(96);
  });

  it("lets the cap scale with the check's highest severity", () => {
    // One high (12) + ten lows (20 raw): cap is 2 * 12 = 24, sum is 32 -> 24.
    const findings = [
      f("site.cookies", "high"),
      ...Array.from({ length: 10 }, () => f("site.cookies", "low")),
    ];
    expect(computeScore(findings).score).toBe(76);
  });

  it("applies the cap per check id, not globally", () => {
    // Two checks each capped at 4 -> total 8.
    const findings = [
      ...Array.from({ length: 5 }, () => f("site.cookies", "low")),
      ...Array.from({ length: 5 }, () => f("site.headers.misc", "low")),
    ];
    expect(computeScore(findings).score).toBe(92);
  });

  it("floors the score at 0", () => {
    const findings = [
      f("a", "critical"),
      f("b", "critical"),
      f("c", "critical"),
      f("d", "critical"),
      f("e", "high"),
    ];
    // deductions: 25+25+25+25+12 = 112 -> 100-112 < 0
    expect(computeScore(findings).score).toBe(0);
    expect(computeScore(findings).grade).toBe("Not launch-ready");
  });

  it("is independent of input order", () => {
    const findings = [
      f("site.cookies", "medium"),
      f("site.headers.hsts", "high"),
      f("repo.deps.audit", "low", "low"),
      f("site.cookies", "low"),
    ];
    const reversed = [...findings].reverse();
    expect(computeScore(findings)).toEqual(computeScore(reversed));
  });

  it("rounds half deductions up (87.5 becomes 88)", () => {
    // critical at low confidence: 25 * 0.5 = 12.5 -> 100 - 12.5 = 87.5 -> 88
    expect(computeScore([f("site.headers.hsts", "critical", "low")]).score).toBe(88);
  });

  it.each([
    // score, findings, expected grade — each combo lands exactly on the edge
    [90, [f("a", "medium"), f("b", "medium")], "Looks good"], // -10
    [89, [f("a", "high", "low"), f("b", "medium")], "Needs attention"], // -(6+5) = -11
    [70, [f("a", "critical"), f("b", "medium")], "Needs attention"], // -30
    [69, [f("a", "critical"), f("b", "high", "low")], "Risky"], // -(25+6) = -31
    [40, [f("a", "critical"), f("b", "critical"), f("c", "medium"), f("d", "medium")], "Risky"], // -60
    [
      39,
      [
        f("a", "critical"),
        f("b", "critical"),
        f("c", "medium"),
        f("d", "medium"),
        f("e", "low", "low"),
      ],
      "Not launch-ready",
    ], // -(60+1) = -61
  ] as const)("maps deduction to score %i and grade %s", (score, findings, grade) => {
    expect(computeScore(findings)).toEqual({ score, grade });
  });
});
