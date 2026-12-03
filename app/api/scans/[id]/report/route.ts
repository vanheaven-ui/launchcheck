import { eq } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { findings, scans } from "@/lib/db/schema";
import { isReportUnlockedAll } from "@/lib/env";
import { buildReportPayload } from "@/lib/report";
import { ANON_TOKEN_COOKIE, anonTokenHashEquals, hashAnonToken } from "@/lib/scan-token";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { "Cache-Control": "no-store" } as const;
const FINDINGS_LIMIT = 500;

function notFound() {
  return NextResponse.json({ error: "Not found." }, { status: 404, headers: NO_STORE });
}

function conflict(error: "not_ready" | "scan_failed") {
  return NextResponse.json({ error }, { status: 409, headers: NO_STORE });
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return notFound();
  }

  const token = request.cookies.get(ANON_TOKEN_COOKIE)?.value;
  if (!token) {
    return notFound();
  }
  const tokenHash = hashAnonToken(token);

  try {
    const db = getDb();
    const [scan] = await db
      .select({
        id: scans.id,
        status: scans.status,
        score: scans.score,
        grade: scans.grade,
        siteUrl: scans.siteUrl,
        repoUrl: scans.repoUrl,
        unlocked: scans.unlocked,
        anonTokenHash: scans.anonTokenHash,
      })
      .from(scans)
      .where(eq(scans.id, id))
      .limit(1);

    if (!scan || !scan.anonTokenHash || !anonTokenHashEquals(tokenHash, scan.anonTokenHash)) {
      return notFound();
    }
    if (scan.status === "failed") {
      return conflict("scan_failed");
    }
    if (scan.status !== "completed") {
      return conflict("not_ready");
    }

    // Lock state is decided BEFORE reading findings: a locked scan never
    // selects explanation, evidence or location columns at all.
    const unlocked = scan.unlocked || isReportUnlockedAll();

    if (unlocked) {
      const rows = await db
        .select({
          id: findings.id,
          checkId: findings.checkId,
          category: findings.category,
          severity: findings.severity,
          confidence: findings.confidence,
          title: findings.title,
          plainTitle: findings.plainTitle,
          whyItMatters: findings.whyItMatters,
          suggestedFix: findings.suggestedFix,
          effort: findings.effort,
          evidenceRedacted: findings.evidenceRedacted,
          location: findings.location,
        })
        .from(findings)
        .where(eq(findings.scanId, id))
        .limit(FINDINGS_LIMIT);

      const payload = buildReportPayload({ scan, unlocked: true, findings: rows });
      return NextResponse.json(payload, { headers: NO_STORE });
    }

    const rows = await db
      .select({
        id: findings.id,
        checkId: findings.checkId,
        category: findings.category,
        severity: findings.severity,
        confidence: findings.confidence,
        title: findings.title,
        plainTitle: findings.plainTitle,
      })
      .from(findings)
      .where(eq(findings.scanId, id))
      .limit(FINDINGS_LIMIT);

    const payload = buildReportPayload({ scan, unlocked: false, findings: rows });
    return NextResponse.json(payload, { headers: NO_STORE });
  } catch (error) {
    // Fixed-shape log: the error NAME only. Never messages, stacks, SQL,
    // ids, URLs or finding text.
    console.error("report_route_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500, headers: NO_STORE },
    );
  }
}
