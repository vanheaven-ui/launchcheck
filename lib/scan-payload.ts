import type { ScanMode } from "@/lib/scanner/validation";

/**
 * Build the scan request payload from raw form values. Pure and isomorphic:
 * used for BOTH client-side validation (validateScanInput) and the request
 * body, so the validated value and the sent value can never differ.
 *
 * The unused mode's field is always sent as "" — hidden inputs keep their
 * react-hook-form values after unmount, and a stale value must never leak
 * into a single-mode request.
 */
export type ScanPayloadInput = {
  mode: ScanMode;
  siteUrl: string;
  repoUrl: string;
  acceptedOwnership: boolean;
};

export type ScanPayload = {
  mode: ScanMode;
  siteUrl: string;
  repoUrl: string;
  acceptedOwnership: boolean;
};

export function buildScanPayload(input: ScanPayloadInput): ScanPayload {
  const siteUrl = input.mode === "repo" ? "" : input.siteUrl.trim();
  const repoUrl = input.mode === "site" ? "" : input.repoUrl.trim();
  return {
    mode: input.mode,
    siteUrl,
    repoUrl,
    acceptedOwnership: input.acceptedOwnership,
  };
}
