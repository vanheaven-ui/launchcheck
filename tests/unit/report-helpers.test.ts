import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCopyText,
  confidenceLabel,
  effortLabel,
  filterFindings,
  gaugeGeometry,
  safeHttpUrl,
  severityCounts,
} from "@/lib/report/helpers";
import { type ReportPayloadData, reportPayloadSchema } from "@/lib/report/payload";
import type { Severity } from "@/lib/scanner/types";

const finding = (severity: Severity, id = severity) => ({ id, severity, title: `t-${id}` });

describe("gaugeGeometry", () => {
  it("maps 0, 50 and 100 across the 180-degree arc", () => {
    expect(gaugeGeometry(0).needleRotation).toBeCloseTo(-180);
    expect(gaugeGeometry(50).needleRotation).toBeCloseTo(-90);
    expect(gaugeGeometry(100).needleRotation).toBeCloseTo(0);
    expect(gaugeGeometry(0).score).toBe(0);
    expect(gaugeGeometry(100).score).toBe(100);
  });

  it("clamps out-of-range and non-finite scores", () => {
    expect(gaugeGeometry(-20).score).toBe(0);
    expect(gaugeGeometry(140).score).toBe(100);
    expect(gaugeGeometry(Number.NaN).score).toBe(0);
    expect(gaugeGeometry(Number.POSITIVE_INFINITY).score).toBe(0);
  });

  it("is deterministic and produces 11 ticks plus an arc path", () => {
    const a = gaugeGeometry(72);
    const b = gaugeGeometry(72);
    expect(a).toEqual(b);
    expect(a.ticks).toHaveLength(11);
    expect(a.arcPath).toContain("A 78 78");
  });
});

describe("filterFindings / severityCounts", () => {
  const findings = [finding("critical"), finding("high"), finding("medium"), finding("low")];

  it("empty active set returns all findings", () => {
    expect(filterFindings(findings, new Set())).toHaveLength(4);
    expect(filterFindings(findings, [])).toHaveLength(4);
  });

  it("filters to several active severities", () => {
    const result = filterFindings(findings, new Set<Severity>(["critical", "low"]));
    expect(result.map((f) => f.severity)).toEqual(["critical", "low"]);
  });

  it("counts per severity", () => {
    expect(severityCounts(findings)).toEqual({
      critical: 1,
      high: 1,
      medium: 1,
      low: 1,
      info: 0,
    });
  });
});

describe("labels and copy text", () => {
  it("effortLabel returns app labels or a fallback", () => {
    expect(effortLabel("1 hour")).toBe("1 hour");
    expect(effortLabel("bogus")).toBe("Not estimated");
    expect(effortLabel(null)).toBe("Not estimated");
  });

  it("confidenceLabel tags only low confidence", () => {
    expect(confidenceLabel("low")).toBe("Potential issue");
    expect(confidenceLabel("high")).toBeNull();
    expect(confidenceLabel("medium")).toBeNull();
  });

  it("buildCopyText produces plain text with title, evidence, location", () => {
    const text = buildCopyText({
      title: "Missing HSTS",
      evidence: "header absent",
      location: "https://example.com/",
    });
    expect(text).toContain("Missing HSTS");
    expect(text).toContain("header absent");
    expect(text).toContain("https://example.com/");
    expect(buildCopyText({ title: "t", evidence: "e", location: null })).not.toContain("Location");
  });
});

describe("safeHttpUrl", () => {
  it("accepts http and https", () => {
    expect(safeHttpUrl("https://example.com/x")).toBe("https://example.com/x");
    expect(safeHttpUrl("http://example.com")).toBe("http://example.com/");
  });

  it("rejects javascript:, data:, file: and invalid URLs", () => {
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<b>x</b>")).toBeNull();
    expect(safeHttpUrl("file:///etc/passwd")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl("")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});

const counts = { critical: 1, high: 0, medium: 2, low: 0, info: 1 };
const base = {
  id: "s1",
  score: 72,
  grade: "Needs attention",
  counts,
  targets: { site: "example.com" },
  lockedCount: 0,
};

const unlockedPayload: ReportPayloadData = {
  ...base,
  locked: false,
  findings: [
    {
      id: "f1",
      severity: "medium",
      confidence: "high",
      checkId: "site.headers.hsts",
      category: "security",
      title: "raw",
      plainTitle: "plain",
      whyItMatters: "why",
      suggestedFix: "fix",
      effort: "1 hour",
      evidence: "ev",
      location: null,
    },
  ],
};

const lockedPayload: ReportPayloadData = {
  ...base,
  locked: true,
  lockedCount: 4,
  findings: [{ id: "f1", severity: "critical", title: "crit" }],
};

describe("reportPayloadSchema", () => {
  it("parses unlocked and locked payloads", () => {
    expect(reportPayloadSchema.safeParse(unlockedPayload).success).toBe(true);
    expect(reportPayloadSchema.safeParse(lockedPayload).success).toBe(true);
  });

  it("rejects malformed payloads", () => {
    expect(reportPayloadSchema.safeParse(null).success).toBe(false);
    expect(reportPayloadSchema.safeParse({ ...base }).success).toBe(false);
    expect(
      reportPayloadSchema.safeParse({ ...base, locked: false, findings: [{ id: 1 }] }).success,
    ).toBe(false);
    expect(
      reportPayloadSchema.safeParse({
        ...base,
        locked: true,
        findings: [{ id: "f", severity: "bogus", title: "t" }],
      }).success,
    ).toBe(false);
    expect(
      reportPayloadSchema.safeParse({
        ...unlockedPayload,
        findings: [{ ...unlockedPayload.findings[0], effort: "30 min" }],
      }).success,
    ).toBe(false);
  });
});

describe("report components never use dangerouslySetInnerHTML", () => {
  it("no components/report/*.tsx source contains dangerouslySetInnerHTML", () => {
    const dir = join(process.cwd(), "components", "report");
    const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(join(dir, file), "utf8");
      expect(source, file).not.toContain("dangerouslySetInnerHTML");
    }
  });
});
