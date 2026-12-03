import type { findingEffortEnum } from "@/lib/db/schema";

/**
 * Single source of truth for finding effort values (SPEC section 6).
 *
 * The app works in EffortLevel labels; the database stores the
 * finding_effort pg enum (drizzle/0002_finding_effort_labels.sql). Today the
 * two are identical, but every read/write goes through toDbEffort /
 * fromDbEffort so a future divergence is handled in exactly one place.
 * tests/unit/effort.test.ts asserts the mapping stays a bijection onto the
 * enum's enumValues, so schema drift fails a unit test instead of a live
 * scan (the NeonDbError this module was added to prevent).
 */

export const EFFORT_LEVELS = ["5 min", "1 hour", "half day", "1+ day"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

/** Values the finding_effort Postgres enum accepts, straight from the schema. */
export type DbEffort = (typeof findingEffortEnum.enumValues)[number];

const TO_DB: Record<EffortLevel, DbEffort> = {
  "5 min": "5 min",
  "1 hour": "1 hour",
  "half day": "half day",
  "1+ day": "1+ day",
};

/** Map an app effort label to the value stored in findings.effort. */
export function toDbEffort(level: EffortLevel): DbEffort {
  return TO_DB[level];
}

/**
 * Map a stored findings.effort value back to an app label. Returns null for
 * NULL columns and for any value outside the enum (defensive: the report
 * treats those as "no explanation stored" and falls back to templates).
 */
export function fromDbEffort(dbValue: string | null | undefined): EffortLevel | null {
  if (dbValue == null) {
    return null;
  }
  return (EFFORT_LEVELS as readonly string[]).includes(dbValue) ? (dbValue as EffortLevel) : null;
}
