import { validateTargetUrl } from "@/lib/scanner/url-validation";
import { registerSiteUrlValidator, type SiteUrlCheckResult } from "@/lib/scanner/validation";
import { mapUrlValidationReason } from "@/lib/target-input";

/**
 * Server-only entry point for scan validation. Registers the strict SSRF-aware
 * site URL check (validateTargetUrl) before the shared schema is used, then
 * re-exports it. Import this — never the bare validation module — from route
 * handlers, Inngest functions, and tests that need the strict checks.
 */
registerSiteUrlValidator((input): SiteUrlCheckResult => {
  const result = validateTargetUrl(input);
  if (!result.ok) {
    return { ok: false, code: mapUrlValidationReason(result.reason) };
  }
  return { ok: true };
});

export {
  GITHUB_REPO_URL,
  hostnameFromUrl,
  parseGithubRepoUrl,
  type ScanInputData,
  type ScanMode,
  type ScanRequest,
  scanModeSchema,
  scanRequestSchema,
  type ValidateScanInputResult,
  validateScanInput,
} from "@/lib/scanner/validation";
export type { ScanInputFields } from "@/lib/target-input";
export { fieldErrorMessage } from "@/lib/target-input";
