import { z } from "zod";
import { EFFORT_LEVELS } from "@/lib/effort";
import { CATEGORY_VALUES, CONFIDENCE_VALUES, SEVERITY_VALUES } from "@/lib/scanner/types";

/**
 * Client-side Zod schema for GET /api/scans/[id]/report. Pure (no DOM/Node
 * imports) so it can be shared and unit-tested. Unlocked findings always
 * carry complete explanation fields — the API recomputes fallbacks at read
 * time — so they are required strings here.
 */

const severitySchema = z.enum(SEVERITY_VALUES);
const confidenceSchema = z.enum(CONFIDENCE_VALUES);
const categorySchema = z.enum(CATEGORY_VALUES);
const effortSchema = z.enum(EFFORT_LEVELS);

const countsSchema = z.object({
  critical: z.number().int().min(0),
  high: z.number().int().min(0),
  medium: z.number().int().min(0),
  low: z.number().int().min(0),
  info: z.number().int().min(0),
});

const baseShape = {
  id: z.string(),
  score: z.number().nullable(),
  grade: z.string().nullable(),
  counts: countsSchema,
  targets: z.object({
    site: z.string().optional(),
    repo: z.string().optional(),
  }),
  lockedCount: z.number().int().min(0),
};

const unlockedFindingSchema = z.object({
  id: z.string(),
  severity: severitySchema,
  confidence: confidenceSchema,
  checkId: z.string(),
  category: categorySchema,
  title: z.string(),
  plainTitle: z.string(),
  whyItMatters: z.string(),
  suggestedFix: z.string(),
  effort: effortSchema,
  evidence: z.string(),
  location: z.string().nullable(),
});

const lockedFindingSchema = z.object({
  id: z.string(),
  severity: severitySchema,
  title: z.string(),
});

export const reportPayloadSchema = z.discriminatedUnion("locked", [
  z.object({ ...baseShape, locked: z.literal(false), findings: z.array(unlockedFindingSchema) }),
  z.object({ ...baseShape, locked: z.literal(true), findings: z.array(lockedFindingSchema) }),
]);

export type ReportPayloadData = z.infer<typeof reportPayloadSchema>;
export type UnlockedReportPayload = Extract<ReportPayloadData, { locked: false }>;
export type LockedReportPayload = Extract<ReportPayloadData, { locked: true }>;
export type UnlockedFinding = UnlockedReportPayload["findings"][number];
export type LockedFinding = LockedReportPayload["findings"][number];
