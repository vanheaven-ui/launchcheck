import { eq } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { findings, scans } from "@/lib/db/schema";
import { buildReportPayload } from "@/lib/report";
import { ANON_TOKEN_COOKIE, anonTokenHashEquals, hashAnonToken } from "@/lib/scan-token";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { "Cache-Control": "no-store" } as const;

function notFound() {
  return NextResponse.json({ error: "Not found." }, { status: 404, headers: NO_STORE });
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
    if (scan.status !== "completed") {
      return NextResponse.json({ error: "not_ready" }, { status: 409, headers: NO_STORE });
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
        whyItMatters: findings.whyItMatters,
        suggestedFix: findings.suggestedFix,
        effort: findings.effort,
        evidenceRedacted: findings.evidenceRedacted,
        location: findings.location,
      })
      .from(findings)
      .where(eq(findings.scanId, id));

    const unlocked = scan.unlocked || process.env.REPORT_UNLOCK_ALL === "1";
    const payload = buildReportPayload({ scan, findings: rows, unlocked });
    return NextResponse.json(payload, { headers: NO_STORE });
  } catch {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500, headers: NO_STORE },
    );
  }
}
