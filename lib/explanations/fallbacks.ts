import type { EffortLevel } from "@/lib/effort";
import type { Confidence, Severity } from "@/lib/scanner/types";

/**
 * Deterministic plain-English explanations for every registered check id.
 * These must be good enough to ship a complete report on their own: calm,
 * accurate wording, "possible issue" phrasing when confidence is not high,
 * plain text only (no markdown), and never a claim that anything is
 * "secure" or "safe". Evidence text is never copied into an explanation.
 */

export type FallbackEffort = EffortLevel;

export type FallbackFinding = {
  checkId: string;
  severity: Severity;
  confidence: Confidence;
  title: string;
  evidence: string;
};

export type FallbackExplanation = {
  plainTitle: string;
  whyItMatters: string;
  suggestedFix: string;
  effort: FallbackEffort;
};

const MAX_PLAIN_TITLE = 90;
const MAX_WHY = 400;
const MAX_FIX = 600;

function capText(text: string, max: number): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(collapsed);
  if (chars.length <= max) {
    return collapsed;
  }
  return `${chars
    .slice(0, max - 1)
    .join("")
    .trimEnd()}…`;
}

function make(
  plainTitle: string,
  whyItMatters: string,
  suggestedFix: string,
  effort: FallbackEffort,
): FallbackExplanation {
  return {
    plainTitle: capText(plainTitle, MAX_PLAIN_TITLE),
    whyItMatters: capText(whyItMatters, MAX_WHY),
    suggestedFix: capText(suggestedFix, MAX_FIX),
    effort,
  };
}

function has(title: string, ...needles: string[]): boolean {
  const lower = title.toLowerCase();
  return needles.some((needle) => lower.includes(needle));
}

const POSSIBLE_RE = /possible|potential|may|might|could/i;

/**
 * Apply the shared rules on top of a check-specific template: non-high
 * confidence gets "possible issue" wording, and every field respects its cap.
 */
function finalize(finding: FallbackFinding, base: FallbackExplanation): FallbackExplanation {
  let { plainTitle, whyItMatters } = base;
  if (finding.confidence !== "high") {
    if (!POSSIBLE_RE.test(plainTitle)) {
      plainTitle = `Possible issue: ${plainTitle}`;
    }
    if (!POSSIBLE_RE.test(whyItMatters)) {
      whyItMatters = `${whyItMatters} Treat this as a possible issue rather than a confirmed problem.`;
    }
  }
  return {
    ...base,
    plainTitle: capText(plainTitle, MAX_PLAIN_TITLE),
    whyItMatters: capText(whyItMatters, MAX_WHY),
  };
}

type Template = (finding: FallbackFinding) => FallbackExplanation;

function template(fn: Template): Template {
  return fn;
}

const TEMPLATES: Record<string, Template> = {
  "site.headers.hsts": template((f) =>
    has(f.title, "weak")
      ? make(
          "Weak HSTS header",
          "The site sends a Strict-Transport-Security header, but its settings are weaker than recommended, so browsers may not enforce HTTPS for as long or as broadly as intended.",
          "Update the Strict-Transport-Security header to include a long max-age (at least 31536000 seconds), the includeSubDomains directive, and preload if you plan to submit the domain.",
          "5 min",
        )
      : make(
          "Missing HSTS header",
          "The site does not send a Strict-Transport-Security header, so browsers are not told to always use HTTPS for this domain. Visitors can be downgraded to plain HTTP on later visits.",
          "Add a Strict-Transport-Security response header on your HTTPS responses, for example: Strict-Transport-Security: max-age=31536000; includeSubDomains.",
          "1 hour",
        ),
  ),

  "site.headers.csp": template((f) => {
    if (has(f.title, "report-only")) {
      return make(
        "CSP is only in report-only mode",
        "A Content-Security-Policy header exists but is set to report-only, which means browsers log violations without blocking anything. It is a useful dry run, but it does not yet limit what injected scripts can do.",
        "Once you have reviewed the violation reports and confirmed the policy does not break the site, switch the header from Content-Security-Policy-Report-Only to Content-Security-Policy.",
        "1 hour",
      );
    }
    if (has(f.title, "unsafe")) {
      return make(
        "CSP allows unsafe script execution",
        "The Content-Security-Policy permits unsafe-inline or unsafe-eval for scripts, which removes most of the protection the policy would otherwise give against injected code.",
        "Replace unsafe-inline and unsafe-eval with nonce- or hash-based sources, or move inline scripts into external files, then tighten the script-src directive.",
        "half day",
      );
    }
    return make(
      "No Content-Security-Policy header",
      "The site sends no Content-Security-Policy header, so the browser has no allowlist restricting which scripts, styles, and connections the page may load. This makes injected content easier to run.",
      "Add a Content-Security-Policy header that lists the origins your page actually needs, starting with a report-only policy if you are unsure what to allow.",
      "half day",
    );
  }),

  "site.headers.frame": template(() =>
    make(
      "Page can be embedded in other sites",
      "The site does not send a frame-ancestors directive or X-Frame-Options header, so other websites can embed it in a frame. That enables clickjacking-style tricks where visitors think they are clicking on the real site.",
      "Add a Content-Security-Policy frame-ancestors directive (for example frame-ancestors 'self') or the X-Frame-Options: DENY header to control who may embed the page.",
      "5 min",
    ),
  ),

  "site.headers.misc": template((f) =>
    has(f.title, "content-type")
      ? make(
          "Missing or incorrect X-Content-Type-Options header",
          "The site does not send a correct X-Content-Type-Options: nosniff header, so browsers may guess file types and execute a file as a different type than intended, which can enable some injection attacks.",
          "Add the response header X-Content-Type-Options: nosniff to all responses that serve content.",
          "5 min",
        )
      : make(
          "Missing Referrer-Policy header",
          "The site does not set a Referrer-Policy header, so the full URL of the current page is sent as the referrer to other sites the visitor navigates to. URLs can carry tokens or private path details.",
          "Add a Referrer-Policy header such as strict-origin-when-cross-origin (or a stricter value) to limit what is sent to third parties.",
          "5 min",
        ),
  ),

  "site.https.redirect": template((f) =>
    has(f.title, "plain http")
      ? make(
          "Site is served over plain HTTP",
          "The scanned address answers on HTTP without redirecting to HTTPS, so visitors and search engines can reach an unencrypted version of the site.",
          "Set up an HTTPS certificate and configure your host or CDN to redirect all HTTP requests to the HTTPS version of the site.",
          "half day",
        )
      : make(
          "HTTP does not redirect to HTTPS",
          "Requests to the HTTP version of the site do not redirect to HTTPS, so an unencrypted path to the site remains available.",
          "Configure a permanent (301) redirect from HTTP to HTTPS at your hosting provider, load balancer, or CDN.",
          "1 hour",
        ),
  ),

  "site.cookies": template((f) => {
    if (has(f.title, "secure")) {
      return make(
        "Cookies missing the HTTPS-only flag",
        "Some cookies set by the site are not marked to be sent only over HTTPS connections. On an HTTPS page that weakens their protection if a visitor ever reaches the site over plain HTTP.",
        "Set the flag that marks each cookie as HTTPS-only on every cookie the site sets.",
        "1 hour",
      );
    }
    if (has(f.title, "samesite=none")) {
      return make(
        "Cookies combining SameSite=None without HTTPS-only",
        "Some cookies use SameSite=None without the HTTPS-only flag. That combination lets other sites send these cookies along with cross-site requests, which widens the exposure if the cookie carries a session.",
        "Either add the HTTPS-only flag to those cookies, or change SameSite to Lax or Strict if the cookie does not need to be sent cross-site.",
        "1 hour",
      );
    }
    if (has(f.title, "session-like")) {
      return make(
        "Session-like cookies readable by page scripts",
        "Cookies whose names look like session or auth tokens are missing the HttpOnly flag, which means client-side JavaScript can read them. That makes token theft easier if an injection flaw ever appears.",
        "Set the HttpOnly attribute on session and authentication cookies when your framework or server sets them.",
        "1 hour",
      );
    }
    if (has(f.title, "httponly")) {
      return make(
        "Cookies readable by page scripts",
        "Some cookies are missing the HttpOnly flag, so page scripts can read their values. For cookies that do not need to be read by JavaScript this is an unnecessary exposure.",
        "Set the HttpOnly attribute on cookies that only need to be sent back to the server.",
        "1 hour",
      );
    }
    return make(
      "Cookies missing the SameSite attribute",
      "Some cookies do not declare a SameSite policy, so browsers apply their default handling. An explicit policy makes the intended cross-site behavior clear and less dependent on browser defaults.",
      "Set SameSite=Lax (or Strict where appropriate) on cookies that do not need to be sent on cross-site requests.",
      "1 hour",
    );
  }),

  "site.bundle.secrets": template((f) =>
    has(f.title, "not all scripts")
      ? make(
          "Not all scripts could be scanned",
          "The scan hit its size budget before checking every script on the page, so some code was not reviewed for accidentally exposed credentials. This is a coverage gap, not a confirmed leak.",
          "Re-run the scan or check the remaining scripts manually for pasted API keys, tokens, or passwords.",
          "5 min",
        )
      : make(
          "Possible credential exposed in public code",
          "A pattern that looks like an API key, token, or password appears in code that is publicly downloadable from the site. Anyone can read it, and if it is a real credential it should be treated as compromised.",
          "Revoke or rotate the exposed credential immediately, then remove it from the code and load it from a server-side environment variable instead.",
          "1+ day",
        ),
  ),

  "site.backend.supabase": template((f) =>
    has(f.title, "service role")
      ? make(
          "Supabase service role key appears in public code",
          "A Supabase service role key, which bypasses row level security entirely, appears in code served to visitors. If it is real, anyone can use it to read and write the database without restrictions.",
          "Treat the key as compromised: revoke it in the Supabase dashboard, move it to a server-only environment variable, and audit what it could have accessed.",
          "1+ day",
        )
      : make(
          "Supabase detected without confirmed access rules",
          "The site appears to use Supabase. Supabase relies on row level security policies to decide what each visitor can read or write; this scan cannot verify that those policies exist.",
          "In the Supabase dashboard, confirm every table has row level security enabled and that policies restrict anonymous access to only what the app needs.",
          "half day",
        ),
  ),

  "site.backend.firebase": template(() =>
    make(
      "Firebase detected without confirmed security rules",
      "The site appears to use Firebase. Firebase databases and storage are reachable by anyone who knows the project details unless security rules restrict access; this scan cannot verify those rules.",
      "Review the Firebase security rules in the Firebase console and make sure anonymous access is denied for data and files the app does not intend to share.",
      "half day",
    ),
  ),

  "site.perf.basic": template((f) => {
    if (has(f.title, "response")) {
      return make(
        "Slow server response time",
        "The home page took noticeably long to respond during the scan. Slow first responses delay everything else on the page and tend to lose visitors before the content appears.",
        "Profile the server or hosting for the slow path (database queries, cold starts, oversized payloads) and add caching where it helps.",
        "half day",
      );
    }
    if (has(f.title, "html")) {
      return make(
        "Large HTML document",
        "The home page HTML is larger than recommended. Big HTML slows down parsing and first render, especially on mobile connections.",
        "Trim the HTML: reduce inline markup, paginate or lazy-load long content, and move styling and behavior into external files where it helps.",
        "1 hour",
      );
    }
    if (has(f.title, "script")) {
      if (has(f.title, "incomplete")) {
        return make(
          "Script sizes may be incomplete",
          "Some scripts were truncated or skipped during the scan, so the reported script size is a lower bound. The real weight of the page's JavaScript may be higher.",
          "No action needed for this note; it explains why performance numbers may understate the page's script weight.",
          "5 min",
        );
      }
      return make(
        "Large total script size",
        "The combined JavaScript on the page is larger than recommended. Heavy scripts delay interactivity and consume data on mobile connections.",
        "Audit the bundles for unused code, split large dependencies, and defer non-critical scripts until after first render.",
        "half day",
      );
    }
    return make(
      "Images missing width and height attributes",
      "Several images on the page do not declare width and height, so the browser cannot reserve space for them before they load. That causes layout shifts while the page renders.",
      "Add width and height attributes (or aspect-ratio CSS) to images so the layout stays stable while they load.",
      "1 hour",
    );
  }),

  "site.snapshot.notes": template(() =>
    make(
      "Scan coverage note",
      "Part of the site could not be fully checked during the scan (for example a file that was too large, disallowed by robots.txt, or skipped by a size budget). The findings reflect everything that was reachable within those limits.",
      "No action is required; treat this as context that some areas were not examined.",
      "5 min",
    ),
  ),

  "site.scan.unavailable": template(() =>
    make(
      "Site scan incomplete",
      "The site could not be fully scanned during this run. The report reflects whatever could be checked before the scan stopped.",
      "Try scanning the site again later; if it keeps failing, check that the site is publicly reachable.",
      "5 min",
    ),
  ),

  "repo.env.committed": template(() =>
    make(
      "Environment file committed to the repository",
      "A file that typically holds configuration secrets (such as .env) is committed to the repository. Anyone who can read the repo can read its contents, including anything stored in that file.",
      "Remove the file from the repository, add it to .gitignore, and rotate every credential it contained — assume anything in it is already public.",
      "1+ day",
    ),
  ),

  "repo.secrets.patterns": template(() =>
    make(
      "Possible credential found in repository",
      "A pattern that looks like an API key, token, or password appears in the repository's files. Even in a public repo history this should be treated as exposed, because clones and forks keep copies.",
      "Revoke or rotate the credential, remove it from the code, and load it from an environment variable or secrets manager instead. If it was committed, also consider rewriting history.",
      "1+ day",
    ),
  ),

  "repo.quality.basics": template((f) => {
    if (has(f.title, "readme")) {
      return make(
        "No README at the repository root",
        "The repository has no README file, so visitors and new contributors have no quick explanation of what the project is or how to run it.",
        "Add a README.md at the repository root describing the project, setup steps, and how to run it.",
        "5 min",
      );
    }
    if (has(f.title, "lockfile")) {
      return make(
        "No lockfile found",
        "The repository does not include a lockfile, so installs are not pinned to exact dependency versions. Different machines and deploys can end up with different dependency trees.",
        "Commit the lockfile produced by your package manager (for example package-lock.json or pnpm-lock.yaml) so installs are reproducible.",
        "5 min",
      );
    }
    if (has(f.title, "environment files")) {
      return make(
        "Root .gitignore does not ignore environment files",
        "The .gitignore at the repository root does not exclude .env-style files, which makes it easy to accidentally commit configuration secrets later.",
        "Add .env (and .env.* where appropriate) to the root .gitignore before the next commit that could contain secrets.",
        "5 min",
      );
    }
    if (has(f.title, "gitignore")) {
      return make(
        "No .gitignore at the repository root",
        "The repository has no .gitignore file, so build output, dependencies, and local configuration files can be committed accidentally.",
        "Add a .gitignore covering your runtime's artifacts (node_modules, build output, .env files, and OS files).",
        "5 min",
      );
    }
    return make(
      "No tests found",
      "The repository does not appear to contain tests. Without them, changes are more likely to ship regressions unnoticed.",
      "Add at least a small set of automated tests covering the most important behavior, and wire them into your CI or test script.",
      "half day",
    );
  }),

  "repo.deps.audit": template((f) => {
    if (has(f.title, "unknown severity")) {
      return make(
        "Dependencies with vulnerabilities of unknown severity",
        "Some dependencies have known vulnerability reports whose severity could not be determined during the audit. They may be minor or serious; the scan cannot tell which.",
        "Review the listed packages and their advisory pages, and upgrade or replace any that are actually reachable in your app.",
        "1 hour",
      );
    }
    if (has(f.title, "dependencies have known")) {
      return make(
        "Dependencies with known vulnerabilities",
        "The lockfile references packages with publicly known vulnerabilities. Whether they matter depends on how the vulnerable code paths are used, but they are worth addressing before launch.",
        "Run your package manager's audit/update command, upgrade the affected packages within compatible ranges, and re-test the app.",
        "1+ day",
      );
    }
    return make(
      "Dependency audit note",
      "The dependency audit could not check every package (for example the lockfile was too large, could not be fetched, or the vulnerability database was unavailable). Coverage may be partial.",
      "No action is required for this note; re-run the scan if you want a complete dependency check.",
      "5 min",
    );
  }),

  "repo.stripe.webhook": template(() =>
    make(
      "Possible Stripe webhook without signature verification",
      "A Stripe webhook handler appears to be missing signature verification. Without it, anyone who learns the endpoint URL could send forged payment events to your server.",
      "Verify the Stripe-Signature header with your webhook signing secret before processing any event, and reject requests that fail verification.",
      "1 hour",
    ),
  ),

  "repo.api.noauth": template((f) =>
    has(f.title, "middleware")
      ? make(
          "Possible unauthenticated endpoint",
          "A route handler appears to lack its own authentication check. Middleware may protect it, but this scan cannot confirm that, so treat it as unverified.",
          "Confirm the route is covered by authentication middleware, or add an explicit session/ownership check inside the handler.",
          "half day",
        )
      : make(
          "Possible unauthenticated endpoint",
          "A route handler appears to lack authentication or authorization checks, which means anyone who can reach it may be able to trigger its behavior.",
          "Add an authentication and ownership check to the handler so it only runs for authorized users.",
          "half day",
        ),
  ),

  "repo.supabase.rls": template((f) => {
    if (has(f.title, "disabled")) {
      return make(
        "Row level security explicitly disabled",
        "A migration in the repository turns row level security off for a table. Unless another mechanism restricts access, that table is reachable by anyone using the project's anon key.",
        "Re-enable row level security for the table and write policies that match the intended access, or confirm another access-control layer covers it.",
        "half day",
      );
    }
    if (has(f.title, "permissive")) {
      return make(
        "Possible overly permissive row level security policy",
        "A row level security policy in the repository looks broader than typical (for example allowing all rows to everyone). If it matches what is deployed, more data may be exposed than intended.",
        "Review the policy and narrow it to the rows and operations each user role actually needs.",
        "half day",
      );
    }
    return make(
      "Possible tables without row level security",
      "The repository's migrations do not appear to enable row level security on every table. Supabase tables without it can be read or written by anyone with the project URL and anon key.",
      "Enable row level security on each table and add policies that restrict anonymous access to only what the app requires.",
      "half day",
    );
  }),

  "repo.snapshot.notes": template(() =>
    make(
      "Repository scan coverage note",
      "Part of the repository could not be fully checked during the scan (for example files that were too large, skipped by a budget, or could not be fetched). The findings reflect everything that was readable within those limits.",
      "No action is required; treat this as context that some files were not examined.",
      "5 min",
    ),
  ),

  "repo.scan.unavailable": template(() =>
    make(
      "Repository scan incomplete",
      "The repository could not be fully scanned during this run. The report reflects whatever could be checked before the scan stopped.",
      "Try scanning the repository again later, and confirm it is public and reachable.",
      "5 min",
    ),
  ),
};

function checkErrored(): FallbackExplanation {
  return make(
    "A check could not complete",
    "One of the automated checks hit an internal problem during the scan, so its area was not examined. Other checks still ran normally.",
    "No action is required; re-running the scan usually resolves a one-off check failure.",
    "5 min",
  );
}

function generic(): FallbackExplanation {
  return make(
    "Scan finding",
    "The scan flagged something it could not describe in more detail. Review the finding's title and evidence for context.",
    "Review the flagged area manually and address whatever the evidence points to.",
    "1 hour",
  );
}

/** True when a check id has its own template (not the generic one). */
export function hasFallbackTemplate(checkId: string): boolean {
  return checkId in TEMPLATES;
}

/** Deterministic fallback explanation for any finding, known or not. */
export function fallbackExplanation(finding: FallbackFinding): FallbackExplanation {
  if (finding.evidence === "check_errored") {
    return finalize(finding, checkErrored());
  }
  const templateFn = TEMPLATES[finding.checkId];
  return finalize(finding, templateFn ? templateFn(finding) : generic());
}
