import { Lock } from "lucide-react";
import { SeverityBadge } from "@/components/severity-badge";
import type { LockedFinding } from "@/lib/report/payload";

/**
 * Locked report: shows ONLY the minimal rows present in the payload
 * (severity badge + title), then a locked panel with placeholder bars.
 * Renders no text that is not in the payload and fabricates nothing.
 */
export function LockedPanel({
  findings,
  lockedCount,
}: {
  findings: readonly LockedFinding[];
  lockedCount: number;
}) {
  return (
    <div className="flex flex-col gap-4">
      {findings.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label="Top findings">
          {findings.map((finding) => (
            <li
              key={finding.id}
              className="flex items-center gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
            >
              <SeverityBadge severity={finding.severity} className="shrink-0" />
              <span className="text-sm text-[var(--ink)]">{finding.title}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <section
        className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-6"
        aria-label="Locked report details"
      >
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[var(--ink-muted)]" aria-hidden="true" />
          <h3 className="text-base font-medium text-[var(--ink)]">
            Full report details are locked
          </h3>
        </div>
        <p className="mt-2 max-w-[52ch] text-sm text-[var(--ink-muted)]">
          Full report details are locked for this scan.
          {lockedCount > 0 ? ` ${lockedCount} more findings are hidden.` : ""} Sign-in and payment
          arrive in a later update.
        </p>
        {/* Decorative placeholder bars hinting at hidden content — empty, no text. */}
        <div className="mt-4 flex flex-col gap-2" aria-hidden="true">
          <div className="h-3 w-3/4 rounded-[4px] bg-[var(--surface-2)]" />
          <div className="h-3 w-1/2 rounded-[4px] bg-[var(--surface-2)]" />
          <div className="h-3 w-2/3 rounded-[4px] bg-[var(--surface-2)]" />
        </div>
      </section>
    </div>
  );
}
