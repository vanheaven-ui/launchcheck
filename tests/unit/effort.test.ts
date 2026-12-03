import { describe, expect, it } from "vitest";
import {
  findingCategoryEnum,
  findingConfidenceEnum,
  findingEffortEnum,
  findingSeverityEnum,
  scanStatusEnum,
} from "@/lib/db/schema";
import { EFFORT_LEVELS, fromDbEffort, toDbEffort } from "@/lib/effort";
import { fallbackExplanation } from "@/lib/explanations/fallbacks";
import { SCAN_STATUSES } from "@/lib/scan-status";
import { siteChecks } from "@/lib/scanner/registry";
import { repoChecks } from "@/lib/scanner/repo-registry";
import { SEVERITIES } from "@/lib/scanner/severity";
import { CATEGORY_VALUES, CONFIDENCE_VALUES, SEVERITY_VALUES } from "@/lib/scanner/types";

/**
 * Schema-consistency guards. The NeonDbError that motivated lib/effort.ts was
 * invisible to unit tests because the database was mocked — a mock cannot
 * enforce pg enums. These tests compare every application-side value list
 * against the real pgEnum enumValues from lib/db/schema.ts, so the next
 * app/DB drift fails `pnpm test` instead of a live scan.
 */

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v) => b.includes(v));
}

describe("effort mapping", () => {
  it("maps every app level to a distinct value inside finding_effort.enumValues", () => {
    const mapped = EFFORT_LEVELS.map(toDbEffort);
    expect(new Set(mapped).size).toBe(EFFORT_LEVELS.length);
    for (const value of mapped) {
      expect(findingEffortEnum.enumValues).toContain(value);
    }
    expect(new Set(mapped)).toEqual(new Set(findingEffortEnum.enumValues));
  });

  it("round-trips every level through fromDbEffort", () => {
    for (const level of EFFORT_LEVELS) {
      expect(fromDbEffort(toDbEffort(level))).toBe(level);
    }
  });

  it("fromDbEffort returns null for NULL and unknown stored values", () => {
    expect(fromDbEffort(null)).toBeNull();
    expect(fromDbEffort(undefined)).toBeNull();
    expect(fromDbEffort("low")).toBeNull(); // legacy 0000 enum value
    expect(fromDbEffort("2 hours")).toBeNull();
  });
});

describe("fallback explanations only emit storable effort values", () => {
  const checkIds = [
    ...siteChecks.map((c) => c.id),
    ...repoChecks.map((c) => c.id),
    // Pipeline-emitted findings that are not registered checks.
    "site.snapshot.notes",
    "site.scan.unavailable",
    "repo.snapshot.notes",
    "repo.scan.unavailable",
    "check_errored",
    "some.unknown.future.check",
  ];

  it.each(checkIds)("%s produces an effort inside the enum", (checkId) => {
    const explanation = fallbackExplanation({
      checkId,
      severity: "medium",
      confidence: "high",
      title: "title",
      evidence: checkId === "check_errored" ? "check_errored" : "evidence",
    });
    expect(EFFORT_LEVELS).toContain(explanation.effort);
    expect(findingEffortEnum.enumValues).toContain(toDbEffort(explanation.effort));
  });
});

describe("app-side enum lists match the pg enums", () => {
  it("severity", () => {
    expect(sameSet(SEVERITY_VALUES, findingSeverityEnum.enumValues)).toBe(true);
    expect(sameSet(SEVERITIES, findingSeverityEnum.enumValues)).toBe(true);
  });

  it("confidence", () => {
    expect(sameSet(CONFIDENCE_VALUES, findingConfidenceEnum.enumValues)).toBe(true);
  });

  it("category", () => {
    expect(sameSet(CATEGORY_VALUES, findingCategoryEnum.enumValues)).toBe(true);
  });

  it("scan status", () => {
    expect(sameSet(SCAN_STATUSES, scanStatusEnum.enumValues)).toBe(true);
  });
});
