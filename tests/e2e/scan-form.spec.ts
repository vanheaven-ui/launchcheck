import { expect, test } from "@playwright/test";

test("home page shows validation errors for an incomplete form", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "Run pre-flight" }).click();

  await expect(page.getByText("Enter a web address to scan.")).toBeVisible();
  await expect(page.getByText(/confirm you have permission to scan this target/i)).toBeVisible();
});

test("home page rejects a blocked site scheme", async ({ page }) => {
  await page.goto("/");

  await page.getByLabel("Site URL").fill("ftp://example.com");
  await page.getByLabel(/I own this site or repo/).click();
  await page.getByRole("button", { name: "Run pre-flight" }).click();

  await expect(page.getByText("Only http and https addresses can be scanned.")).toBeVisible();
});
