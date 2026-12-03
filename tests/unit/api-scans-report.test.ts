import { beforeEach, describe, expect, it, vi } from "vitest";
import { findings as findingsTable } from "@/lib/db/schema";
import { hashAnonToken } from "@/lib/scan-token";

const SCAN_ID = "11111111-2222-3333-4444-555555555555";
const OWNER_TOKEN = "owner-token-abc";
const OTHER_TOKEN = "other-token-xyz";

const mocks = vi.hoisted(() => ({
  scanRows: [] as Record<string, unknown>[],
  findingRows: [] as Record<string, unknown>[],
  dbError: null as Error | null,
}));

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          const promise = Promise.resolve().then(() => {
            if (mocks.dbError) {
              throw mocks.dbError;
            }
            return table === findingsTable ? mocks.findingRows : mocks.scanRows;
          });
          return Object.assign(promise, { limit: () => promise });
        },
      }),
    }),
  }),
}));

import { GET } from "@/app/api/scans/[id]/report/route";

function makeScanRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SCAN_ID,
    status: "completed",
    score: 80,
    grade: "Needs attention",
    siteUrl: "https://example.com/path?x=1",
    repoUrl: null,
    unlocked: false,
    anonTokenHash: hashAnonToken(OWNER_TOKEN),
    ...overrides,
  };
}

function makeFindingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    checkId: "site.headers.hsts",
    category: "security",
    severity: "medium",
    confidence: "high",
    title: "Missing HSTS header",
    plainTitle: "Missing HSTS header",
    whyItMatters: "why",
    suggestedFix: "fix",
    effort: "1 hour",
    evidenceRedacted: "evidence text",
    location: "https://example.com/",
    ...overrides,
  };
}

async function callGet(id: string, token?: string) {
  const { NextRequest } = await import("next/server");
  const headers: Record<string, string> = {};
  if (token !== undefined) {
    headers.cookie = `anon_token=${token}`;
  }
  const request = new NextRequest(`http://localhost/api/scans/${id}/report`, { headers });
  return GET(request, { params: Promise.resolve({ id }) });
}

beforeEach(() => {
  mocks.scanRows.length = 0;
  mocks.findingRows.length = 0;
  mocks.dbError = null;
  delete process.env.REPORT_UNLOCK_ALL;
});

describe("GET /api/scans/[id]/report", () => {
  it("404s identically for bad uuid, missing cookie, unknown scan, wrong owner", async () => {
    const bad = await callGet("nope", OWNER_TOKEN);
    expect(bad.status).toBe(404);
    expect(await bad.json()).toEqual({ error: "Not found." });

    // Unknown scan id (mock returns rows only for the scans table, and the
    // route's where clause is exercised by the wrong-owner case below).
    expect((await callGet(SCAN_ID, OWNER_TOKEN)).status).toBe(404);
    mocks.scanRows.push(makeScanRow());
    expect((await callGet(SCAN_ID)).status).toBe(404);
    const wrong = await callGet(SCAN_ID, OTHER_TOKEN);
    expect(wrong.status).toBe(404);
    expect(await wrong.json()).toEqual({ error: "Not found." });
    expect(bad.headers.get("cache-control")).toBe("no-store");
  });

  it("409s when the scan is not completed", async () => {
    mocks.scanRows.push(makeScanRow({ status: "running" }));
    const res = await callGet(SCAN_ID, OWNER_TOKEN);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "not_ready" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("locked report exposes only top-3 non-info minimal findings", async () => {
    mocks.scanRows.push(makeScanRow());
    mocks.findingRows.push(
      makeFindingRow({ id: "f1", severity: "critical", title: "crit", plainTitle: "Crit plain" }),
      makeFindingRow({ id: "f2", severity: "high" }),
      makeFindingRow({ id: "f3", severity: "medium" }),
      makeFindingRow({ id: "f4", severity: "low", evidenceRedacted: "LOCKED-SECRET-XYZ" }),
      makeFindingRow({ id: "f5", severity: "info", title: "info note" }),
    );
    const res = await callGet(SCAN_ID, OWNER_TOKEN);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.locked).toBe(true);
    expect(body.lockedCount).toBe(1);
    expect(body.targets).toEqual({ site: "example.com" });
    const findings = body.findings as Record<string, unknown>[];
    expect(findings).toHaveLength(3);
    expect(findings[0]).toEqual({ id: "f1", severity: "critical", title: "Crit plain" });
    const json = JSON.stringify(body);
    expect(json).not.toContain("LOCKED-SECRET-XYZ");
    expect(json).not.toContain("f4");
    expect(json).not.toContain("info note");
    expect(json).not.toContain("checkId");
  });

  it("unlocked report (scans.unlocked) returns full finding fields", async () => {
    mocks.scanRows.push(makeScanRow({ unlocked: true }));
    mocks.findingRows.push(makeFindingRow());
    const res = await callGet(SCAN_ID, OWNER_TOKEN);
    const body = (await res.json()) as { locked: boolean; findings: Record<string, unknown>[] };
    expect(body.locked).toBe(false);
    expect(body.findings[0]).toMatchObject({
      checkId: "site.headers.hsts",
      evidence: "evidence text",
      location: "https://example.com/",
      plainTitle: "Missing HSTS header",
    });
  });

  it("REPORT_UNLOCK_ALL=1 unlocks without scans.unlocked", async () => {
    process.env.REPORT_UNLOCK_ALL = "1";
    mocks.scanRows.push(makeScanRow());
    mocks.findingRows.push(makeFindingRow());
    const res = await callGet(SCAN_ID, OWNER_TOKEN);
    const body = (await res.json()) as { locked: boolean };
    expect(body.locked).toBe(false);
  });

  it("returns a generic 500 on database failure", async () => {
    mocks.dbError = new Error("db exploded");
    const res = await callGet(SCAN_ID, OWNER_TOKEN);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Something went wrong. Please try again." });
  });
});
