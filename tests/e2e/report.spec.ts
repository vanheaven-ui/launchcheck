import { expect, test } from "@playwright/test";

// Phase 4B report page structure. Requires a running app; not run in CI yet.
// The report API is stubbed via route interception so no real scan is needed.

const SCAN_ID = "11111111-2222-3333-4444-555555555555";

const unlockedPayload = {
  id: SCAN_ID,
  score: 72,
  grade: "Needs attention",
  counts: { critical: 1, high: 0, medium: 2, low: 0, info: 1 },
  targets: { site: "example.com" },
  locked: false,
  lockedCount: 0,
  findings: [
    {
      id: "f1",
      severity: "critical",
      confidence: "high",
      checkId: "site.headers.hsts",
      category: "security",
      title: "raw title",
      plainTitle: "Missing HSTS header",
      whyItMatters: "Browsers are not told to prefer HTTPS.",
      suggestedFix: "Add the Strict-Transport-Security header.",
      effort: "1 hour",
      evidence: "header absent",
      location: "https://example.com/",
    },
  ],
};

const lockedPayload = {
  ...unlockedPayload,
  locked: true,
  lockedCount: 4,
  findings: [{ id: "f1", severity: "critical", title: "Missing HSTS header" }],
};

test.describe("report page", () => {
  test("unlocked report shows dial, strip and finding cards", async ({ page }) => {
    await page.route(`**/api/scans/${SCAN_ID}/report`, (route) =>
      route.fulfill({ json: unlockedPayload }),
    );
    await page.route(`**/api/scans/${SCAN_ID}`, (route) =>
      route.fulfill({
        json: {
          id: SCAN_ID,
          status: "completed",
          step: null,
          createdAt: new Date().toISOString(),
          counts: unlockedPayload.counts,
          topFindings: [{ severity: "critical", title: "Missing HSTS header" }],
        },
      }),
    );
    await page.goto(`/scan/${SCAN_ID}`);

    await expect(page.getByRole("img", { name: /Score 72 out of 100/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Critical/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(page.getByText("Missing HSTS header")).toBeVisible();

    // Expand the finding card and check the labeled sections.
    await page.getByRole("button", { name: "Show details" }).click();
    await expect(page.getByText("Why it matters")).toBeVisible();
    await expect(page.getByText("How to fix")).toBeVisible();
    await expect(page.getByText("Evidence")).toBeVisible();
    await expect(
      page.getByText(/Plain-English explanations are generated automatically/),
    ).toBeVisible();
  });

  test("locked report shows the locked panel and no detail fields", async ({ page }) => {
    await page.route(`**/api/scans/${SCAN_ID}/report`, (route) =>
      route.fulfill({ json: lockedPayload }),
    );
    await page.route(`**/api/scans/${SCAN_ID}`, (route) =>
      route.fulfill({
        json: {
          id: SCAN_ID,
          status: "completed",
          step: null,
          createdAt: new Date().toISOString(),
          counts: unlockedPayload.counts,
          topFindings: [{ severity: "critical", title: "Missing HSTS header" }],
        },
      }),
    );
    await page.goto(`/scan/${SCAN_ID}`);

    await expect(page.getByText(/Full report details are locked/)).toBeVisible();
    await expect(page.getByText(/4 more findings are hidden/)).toBeVisible();
    // No explanation fields may appear in the DOM for a locked report.
    await expect(page.getByText("Why it matters")).toHaveCount(0);
    await expect(page.getByText("header absent")).toHaveCount(0);
  });
});
