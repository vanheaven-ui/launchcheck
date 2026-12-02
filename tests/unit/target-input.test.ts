import { describe, expect, it } from "vitest";
import { GITHUB_REPO_URL } from "@/lib/scanner/validation";
import {
  type FieldErrorCode,
  fieldErrorMessage,
  mapUrlValidationReason,
  normalizeRepoInput,
  normalizeSiteInput,
  parseFieldErrors,
} from "@/lib/target-input";

describe("normalizeSiteInput", () => {
  it("prefixes https:// when no scheme is present", () => {
    expect(normalizeSiteInput("example.com")).toEqual({
      ok: true,
      value: "https://example.com",
    });
    expect(normalizeSiteInput(" Example.COM/path ")).toEqual({
      ok: true,
      value: "https://example.com/path",
    });
  });

  it("treats host:port as a host, not a scheme", () => {
    expect(normalizeSiteInput("localhost:3000")).toEqual({
      ok: true,
      value: "https://localhost:3000",
    });
    expect(normalizeSiteInput("example.com:8080")).toEqual({
      ok: true,
      value: "https://example.com:8080",
    });
  });

  it("leaves values that already have a scheme untouched", () => {
    expect(normalizeSiteInput("http://127.0.0.1")).toEqual({
      ok: true,
      value: "http://127.0.0.1",
    });
    expect(normalizeSiteInput("ftp://x.com")).toEqual({
      ok: true,
      value: "ftp://x.com",
    });
  });

  it("canonicalizes equivalent spellings for dedupe", () => {
    expect(normalizeSiteInput("https://example.com/")).toEqual({
      ok: true,
      value: "https://example.com",
    });
    expect(normalizeSiteInput("HTTPS://Example.COM:443/")).toEqual({
      ok: true,
      value: "https://example.com",
    });
  });

  it("rejects empty, overlong, and control-character input", () => {
    expect(normalizeSiteInput("   ")).toEqual({ ok: false, code: "required" });
    expect(normalizeSiteInput("a".repeat(2049))).toEqual({ ok: false, code: "too_long" });
    expect(normalizeSiteInput("example.com\n/path")).toEqual({
      ok: false,
      code: "invalid_url",
    });
    expect(normalizeSiteInput("example.com\tpath")).toEqual({
      ok: false,
      code: "invalid_url",
    });
  });
});

describe("normalizeRepoInput", () => {
  it("accepts https, http, scheme-less, www, ssh, and shorthand forms", () => {
    const expected = { ok: true, value: "https://github.com/owner/repo" };
    for (const input of [
      "https://github.com/owner/repo",
      "http://github.com/owner/repo",
      "github.com/owner/repo",
      "www.github.com/owner/repo",
      "git@github.com:owner/repo",
      "git@github.com:owner/repo.git",
      "owner/repo",
      "https://github.com/owner/repo/",
      "https://github.com/owner/repo.git",
      "https://github.com/owner/repo?tab=readme",
      "https://github.com/owner/repo#readme",
    ]) {
      expect(normalizeRepoInput(input), input).toEqual(expected);
    }
  });

  it("strips allowed extra path segments only", () => {
    expect(normalizeRepoInput("https://github.com/owner/repo/tree/main")).toEqual({
      ok: true,
      value: "https://github.com/owner/repo",
    });
    expect(normalizeRepoInput("owner/repo/issues/1")).toEqual({
      ok: true,
      value: "https://github.com/owner/repo",
    });
  });

  it.each([
    "https://github.com.evil.com/owner/repo",
    "https://github.com@evil.com/owner/repo",
    "https://evil.com/github.com/owner/repo",
    "https://githu6.com/owner/repo",
    "https://ɡithub.com/owner/repo",
    "git@evil.com:owner/repo.git",
    "evil.com/owner/repo",
    "github.com.evil.com/owner/repo",
  ])("rejects non-github host: %s", (input) => {
    expect(normalizeRepoInput(input)).toEqual({ ok: false, code: "repo_not_github" });
  });

  it.each([
    "javascript:alert(1)",
    "file:///etc/passwd",
    "owner/repo/extra",
    "../owner/repo",
    "owner repo",
    "owner/re po",
    "https://github.com/onlyowner",
    "https://github.com//repo",
    "https://github.com/owner",
    "ftp://github.com/owner/repo",
    "https://user:pass@github.com/owner/repo",
    "user:pass@github.com/owner/repo",
    "owner/repo/extra/deep",
  ])("rejects malformed input: %s", (input) => {
    const result = normalizeRepoInput(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(["repo_invalid", "repo_not_github"]).toContain(result.code);
    }
  });

  it("rejects control characters and newlines", () => {
    expect(normalizeRepoInput("owner/re\npo")).toEqual({ ok: false, code: "repo_invalid" });
    expect(normalizeRepoInput("owner/re\tpo")).toEqual({ ok: false, code: "repo_invalid" });
  });

  it("always emits values that pass the strict GITHUB_REPO_URL regex", () => {
    for (const input of [
      "https://github.com/owner/repo",
      "http://github.com/owner/repo",
      "github.com/owner/repo",
      "www.github.com/owner/repo",
      "git@github.com:owner/repo.git",
      "owner/repo",
      "https://github.com/owner/repo/tree/main",
      "owner/repo/issues/1",
      "https://github.com/my-org/my_repo.name",
    ]) {
      const result = normalizeRepoInput(input);
      expect(result.ok, input).toBe(true);
      if (result.ok) {
        expect(GITHUB_REPO_URL.test(result.value), input).toBe(true);
      }
    }
  });

  it("rejects empty and overlong input", () => {
    expect(normalizeRepoInput("  ")).toEqual({ ok: false, code: "required" });
    expect(normalizeRepoInput("a".repeat(2049))).toEqual({ ok: false, code: "too_long" });
  });
});

describe("fieldErrorMessage", () => {
  it("has calm copy for every code and never claims security", () => {
    const codes: FieldErrorCode[] = [
      "required",
      "invalid_url",
      "too_long",
      "blocked_scheme",
      "credentials",
      "blocked_port",
      "blocked_host",
      "app_host",
      "repo_invalid",
      "repo_not_github",
      "ownership_required",
      "bad_request",
      "mode_mismatch",
    ];
    for (const code of codes) {
      const message = fieldErrorMessage(code);
      expect(message.length).toBeGreaterThan(0);
      expect(message.toLowerCase()).not.toContain("secure");
      expect(message.toLowerCase()).not.toContain("safe");
    }
    expect(fieldErrorMessage("mode_mismatch")).toBe(
      "This request mixes up the scan type and the address. Choose Site, Repo or Both to match the address you entered.",
    );
  });
});

describe("mapUrlValidationReason", () => {
  it("maps every url-validation reason", () => {
    expect(mapUrlValidationReason("blocked_scheme")).toBe("blocked_scheme");
    expect(mapUrlValidationReason("credentials")).toBe("credentials");
    expect(mapUrlValidationReason("blocked_port")).toBe("blocked_port");
    expect(mapUrlValidationReason("ip_literal")).toBe("blocked_host");
    expect(mapUrlValidationReason("blocked_hostname")).toBe("blocked_host");
    expect(mapUrlValidationReason("app_host")).toBe("app_host");
    expect(mapUrlValidationReason("invalid_url")).toBe("invalid_url");
    expect(mapUrlValidationReason("something_else")).toBe("invalid_url");
  });
});

describe("parseFieldErrors", () => {
  it("parses a valid invalid_request body", () => {
    expect(
      parseFieldErrors({
        error: "invalid_request",
        fields: { siteUrl: "blocked_host", form: "bad_request" },
      }),
    ).toEqual({ siteUrl: "blocked_host", form: "bad_request" });
  });

  it("returns null for other bodies and drops unknown codes", () => {
    expect(parseFieldErrors(null)).toBeNull();
    expect(parseFieldErrors({ error: "rate_limited" })).toBeNull();
    expect(parseFieldErrors({ error: "invalid_request", fields: { siteUrl: "bogus" } })).toBeNull();
    expect(parseFieldErrors({ error: "invalid_request", fields: {} })).toBeNull();
  });
});
