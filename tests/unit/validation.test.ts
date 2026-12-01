import { describe, expect, it } from "vitest";
import { scanRequestSchema, validateScanInput } from "@/lib/scanner/validation.server";

const validSite = {
  mode: "site",
  siteUrl: "https://example.com",
  repoUrl: "",
  acceptedOwnership: true,
} as const;

const validRepo = {
  mode: "repo",
  siteUrl: "",
  repoUrl: "https://github.com/owner/repo",
  acceptedOwnership: true,
} as const;

describe("scanRequestSchema", () => {
  it("accepts a valid site scan", () => {
    expect(scanRequestSchema.safeParse(validSite).success).toBe(true);
  });

  it("accepts a valid repo scan", () => {
    expect(scanRequestSchema.safeParse(validRepo).success).toBe(true);
  });

  it("accepts repo URLs with .git suffix and trailing slash", () => {
    for (const repoUrl of [
      "https://github.com/owner/repo.git",
      "https://github.com/owner/repo/",
      "https://github.com/my-org/my_repo.name",
    ]) {
      expect(scanRequestSchema.safeParse({ ...validRepo, repoUrl }).success, repoUrl).toBe(true);
    }
  });

  it("normalizes shorthand and scheme-less repo inputs", () => {
    for (const repoUrl of [
      "owner/repo",
      "github.com/owner/repo",
      "www.github.com/owner/repo",
      "git@github.com:owner/repo.git",
      "http://github.com/owner/repo",
    ]) {
      const parsed = scanRequestSchema.safeParse({ ...validRepo, repoUrl });
      expect(parsed.success, repoUrl).toBe(true);
      if (parsed.success) {
        expect(parsed.data.repoUrl).toBe("https://github.com/owner/repo");
      }
    }
  });

  it("normalizes bare site hosts", () => {
    const parsed = scanRequestSchema.safeParse({ ...validSite, siteUrl: "example.com" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.siteUrl).toBe("https://example.com");
    }
  });

  it("accepts mode both with both URLs", () => {
    expect(
      scanRequestSchema.safeParse({
        mode: "both",
        siteUrl: "https://example.com",
        repoUrl: "https://github.com/owner/repo",
        acceptedOwnership: true,
      }).success,
    ).toBe(true);
  });

  it("rejects when the required URL for the mode is missing", () => {
    expect(scanRequestSchema.safeParse({ ...validSite, siteUrl: "" }).success).toBe(false);
    expect(scanRequestSchema.safeParse({ ...validRepo, repoUrl: "" }).success).toBe(false);
    expect(
      scanRequestSchema.safeParse({
        mode: "both",
        siteUrl: "https://example.com",
        repoUrl: "",
        acceptedOwnership: true,
      }).success,
    ).toBe(false);
  });

  it("rejects URLs that do not match the selected mode", () => {
    expect(
      scanRequestSchema.safeParse({
        ...validSite,
        repoUrl: "https://github.com/owner/repo",
      }).success,
    ).toBe(false);
    expect(
      scanRequestSchema.safeParse({
        ...validRepo,
        siteUrl: "https://example.com",
      }).success,
    ).toBe(false);
  });

  it("rejects when acceptedOwnership is not literally true", () => {
    for (const acceptedOwnership of [false, undefined, "true", 1]) {
      expect(
        scanRequestSchema.safeParse({ ...validSite, acceptedOwnership }).success,
        String(acceptedOwnership),
      ).toBe(false);
    }
  });

  it.each([
    "http://localhost",
    "http://localhost:3000",
    "localhost:3000",
    "127.0.0.1",
    "http://127.0.0.1",
    "http://169.254.169.254",
    "http://10.0.0.5",
    "http://[::1]",
    "http://example.com:8080",
    "http://user:pass@example.com",
    "ftp://example.com",
    "file:///etc/passwd",
    "http://foo.local",
    "http://printer.internal",
    "",
  ])("rejects unsafe or invalid site URL: %s", (siteUrl) => {
    expect(scanRequestSchema.safeParse({ ...validSite, siteUrl }).success).toBe(false);
  });

  it("rejects the app's own host when NEXT_PUBLIC_APP_URL is set", () => {
    const previous = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = "https://launchcheck.example.com";
    try {
      expect(
        scanRequestSchema.safeParse({
          ...validSite,
          siteUrl: "https://launchcheck.example.com",
        }).success,
      ).toBe(false);
    } finally {
      if (previous === undefined) {
        delete process.env.NEXT_PUBLIC_APP_URL;
      } else {
        process.env.NEXT_PUBLIC_APP_URL = previous;
      }
    }
  });

  it.each([
    "https://gitlab.com/owner/repo",
    "https://github.com/onlyowner",
    "https://github.com/owner/re po",
    "https://github.com//repo",
    "https://evilgithub.com/owner/repo",
    "https://github.com/owner",
  ])("rejects invalid repo URL: %s", (repoUrl) => {
    expect(scanRequestSchema.safeParse({ ...validRepo, repoUrl }).success).toBe(false);
  });

  it("rejects unknown modes and non-object input", () => {
    expect(scanRequestSchema.safeParse({ ...validSite, mode: "everything" }).success).toBe(false);
    expect(scanRequestSchema.safeParse(null).success).toBe(false);
    expect(scanRequestSchema.safeParse("https://example.com").success).toBe(false);
  });
});

describe("validateScanInput", () => {
  it("returns normalized data on success", () => {
    const result = validateScanInput({
      mode: "both",
      siteUrl: "example.com",
      repoUrl: "owner/repo",
      acceptedOwnership: true,
    });
    expect(result).toEqual({
      ok: true,
      data: {
        mode: "both",
        siteUrl: "https://example.com",
        repoUrl: "https://github.com/owner/repo",
        acceptedOwnership: true,
      },
    });
  });

  it("reports every problem at once", () => {
    const result = validateScanInput({
      mode: "both",
      siteUrl: "http://localhost",
      repoUrl: "https://gitlab.com/o/r",
      acceptedOwnership: false,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fields.siteUrl).toBe("blocked_host");
      expect(result.fields.repoUrl).toBe("repo_not_github");
      expect(result.fields.ownership).toBe("ownership_required");
    }
  });

  it("nulls the unused mode's URL and ignores it when empty", () => {
    const result = validateScanInput({ ...validRepo, repoUrl: "owner/repo" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.siteUrl).toBeNull();
      expect(result.data.repoUrl).toBe("https://github.com/owner/repo");
    }
    // A present URL for the unused mode is a mode_mismatch form error.
    const mismatch = validateScanInput({ ...validRepo, siteUrl: "https://x.com" });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.fields.form).toBe("mode_mismatch");
    }
  });

  it("treats a whitespace-only unused field as absent", () => {
    const result = validateScanInput({
      mode: "repo",
      siteUrl: "   ",
      repoUrl: "vercel/next.js",
      acceptedOwnership: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.repoUrl).toBe("https://github.com/vercel/next.js");
      expect(result.data.siteUrl).toBeNull();
    }
  });

  it("rejects non-object bodies as bad_request", () => {
    for (const body of [null, "x", 42, ["a"]]) {
      const result = validateScanInput(body);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fields).toEqual({ form: "bad_request" });
      }
    }
  });
});
