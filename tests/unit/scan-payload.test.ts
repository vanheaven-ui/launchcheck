import { describe, expect, it } from "vitest";
import { buildScanPayload } from "@/lib/scan-payload";
import { validateScanInput } from "@/lib/scanner/validation.server";

describe("buildScanPayload", () => {
  it("blanks the unused mode's field", () => {
    expect(
      buildScanPayload({
        mode: "repo",
        siteUrl: "example.com",
        repoUrl: "vercel/next.js",
        acceptedOwnership: true,
      }),
    ).toEqual({
      mode: "repo",
      siteUrl: "",
      repoUrl: "vercel/next.js",
      acceptedOwnership: true,
    });
    expect(
      buildScanPayload({
        mode: "site",
        siteUrl: "example.com",
        repoUrl: "owner/repo",
        acceptedOwnership: true,
      }).repoUrl,
    ).toBe("");
  });

  it("keeps both fields in both mode and trims values", () => {
    expect(
      buildScanPayload({
        mode: "both",
        siteUrl: "  example.com  ",
        repoUrl: "  owner/repo  ",
        acceptedOwnership: true,
      }),
    ).toEqual({
      mode: "both",
      siteUrl: "example.com",
      repoUrl: "owner/repo",
      acceptedOwnership: true,
    });
  });

  it("treats whitespace-only fields as empty", () => {
    const payload = buildScanPayload({
      mode: "repo",
      siteUrl: "   ",
      repoUrl: "   ",
      acceptedOwnership: true,
    });
    expect(payload.siteUrl).toBe("");
    expect(payload.repoUrl).toBe("");
  });

  it("regression: a stale unmounted siteUrl cannot trigger mode_mismatch", () => {
    // react-hook-form keeps hidden inputs' values; the payload must blank them.
    const payload = buildScanPayload({
      mode: "repo",
      siteUrl: "example.com",
      repoUrl: "vercel/next.js",
      acceptedOwnership: true,
    });
    const result = validateScanInput(payload);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.repoUrl).toBe("https://github.com/vercel/next.js");
      expect(result.data.siteUrl).toBeNull();
    }
  });
});
