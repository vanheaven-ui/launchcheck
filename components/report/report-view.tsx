"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { FindingCard } from "@/components/report/finding-card";
import { LockedPanel } from "@/components/report/locked-panel";
import { ReportHeader } from "@/components/report/report-header";
import { SeverityStrip } from "@/components/report/severity-strip";
import { Skeleton } from "@/components/ui/skeleton";
import { filterFindings } from "@/lib/report/helpers";
import { type ReportPayloadData, reportPayloadSchema } from "@/lib/report/payload";
import type { Severity } from "@/lib/scanner/types";

type ReportResult =
  | { kind: "ok"; payload: ReportPayloadData }
  | { kind: "not_ready" }
  | { kind: "failed" };

async function fetchReport(scanId: string): Promise<ReportResult> {
  const response = await fetch(`/api/scans/${scanId}/report`, { cache: "no-store" });
  if (response.status === 404) {
    return { kind: "failed" };
  }
  if (response.status === 409) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    return { kind: body?.error === "not_ready" ? "not_ready" : "failed" };
  }
  if (!response.ok) {
    throw new Error("report_fetch_failed");
  }
  const parsed = reportPayloadSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error("report_payload_invalid");
  }
  return { kind: "ok", payload: parsed.data };
}

/**
 * Fetches and renders the full report. Only mounted once the scan is
 * completed. `fallback` is rendered (with a retry button) when the report
 * cannot be loaded, so the scan page can keep its plain summary.
 */
export function ReportView({
  scanId,
  completedAt,
  fallback,
}: {
  scanId: string;
  completedAt: string | null;
  fallback?: React.ReactNode;
}) {
  const [activeSeverities, setActiveSeverities] = useState<ReadonlySet<Severity>>(new Set());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusedRef = useRef(false);

  const { data, isPending, isError, refetch } = useQuery<ReportResult>({
    queryKey: ["report", scanId],
    queryFn: () => fetchReport(scanId),
    refetchInterval: (query) => (query.state.data?.kind === "not_ready" ? 2000 : false),
    retry: 1,
  });

  const payload = data?.kind === "ok" ? data.payload : null;

  // Move focus to the report heading when the report first appears.
  useEffect(() => {
    if (payload && !focusedRef.current) {
      focusedRef.current = true;
      headingRef.current?.focus();
    }
  }, [payload]);

  function toggleSeverity(severity: Severity) {
    setActiveSeverities((prev) => {
      const next = new Set(prev);
      if (next.has(severity)) {
        next.delete(severity);
      } else {
        next.add(severity);
      }
      return next;
    });
  }

  if (isPending || data?.kind === "not_ready") {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <span className="sr-only">Loading report</span>
        <Skeleton className="h-24 w-full max-w-sm" />
        <Skeleton className="h-40 w-full" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    );
  }

  if (isError || !payload || data?.kind !== "ok") {
    return (
      <div className="flex flex-col gap-4">
        {fallback ?? (
          <p className="max-w-[52ch] text-ink-muted">
            We couldn't load the full report right now. Please try again.
          </p>
        )}
        <button
          type="button"
          onClick={() => void refetch()}
          className="inline-flex min-h-11 w-fit items-center rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]"
        >
          Try again
        </button>
      </div>
    );
  }

  const findings = payload.locked ? [] : filterFindings(payload.findings, activeSeverities);

  return (
    <div className="flex flex-col gap-8">
      <ReportHeader
        targets={payload.targets}
        completedAt={completedAt}
        score={payload.score}
        grade={payload.grade}
      />

      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        Report
      </h2>

      {payload.locked ? (
        <LockedPanel findings={payload.findings} lockedCount={payload.lockedCount} />
      ) : (
        <>
          <SeverityStrip
            counts={payload.counts}
            active={activeSeverities}
            onToggle={toggleSeverity}
            onReset={() => setActiveSeverities(new Set())}
            shownCount={findings.length}
          />

          {findings.length === 0 ? (
            <p className="max-w-[52ch] text-ink-muted">
              {payload.counts && Object.values(payload.counts).every((n) => n === 0)
                ? "No potential issues found by these checks. That is not a guarantee, so keep reviewing your app."
                : "No findings match the selected severities."}
            </p>
          ) : (
            <>
              <ul className="flex flex-col gap-4">
                {findings.map((finding) => (
                  <li key={finding.id}>
                    <FindingCard finding={finding} />
                  </li>
                ))}
              </ul>
              <p className="max-w-[68ch] text-sm text-ink-muted">
                Plain-English explanations are generated automatically and can contain mistakes.
                Check the evidence before you act.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
