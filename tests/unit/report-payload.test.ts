import { describe, expect, it } from "vitest";
import { EFFORT_LEVELS } from "@/lib/effort";
import { fallbackExplanation } from "@/lib/explanations/fallbacks";
import { buildReportPayload, type ReportFindingInput } from "@/lib/report";

function row(overrides: Partial<ReportFindingInput> = {}): ReportFindingInput {
  return {
    id: "f-1",
    checkId: "site.headers.hsts",
    category: "security",
    severity: "medium",
    confidence: "high",
    title: "Missing HSTS header",
    plainTitle: "Missing HSTS header",
    whyItMatters: "Browsers are not told to prefer HTTPS.",
    suggestedFix: "Add the header.",
    effort: "1 hour",
    evidenceRedacted: "header not present",
    location: "https://example.com/",
    ...overrides,
  };
}

const scan = {
  id: "scan-1",
  score: 72,
  grade: "Needs attention",
  siteUrl: "https://user:pw@example.com:8443/some/path?q=1#frag",
  repoUrl: "https://github.com/owner/repo.git",
};

describe("buildReportPayload", () => {
  it("returns the full unlocked shape sorted by severity, confidence, checkId", () => {
    const findings = [
      row({ id: "low-conf-high", severity: "high", confidence: "low", checkId: "b.check" }),
      row({ id: "crit", severity: "critical", checkId: "z.check" }),
      row({ id: "high-conf", severity: "high", confidence: "high", checkId: "a.check" }),
      row({ id: "info", severity: "info", checkId: "i.check" }),
    ];
    const payload = buildReportPayload({ scan, findings, unlocked: true });
    expect(payload.locked).toBe(false);
    expect(payload.lockedCount).toBe(0);
    expect(payload.findings.map((f) => f.id)).toEqual([
      "crit",
      "high-conf",
      "low-conf-high",
      "info",
    ]);
    const first = payload.findings[0] as Record<string, unknown>;
    expect(Object.keys(first).sort()).toEqual(
      [
        "id",
        "severity",
        "confidence",
        "checkId",
        "category",
        "title",
        "plainTitle",
        "whyItMatters",
        "suggestedFix",
        "effort",
        "evidence",
        "location",
      ].sort(),
    );
    expect(first.evidence).toBe("header not present");
    expect(first.location).toBe("https://example.com/");
    expect(payload.counts).toMatchObject({ critical: 1, high: 2, info: 1 });
  });

  it("returns only hostname and owner/repo in targets", () => {
    const payload = buildReportPayload({ scan, findings: [], unlocked: true });
    expect(payload.targets).toEqual({ site: "example.com", repo: "owner/repo" });
  });

  it("omits targets that cannot be parsed", () => {
    const payload = buildReportPayload({
      scan: { ...scan, siteUrl: "not a url", repoUrl: "https://example.com/x" },
      findings: [],
      unlocked: true,
    });
    expect(payload.targets).toEqual({});
  });

  it("locked mode exposes only top 3 non-info findings with minimal fields", () => {
    const planted = "PLANTED-SECRET-EVIDENCE-123";
    const findings = [
      row({ id: "i1", severity: "info", title: "note", evidenceRedacted: planted }),
      row({
        id: "c1",
        severity: "critical",
        title: "crit title",
        plainTitle: "Crit plain",
        evidenceRedacted: planted,
        checkId: "secret.check",
      }),
      row({ id: "h1", severity: "high" }),
      row({ id: "m1", severity: "medium" }),
      row({ id: "l1", severity: "low" }),
    ];
    const payload = buildReportPayload({ scan, findings, unlocked: false });
    expect(payload.locked).toBe(true);
    expect(payload.lockedCount).toBe(1); // 4 non-info - 3 shown
    expect(payload.findings).toHaveLength(3);
    for (const f of payload.findings) {
      expect(Object.keys(f).sort()).toEqual(["id", "severity", "title"].sort());
    }
    expect(payload.findings[0]).toEqual({ id: "c1", severity: "critical", title: "Crit plain" });
    const json = JSON.stringify(payload);
    expect(json).not.toContain(planted);
    expect(json).not.toContain("whyItMatters");
    expect(json).not.toContain("suggestedFix");
    expect(json).not.toContain("evidence");
    expect(json).not.toContain("location");
    expect(json).not.toContain("secret.check");
    expect(json).not.toContain("note"); // info finding title must not leak
    // Locked findings beyond top 3 must not appear at all.
    expect(json).not.toContain("l1");
  });

  it("locked mode falls back to raw title when plainTitle is absent", () => {
    const payload = buildReportPayload({
      scan,
      findings: [row({ plainTitle: null, title: "Raw title" })],
      unlocked: false,
    });
    expect(payload.findings[0]).toEqual({ id: "f-1", severity: "medium", title: "Raw title" });
    expect(payload.lockedCount).toBe(0);
  });

  it("unlocked mode recomputes explanations with fallbacks when columns are null", () => {
    const finding = row({
      plainTitle: null,
      whyItMatters: null,
      suggestedFix: null,
      effort: null,
    });
    const payload = buildReportPayload({ scan, findings: [finding], unlocked: true });
    const expected = fallbackExplanation({
      checkId: finding.checkId,
      severity: finding.severity,
      confidence: finding.confidence,
      title: finding.title,
      evidence: finding.evidenceRedacted,
    });
    expect(payload.findings[0]).toMatchObject(expected);
    expect(EFFORT_LEVELS).toContain((payload.findings[0] as { effort: string }).effort);
  });

  it("unlocked mode falls back when ANY explanation column is null", () => {
    const payload = buildReportPayload({
      scan,
      findings: [row({ suggestedFix: null })],
      unlocked: true,
    });
    const f = payload.findings[0] as Record<string, unknown>;
    expect(typeof f.plainTitle).toBe("string");
    expect(typeof f.whyItMatters).toBe("string");
    expect(typeof f.suggestedFix).toBe("string");
    expect(EFFORT_LEVELS).toContain(f.effort);
  });

  it("maps stored effort back to the app label and rejects unknown values", () => {
    const stored = buildReportPayload({
      scan,
      findings: [row({ effort: "half day" })],
      unlocked: true,
    });
    expect((stored.findings[0] as { effort: string }).effort).toBe("half day");

    const bogus = buildReportPayload({
      scan,
      findings: [row({ effort: "low" })], // legacy 0000 enum value
      unlocked: true,
    });
    const f = bogus.findings[0] as Record<string, unknown>;
    expect(EFFORT_LEVELS).toContain(f.effort);
    // Whole explanation is recomputed, not just effort.
    expect(f.plainTitle).toBe(
      fallbackExplanation({
        checkId: "site.headers.hsts",
        severity: "medium",
        confidence: "high",
        title: "Missing HSTS header",
        evidence: "header not present",
      }).plainTitle,
    );
  });
});
