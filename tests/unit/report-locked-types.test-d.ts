import { describe, expect, it } from "vitest";
import { buildReportPayload, type LockedReportFindingInput } from "@/lib/report";

const scan = {
  id: "scan-1",
  score: null,
  grade: null,
  siteUrl: null,
  repoUrl: null,
};

const lockedRow: LockedReportFindingInput = {
  id: "f-1",
  checkId: "site.headers.hsts",
  category: "security",
  severity: "medium",
  confidence: "high",
  title: "Missing HSTS header",
  plainTitle: null,
};

describe("locked report payload types", () => {
  it("accepts a locked input without detail fields", () => {
    const payload = buildReportPayload({ scan, unlocked: false, findings: [lockedRow] });
    expect(payload.locked).toBe(true);
  });

  it("locked findings cannot carry detail fields (compile-time)", () => {
    const row = {} as LockedReportFindingInput;
    // @ts-expect-error locked findings have no detail fields
    void row.whyItMatters;
    // @ts-expect-error locked findings have no detail fields
    void row.suggestedFix;
    // @ts-expect-error locked findings have no detail fields
    void row.effort;
    // @ts-expect-error locked findings have no detail fields
    void row.evidenceRedacted;
    // @ts-expect-error locked findings have no detail fields
    void row.location;
    expect(row.id).toBeUndefined();
  });
});
