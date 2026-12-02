import { describe, expect, it } from "vitest";
import {
  type FallbackEffort,
  type FallbackFinding,
  fallbackExplanation,
  hasFallbackTemplate,
} from "@/lib/explanations/fallbacks";
import { siteChecks } from "@/lib/scanner/registry";
import { repoChecks } from "@/lib/scanner/repo-registry";
import type { Confidence, Severity } from "@/lib/scanner/types";

const EFFORTS: readonly FallbackEffort[] = ["5 min", "1 hour", "half day", "1+ day"];

/** Words that would make an explanation a security claim. */
const CLAIM_RE = /\b(secure|safely|safety|safe|guarantee|guaranteed|unhackable)\b/i;

function finding(overrides: Partial<FallbackFinding> = {}): FallbackFinding {
  return {
    checkId: "site.headers.hsts",
    severity: "medium",
    confidence: "high",
    title: "Missing Strict-Transport-Security header",
    evidence: "header not present",
    ...overrides,
  };
}

const ALL_CHECK_IDS = [...siteChecks, ...repoChecks].map((check) => check.id);

// Check ids that are emitted outside the check registries.
const EXTRA_CHECK_IDS = [
  "site.snapshot.notes",
  "site.scan.unavailable",
  "repo.snapshot.notes",
  "repo.scan.unavailable",
];

describe("fallbackExplanation coverage", () => {
  it("has a specific template for every registered site and repo check", () => {
    for (const checkId of ALL_CHECK_IDS) {
      expect(hasFallbackTemplate(checkId), `missing template for ${checkId}`).toBe(true);
    }
  });

  it("has templates for the snapshot/unavailable info findings", () => {
    for (const checkId of EXTRA_CHECK_IDS) {
      expect(hasFallbackTemplate(checkId), `missing template for ${checkId}`).toBe(true);
    }
  });

  it("returns the generic template for an unknown check id", () => {
    const generic = fallbackExplanation(finding({ checkId: "site.unknown.future" }));
    const other = fallbackExplanation(finding({ checkId: "another.unknown" }));
    expect(generic).toEqual(other);
    expect(hasFallbackTemplate("site.unknown.future")).toBe(false);
  });

  it("returns a dedicated template for check_errored findings", () => {
    const errored = fallbackExplanation(
      finding({ evidence: "check_errored", title: "A check could not complete" }),
    );
    expect(errored.plainTitle).toBe("A check could not complete");
    expect(errored.effort).toBe("5 min");
  });
});

describe("fallbackExplanation output rules", () => {
  const severities: Severity[] = ["critical", "high", "medium", "low", "info"];
  const confidences: Confidence[] = ["high", "medium", "low"];

  it("respects length caps and the effort enum for every check id and input shape", () => {
    for (const checkId of [...ALL_CHECK_IDS, ...EXTRA_CHECK_IDS, "unknown.check"]) {
      for (const severity of severities) {
        for (const confidence of confidences) {
          const result = fallbackExplanation(
            finding({ checkId, severity, confidence, title: "Some title", evidence: "ev" }),
          );
          expect(result.plainTitle.length).toBeLessThanOrEqual(90);
          expect(result.whyItMatters.length).toBeLessThanOrEqual(400);
          expect(result.suggestedFix.length).toBeLessThanOrEqual(600);
          expect(EFFORTS).toContain(result.effort);
        }
      }
    }
  });

  it("uses possible-issue wording when confidence is not high", () => {
    for (const confidence of ["medium", "low"] as const) {
      const result = fallbackExplanation(finding({ confidence }));
      expect(result.plainTitle).toMatch(/possible/i);
      expect(result.whyItMatters).toMatch(/possible/i);
    }
    const high = fallbackExplanation(finding({ confidence: "high" }));
    expect(high.plainTitle).not.toMatch(/^Possible issue:/);
  });

  it("never contains secure/safe claim words in any template output", () => {
    const titles = [
      "Missing Strict-Transport-Security header",
      "Weak Strict-Transport-Security header",
      "CSP is report-only",
      "No Content-Security-Policy header",
      "CSP allows unsafe script execution",
      "Page can be embedded in other sites (clickjacking risk)",
      "Missing or incorrect X-Content-Type-Options header",
      "Missing Referrer-Policy header",
      "The site is served over plain HTTP",
      "HTTP does not redirect to HTTPS",
      "Cookies missing the Secure flag on an HTTPS page",
      "Cookies with SameSite=None but without the Secure flag",
      "Session-like cookies missing the HttpOnly flag",
      "Cookies missing the HttpOnly flag",
      "Cookies missing the SameSite attribute",
      "Possible Stripe webhook without signature verification",
      "Possible unauthenticated endpoint",
      "Possible unauthenticated endpoint (middleware may protect this route)",
      "Possible tables without row level security",
      "Row level security explicitly disabled",
      "Possible overly permissive row level security policy",
      "An environment file is committed to the repository",
      "Possible AWS secret key found in repository",
      "No README found at the repository root",
      "No lockfile found",
      "No .gitignore found at the repository root",
      "The root .gitignore does not ignore environment files",
      "No tests found",
      "3 dependencies have known critical vulnerabilities",
      "2 dependencies have vulnerabilities with unknown severity (possible issue)",
      "The lockfile could not be fetched",
      "Slow server response time",
      "Large HTML document",
      "Large total script size",
      "Script sizes may be incomplete",
      "Images missing width and height attributes",
      "A Supabase service role key appears in public code",
      "Supabase detected: confirm Row Level Security is enabled on every table",
      "Firebase detected: confirm Security Rules restrict access",
      "AWS secret key found in public code",
      "Not all scripts could be scanned for secrets",
    ];
    for (const checkId of [...ALL_CHECK_IDS, ...EXTRA_CHECK_IDS]) {
      for (const title of titles) {
        for (const confidence of confidences) {
          const result = fallbackExplanation(
            finding({ checkId, title, confidence, severity: "high" }),
          );
          const text = `${result.plainTitle} ${result.whyItMatters} ${result.suggestedFix}`;
          expect(text, `${checkId} / ${title} / ${confidence}`).not.toMatch(CLAIM_RE);
        }
      }
    }
  });

  it("never copies evidence text into the explanation", () => {
    const marker = `evidence-marker-${"x".repeat(20)}`;
    for (const checkId of [...ALL_CHECK_IDS, ...EXTRA_CHECK_IDS]) {
      const result = fallbackExplanation(finding({ checkId, evidence: marker }));
      const text = `${result.plainTitle} ${result.whyItMatters} ${result.suggestedFix}`;
      expect(text).not.toContain(marker);
    }
  });

  it("produces plain text only: no markdown syntax", () => {
    for (const checkId of [...ALL_CHECK_IDS, ...EXTRA_CHECK_IDS]) {
      const result = fallbackExplanation(finding({ checkId }));
      const text = `${result.plainTitle} ${result.whyItMatters} ${result.suggestedFix}`;
      expect(text).not.toMatch(/```|\*\*|__|\[.*\]\(.*\)|^#{1,6}\s/m);
    }
  });
});
