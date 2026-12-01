/**
 * Isomorphic input normalization and field-level error codes for the scan
 * form. No Node imports: safe for client components. The strict SSRF check
 * for site URLs is injected separately (see lib/scanner/validation.ts).
 */

export type FieldErrorCode =
  | "required"
  | "invalid_url"
  | "too_long"
  | "blocked_scheme"
  | "credentials"
  | "blocked_port"
  | "blocked_host"
  | "app_host"
  | "repo_invalid"
  | "repo_not_github"
  | "ownership_required"
  | "bad_request"
  | "mode_mismatch";

export type ScanInputFields = {
  siteUrl?: FieldErrorCode;
  repoUrl?: FieldErrorCode;
  ownership?: FieldErrorCode;
  form?: FieldErrorCode;
};

const FIELD_ERROR_MESSAGES: Record<FieldErrorCode, string> = {
  required: "Enter a web address to scan.",
  invalid_url: "That doesn't look like a web address. Try something like https://example.com.",
  too_long: "That address is too long.",
  blocked_scheme: "Only http and https addresses can be scanned.",
  credentials: "Remove the username and password from the address.",
  blocked_port: "Only standard web ports (80 and 443) are supported.",
  blocked_host:
    "We can only scan public websites, not localhost, IP addresses or private network names.",
  app_host: "We can't scan this app itself.",
  repo_invalid: "Enter a GitHub repository like https://github.com/owner/repo.",
  repo_not_github: "Only github.com repositories are supported.",
  ownership_required: "Please confirm you have permission to scan this target.",
  bad_request: "We couldn't read that request. Please refresh the page and try again.",
  mode_mismatch:
    "This request mixes up the scan type and the address. Choose Site, Repo or Both to match the address you entered.",
};

export function fieldErrorMessage(code: FieldErrorCode): string {
  return FIELD_ERROR_MESSAGES[code];
}

const FIELD_ERROR_KEYS = ["siteUrl", "repoUrl", "ownership", "form"] as const;

function isFieldErrorCode(value: unknown): value is FieldErrorCode {
  return typeof value === "string" && value in FIELD_ERROR_MESSAGES;
}

/**
 * Parse a 400 { error: "invalid_request", fields } response body into typed
 * field error codes. Returns null when the body does not match the contract.
 */
export function parseFieldErrors(body: unknown): ScanInputFields | null {
  if (body === null || typeof body !== "object") {
    return null;
  }
  const record = body as { error?: unknown; fields?: unknown };
  if (
    record.error !== "invalid_request" ||
    record.fields === null ||
    typeof record.fields !== "object"
  ) {
    return null;
  }
  const fields: ScanInputFields = {};
  const raw = record.fields as Record<string, unknown>;
  for (const key of FIELD_ERROR_KEYS) {
    const code = raw[key];
    if (isFieldErrorCode(code)) {
      fields[key] = code;
    }
  }
  return Object.keys(fields).length > 0 ? fields : null;
}

/** Map a url-validation reason code onto a user-facing field error code. */
export function mapUrlValidationReason(reason: string): FieldErrorCode {
  switch (reason) {
    case "blocked_scheme":
      return "blocked_scheme";
    case "credentials":
      return "credentials";
    case "blocked_port":
      return "blocked_port";
    case "ip_literal":
    case "blocked_hostname":
      return "blocked_host";
    case "app_host":
      return "app_host";
    default:
      return "invalid_url";
  }
}

const MAX_INPUT_LENGTH = 2048;
const SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;

/**
 * C0 controls, DEL, and C1 controls. URL parsers silently strip tab/LF/CR,
 * so they must be rejected before any URL handling. Written as a char-code
 * scan because Biome forbids control escapes inside regex literals.
 */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

export type NormalizeResult = { ok: true; value: string } | { ok: false; code: FieldErrorCode };

function fail(code: FieldErrorCode): NormalizeResult {
  return { ok: false, code };
}

/**
 * Normalize a user-entered site address. Adds https:// when no scheme is
 * present (a "host:port" value is a host, not a scheme). Values that already
 * have a scheme are passed through untouched so strict validators can reject
 * them. http(s) URLs are canonicalized (lowercase host, default port and a
 * lone "/" path removed) so equivalent spellings dedupe to one scan.
 */
export function normalizeSiteInput(raw: string): NormalizeResult {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return fail("required");
  }
  if (trimmed.length > MAX_INPUT_LENGTH) {
    return fail("too_long");
  }
  if (hasControlChars(trimmed)) {
    return fail("invalid_url");
  }

  const withScheme = SCHEME_RE.test(trimmed) ? trimmed : `https://${trimmed}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    // Leave unparseable input for the strict validator to reject.
    return { ok: true, value: withScheme };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: true, value: trimmed };
  }
  // Never canonicalize away credentials: return the input untouched so the
  // strict validator rejects it instead of silently allowing a cleaned URL.
  if (url.username !== "" || url.password !== "") {
    return { ok: true, value: withScheme };
  }

  const path = url.pathname === "/" ? "" : url.pathname;
  return { ok: true, value: `${url.origin}${path}${url.search}${url.hash}` };
}

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"]);
const REPO_EXTRA_PATH_SEGMENTS = new Set([
  "tree",
  "blob",
  "issues",
  "pull",
  "pulls",
  "actions",
  "commits",
  "releases",
  "wiki",
  "tags",
  "branches",
  "compare",
  "security",
  "pulse",
]);
const GITHUB_OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const GITHUB_REPO_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const SSH_GIT_RE = /^git@([^:/\s]+):([^\s]+)$/;
const SCHEME_URL_RE = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([\s\S]+)$/;
const GITHUB_HOST_PREFIX_RE = /^(?:www\.)?github\.com(?=[:/]|$)/i;

function ownerAndRepoFromPath(path: string): { owner: string; repo: string } | null {
  // Strip leading and trailing slashes; keep inner empty segments so
  // "owner//repo" still fails validation.
  const parts = path.replace(/^\/+|\/+$/g, "").split("/");
  if (parts.length < 2 || parts[0] === "" || parts[1] === "") {
    return null;
  }
  const extras = parts.slice(2);
  if (extras.length > 0 && !REPO_EXTRA_PATH_SEGMENTS.has(extras[0].toLowerCase())) {
    return null;
  }
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  if (!GITHUB_OWNER_RE.test(owner) || !GITHUB_REPO_NAME_RE.test(repo)) {
    return null;
  }
  return { owner, repo };
}

function canonicalRepoUrl(owner: string, repo: string): string {
  return `https://github.com/${owner}/${repo}`;
}

/**
 * Normalize a user-entered GitHub repository reference to the canonical
 * https://github.com/<owner>/<repo> form. Accepts https/http URLs, scheme-less
 * github.com (and www.github.com) URLs, git@github.com:owner/repo SSH form,
 * and the owner/repo shorthand. Never turns a non-GitHub host into an
 * accepted target: wrong hosts yield "repo_not_github", everything else
 * malformed yields "repo_invalid".
 */
export function normalizeRepoInput(raw: string): NormalizeResult {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return fail("required");
  }
  if (trimmed.length > MAX_INPUT_LENGTH) {
    return fail("too_long");
  }
  if (hasControlChars(trimmed)) {
    return fail("repo_invalid");
  }

  // Query strings and fragments never carry repo identity.
  const value = trimmed.replace(/[?#][\s\S]*$/, "");

  let host: string | null = null;
  let path = "";
  let credentialed = false;

  const schemeMatch = SCHEME_URL_RE.exec(value);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      return fail("repo_invalid");
    }
    try {
      const url = new URL(value);
      credentialed = url.username !== "" || url.password !== "";
      host = url.hostname.toLowerCase();
      path = url.pathname;
    } catch {
      return fail("repo_invalid");
    }
  } else {
    const sshMatch = SSH_GIT_RE.exec(value);
    if (sshMatch) {
      host = sshMatch[1].toLowerCase();
      path = `/${sshMatch[2]}`;
    } else if (GITHUB_HOST_PREFIX_RE.test(value)) {
      try {
        const url = new URL(`https://${value}`);
        credentialed = url.username !== "" || url.password !== "";
        host = url.hostname.toLowerCase();
        path = url.pathname;
      } catch {
        return fail("repo_invalid");
      }
    } else {
      // Scheme-less shorthand: "owner/repo" with optional allowed extra
      // segments. A first segment containing a dot or colon is treated as a
      // host (e.g. "evil.com/owner/repo" or "github.com.evil.com/o/r") and
      // must still be github.com.
      const firstSegment = value.split("/")[0] ?? "";
      if (firstSegment.includes(".") || firstSegment.includes(":")) {
        try {
          const url = new URL(`https://${value}`);
          credentialed = url.username !== "" || url.password !== "";
          host = url.hostname.toLowerCase();
          path = url.pathname;
        } catch {
          return fail("repo_invalid");
        }
      } else {
        host = "github.com";
        path = `/${value}`;
      }
    }
  }

  if (host === null || !GITHUB_HOSTS.has(host)) {
    return fail("repo_not_github");
  }
  // Host is GitHub but the URL carried credentials: reject rather than
  // silently canonicalize them away.
  if (credentialed) {
    return fail("repo_invalid");
  }

  const parsed = ownerAndRepoFromPath(path);
  if (!parsed) {
    return fail("repo_invalid");
  }
  return { ok: true, value: canonicalRepoUrl(parsed.owner, parsed.repo) };
}
