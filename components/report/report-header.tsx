"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ScoreDial } from "@/components/report/score-dial";
import { safeHttpUrl } from "@/lib/report/helpers";

function formatCompletedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    date,
  );
}

/**
 * Report header: targets in mono, client-formatted completion time, the
 * score dial, and actions. The timestamp renders only after hydration so
 * there is no server/client mismatch.
 */
export function ReportHeader({
  targets,
  completedAt,
  score,
  grade,
}: {
  targets: { site?: string; repo?: string };
  completedAt: string | null;
  score: number | null;
  grade: string | null;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const bookingUrl = safeHttpUrl(process.env.NEXT_PUBLIC_BOOKING_URL);
  const timeLabel = mounted && completedAt ? formatCompletedAt(completedAt) : "";

  return (
    <header className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {targets.site ? (
          <span className="font-mono text-sm text-[var(--ink)]">{targets.site}</span>
        ) : null}
        {targets.repo ? (
          <span className="font-mono text-sm text-[var(--ink-muted)]">{targets.repo}</span>
        ) : null}
        {timeLabel ? (
          <span className="font-mono text-xs text-[var(--ink-muted)]">Completed {timeLabel}</span>
        ) : null}
      </div>

      <ScoreDial score={score} grade={grade} />

      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]"
        >
          Run another scan
        </Link>
        <button
          type="button"
          disabled
          aria-disabled="true"
          title="PDF export is coming soon"
          className="inline-flex min-h-11 cursor-not-allowed items-center rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] px-4 text-sm text-[var(--ink-muted)]"
        >
          Download PDF
          <span className="ml-2 font-mono text-xs">PDF export is coming soon</span>
        </button>
        {bookingUrl ? (
          <a
            href={bookingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-[6px] px-2 text-sm font-medium text-[var(--low)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]"
          >
            Need help fixing these?
          </a>
        ) : null}
      </div>
    </header>
  );
}
