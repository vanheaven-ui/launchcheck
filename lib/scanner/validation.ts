import { z } from "zod";
import {
  type FieldErrorCode,
  fieldErrorMessage,
  normalizeRepoInput,
  normalizeSiteInput,
  type ScanInputFields,
} from "@/lib/target-input";

/**
 * Shared scan-request validation. This module must stay isomorphic: it is
 * imported by the client-side scan form, so it cannot import
 * `url-validation.ts` (node:net). The strict SSRF check is injected on the
 * server via `registerSiteUrlValidator` — see `validation.server.ts`.
 */

export type SiteUrlCheckResult = { ok: true } | { ok: false; code: FieldErrorCode };
export type SiteUrlValidator = (input: string) => SiteUrlCheckResult;

let siteUrlValidator: SiteUrlValidator | null = null;

/**
 * Server-only: installs the strict validator (validateTargetUrl). Called once
 * at module load by `validation.server.ts`. Until then a permissive isomorphic
 * check runs (scheme, credentials, port), which is safe because the server
 * always re-validates before use.
 */
export function registerSiteUrlValidator(validator: SiteUrlValidator): void {
  siteUrlValidator = validator;
}

const ALLOWED_PORTS = new Set(["", "80", "443"]);

function checkSiteUrl(input: string): SiteUrlCheckResult {
  if (siteUrlValidator) {
    return siteUrlValidator(input);
  }
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, code: "invalid_url" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, code: "blocked_scheme" };
  }
  if (url.username !== "" || url.password !== "") {
    return { ok: false, code: "credentials" };
  }
  if (!ALLOWED_PORTS.has(url.port)) {
    return { ok: false, code: "blocked_port" };
  }
  return { ok: true };
}

// GitHub owner: 1-39 chars, alphanumeric or hyphen, no leading/trailing hyphen.
// Repo: 1-100 chars, starts alphanumeric, then letters/digits/._- ; optional
// ".git" suffix and a single trailing slash are allowed and ignored.
// Capture groups 1 and 2 hold owner and repo for parseRepoUrl.
export const GITHUB_REPO_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})(?:\.git)?\/?$/;

/** Strict check for an already-normalized canonical repo URL. */
export const repoUrlField = z
  .string()
  .trim()
  .regex(GITHUB_REPO_URL, "Use a public GitHub URL like https://github.com/owner/repo.");

/**
 * Parse a strict GitHub repo URL into owner/repo (".git" suffix and one
 * trailing slash ignored), or null when it does not match. Isomorphic: safe
 * for client and server use.
 */
export function parseGithubRepoUrl(url: string): { owner: string; repo: string } | null {
  const match = GITHUB_REPO_URL.exec(url.trim());
  const owner = match?.[1];
  const repo = match?.[2]?.replace(/\.git$/i, "");
  if (!owner || !repo) {
    return null;
  }
  return { owner, repo };
}

export const scanModeSchema = z.enum(["site", "repo", "both"]);
export type ScanMode = z.infer<typeof scanModeSchema>;

export type ScanInputData = {
  mode: ScanMode;
  siteUrl: string | null;
  repoUrl: string | null;
  acceptedOwnership: true;
};

export type ValidateScanInputResult =
  | { ok: true; data: ScanInputData }
  | { ok: false; fields: ScanInputFields };

function asTrimmedString(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (value === null || value === undefined) {
    return "";
  }
  return String(value);
}

/**
 * Validate a raw scan request body, reporting every problem at once. Site and
 * repo inputs are normalized first (see lib/target-input.ts); the returned
 * data always carries the normalized URLs, with null for the mode's unused
 * target. The strict site check is whatever is registered on this runtime —
 * permissive on the client, SSRF-aware on the server.
 */
export function validateScanInput(body: unknown): ValidateScanInputResult {
  const fields: ScanInputFields = {};

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, fields: { form: "bad_request" } };
  }
  const input = body as Record<string, unknown>;

  const mode = input.mode;
  if (mode !== "site" && mode !== "repo" && mode !== "both") {
    fields.form = "bad_request";
  }

  if (input.acceptedOwnership !== true) {
    fields.ownership = "ownership_required";
  }

  if (fields.form !== undefined) {
    return { ok: false, fields };
  }
  const scanMode = mode as ScanMode;

  const siteRaw = asTrimmedString(input.siteUrl);
  const repoRaw = asTrimmedString(input.repoUrl);
  const hasSite = siteRaw.trim() !== "";
  const hasRepo = repoRaw.trim() !== "";
  const needSite = scanMode === "site" || scanMode === "both";
  const needRepo = scanMode === "repo" || scanMode === "both";

  let siteUrl: string | null = null;
  let repoUrl: string | null = null;
  let mismatch = false;

  if (needSite) {
    if (!hasSite) {
      fields.siteUrl = "required";
    } else {
      const normalized = normalizeSiteInput(siteRaw);
      if (!normalized.ok) {
        fields.siteUrl = normalized.code;
      } else {
        const check = checkSiteUrl(normalized.value);
        if (!check.ok) {
          fields.siteUrl = check.code;
        } else {
          siteUrl = normalized.value;
        }
      }
    }
  } else if (hasSite) {
    mismatch = true;
  }

  if (needRepo) {
    if (!hasRepo) {
      fields.repoUrl = "required";
    } else {
      const normalized = normalizeRepoInput(repoRaw);
      if (!normalized.ok) {
        fields.repoUrl = normalized.code;
      } else if (!GITHUB_REPO_URL.test(normalized.value)) {
        fields.repoUrl = "repo_invalid";
      } else {
        repoUrl = normalized.value;
      }
    }
  } else if (hasRepo) {
    mismatch = true;
  }

  if (mismatch) {
    fields.form = "mode_mismatch";
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, fields };
  }
  return {
    ok: true,
    data: { mode: scanMode, siteUrl, repoUrl, acceptedOwnership: true },
  };
}

const scanRequestObject = z.object({
  mode: z.unknown(),
  siteUrl: z.unknown().optional(),
  repoUrl: z.unknown().optional(),
  acceptedOwnership: z.unknown().optional(),
});

/**
 * Zod wrapper around validateScanInput, kept for callers that want a schema.
 * Field issues carry the fieldErrorMessage copy; parsed output is the
 * normalized ScanInputData.
 */
export const scanRequestSchema = scanRequestObject
  .superRefine((value, ctx) => {
    const result = validateScanInput(value);
    if (!result.ok) {
      for (const [field, code] of Object.entries(result.fields)) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: fieldErrorMessage(code as FieldErrorCode),
        });
      }
    }
  })
  .transform((value) => {
    const result = validateScanInput(value);
    // Unreachable when issues were added above; fall back to the raw value.
    return result.ok ? result.data : (value as ScanInputData);
  });

export type ScanRequest = z.infer<typeof scanRequestSchema>;

/** Extract the hostname from an already-validated URL, or null. */
export function hostnameFromUrl(url: string | null | undefined): string | null {
  if (!url) {
    return null;
  }
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}
