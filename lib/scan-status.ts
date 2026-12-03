/**
 * Scan lifecycle statuses written to scans.status. Must stay a subset of the
 * scan_status pg enum in lib/db/schema.ts — tests/unit/effort.test.ts guards
 * the relationship so app/DB drift fails a unit test, not a live scan.
 */
export const SCAN_STATUSES = ["queued", "running", "completed", "failed"] as const;
export type ScanStatus = (typeof SCAN_STATUSES)[number];
